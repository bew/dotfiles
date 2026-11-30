// Tests for the git-status helpers.

import { describe, expect, test } from "bun:test";
import {
  branchFacts,
  parseGitStatus,
  showsDivergence,
} from "./git-status";

// A clean, in-sync branch: porcelain v2 lists no path lines for unchanged files.
const CLEAN_IN_SYNC = [
  "# branch.oid 0123456789abcdef",
  "# branch.head main",
  "# branch.upstream origin/main",
  "# branch.ab +0 -0",
].join("\n");

describe("parseGitStatus", () => {
  test("reads a clean, in-sync branch", () => {
    expect(parseGitStatus(CLEAN_IN_SYNC)).toEqual({
      dirty: false,
      ahead: 0,
      behind: 0,
    });
  });

  test("counts ahead and behind commits", () => {
    const output = [
      "# branch.head main",
      "# branch.ab +2 -3",
    ].join("\n");
    expect(parseGitStatus(output)).toEqual({
      dirty: false,
      ahead: 2,
      behind: 3,
    });
  });

  test("marks a changed path dirty", () => {
    const output = ["1 .M N... 100644 100644 100644 0 0 file.txt"].join("\n");
    expect(parseGitStatus(output).dirty).toBe(true);
  });

  test("marks an untracked path dirty", () => {
    const output = ["? new.txt"].join("\n");
    expect(parseGitStatus(output).dirty).toBe(true);
  });

  test("leaves counts at zero without an upstream line", () => {
    // A detached or unborn branch prints no `# branch.ab` line.
    const output = ["# branch.head (detached)"].join("\n");
    expect(parseGitStatus(output)).toEqual({
      dirty: false,
      ahead: 0,
      behind: 0,
    });
  });

  test("returns an all-clean status for empty output", () => {
    expect(parseGitStatus("")).toEqual({ dirty: false, ahead: 0, behind: 0 });
  });
});

describe("branchFacts", () => {
  test("states the branch, tree, ahead, and behind the label shows", () => {
    expect(branchFacts("main", { dirty: true, ahead: 2, behind: 0 })).toEqual({
      branch: { text: "main" },
      tree: { text: "modified" },
      ahead: { text: "\u{2191}2", count: 2 },
      behind: { text: "\u{2193}0", count: 0 },
    });
  });

  test("words a clean tree as clean", () => {
    const facts = branchFacts("main", { dirty: false, ahead: 0, behind: 3 });
    expect(facts.tree.text).toBe("clean");
  });

  test("reports the unresolved facts as unknown", () => {
    // A failed or timed-out `git status` leaves no status behind.
    expect(branchFacts("main", undefined)).toEqual({
      branch: { text: "main" },
      tree: { text: "unknown" },
      ahead: { text: "unknown", count: undefined },
      behind: { text: "unknown", count: undefined },
    });
  });
});

describe("showsDivergence", () => {
  test("shows a divergence with commits", () => {
    const facts = branchFacts("main", { dirty: true, ahead: 2, behind: 0 });
    expect(showsDivergence(facts.ahead)).toBe(true);
  });

  test("hides a divergence with no commits", () => {
    const facts = branchFacts("main", { dirty: false, ahead: 0, behind: 0 });
    expect(showsDivergence(facts.ahead)).toBe(false);
  });

  test("hides a divergence with no status", () => {
    const facts = branchFacts("main", undefined);
    expect(showsDivergence(facts.behind)).toBe(false);
  });
});
