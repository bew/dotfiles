// Scheduling facts of the git-status poller, as the branch tooltip lists them.
//
// Kept free of OpenCode, OpenTUI, and Solid types, so the formatting stays
// unit-testable alongside the poller's own timing rules.

// How the poller is running: its current interval, whether a run is in flight,
// and how long the last run took.
export type GitSchedule = {
  // Milliseconds between the last run resolving and the next one firing.
  readonly interval: number;
  // Whether a `git status` run is in flight.
  readonly inFlight: boolean;
  // Milliseconds the last run took, absent until one has resolved.
  readonly lastRunMs: number | undefined;
};

// A poll interval, in milliseconds, as the tooltip words it: `45s`, `1m`, or
// `1m30s`.
export function formatInterval(intervalMs: number): string {
  const seconds = Math.round(intervalMs / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m${rest}s`;
}

// How long a run took, as the tooltip words it: `850ms` below a second, one
// decimal of seconds below a minute, and the interval wording above that.
export function formatDuration(durationMs: number): string {
  if (durationMs < 1000) {
    return `${Math.round(durationMs)}ms`;
  }
  if (durationMs < 60_000) {
    return `${(durationMs / 1000).toFixed(1)}s`;
  }
  return formatInterval(durationMs);
}
