// Adaptive git-status poller for the git info label.
//
// Owns the timer that re-runs the label's `git status`, its backoff policy, and
// the tool-call counter that arms one more run once a batch of tools has run.
// A batch, and a finished turn, return the poll to its floor: tool traffic and
// turn boundaries mean work just happened, so the backoff belongs to the quiet
// that follows.
// Free of OpenCode, OpenTUI, and Solid types: the caller injects the tool-call
// and turn-end streams, and the scheduling math stays unit-testable.

// Poll floor: the shortest interval between two background runs.
export const GIT_POLL_MIN_MS = 3000;
// Poll ceiling: the interval once nothing has changed for a while.
export const GIT_POLL_MAX_MS = 180_000;
// Tool calls, since the last status run, that arm one more run.
export const GIT_TOOL_CALLS_PER_STATUS = 10;
// Quiet period after the last tool call before the armed run fires.
export const GIT_TOOL_DEBOUNCE_MS = 500;

// Setup for a watcher: how it asks for a re-run and observes the session's
// traffic.
export type GitWatcherOptions = {
  // Request a re-run of the label's git status.
  readonly onTick: () => void;
  // Reports the interval each schedule arms, so a caller can show how the
  // poller is running.
  readonly onSchedule?: (interval: number) => void;
  // Subscribe to finished tool calls, each reporting its session's directory;
  // returns the unsubscribe.
  readonly subscribeToolCalls: (
    onToolCall: (sessionDirectory: string | undefined) => void,
  ) => () => void;
  // Subscribe to finished turns, each reporting its session's directory;
  // returns the unsubscribe.
  readonly subscribeTurnEnds: (
    onTurnEnd: (sessionDirectory: string | undefined) => void,
  ) => () => void;
};

// The running poller.
export type GitWatcher = {
  // Point the poller at the labelled directory; resets the backoff.
  readonly setDirectory: (directory: string | undefined) => void;
  // Report the signature of the status a re-run for `directory` resolved.
  readonly reportStatus: (directory: string, signature: string) => void;
  readonly dispose: () => void;
};

// Next interval after a re-run: the floor after a change, otherwise double up
// to the ceiling.
export function nextPollInterval(previous: number, changed: boolean): number {
  if (changed) {
    return GIT_POLL_MIN_MS;
  }
  return Math.min(previous * 2, GIT_POLL_MAX_MS);
}

// Build the poller. It re-runs only while a directory is set.
export function createGitWatcher(options: GitWatcherOptions): GitWatcher {
  let directory: string | undefined;
  let interval = GIT_POLL_MIN_MS;
  let lastSignature: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Tool calls counted since the last run, and the debounce armed when they
  // reach the threshold.
  let toolCalls = 0;
  let toolTimer: ReturnType<typeof setTimeout> | undefined;

  function schedule(): void {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    options.onSchedule?.(interval);
    if (directory === undefined) {
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      options.onTick();
      schedule();
    }, interval);
  }

  // Return the poll to its floor after work, since the backoff belongs to the
  // quiet that follows rather than to the traffic that preceded it.
  // A batch armed before the reset is dropped, as the fresh poll replaces it.
  function resetBackoff(): void {
    interval = GIT_POLL_MIN_MS;
    toolCalls = 0;
    if (toolTimer !== undefined) {
      clearTimeout(toolTimer);
      toolTimer = undefined;
    }
    options.onSchedule?.(interval);
    schedule();
  }

  // Re-arm the trailing tool debounce, so a burst of tool calls collapses into
  // one run once the batch goes quiet.
  function armToolRun(): void {
    if (toolTimer !== undefined) {
      clearTimeout(toolTimer);
    }
    toolTimer = setTimeout(() => {
      toolTimer = undefined;
      resetBackoff();
      options.onTick();
    }, GIT_TOOL_DEBOUNCE_MS);
  }

  const stopToolCalls = options.subscribeToolCalls((sessionDirectory) => {
    // A tool in another directory says nothing about this label.
    if (directory === undefined || sessionDirectory !== directory) {
      return;
    }
    toolCalls += 1;
    if (toolCalls >= GIT_TOOL_CALLS_PER_STATUS) {
      armToolRun();
    }
  });

  // A finished turn means the quiet starts now, so the next run comes soon.
  const stopTurnEnds = options.subscribeTurnEnds((sessionDirectory) => {
    // A turn in another directory says nothing about this label.
    if (directory === undefined || sessionDirectory !== directory) {
      return;
    }
    resetBackoff();
  });

  return {
    setDirectory(next) {
      if (next === directory) {
        return;
      }
      directory = next;
      lastSignature = undefined;
      interval = GIT_POLL_MIN_MS;
      toolCalls = 0;
      if (toolTimer !== undefined) {
        clearTimeout(toolTimer);
        toolTimer = undefined;
      }
      schedule();
    },
    reportStatus(reportedDirectory, signature) {
      if (reportedDirectory !== directory) {
        return;
      }
      // A run just resolved, so the tool batch counts from here.
      toolCalls = 0;
      if (toolTimer !== undefined) {
        clearTimeout(toolTimer);
        toolTimer = undefined;
      }
      const changed = signature !== lastSignature;
      lastSignature = signature;
      interval = nextPollInterval(interval, changed);
      schedule();
    },
    dispose() {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (toolTimer !== undefined) {
        clearTimeout(toolTimer);
        toolTimer = undefined;
      }
      stopToolCalls();
      stopTurnEnds();
    },
  };
}
