// Core git-tracking logic for the `git-track-new-file` plugin.
// Kept separate from `index.ts` (plugin registration) so it is unit-testable.

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execFileAsync = promisify(execFile);

// Hard-coded secret patterns — safety net regardless of .gitignore.
const SECRET_PATTERNS: Array<(p: string) => boolean> = [
  (p) => p.startsWith("/tmp/"),
  (p) => /\.(secret|key|pem|p12|pfx)$/.test(p),
  (p) => /\/(\.env(\.[^/]+)?)$/.test(p),
];

// Outcome of an `intentAdd` attempt.
// `aborted` is the cooperative stop: the call's signal aborted the in-flight git process.
export type AddResult =
  | { readonly status: "tracked" }
  | { readonly status: "skipped"; readonly reason: "gitignored" | "aborted" }
  | { readonly status: "failed"; readonly detail: string };

// Outcome of a `trackNewPath` attempt: `AddResult` plus the pre-git guards.
export type TrackResult =
  | AddResult
  | { readonly status: "skipped"; readonly reason: "secret" | "not-a-git-repo" };

// Returns true when `filePath` matches a hard-coded secret pattern.
export function isSecret(filePath: string): boolean {
  return SECRET_PATTERNS.some((fn) => fn(filePath));
}

// Returns true when `dir` sits inside a git work tree.
// Anchored with `git -C <dir>` so repo discovery does not depend on the process cwd.
export async function isGitRepo(dir: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"]);
    return stdout.trim() === "true";
  } catch {
    return false; // not a repository, or git unavailable
  }
}

// Returns true when git would ignore `filePath` per .gitignore rules.
// Anchored with `git -C <dir>` so repo discovery does not depend on the process cwd.
export async function isGitIgnored(filePath: string, signal?: AbortSignal): Promise<boolean> {
  try {
    await execFileAsync("git", ["-C", path.dirname(filePath), "check-ignore", "-q", filePath], { signal });
    return true; // exit 0 → path is ignored
  } catch {
    return false; // non-zero (typically exit 1 → not ignored), git error, or abort
  }
}

// Intents-to-add `filePath` with `git add -N`, anchored at the file's own
// directory so repo discovery does not depend on the process cwd (V2 runs
// plugins in a shared process whose cwd is not the session project).
// `signal` aborts the git process on a cooperative stop.
// Returns the outcome; failures carry the git stderr detail.
export async function intentAdd(filePath: string, signal?: AbortSignal): Promise<AddResult> {
  if (await isGitIgnored(filePath, signal)) return { status: "skipped", reason: "gitignored" };

  try {
    await execFileAsync("git", ["-C", path.dirname(filePath), "add", "-N", filePath], { signal });
    return { status: "tracked" };
  } catch (error) {
    // A stop aborts the in-flight git process; report it as a cooperative skip.
    if (signal?.aborted) return { status: "skipped", reason: "aborted" };
    const stderr = (error as { stderr?: string | Buffer }).stderr?.toString() ?? "";
    return { status: "failed", detail: stderr.trim().split("\n")[0] || "git add -N failed" };
  }
}

// Applies the pre-git guards, then intents-to-add `filePath` with git.
// A path outside a git repository is skipped rather than failed, so the agent
// can call this without first probing the repo state.
export async function trackNewPath(filePath: string, signal?: AbortSignal): Promise<TrackResult> {
  if (isSecret(filePath)) return { status: "skipped", reason: "secret" };
  if (!(await isGitRepo(path.dirname(filePath)))) {
    return { status: "skipped", reason: "not-a-git-repo" };
  }
  return intentAdd(filePath, signal);
}

// Renders `filePath` as `<repo>/<path-relative-to-repo-root>`, with the literal
// `<repo>` token keeping output independent of the repo location.
// `--show-prefix` (from the file's directory) reports the repo-relative
// location even through symlinked paths. Falls back to the input path when
// `filePath` is not inside a git repository.
export async function formatRepoPath(filePath: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", path.dirname(filePath), "rev-parse", "--show-prefix"]);
    return path.posix.join("<repo>", stdout.trim(), path.basename(filePath));
  } catch {
    return filePath;
  }
}

// Short one-line outcome for the tool result.
export function formatTrackResult(displayPath: string, result: TrackResult): string {
  switch (result.status) {
    case "tracked":
      return `tracked: ${displayPath}`;
    case "skipped":
      return `skipped: ${displayPath} (${result.reason})`;
    case "failed":
      return `failed: ${displayPath} (${result.detail})`;
  }
}
