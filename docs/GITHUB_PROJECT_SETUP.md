# GitHub Issues & Projects v2 Setup Guide

This project uses **GitHub Issues** as the ticket store (11 **Epic** issues + 29 **Vertical Slice** sub-issues) and **GitHub Projects v2** (`Jarvis delivery`) as the delivery board. All commands run from PowerShell with the owner's authenticated `gh`.

## Step 1: Bootstrap labels, milestones, issues and sub-issues

```powershell
gh auth status                       # needs repo + project scopes (gh auth refresh -s project)
python scripts/github/roadmap_data.py   # regenerate slices.json and the roadmap catalogue (only after editing the plan)
python scripts/github/bootstrap-github.py
```

Idempotently creates:
- **Labels:** `wave:0`–`wave:5`, `epic:E1`–`epic:E11`, `type:epic`, `type:slice`, `type:bug`, `priority:p0`–`p3`, `size:S/M/L`
- **Milestones:** `Wave 0 — Foundation`, `Wave 1 — The Brain`, `Wave 2 — Voice I/O`, `Wave 3 — Hands-Free Assistant`, `Wave 4 — Skills & Memory`, `Wave 5 — Hardening & Release`
- **Issues:** 11 epics and 29 slices with user stories, acceptance criteria and the DoD checklist
- **Native sub-issue links:** every slice is linked under its epic, so epics show progress automatically

## Step 2: Create and configure the project board

```powershell
python scripts/github/setup-project.py --title "Jarvis delivery"
```

Creates/links the project, adds every epic and slice with Status `Todo` (or `Done` if closed) and configures:
- **Status:** `Todo`, `In Progress`, `Done`
- **View `Delivery`** (board): column = Status, filter `label:"type:slice"`, WIP ≤ 2 in `In Progress`
- **View `Epics`** (table): filter `label:"type:epic"`, columns Title, Status, Labels, Milestone, Sub-issues progress

## Step 3: Daily ticket flow

```powershell
python scripts/github/ticket.py status        # slice counts by status
python scripts/github/ticket.py start 14      # assign + In Progress (parent epic too)
python scripts/github/ticket.py done 14       # tick boxes, close, Done; closes the epic when all its slices are done
```

See `docs/METHODOLOGY.md` for the full slice loop.

## Repository settings

- **Visibility:** public (so GitHub Actions and branch protection are available on the free plan).
- **Merges:** squash only; head branches are deleted automatically after merge.
- **`main` protection:** pull request required (0 approvals, solo project), linear history, conversation resolution required, no force pushes, no deletion. Admins are not enforced, so the owner can recover in an emergency, but the loop always goes through a PR.
- **Required status check:** added in S02 once the CI workflow exists:

```powershell
gh api -X PATCH repos/decagondev/jarvis-app/branches/main/protection/required_status_checks -f strict=true -f "contexts[]=eval-gate"
```

## Built-in project workflows
Keep the defaults (`Item closed`, `Pull request merged`, `Auto-add sub-issues to project`, …). Optionally enable **Auto-add to project** for `is:issue` so new bug tickets land on the board.
