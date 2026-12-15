/** @jsxImportSource @opentui/solid */
// Git-branch footer component: the branch label beside the directory path.
//
// Draws the branch glyph in the repository orange and the branch name in the
// default foreground, turning warning-coloured when the tree is dirty; the
// ahead count shows in a dark orange and the behind count in error, with a
// small braille loader while a slow `git status` runs and a brief green dot
// after each update.
// Hovering the label opens a panel above the footer row listing the same facts,
// one per row, with the working-tree state taking the only colour there and the
// branch name left plain; below a separator it shows how the poller is running:
// its idle/running state, the interval it armed, and how long the last run took.
// The panel is transient while the pointer rests on the label; a click pins it
// open for the session the label belongs to, and a second click or the panel's
// close control clears that pin.
// The status comes from `git status --porcelain=v2 --branch`, re-run whenever
// the directory or branch changes, after a batch of tool calls, and on the
// adaptive poll in `lib/git-watcher`.

import { usePlugin } from "@opencode/plugin/tui";
import type { Context as TuiContext } from "@opencode/plugin/tui/context";
import type { BoxRenderable, ColorInput } from "@opentui/core";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
} from "solid-js";
import type { Accessor, JSX } from "solid-js";
import { GIT_POLL_MIN_MS, createGitWatcher } from "../lib/git-watcher";
import { formatDuration, formatInterval } from "../lib/git-schedule";
import type { GitSchedule } from "../lib/git-schedule";
import {
  BRANCH_FACT_ORDER,
  BRANCH_GLYPH,
  branchFacts,
  parseGitStatus,
  showsDivergence,
} from "../lib/git-status";
import type { BranchFactKind, BranchFacts, GitStatus } from "../lib/git-status";
import { BrailleSpinner } from "../tui-toolkit/spinners/components";
import type { AnchorRef } from "../tui-toolkit/overlay/anchor";
import { Popup } from "../tui-toolkit/popup/component";
import type { PopupBody } from "../tui-toolkit/popup/component";
import { createTooltipState, pinPerSession } from "../tui-toolkit/overlay/state";
import type { AnchorHandlers } from "../tui-toolkit/overlay/state";

// `execFile` bound to a promise for the one-off `git status` calls.
const execFileAsync = promisify(execFile);

// Milliseconds before a `git status` call is abandoned; a hung git must never
// stall the footer.
const GIT_TIMEOUT_MS = 2000;

// Milliseconds a `git status` run may take before the loader appears.
const SLOW_STATUS_MS = 1000;

// Milliseconds the update marker stays visible after a finished `git status`.
const UPDATE_MARK_MS = 600;

// Marker blinked after each finished `git status`, so the poll is visible.
const UPDATE_MARK_GLYPH = "\u{2022}";

// The ahead count's colour: a dark orange, a shade below the branch glyph
// orange. No theme token carries this shade, so it stays fixed.
const AHEAD_COLOR = "#cf6a1e";

// Widest body the hover tooltip asks for, in cells, its padding excluded.
const TOOLTIP_MAX_WIDTH = 40;

// Cells between the tooltip's label column and its value column.
const TOOLTIP_COLUMN_GAP = 2;

// The facts a label publishes for the hover tooltip, which is drawn from the
// widget's own slot rather than from inside the footer row.
type GitInfoSource = {
  // Branch the footer shows.
  readonly name: string;
  // Working-tree status behind the footer's markers.
  readonly status: GitStatus | undefined;
  // How the poller behind those markers is running.
  readonly schedule: GitSchedule;
};

// The branch label, ready to plug into the footer row.
export type GitInfo = {
  // Render the label; `sessionID` is absent on the home composer, whose own
  // slot carries no session.
  readonly render: (sessionID: string | undefined) => JSX.Element;
  // Stop the status poller and its activity subscription.
  readonly dispose: () => void;
};

// Build the branch label and start the adaptive status poller.
//
// The poller is owned by the plugin rather than the rendered component, so it
// starts once and survives any re-render of the slot.
// The hover tooltip is claimed from here too, since it is painted in the app
// slot while the label lives in the footer slot.
export function createGitInfo(tuiCtx: TuiContext): GitInfo {
  // Bumped on every poll, so the label re-runs git status.
  const [tick, setTick] = createSignal(0);

  // Facts the tooltip lists: the branch and status the mounted label reported.
  // Pushed here rather than pulled from the label when the panel opens, so the
  // panel draws them on the frame the pointer arrives.
  const [source, setSource] = createSignal<GitInfoSource | undefined>(undefined);

  // Last status each directory resolved, so a label showing a directory it
  // already described draws its markers before its own first run lands.
  const statuses = new Map<string, GitStatus>();

  // Interval the poller currently has armed, reported by the watcher, so the
  // tooltip can show how it is running.
  const [pollInterval, setPollInterval] = createSignal(GIT_POLL_MIN_MS);

  // Renderable the tooltip points at, recorded from the footer row's ref.
  let anchorElement: BoxRenderable | undefined;

  // Live box of the label, or nothing while it is unmounted or destroyed.
  const anchorRef: AnchorRef = () =>
    anchorElement === undefined || anchorElement.isDestroyed
      ? undefined
      : anchorElement;

  // Hover and click state of the panel: hover opens it transiently, a click pins
  // it open for the session on screen.
  const tooltipState = createTooltipState({
    tuiCtx,
    anchor: anchorRef,
    pins: [pinPerSession],
  });

  const watcher = createGitWatcher({
    onTick: () => setTick((value) => value + 1),
    onSchedule: setPollInterval,
    // A batch of finished tools arms one status run; the session's directory
    // lets the watcher ignore tools run against another tree.
    subscribeToolCalls: (onToolCall) => {
      const report = (event: { readonly data: { readonly sessionID: string } }) =>
        onToolCall(
          tuiCtx.data.session.get(event.data.sessionID)?.location?.directory,
        );
      const stopSuccess = tuiCtx.data.on("session.tool.success", report);
      const stopFailure = tuiCtx.data.on("session.tool.failed", report);
      return () => {
        stopSuccess();
        stopFailure();
      };
    },
    // A finished turn starts the quiet the backoff is meant to cover, so the
    // poll returns to its floor as soon as the session goes idle.
    subscribeTurnEnds: (onTurnEnd) =>
      tuiCtx.data.on("session.idle", (event) =>
        onTurnEnd(
          tuiCtx.data.session.get(event.data.sessionID)?.location?.directory,
        ),
      ),
  });

  // The app slot holds the whole main area, so a panel drawn absolutely there
  // sits above the footer row the label is drawn in.
  const disposeTooltip = tuiCtx.ui.slot({
    append: "app",
    render: () => (
      <GitInfoTooltip
        when={tooltipState.when()}
        anchorRef={anchorRef}
        source={source}
        // Only a pinned panel carries the close glyph: a hover the pointer
        // merely rests on closes when the pointer leaves.
        onClose={tooltipState.pinned() ? tooltipState.close : undefined}
      />
    ),
  });

  return {
    render: (sessionID) => (
      <GitBranchStatus
        sessionID={sessionID}
        tick={tick()}
        pollInterval={pollInterval()}
        onDirectoryChange={(directory) => watcher.setDirectory(directory)}
        onStatusResolved={(directory, signature) =>
          watcher.reportStatus(directory, signature)
        }
        onFactsChange={setSource}
        cache={statuses}
        onRegisterAnchor={(element) => {
          anchorElement = element;
        }}
        mouseHandlers={tooltipState.mouseHandlers}
      />
    ),
    dispose: () => {
      tooltipState.dispose();
      disposeTooltip();
      watcher.dispose();
    },
  };
}

// The branch label: the branch glyph, name, and divergence, plus a loader while
// a slow status run is in flight and a marker after each finished run.
function GitBranchStatus(props: {
  readonly sessionID?: string;
  readonly tick: number;
  // Interval the poller has armed, published for the hover tooltip.
  readonly pollInterval: number;
  // Reports the directory the label now describes to the poller.
  readonly onDirectoryChange: (directory: string | undefined) => void;
  // Reports the signature of a resolved status to the poller.
  readonly onStatusResolved: (directory: string, signature: string) => void;
  // Publishes the branch and status the hover tooltip lists, or nothing while no
  // branch resolves.
  readonly onFactsChange: (source: GitInfoSource | undefined) => void;
  // Statuses resolved before, keyed by directory.
  readonly cache: Map<string, GitStatus>;
  // Records the renderable the hover tooltip points at.
  readonly onRegisterAnchor: (element: BoxRenderable) => void;
  // Hover and click props of the tooltip, spread onto the label's box.
  readonly mouseHandlers: AnchorHandlers;
}) {
  const tuiCtx = usePlugin();
  const [status, setStatus] = createSignal<GitStatus | undefined>(undefined);
  const [slow, setSlow] = createSignal(false);
  const [updated, setUpdated] = createSignal(false);
  // Whether a `git status` run is in flight, published for the tooltip.
  const [running, setRunning] = createSignal(false);
  // How long the last run took, published for the tooltip; nothing until one
  // resolves.
  const [lastRunMs, setLastRunMs] = createSignal<number | undefined>(undefined);
  let updateTimer: ReturnType<typeof setTimeout> | undefined;

  // Location this label describes: the session's own, or the app-wide one for
  // the home composer, which has no session.
  const location = () =>
    props.sessionID === undefined
      ? tuiCtx.location ?? tuiCtx.data.location.default()
      : tuiCtx.data.session.get(props.sessionID)?.location;

  const directory = () => location()?.directory;

  const branchName = () => {
    const current = location();
    if (current === undefined) {
      return undefined;
    }
    return tuiCtx.data.location.vcs.info(current)?.branch.current;
  };

  // Publish the directory so the poller scopes its runs to it, and start the
  // markers from the status this directory last resolved, so a label drawing a
  // directory the plugin already described needs no run to look right.
  createEffect(
    on(
      () => directory(),
      (dir) => {
        props.onDirectoryChange(dir);
        setStatus(dir === undefined ? undefined : props.cache.get(dir));
      },
    ),
  );

  // Hand the tooltip the facts as soon as the branch is known: a panel opened
  // before the first status run still lists the branch, with its status as the
  // cache left it.

  // At most one `git status` in flight: a change landing mid-run collapses into
  // a single follow-up run instead of a concurrent spawn.
  let inFlight = false;
  let dirtyAgain = false;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    // The unmounted label has no facts to publish, and the tooltip outlives it.
    props.onFactsChange(undefined);
    if (updateTimer !== undefined) {
      clearTimeout(updateTimer);
      updateTimer = undefined;
    }
  });

  // Run git status for the current location and publish the result, unless a
  // newer change superseded it.
  function runStatus(): void {
    const dir = directory();
    const name = branchName();
    if (dir === undefined || name === undefined) {
      // A directory without a branch is not a repository: report an empty
      // status so the poller backs off instead of polling forever.
      setStatus(undefined);
      if (dir !== undefined) {
        props.onStatusResolved(dir, statusSignature(undefined));
      }
      return;
    }
    if (inFlight) {
      dirtyAgain = true;
      return;
    }
    inFlight = true;
    setRunning(true);
    const startedAt = performance.now();
    const slowTimer = setTimeout(() => setSlow(true), SLOW_STATUS_MS);
    void resolveGitStatus(dir).then((resolved) => {
      inFlight = false;
      setRunning(false);
      setLastRunMs(performance.now() - startedAt);
      clearTimeout(slowTimer);
      if (disposed) {
        return;
      }
      setSlow(false);
      if (dirtyAgain) {
        dirtyAgain = false;
        runStatus();
        return;
      }
      setStatus(resolved);
      if (resolved !== undefined) {
        props.cache.set(dir, resolved);
      }
      props.onStatusResolved(dir, statusSignature(resolved));
      blinkUpdateMark(resolved);
    });
  }

  // Blink the update marker after a run that produced a status; a failed run
  // leaves it alone, so the marker never claims an update that did not land.
  function blinkUpdateMark(resolved: GitStatus | undefined): void {
    if (resolved === undefined) {
      return;
    }
    setUpdated(true);
    if (updateTimer !== undefined) {
      clearTimeout(updateTimer);
    }
    updateTimer = setTimeout(() => {
      updateTimer = undefined;
      setUpdated(false);
    }, UPDATE_MARK_MS);
  }

  // Re-run git status whenever the directory, the branch, or the poll moves.
  createEffect(
    on(
      () => [directory(), props.tick, branchName()] as const,
      ([dir]) => {
        if (dir === undefined) {
          setStatus(undefined);
          return;
        }
        setSlow(false);
        runStatus();
      },
    ),
  );

  return (
    <Show when={branchName()}>
      {(name) => {
        // Hand the tooltip the facts as soon as the branch is known, so a panel
        // opened before the first status run still lists the branch.
        createEffect(() =>
          props.onFactsChange({
            name: name(),
            status: status(),
            schedule: {
              interval: props.pollInterval,
              inFlight: running(),
              lastRunMs: lastRunMs(),
            },
          }),
        );
        const facts = createMemo(() => branchFacts(name(), status()));
        const paintedFacts = createMemo(() =>
          paintFacts(tuiCtx, facts(), status()),
        );
        return (
          <box flexDirection="row" gap={1} flexShrink={0}>
            {/* Hover target: the marker below stays outside it, so blinking
                the update dot never opens the tooltip. */}
            <box
              ref={props.onRegisterAnchor}
              flexDirection="row"
              gap={1}
              flexShrink={0}
              {...props.mouseHandlers}
            >
              <Show when={slow()}>
                <BrailleSpinner color={glyphColor(tuiCtx)} />
              </Show>
              <text
                fg={glyphColor(tuiCtx)}
                selectable={false}
                wrapMode="none"
                truncate
                flexShrink={0}
              >
                {BRANCH_GLYPH}
              </text>
              {/* The row draws no tree cell, so the branch cell takes the tree
                  colour: the dirty state always belongs to the tree. */}
              <text
                fg={paintedFacts().tree.fg}
                selectable
                wrapMode="none"
                truncate
                flexShrink={0}
              >
                {paintedFacts().branch.text}
              </text>
              <Show when={showsDivergence(facts().ahead)}>
                <text
                  fg={paintedFacts().ahead.fg}
                  selectable={false}
                  wrapMode="none"
                  truncate
                  flexShrink={0}
                >
                  {paintedFacts().ahead.text}
                </text>
              </Show>
              <Show when={showsDivergence(facts().behind)}>
                <text
                  fg={paintedFacts().behind.fg}
                  selectable={false}
                  wrapMode="none"
                  truncate
                  flexShrink={0}
                >
                  {paintedFacts().behind.text}
                </text>
              </Show>
            </box>
            <Show when={updated()}>
              <text
                fg={markerColor(tuiCtx)}
                selectable={false}
                wrapMode="none"
                truncate
                flexShrink={0}
              >
                {UPDATE_MARK_GLYPH}
              </text>
            </Show>
          </box>
        );
      }}
    </Show>
  );
}

// One row of the branch panel: the text of its label column and its painted
// value.
type PanelRow = {
  readonly label: string;
  readonly text: string;
  readonly fg: ColorInput;
};

// The rows the panel lists: the branch facts, a blank separator, then how the
// poller is running.
function panelRows(
  tuiCtx: TuiContext,
  source: GitInfoSource,
): readonly PanelRow[] {
  const paintedFacts = paintFacts(
    tuiCtx,
    branchFacts(source.name, source.status),
    source.status,
  );
  const factRows = BRANCH_FACT_ORDER.map((kind) => ({
    label: kind,
    text: paintedFacts[kind].text,
    fg: paintedFacts[kind].fg,
  }));
  return [...factRows, ...scheduleRows(tuiCtx, source.schedule)];
}

// The rows that show how the poller runs, below a blank separator row.
// An idle poller stays muted, so the line reads quiet until a run starts.
function scheduleRows(
  tuiCtx: TuiContext,
  schedule: GitSchedule,
): readonly PanelRow[] {
  const muted = tuiCtx.theme.text.muted;
  return [
    // Blank row: keeps the poller's state apart from the branch's own facts.
    { label: "", text: "", fg: muted },
    {
      label: "git watcher",
      text: schedule.inFlight ? "running" : "idle",
      fg: schedule.inFlight ? tuiCtx.theme.text.base : muted,
    },
    {
      label: "interval",
      text: formatInterval(schedule.interval),
      fg: tuiCtx.theme.text.base,
    },
    {
      // Shorter label for how long the last poll took.
      label: "last run",
      text:
        schedule.lastRunMs === undefined
          ? "unknown"
          : formatDuration(schedule.lastRunMs),
      fg: tuiCtx.theme.text.base,
    },
  ];
}

// The hover tooltip: one row per fact the footer label shows, then how the
// poller runs.
//
// Drawn from the app slot, since only that slot stacks a panel above the footer
// row it points at.
function GitInfoTooltip(props: {
  // Whether the panel shows: the pointer rests on the label, or a click pinned
  // it open.
  readonly when: boolean;
  // Box of the label, read when the panel places itself.
  readonly anchorRef: AnchorRef;
  // Branch the panel lists; nothing leaves the panel's placeholder in place.
  readonly source: Accessor<GitInfoSource | undefined>;
  // Close control, given only while a click pins the panel: a panel the pointer
  // merely hovers has nothing to dismiss, since leaving the label closes it.
  readonly onClose?: () => void;
}) {
  const tuiCtx = usePlugin();

  // Build what the panel draws for the cells its body may use.
  const buildBody = (contentWidth: number): PopupBody | undefined => {
    const source = props.source();
    if (source === undefined) {
      return undefined;
    }
    const rows = panelRows(tuiCtx, source);
    // The labels are the same on every build, so the column they set stays put
    // while the values under it change.
    const labelWidth = rows.reduce(
      (widest, row) => Math.max(widest, row.label.length),
      0,
    );
    const textWidth = rows.reduce(
      (widest, row) => Math.max(widest, row.text.length),
      0,
    );
    return {
      width: Math.min(
        contentWidth,
        labelWidth + TOOLTIP_COLUMN_GAP + textWidth,
      ),
      bodyRows: rows.length,
      // Drawn from the live source, so a run starting or an interval backing off
      // reaches the open panel without it being rebuilt.
      renderContent: () => {
        const current = props.source();
        const drawn = current === undefined ? rows : panelRows(tuiCtx, current);
        return (
          <For each={drawn}>
            {(row) => (
              <box flexDirection="row" gap={TOOLTIP_COLUMN_GAP}>
                <text
                  fg={tuiCtx.theme.text.muted}
                  selectable={false}
                  wrapMode="none"
                  truncate
                >
                  {row.label.padEnd(labelWidth)}
                </text>
                <text
                  fg={row.fg}
                  selectable={false}
                  wrapMode="none"
                  truncate
                >
                  {row.text}
                </text>
              </box>
            )}
          </For>
        );
      },
    };
  };

  return (
    <Popup
      when={props.when}
      anchorRef={props.anchorRef}
      side="onTop"
      preferredBodyWidth={TOOLTIP_MAX_WIDTH}
      title="GIT INFO"
      body={buildBody}
      onClose={props.onClose}
      background={panelBackground(tuiCtx)}
    />
  );
}

// Signature the poller diffs to detect a status change.
function statusSignature(status: GitStatus | undefined): string {
  if (status === undefined) {
    return "none";
  }
  return `${status.dirty ? "dirty" : "clean"}:${status.ahead}:${status.behind}`;
}

// The branch glyph's colour: the repository glyph orange, so both git glyphs
// match.
function glyphColor(tuiCtx: TuiContext): ColorInput {
  return tuiCtx.theme.hue.orange?.[400] ?? "#ff8700";
}

// The update marker's colour: green, so a finished poll reads as a live tick.
// The palette only declares a few hues, so a theme without green falls back to
// the ANSI colour name.
function markerColor(tuiCtx: TuiContext): ColorInput {
  return tuiCtx.theme.hue.green?.[400] ?? "green";
}

// Fill colour of the branch panel: a step darker than the surfaces it covers,
// so the panel reads as a card over the composer it opens across.
// Palette steps are optional at runtime, so a missing one falls back to the
// panel's own grey, then to the terminal's named bright black, instead of
// leaving the fill undefined.
function panelBackground(tuiCtx: TuiContext): ColorInput {
  return tuiCtx.theme.hue.gray?.[700] ?? tuiCtx.theme.hue.gray?.[600] ?? "brightBlack";
}

// Colour of the working-tree state: warning when the tree is dirty, the default
// foreground otherwise.
function treeColor(tuiCtx: TuiContext, status: GitStatus | undefined): ColorInput {
  if (status?.dirty === true) {
    return tuiCtx.theme.text.feedback.warning.base;
  }
  return tuiCtx.theme.text.base;
}

// One fact ready to draw: the text it shows and the colour it carries.
type PaintedFact = {
  readonly text: string;
  readonly fg: ColorInput;
};

// Facts keyed by kind, each in the colour its own state carries.
type PaintedFacts = Readonly<Record<BranchFactKind, PaintedFact>>;

// Paint the facts, one colour per kind: the dirty colour belongs to the tree
// state, the divergence counts to their marker colours, and the branch to the
// default foreground.
// A view with no tree cell of its own borrows the tree colour for the fact that
// stands in for that state.
function paintFacts(
  tuiCtx: TuiContext,
  facts: BranchFacts,
  status: GitStatus | undefined,
): PaintedFacts {
  return {
    branch: { text: facts.branch.text, fg: tuiCtx.theme.text.base },
    tree: { text: facts.tree.text, fg: treeColor(tuiCtx, status) },
    ahead: { text: facts.ahead.text, fg: AHEAD_COLOR },
    behind: {
      text: facts.behind.text,
      fg: tuiCtx.theme.text.feedback.error.base,
    },
  };
}

// Resolve a directory to its git status by running `git status`.
// A non-repository directory and a failure both yield no status, so the caller
// falls back to the branch name alone.
async function resolveGitStatus(
  directory: string,
): Promise<GitStatus | undefined> {
  try {
    // About `--no-optional-locks`: https://blog.chaosyn.com/en/posts/git-status-no-optional-locks/
    const { stdout } = await execFileAsync(
      "git",
      ["--no-optional-locks", "status", "--porcelain=v2", "--branch"],
      { cwd: directory, timeout: GIT_TIMEOUT_MS },
    );
    return parseGitStatus(stdout);
  } catch {
    return undefined;
  }
}
