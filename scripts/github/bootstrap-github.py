#!/usr/bin/env python3
"""Idempotently bootstrap GitHub labels, wave milestones, epics, vertical slices, and sub-issue links."""

import json
import subprocess
import sys
from pathlib import Path

LABELS = {
    "type:epic": "6f42c1",
    "type:slice": "0e8a16",
    "type:bug": "d73a4a",
    "wave:0": "1d76db",
    "wave:1": "0075ca",
    "wave:2": "5319e7",
    "wave:3": "006b75",
    "wave:4": "d93f0b",
    "wave:5": "b60205",
    "wave:6": "0e8a16",
    "wave:7": "1d76db",
    "wave:8": "5319e7",
    "epic:E1": "bfdadc",
    "epic:E2": "bfdadc",
    "epic:E3": "c2e0c6",
    "epic:E4": "c2e0c6",
    "epic:E5": "fef2c0",
    "epic:E6": "fef2c0",
    "epic:E7": "d4c5f9",
    "epic:E8": "d4c5f9",
    "epic:E9": "f9d0c4",
    "epic:E10": "f9d0c4",
    "epic:E11": "f9d0c4",
    "epic:E12": "c5def5",
    "epic:E13": "bfd4f2",
    "epic:E14": "d4c5f9",
    "epic:E15": "c2e0c6",
    "size:S": "ededed",
    "size:M": "fbca04",
    "size:L": "e99695",
    "priority:p0": "b60205",
    "priority:p1": "d93f0b",
    "priority:p2": "fbca04",
    "priority:p3": "0e8a16",
}


def run_gh(args: list[str]) -> str:
    result = subprocess.run(
        ["gh", *args],
        check=True,
        text=True,
        encoding="utf-8",
        capture_output=True,
    )
    return result.stdout.strip()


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


def ensure_labels() -> None:
    print("Creating labels...")
    for name, color in LABELS.items():
        run_gh(["label", "create", name, "--color", color, "--force"])


def ensure_milestones(repo: str, milestones: list[dict]) -> None:
    print("Creating wave milestones...")
    existing = json.loads(run_gh(["api", f"repos/{repo}/milestones?state=all"]))
    existing_titles = {m["title"] for m in existing}
    for ms in milestones:
        if ms["title"] in existing_titles:
            print(f"  = Skipping existing milestone: {ms['title']}")
            continue
        run_gh([
            "api",
            f"repos/{repo}/milestones",
            "-f",
            f"title={ms['title']}",
            "-f",
            f"description={ms['description']}",
        ])
        print(f"  + Milestone: {ms['title']}")


def list_issues_by_title() -> dict[str, dict]:
    issues = json.loads(
        run_gh([
            "issue",
            "list",
            "--state",
            "all",
            "--limit",
            "500",
            "--json",
            "number,title,id,body",
        ])
    )
    return {issue["title"]: issue for issue in issues}


def ensure_epics(epics: list[dict], existing: dict[str, dict]) -> dict[str, dict]:
    print("Creating Epic issues...")
    epic_by_id: dict[str, dict] = {}
    for epic in epics:
        if epic["title"] in existing:
            print(f"  = Skipping existing: {epic['title']}")
            epic_by_id[epic["id"]] = existing[epic["title"]]
            continue
        slices_md = "\n".join(f"- [ ] {s}" for s in epic["slices"])
        body = (
            f"## Epic Goal\n{epic['goal']}\n\n"
            f"## Child Slices\n{slices_md}\n\n"
            "See `docs/PRODUCT_ROADMAP.md` for full specifications."
        )
        run_gh([
            "issue",
            "create",
            "--title",
            epic["title"],
            "--body",
            body,
            "--label",
            "type:epic",
            "--label",
            epic["wave_label"],
            "--label",
            f"epic:{epic['id']}",
            "--milestone",
            epic["wave"],
        ])
        print(f"  + Epic: {epic['title']}")

    refreshed = list_issues_by_title()
    for epic in epics:
        epic_by_id[epic["id"]] = refreshed[epic["title"]]
    return epic_by_id


def ensure_slices(slices: list[dict], existing: dict[str, dict]) -> dict[str, dict]:
    print("Creating Vertical Slice issues...")
    slice_by_id: dict[str, dict] = {}
    for sl in slices:
        if sl["title"] in existing:
            print(f"  = Skipping existing: {sl['title']}")
            slice_by_id[sl["id"]] = existing[sl["title"]]
            continue
        ac_md = "\n".join(f"- [ ] {c}" for c in sl["acceptance_criteria"])
        body = (
            f"**Slice ID:** `{sl['id']}` | **Epic:** `{sl['epic']}` | **Wave:** {sl['milestone']}\n\n"
            f"## User Story\n{sl['user_story']}\n\n"
            f"## Acceptance Criteria\n{ac_md}\n\n"
            "## Vertical Slice Checklist (DoD)\n"
            + (
                "\n".join(f"- [ ] {c}" for c in sl["dod"])
                if sl.get("dod")
                else "- [ ] Drizzle schema & D1 migration updated (if needed)\n"
                "- [ ] Shared Zod validator & Hono RPC route implemented\n"
                "- [ ] React UI + TanStack Query hook wired\n"
                "- [ ] Unit / API tests passing (`pnpm test` & `pnpm typecheck`)\n"
                "- [ ] `docs/DEVLOG.md` updated (if architectural decision made)"
            )
        )
        labels = [
            "type:slice",
            sl["wave_label"],
            f"epic:{sl['epic']}",
            sl["size_label"],
        ]
        if sl.get("priority_label"):
            labels.append(sl["priority_label"])

        args = [
            "issue",
            "create",
            "--title",
            sl["title"],
            "--body",
            body,
            "--milestone",
            sl["milestone"],
        ]
        for label in labels:
            args.extend(["--label", label])
        run_gh(args)
        print(f"  + Slice: {sl['title']}")

    refreshed = list_issues_by_title()
    for sl in slices:
        slice_by_id[sl["id"]] = refreshed[sl["title"]]
    return slice_by_id


def link_sub_issues(
    epics: list[dict],
    epic_by_id: dict[str, dict],
    slice_by_id: dict[str, dict],
) -> None:
    print("Linking Slices as native GitHub Sub-issues under Epics...")
    add_mutation = """
    mutation($issueId: ID!, $subIssueId: ID!) {
      addSubIssue(input: { issueId: $issueId, subIssueId: $subIssueId }) {
        issue { number }
        subIssue { number }
      }
    }
    """
    for epic in epics:
        epic_issue = epic_by_id[epic["id"]]
        checklist_lines: list[str] = []
        for slice_id in epic["slices"]:
            sl_issue = slice_by_id[slice_id]
            checklist_lines.append(f"- [ ] #{sl_issue['number']} {sl_issue['title']}")
            try:
                graphql(
                    add_mutation,
                    {"issueId": epic_issue["id"], "subIssueId": sl_issue["id"]},
                )
                print(f"  + Linked #{sl_issue['number']} ({slice_id}) -> #{epic_issue['number']} ({epic['id']})")
            except RuntimeError as exc:
                msg = str(exc).lower()
                if "already" in msg or "duplicate" in msg or "parent" in msg:
                    print(f"  = Already linked #{sl_issue['number']} -> #{epic_issue['number']}")
                else:
                    raise

        updated_body = (
            f"## Epic Goal\n{epic['goal']}\n\n"
            f"## Child Slices\n" + "\n".join(checklist_lines) + "\n\n"
            "See `docs/PRODUCT_ROADMAP.md` for full specifications."
        )
        if epic_issue.get("body", "").strip() != updated_body.strip():
            run_gh(["issue", "edit", str(epic_issue["number"]), "--body", updated_body])


def main() -> int:
    slices_path = Path(__file__).with_name("slices.json")
    data = json.loads(slices_path.read_text(encoding="utf-8"))
    repo = run_gh(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"])
    print(f"Bootstrapping GitHub repo: {repo}")

    ensure_labels()
    ensure_milestones(repo, data["milestones"])
    existing = list_issues_by_title()
    epic_by_id = ensure_epics(data["epics"], existing)
    slice_by_id = ensure_slices(data["slices"], existing)
    link_sub_issues(data["epics"], epic_by_id, slice_by_id)

    print("\nDone! Labels, milestones, epics, slices, and sub-issue links are ready.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
