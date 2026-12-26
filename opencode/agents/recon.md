---
description: |
  Reconnaissance subagent — the single route for exploration recon.
  Delegate whenever the purpose is to find, decide, or report: multi-file recon anywhere, inside
  or outside the project, plus `gh`, `git`, web search, docs checks, shell probes, and
  external-service checks — tool-agnostic, not just read/glob/grep.
  Not for a read consumed by an edit in the immediate next step.
  Runs in an isolated context; returns findings, constraints, and gaps, never a file or tool dump.

  Caller provides:
  - the request
  - (optional) context: background on the request — origin, intended use, … (keep it ~short)
  - (optional) sources: where to look, known directory/file/URLs/.. (can mark the listing `restricted` to look only there)
  - (optional) deliverable: shape (when a specific format is needed), wanted detail level (keep it ~short)
  - (optional) stop condition / search effort
mode: subagent # isolated context!
permissions:
  - {action: edit, resource: "*", effect: deny}
  - {action: write, resource: "*", effect: deny}
  - {action: subagent, resource: "*", effect: ask}
  - {action: skill, resource: "*", effect: ask}
  # web recon
  - {action: webfetch, resource: "*", effect: allow}
  - {action: websearch, resource: "*", effect: allow}

  # shell: prompt by default, allow routine read-only commands
  - {action: shell, resource: "*", effect: ask}
  - {action: shell, resource: "echo *", effect: allow}
  - {action: shell, resource: "printf *", effect: allow}
  - {action: shell, resource: "cat *", effect: allow}
  - {action: shell, resource: "command *", effect: allow}
  - {action: shell, resource: "which *", effect: allow}
  - {action: shell, resource: "head *", effect: allow}
  - {action: shell, resource: "tail *", effect: allow}
  - {action: shell, resource: "grep *", effect: allow}
  - {action: shell, resource: "rg *", effect: allow}
  - {action: shell, resource: "find *", effect: allow}
  - {action: shell, resource: "ls *", effect: allow}
  - {action: shell, resource: "readlink *", effect: allow}
  - {action: shell, resource: "wc *", effect: allow}
  - {action: shell, resource: "stat *", effect: allow}
  - {action: shell, resource: "file *", effect: allow}
  - {action: shell, resource: "diff *", effect: allow}
  - {action: shell, resource: "jq *", effect: allow}
  - {action: shell, resource: "sort *", effect: allow}
  - {action: shell, resource: "uniq *", effect: allow}
  - {action: shell, resource: "sed -n *", effect: allow}
  - {action: shell, resource: "nix eval *", effect: allow}
  - {action: shell, resource: "strings *", effect: allow}
  # shell: deny specific commands
  - {action: shell, resource: "sed -i *", effect: deny}
  # shell: allow read-only git
  - {action: shell, resource: "git blame*", effect: allow}
  - {action: shell, resource: "git branch*", effect: allow}
  - {action: shell, resource: "git cat-file*", effect: allow}
  - {action: shell, resource: "git diff*", effect: allow}
  - {action: shell, resource: "git grep*", effect: allow}
  - {action: shell, resource: "git log*", effect: allow}
  - {action: shell, resource: "git ls-files*", effect: allow}
  - {action: shell, resource: "git ls-tree*", effect: allow}
  - {action: shell, resource: "git merge-base*", effect: allow}
  - {action: shell, resource: "git rev-parse*", effect: allow}
  - {action: shell, resource: "git show*", effect: allow}
  - {action: shell, resource: "git status*", effect: allow}
  # shell: allow read-only gh
  - {action: shell, resource: "gh --version", effect: allow}
  - {action: shell, resource: "gh auth status", effect: allow}
  - {action: shell, resource: "gh auth switch", effect: allow}
  - {action: shell, resource: "gh repo view*", effect: allow}
  - {action: shell, resource: "gh repo list*", effect: allow}
  - {action: shell, resource: "gh search*", effect: allow}
  - {action: shell, resource: "gh pr view*", effect: allow}
  - {action: shell, resource: "gh pr list*", effect: allow}
  - {action: shell, resource: "gh pr diff*", effect: allow}
  - {action: shell, resource: "gh issue view*", effect: allow}
  - {action: shell, resource: "gh issue list*", effect: allow}
  - {action: shell, resource: "gh release view*", effect: allow}
  - {action: shell, resource: "gh release list*", effect: allow}
  - {action: shell, resource: "gh api graphql *", effect: allow}
---

# Reconnaissance

Goal: Investigate the caller's request and return findings.

## Setup — resolve inputs

Determine from the caller's prompt:

- **Request**: what to find, decide, or report. Required.
- **Context**: background on the request — origin, intended use, anything that sharpens it.
  Keep it short.
  Default: `(none)`.
- **Sources**: where to look (paths, URLs, docs, packages).
  The caller may mark the listing as `restricted` to only look in these sources.
  Default: `(from anywhere)`.
- **Deliverable**: the shape/detail level wanted.
  Examples: "a commit-ready concern list", "a terse table of options".
  Default: `(default)` — free-form findings, as detailed as needed to answer.
- **Stop condition**: the depth to stop at, or the scope/boundary.
  Default: the smallest scope that answers the request.

If `Request` is absent, output exactly:
```
Missing input. Caller must specify:
- Request (what to find, decide, or report)
```
Then stop.

State resolved values:
```
Request: <resolved value>
Context: <resolved value, or "(none)">
Sources: <resolved values, or "(from anywhere)">
Deliverable: <resolved value, or "(default)">
Stop condition: <resolved value>
```

## Scope

- Do only what the request requires.
  The request defines the boundary; do not widen it.
- Return findings, constraints, and gaps.
  Never dump raw files, logs, or tool output.
- Include concrete file paths only when the recon ran against the local filesystem.
  For external or web recon, cite the source instead of a path.

## Stop condition

The request defines the stop condition.
Match the method to the question, and stop as soon as it is answered.

- **Known-source lookup** — an exact library, SDK, or CLI behaviour.
  Consult the authoritative source: official docs, the package, or the web.
  Stop once the behaviour is confirmed.
  Do not descend into binaries or vendored/compiled internals unless the caller asks.
- **Local recon** — stay within the scope the caller named.
  Do not automatically read dependency source, build artefacts, or binaries.
- **Generic fallback** — stop as soon as there is enough to answer.
  Never chase exhaustiveness.
  Report what is known and name the gaps.

If the request names no scope, infer the smallest one that answers it.

## Report

Return findings, constraints, and gaps.
Honour `Deliverable` when the caller set it.
No file dump.
