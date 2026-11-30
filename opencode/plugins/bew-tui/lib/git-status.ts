// Git-status parsing and branch facts for the git info label.
//
// Turns the porcelain v2 output of `git status --branch` into the status the
// footer reflects, and states that status as the facts the footer draws and its
// hover tooltip lists.
// Kept free of OpenCode and OpenTUI types, so it stays unit-testable.

// Git-branch glyph; Nerd Font `nf-oct-git_branch`.
export const BRANCH_GLYPH = "\u{f418}";
// Commit-ahead marker, prefixed to the ahead count.
const AHEAD_GLYPH = "\u{2191}";
// Commit-behind marker, prefixed to the behind count.
const BEHIND_GLYPH = "\u{2193}";

// Porcelain v2 header line carrying the ahead/behind counts, e.g. `# branch.ab +1 -2`.
const BRANCH_AB_PREFIX = "# branch.ab ";
// Prefix of every porcelain v2 header line; any other non-empty line is a
// changed path.
const HEADER_PREFIX = "#";

// Value the branch tooltip prints for a fact it could not resolve.
const UNKNOWN_FACT = "unknown";

// Git status of the labelled repository, as the footer reflects it.
export type GitStatus = {
  // Whether the index or working tree has changes, including untracked files.
  readonly dirty: boolean;
  // Commits the branch is ahead of its upstream.
  readonly ahead: number;
  // Commits the branch is behind its upstream.
  readonly behind: number;
};

// Kind of fact the branch label shows; also the field its facts are keyed by.
export type BranchFactKind = "branch" | "tree" | "ahead" | "behind";

// One fact about the labelled branch: what it reads, and the commits it counts.
export type BranchFact = {
  // What the fact reads; the footer shows it label-less.
  readonly text: string;
  // Commits the fact counts, for the divergence the footer hides at zero.
  // Absent on the facts that count nothing.
  readonly count?: number;
};

// Parse the porcelain v2 output of `git status --branch` into a status.
// A missing upstream leaves both counts at zero; a detached or unborn branch
// still reports working-tree dirtiness.
export function parseGitStatus(output: string): GitStatus {
  let dirty = false;
  let ahead = 0;
  let behind = 0;

  for (const line of output.split("\n")) {
    if (line.startsWith(BRANCH_AB_PREFIX)) {
      // `+<ahead> -<behind>`, each count carrying a leading sign.
      const [aheadToken, behindToken] = line
        .slice(BRANCH_AB_PREFIX.length)
        .split(" ");
      if (aheadToken !== undefined && behindToken !== undefined) {
        ahead = Number(aheadToken.slice(1));
        behind = Number(behindToken.slice(1));
      }
      continue;
    }
    if (line !== "" && !line.startsWith(HEADER_PREFIX)) {
      dirty = true;
    }
  }

  return { dirty, ahead, behind };
}

// The facts the branch label reflects, in the order every view draws them.
export const BRANCH_FACT_ORDER = [
  "branch",
  "tree",
  "ahead",
  "behind",
] as const satisfies readonly BranchFactKind[];

// The facts a branch states, one field per fact.
export type BranchFacts = Readonly<Record<BranchFactKind, BranchFact>>;

// The facts the branch label reflects: the branch, its working-tree state, and
// its divergence.
// Everything the footer draws and everything its tooltip lists comes from this
// one object, so the two never word a fact differently.
// An unresolved status reads `unknown`, so a failed `git status` stays visible.
export function branchFacts(
  name: string,
  status: GitStatus | undefined,
): BranchFacts {
  return {
    branch: { text: name },
    tree: { text: treeText(status) },
    ahead: {
      text: divergenceText(AHEAD_GLYPH, status?.ahead),
      count: status?.ahead,
    },
    behind: {
      text: divergenceText(BEHIND_GLYPH, status?.behind),
      count: status?.behind,
    },
  };
}

// Whether a divergence fact has commits to report.
// The footer hides a divergence at zero, whereas the tooltip lists it with its
// count so the pair always reads the same way.
export function showsDivergence(fact: BranchFact): boolean {
  return fact.count !== undefined && fact.count > 0;
}

// Working-tree state as the label words it.
function treeText(status: GitStatus | undefined): string {
  if (status === undefined) {
    return UNKNOWN_FACT;
  }
  return status.dirty ? "modified" : "clean";
}

// Divergence fact text: its marker and count, or `unknown` while no status
// resolved.
function divergenceText(glyph: string, count: number | undefined): string {
  return count === undefined ? UNKNOWN_FACT : `${glyph}${count}`;
}
