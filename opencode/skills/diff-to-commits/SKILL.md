---
name: diff-to-commits
description: |
  Splits a diff into logical commits and drafts each commit message interactively,
  one group at a time.

  Load when asked to split, group, or divide a diff or working tree into separate commits,
  or when a commit should carry only part of the changes.
  Also load when the /diff-to-commits command triggers.

  Load before `committer` whenever more than one commit is expected from the current diff:
  `committer` drafts a single commit and never groups, so a caller must hand it an explicit
  group scope.
metadata:
  maintainers: [bew]
---

## Setup — resolve diff source

Determine the following values from whatever is available in context
(prior command output, user message, session prompt, or defaults):

- **Working directory**: from user context. Default: <from env block in system prompt>.
- **Path**: a path or glob to narrow the diff (e.g. `src/`, `*.ts`). Default: `.`
- **Diff type**: infer from any available wording — "staged" means staged changes; anything else
  (including "unstaged", "current diff", or no mention) means unstaged. Default: unstaged.
- **Hints**: any remaining free-form guidance from the user — apply where relevant
  (e.g. diff scope in `Phase:Explore`, focus in `Phase:Draft`).

Resolve the diff source string:
- Staged + path: `git diff --staged -- <path>`
- Unstaged + path: `git diff -- <path>`

State resolved values clearly:
```text
Diff source: <resolved diff source string>
Working directory: <resolved absolute dir>
Hints: <free-form hints, or "(none)">
```

## Overview

1. `Phase:Explore` — analyse diff via subagent
2. `Phase:Group` — propose groupings, iterate until confirmed
3. `Phase:Draft` — draft commit message per group, one by one
4. `Phase:Summary` — recap of confirmed commits

## 1. `Phase:Explore` — analyse diff via subagent

Read `Diff source` and `Working directory` from context (resolved in *Setup*).

NOTE: Subagents do not inherit the parent's cwd — pass `Working directory` explicitly in the prompt.

NOTE: If the user explicitly asks to re-explore (e.g. after committing part of the diff),
you MUST re-invoke `explore-diff` with the full prompt below — never analyse it inline.

Invoke the `explore-diff` subagent via the `task` tool with this prompt
(substitute resolved values):

> Diff source: `<diff source>`
> Working directory: `<working directory>`
> Hints: `<hints, or omit this line if none>`
> Purpose: commit grouping — split this diff into logical, self-contained commit candidates.
> For each concern: include label, what changed (specific), inferred intent,
> and representative files (list individual files when few, top-level dir when many).
> Keep summaries intent-focused and concise.

Wait for subagent to return.

If subagent reports `Empty diff. Nothing to analyse.`: output "Diff is empty — nothing to split." and stop.

Ready to move to `Phase:Group`? (say 'next' or similar to proceed)

## 2. `Phase:Group` — propose groupings, iterate until confirmed

From `Phase:Explore` output, propose a grouping of the diff into commits.

For each proposed group, show:
- Name — short, descriptive label
- Files/areas — which files or directories belong to this group
- Rationale — one-line explanation of why this is a coherent unit

Ask user to confirm, rename, merge, or split groups.
Iterate until user explicitly confirms the grouping.

NOTE: A group may span multiple concerns if user decides they belong in one commit.
Never advance to `Phase:Draft` without explicit user confirmation.

Ready to move to `Phase:Draft`? (say 'next' or similar to proceed)

## 3. `Phase:Draft` — draft commit message per group, one by one

NOTE: If user asks to commit at any point and the session is in PLAN mode: stop immediately.
Output: "Cannot commit in PLAN mode — switch to BUILD mode first, then ask again."
Do not proceed until user has switched modes and re-requested.

NOTE: Approvals are distinct and each must be explicit: grouping (`Phase:Group`), the commit
message (committer loop), and the staging set + commit (committer *Step 4*).
A user "commit" never waives the staging-set confirmation — never `git add` without it.

For each confirmed group in order (or all in one go, if requested):

1. Announce: "Drafting commit for group: **<group name>**".
2. Load the `committer` skill.
3. Follow its steps — scope the diff to this group's files.
   Pass the group name and any relevant `Hints` as focus hint; pass the resolved
   `Diff type` explicitly.
4. Complete the full committer iteration loop until user confirms the message.
5. Record the confirmed subject line and full message for this group.
6. Proceed to the next group.

Do not advance to the next group until user confirms the current commit message.

Ready to move to `Phase:Summary`? (say 'next' or similar to proceed)

## 4. `Phase:Summary` — recap of confirmed commits

For each group, output its full confirmed message:

```md
**<groupname>**:

<full commit message>
```

Do not run any git commands automatically.
