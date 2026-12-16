#!/usr/bin/env python3
"""Create and configure the GitHub Projects v2 board ('Jarvis delivery') matching the Delivery + Epics layout."""

import argparse
import json
import subprocess
import sys


def run_gh(args: list[str]) -> str:
    proc = subprocess.run(
        ["gh", *args],
        text=True,
        encoding="utf-8",
        capture_output=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    return proc.stdout.strip()


def graphql(query: str, variables: dict | None = None) -> dict:
    payload: dict = {"query": query}
    if variables:
        payload["variables"] = variables
    proc = subprocess.run(
        ["gh", "api", "graphql", "--input", "-"],
        input=json.dumps(payload),
        text=True,
        encoding="utf-8",
        capture_output=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or proc.stdout.strip())
    data = json.loads(proc.stdout)
    if data.get("errors"):
        raise RuntimeError(json.dumps(data["errors"]))
    return data["data"]


def get_repo_and_owner() -> tuple[str, str, str, str]:
    info = json.loads(
        run_gh([
            "repo",
            "view",
            "--json",
            "nameWithOwner,id,owner",
        ])
    )
    owner_login = info["owner"]["login"]
    owner_data = graphql(
        """
        query($login: String!) {
          repositoryOwner(login: $login) {
            id
            ... on User {
              projectsV2(first: 50) {
                nodes { id title number url closed }
              }
            }
            ... on Organization {
              projectsV2(first: 50) {
                nodes { id title number url closed }
              }
            }
          }
        }
        """,
        {"login": owner_login},
    )
    owner_node = owner_data["repositoryOwner"]
    return info["nameWithOwner"], info["id"], owner_node["id"], owner_node


def ensure_project(owner_id: str, owner_node: dict, repo_id: str, title: str) -> dict:
    existing = owner_node.get("projectsV2", {}).get("nodes", [])
    for proj in existing:
        if proj["title"].lower() == title.lower() and not proj["closed"]:
            print(f"Found existing project: {proj['title']} ({proj['url']})")
            return proj

    created = graphql(
        """
        mutation($ownerId: ID!, $title: String!) {
          createProjectV2(input: { ownerId: $ownerId, title: $title }) {
            projectV2 { id title number url }
          }
        }
        """,
        {"ownerId": owner_id, "title": title},
    )["createProjectV2"]["projectV2"]
    print(f"Created project: {created['title']} ({created['url']})")

    graphql(
        """
        mutation($projectId: ID!, $repositoryId: ID!) {
          linkProjectV2ToRepository(input: { projectId: $projectId, repositoryId: $repositoryId }) {
            repository { nameWithOwner }
          }
        }
        """,
        {"projectId": created["id"], "repositoryId": repo_id},
    )
    return created


def get_project_details(project_id: str) -> dict:
    return graphql(
        """
        query($id: ID!) {
          node(id: $id) {
            ... on ProjectV2 {
              id
              title
              url
              fields(first: 50) {
                nodes {
                  ... on ProjectV2FieldCommon {
                    id
                    name
                    dataType
                  }
                  ... on ProjectV2SingleSelectField {
                    id
                    name
                    options { id name }
                  }
                }
              }
              views(first: 20) {
                nodes { id name layout filter number }
              }
              items(first: 100) {
                nodes {
                  id
                  content {
                    ... on Issue { id number }
                  }
                }
              }
            }
          }
        }
        """,
        {"id": project_id},
    )["node"]


def add_repo_issues_to_project(project_id: str, details: dict) -> None:
    issues = json.loads(
        run_gh([
            "issue",
            "list",
            "--state",
            "all",
            "--limit",
            "500",
            "--json",
            "id,number,title,state",
        ])
    )
    existing_issue_ids = {
        item["content"]["id"]
        for item in details["items"]["nodes"]
        if item.get("content") and item["content"].get("id")
    }

    status_field = next(
        (f for f in details["fields"]["nodes"] if f.get("name") == "Status"),
        None,
    )
    todo_option = None
    done_option = None
    if status_field and status_field.get("options"):
        for opt in status_field["options"]:
            if opt["name"].lower() == "todo":
                todo_option = opt["id"]
            elif opt["name"].lower() == "done":
                done_option = opt["id"]

    add_mut = """
    mutation($projectId: ID!, $contentId: ID!) {
      addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
        item { id }
      }
    }
    """
    set_status_mut = """
    mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
      updateProjectV2ItemFieldValue(
        input: {
          projectId: $projectId
          itemId: $itemId
          fieldId: $fieldId
          value: { singleSelectOptionId: $optionId }
        }
      ) {
        projectV2Item { id }
      }
    }
    """

    for issue in sorted(issues, key=lambda x: x["number"]):
        if issue["id"] in existing_issue_ids:
            continue
        item_id = graphql(
            add_mut,
            {"projectId": project_id, "contentId": issue["id"]},
        )["addProjectV2ItemById"]["item"]["id"]
        option_id = done_option if issue["state"] == "CLOSED" else todo_option
        if status_field and option_id:
            graphql(
                set_status_mut,
                {
                    "projectId": project_id,
                    "itemId": item_id,
                    "fieldId": status_field["id"],
                    "optionId": option_id,
                },
            )
        print(f"  + Added #{issue['number']} {issue['title']}")


def configure_views(project_id: str, details: dict) -> None:
    fields_by_name = {f["name"]: f["id"] for f in details["fields"]["nodes"] if f.get("name")}
    views_by_name = {v["name"]: v for v in details["views"]["nodes"]}

    delivery_fields = [
        fields_by_name[name]
        for name in ["Labels", "Milestone", "Parent issue", "Assignees"]
        if name in fields_by_name
    ]
    epic_fields = [
        fields_by_name[name]
        for name in ["Title", "Status", "Milestone", "Sub-issues progress", "Labels"]
        if name in fields_by_name
    ]

    create_view_mut = """
    mutation($projectId: ID!, $name: String!, $layout: ProjectV2ViewLayout!, $visibleFieldIds: [ID!]) {
      createProjectV2View(
        input: {
          projectId: $projectId
          name: $name
          layout: $layout
          configuration: { visibleFieldIds: $visibleFieldIds }
        }
      ) {
        projectV2View { id name layout filter }
      }
    }
    """
    update_view_mut = """
    mutation($viewId: ID!, $name: String!, $layout: ProjectV2ViewLayout!, $filter: String!, $visibleFieldIds: [ID!]) {
      updateProjectV2View(
        input: {
          viewId: $viewId
          name: $name
          layout: $layout
          filter: $filter
          configuration: { visibleFieldIds: $visibleFieldIds }
        }
      ) {
        projectV2View { id name layout filter }
      }
    }
    """

    def upsert_view(name: str, layout: str, filter_str: str, visible_ids: list[str]) -> None:
        view = views_by_name.get(name)
        if not view:
            view = graphql(
                create_view_mut,
                {
                    "projectId": project_id,
                    "name": name,
                    "layout": layout,
                    "visibleFieldIds": visible_ids,
                },
            )["createProjectV2View"]["projectV2View"]
            print(f"  + Created view: {name} ({layout})")
        graphql(
            update_view_mut,
            {
                "viewId": view["id"],
                "name": name,
                "layout": layout,
                "filter": filter_str,
                "visibleFieldIds": visible_ids,
            },
        )
        print(f"  + Configured view: {name} [filter: {filter_str}]")

    upsert_view("Delivery", "BOARD_LAYOUT", 'label:"type:slice"', delivery_fields)
    upsert_view("Epics", "TABLE_LAYOUT", 'label:"type:epic"', epic_fields)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--title", default="Jarvis delivery", help="GitHub Project v2 title")
    args = parser.parse_args()

    try:
        repo_name, repo_id, owner_id, owner_node = get_repo_and_owner()
    except RuntimeError as exc:
        msg = str(exc)
        if "read:project" in msg or "project" in msg.lower():
            print(
                "Error: gh token needs the `project` scope.\n"
                "Run: gh auth refresh -s project",
                file=sys.stderr,
            )
            return 1
        raise

    print(f"Configuring GitHub Project '{args.title}' for {repo_name}...")
    project = ensure_project(owner_id, owner_node, repo_id, args.title)
    details = get_project_details(project["id"])
    add_repo_issues_to_project(project["id"], details)
    configure_views(project["id"], details)
    print(f"\nProject ready: {project['url']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
