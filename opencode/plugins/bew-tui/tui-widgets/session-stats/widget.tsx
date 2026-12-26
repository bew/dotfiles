/** @jsxImportSource @opentui/solid */
// Session stats header component: message and tool counts.
//
// Draws one line above the prompt composer: how many conversation messages and
// tool calls the session holds, and how many of them remain in the model's
// active context after DCP compression.
// Session counts come from the host's reactive message store; the compressed
// ids come from DCP's per-session state file, watched so the line
// follows a compression.

import { usePlugin } from "@opencode/plugin/tui";
import type { Context as TuiContext } from "@opencode/plugin/tui/context";
import type { TextRenderable } from "@opentui/core";
import { watch } from "node:fs";
import { For, Show, createEffect, createMemo, createSignal, on } from "solid-js";
import type { Accessor, JSX } from "solid-js";
import { Popup } from "../../tui-toolkit/popup/component";
import type { PopupBody } from "../../tui-toolkit/popup/component";
import { createPopupState, pinPerSession } from "../../tui-toolkit/overlay/state";
import type { PopupState } from "../../tui-toolkit/overlay/state";
import type { AnchorBox } from "../../tui-toolkit/overlay/anchor";
import { countInsights } from "./counts";
import type { CountableMessage, StatsGroup } from "./counts";
import { brightenColor } from "./colors";
import type {
  ContextWindowUsage,
  InsightGroup,
  InsightSection,
  SessionFacts,
  SubagentFacts,
} from "./insights";
import { buildInsights, countInsightLines, insightGroupTitle } from "./insights";
import { InsightSectionView } from "./tooltip-section";
import { TOOLTIP_MAX_WIDTH, contentWidth, valueWidth } from "./tooltip-width";
import { getDcpStateDirectory, readDcpSummary } from "./dcp-state";
import type { DcpSummary } from "./dcp-state";

// Milliseconds to wait after a state-file event before re-reading, so a burst
// of writes settles first.
const WATCH_DEBOUNCE_MS = 50;

// Nerd Font glyph that labels a user-message count.
const USER_GLYPH = "󰍩";

// Nerd Font glyph that labels an assistant-message count.
const ASSISTANT_GLYPH = "󱜾";

// Nerd Font glyph that labels a tool count.
const TOOL_GLYPH = "󰒔";

// How far an open group's colour is brightened toward white, 0 to 1.
const OPEN_BRIGHTEN_AMOUNT = 0.35;

// The row drawn between two tooltip sections, leaving a line of panel colour.
const SECTION_GAP_ROW = " ";

// Warning shown when the host's message store has no paging API, so the counts
// can only cover the newest window.
const MISSING_PAGING_WARNING =
  "the message store has no paging API, so the counts cover only the newest window";

// Warning shown when paging the whole transcript failed.
const FAILED_PAGING_WARNING =
  "loading the whole transcript failed, so the counts may cover only the newest window";

// Warning shown when paging reported success but older pages remained.
const INCOMPLETE_PAGING_WARNING =
  "loading the whole transcript did not finish, so the counts may cover only the newest window";

// Which count group the click landed on.
type StatsGroupKind = "session" | "context";

// A count group's tooltip: which group it explains, and the session whose counts
// it shows.
type StatsGroupTarget = {
  readonly kind: StatsGroupKind;
  readonly sessionID: string;
};

// Session totals used when the host has not published session info yet.
const EMPTY_SESSION_FACTS: SessionFacts = {
  costUsd: 0,
  familyCostUsd: 0,
  subagents: [],
  inputTokens: 0,
  outputTokens: 0,
  reasoningTokens: 0,
  activeReasoningTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  createdAt: 0,
  updatedAt: 0,
};

// The insights line, ready to plug into the composer header slot.
export type SessionStatsLine = {
  // Render the counts for a session.
  readonly render: (sessionID: string) => JSX.Element;
  // Stop watching DCP's state directory and release the tooltip slot.
  readonly dispose: () => void;
};

// Build the insights line and start watching DCP for compressions.
//
// The watch and the tooltip overlay are owned by the plugin rather than a
// rendered component, so they are started once and survive slot re-renders.
export function createSessionStats(tuiCtx: TuiContext): SessionStatsLine {
  // Bumped whenever DCP rewrites a state file, so the counts re-read it.
  const [revision, setRevision] = createSignal(0);
  const stopWatching = watchDcpState(() => setRevision((value) => value + 1));

  // The element currently drawn for each count group.
  // The composer is replaced whenever the session changes, so the element is
  // recorded per group rather than kept in a popup: the popup asks for it when it
  // measures itself, and gets whichever element is drawn now.
  const triggerElements = new Map<StatsGroupKind, TextRenderable>();

  // Record the element a count group draws into, replacing any element recorded
  // for that group before.
  function registerTrigger(
    kind: StatsGroupKind,
    element: TextRenderable,
  ): void {
    triggerElements.set(kind, element);
  }

  // Live box of a count group's element, or nothing while none is drawn for it or
  // the recorded one is already destroyed.
  // A pin keyed on another session finds no element once the composer is
  // replaced, so its panel stays hidden until that session is on screen again.
  function anchorBoxOf(kind: StatsGroupKind): AnchorBox | undefined {
    const element = triggerElements.get(kind);
    if (element === undefined || element.isDestroyed) {
      return undefined;
    }
    return element;
  }

  // One popup per count group, each pinned per session.
  // The group is not part of the pin: the popup a group opens is what tells the
  // two apart, so a closed group simply has no pin.
  const sessionPopup = createPopupState({
    tuiCtx,
    anchor: () => anchorBoxOf("session"),
    pins: [pinPerSession],
  });
  const contextPopup = createPopupState({
    tuiCtx,
    anchor: () => anchorBoxOf("context"),
    pins: [pinPerSession],
  });

  // The popup a count group opens.
  function popupOf(kind: StatsGroupKind): PopupState {
    return kind === "session" ? sessionPopup : contextPopup;
  }

  // Clicking a group of the session on screen opens its popup, clicking it again
  // closes it, and opening the other group replaces it.
  // A line drawn for another session changes nothing, since no pin can name a
  // session the route does not show.
  function toggleGroup(kind: StatsGroupKind, sessionID: string): void {
    if (sessionOnScreen(tuiCtx) !== sessionID) {
      return;
    }
    const popup = popupOf(kind);
    if (popup.pinned()) {
      popup.close();
      return;
    }
    popupOf(otherKind(kind)).close();
    popup.open();
  }

  // The count group the session on screen has open, or nothing while it has none.
  // Only one group is ever open, since opening one closes the other.
  function openKindOnScreen(): StatsGroupKind | undefined {
    if (sessionPopup.pinned()) {
      return "session";
    }
    return contextPopup.pinned() ? "context" : undefined;
  }

  // The count group open for the given session, which is nothing while another
  // session is on screen.
  function openKindOf(sessionID: string): StatsGroupKind | undefined {
    return sessionOnScreen(tuiCtx) === sessionID
      ? openKindOnScreen()
      : undefined;
  }

  // The tooltip lives in the app slot, whose box is the whole main area, so an
  // absolutely positioned child can sit above the composer.
  const disposeTooltip = tuiCtx.ui.slot({
    append: "app",
    render: () => (
      <>
        <StatsTooltip
          state={sessionPopup}
          kind="session"
          revision={revision}
        />
        <StatsTooltip
          state={contextPopup}
          kind="context"
          revision={revision}
        />
      </>
    ),
  });

  return {
    render: (sessionID) => (
      <SessionStats
        sessionID={sessionID}
        revision={revision()}
        openKind={() => openKindOf(sessionID)}
        onToggle={toggleGroup}
        onRegister={registerTrigger}
      />
    ),
    dispose: () => {
      stopWatching();
      disposeTooltip();
    },
  };
}

// Session the route shows, or nothing while another route is open.
function sessionOnScreen(tuiCtx: TuiContext): string | undefined {
  const route = tuiCtx.ui.router.current();
  return route.type === "session" ? route.sessionID : undefined;
}

// The count group facing the given one on the line.
function otherKind(kind: StatsGroupKind): StatsGroupKind {
  return kind === "session" ? "context" : "session";
}

// Watch DCP's state directory for compressions, reporting to `onChange` once a
// burst of writes settles.
// Returns a disposer that closes the watch.
function watchDcpState(onChange: () => void): () => void {
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleChange(): void {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(onChange, WATCH_DEBOUNCE_MS);
  }

  // Watch the directory, not the session file: DCP rewrites state in place,
  // which can replace the watched inode.
  let watcher: ReturnType<typeof watch> | undefined;
  try {
    watcher = watch(getDcpStateDirectory(), (_event, filename) => {
      if (filename === null || String(filename).endsWith(".json")) {
        scheduleChange();
      }
    });
  } catch {
    // DCP may not have created its state directory yet; the counts still
    // resolve on the next session change or restart.
  }

  return () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
    }
    watcher?.close();
  };
}

// Load a session's whole transcript into the host's message store.
//
// The store holds only the newest window by default and pages older messages in
// on demand, so the counts would otherwise cover just that window.
// Reading the store here keeps the caller's effect subscribed, so the load
// repeats whenever the host truncates the window again.
function loadTranscript(tuiCtx: TuiContext, sessionID: string): void {
  if (tuiCtx.data.session.message.list(sessionID).length === 0) {
    void syncTranscript(tuiCtx, sessionID);
    return;
  }

  void extendTranscript(tuiCtx, sessionID).catch(() => {
    // The paging methods are undocumented; a throw from the shape check itself
    // must not break the render.
  });
}

// Load the newest window of a session whose store is empty, then the
// rest of its transcript.
// A failure leaves the counts on whatever was loaded.
async function syncTranscript(
  tuiCtx: TuiContext,
  sessionID: string,
): Promise<void> {
  try {
    await tuiCtx.data.session.message.sync(sessionID);
  } catch {
    // A session can be deleted while it loads; the counts stay empty until
    // the store has messages.
    return;
  }

  await extendTranscript(tuiCtx, sessionID);
}

// Page the messages older than the loaded window into the store.
//
// The paging methods are undocumented host surface, so a missing, failing, or
// unfinished load is reported: the counts would otherwise silently cover
// only the newest window.
async function extendTranscript(
  tuiCtx: TuiContext,
  sessionID: string,
): Promise<void> {
  const history = tuiCtx.data.session.message as MessageHistoryStore;
  if (history.more === undefined || history.loadMore === undefined) {
    reportPagingProblem(tuiCtx, sessionID, "missing", MISSING_PAGING_WARNING);
    return;
  }

  if (history.more(sessionID) !== true) {
    return;
  }

  try {
    await history.loadMore(sessionID, { all: true });
  } catch {
    reportPagingProblem(tuiCtx, sessionID, "failed", FAILED_PAGING_WARNING);
    return;
  }

  if (history.more(sessionID) === true) {
    reportPagingProblem(
      tuiCtx,
      sessionID,
      "incomplete",
      INCOMPLETE_PAGING_WARNING,
    );
  }
}

// Problems already reported, keyed by session and reason, so a repeated failure
// does not notify again.
const reportedPagingProblems = new Set<string>();

// Tell the user about a paging problem, once per session and reason.
//
// These failures are invisible in the counts, so the toast (and the desktop
// notification while the TUI is unfocused) is the only sign that the paging
// surface has changed under the widget.
function reportPagingProblem(
  tuiCtx: TuiContext,
  sessionID: string,
  reason: string,
  message: string,
): void {
  const key = `${sessionID}:${reason}`;
  if (reportedPagingProblems.has(key)) {
    return;
  }
  reportedPagingProblems.add(key);

  tuiCtx.ui.toast.show({
    title: "session stats",
    message,
    variant: "warning",
  });
  void tuiCtx.attention
    .notify({
      title: "session stats",
      message,
      notification: { when: "blurred" },
      sound: { when: "blurred" },
    })
    .catch(() => undefined);
}

// The message-store methods the host exposes at runtime but omits from the
// plugin's declared data surface: they page in the transcript older than the
// initial window, which is what the host itself does when the user scrolls up.
type MessageHistoryStore = {
  readonly more?: (sessionID: string) => boolean;
  readonly loadMore?: (
    sessionID: string,
    options: { readonly all?: boolean },
  ) => Promise<void>;
};

// The insights line for one session.
function SessionStats(props: {
  readonly sessionID: string;
  readonly revision: number;
  readonly openKind: Accessor<StatsGroupKind | undefined>;
  readonly onToggle: (kind: StatsGroupKind, sessionID: string) => void;
  readonly onRegister: (kind: StatsGroupKind, element: TextRenderable) => void;
}) {
  const tuiCtx = usePlugin();
  const [dcp, setDcp] = createSignal<DcpSummary>(
    readDcpSummary(props.sessionID),
  );

  // A session opens with only a short window of messages loaded, so ask the
  // store for the rest; the counts then cover the whole transcript.
  createEffect(() => {
    loadTranscript(tuiCtx, props.sessionID);
  });

  // Re-read DCP's summary when the session changes or DCP rewrites state.
  createEffect(
    on(
      () => [props.sessionID, props.revision] as const,
      ([sessionID]) => {
        setDcp(readDcpSummary(sessionID));
      },
    ),
  );

  const insights = createMemo(() =>
    countInsights(
      tuiCtx.data.session.message.list(props.sessionID),
      dcp().compressed,
    ),
  );

  // Whether the session has a conversation turn to report.
  const hasTurns = () => {
    const session = insights().session;
    return session.userMessages + session.assistantMessages > 0;
  };

  // Whether compression has removed anything, so the context counts
  // need their own group.
  const contextDiffers = () => {
    const { session, context: active } = insights();
    return (
      active.userMessages !== session.userMessages ||
      active.assistantMessages !== session.assistantMessages ||
      active.toolCalls !== session.toolCalls
    );
  };

  // Muted theme colour, shared by the session group and the separator.
  const mutedColor = tuiCtx.theme.text.muted;

  // Accent colour, shared by the context group and the `ctx info` marker that
  // stands in for it while the two groups are merged.
  const contextColor = tuiCtx.theme.hue.accent[400];

  // Colour for a clickable piece: its base colour, or a brighter shade of the
  // same hue while its tooltip is open.
  const groupColor = (kind: StatsGroupKind, base: string) =>
    props.openKind() === kind ? brightenColor(base, OPEN_BRIGHTEN_AMOUNT) : base;

  return (
    <Show when={hasTurns()}>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <Show
          when={contextDiffers()}
          fallback={
            <>
              <CountGroup
                label="Sess/Ctx"
                kind="session"
                sessionID={props.sessionID}
                group={insights().session}
                fg={groupColor("session", mutedColor)}
                onToggle={props.onToggle}
                onRegister={props.onRegister}
              />
              <LineSeparator fg={mutedColor} />
              <StatsTarget
                kind="context"
                sessionID={props.sessionID}
                fg={groupColor("context", contextColor)}
                onToggle={props.onToggle}
                onRegister={props.onRegister}
              >
                ctx info
              </StatsTarget>
            </>
          }
        >
          <CountGroup
            label="Sess"
            kind="session"
            sessionID={props.sessionID}
            group={insights().session}
            fg={groupColor("session", mutedColor)}
            onToggle={props.onToggle}
            onRegister={props.onRegister}
          />
          <LineSeparator fg={mutedColor} />
          <CountGroup
            label="Ctx"
            kind="context"
            sessionID={props.sessionID}
            group={insights().context}
            fg={groupColor("context", contextColor)}
            onToggle={props.onToggle}
            onRegister={props.onRegister}
          />
        </Show>
      </box>
    </Show>
  );
}

// The dot the line draws between two clickable pieces.
function LineSeparator(props: { readonly fg: string }) {
  return (
    <text fg={props.fg} selectable={false} wrapMode="none">
      ·
    </text>
  );
}

// One count group: a label followed by the user, assistant, and tool counts,
// for example `Sess: 󰍩 12 󱜾 30 󰒔 118`.
//
// `label` names the group, `kind` says which tooltip it explains, `sessionID`
// is the session it counts, `group` holds the counts it shows, and `fg` is the
// terminal colour token applied to the whole group.
// `onToggle` reports a click released over the group, and `onRegister` reports
// the element it draws into.
function CountGroup(props: {
  readonly label: string;
  readonly kind: StatsGroupKind;
  readonly sessionID: string;
  readonly group: StatsGroup;
  readonly fg: string;
  readonly onToggle: (kind: StatsGroupKind, sessionID: string) => void;
  readonly onRegister: (kind: StatsGroupKind, element: TextRenderable) => void;
}) {
  return (
    <StatsTarget
      kind={props.kind}
      sessionID={props.sessionID}
      fg={props.fg}
      onToggle={props.onToggle}
      onRegister={props.onRegister}
    >
      {`${props.label}: ${USER_GLYPH} ${props.group.userMessages} ${ASSISTANT_GLYPH} ${props.group.assistantMessages} ${TOOL_GLYPH} ${props.group.toolCalls}`}
    </StatsTarget>
  );
}

// One clickable piece of the counts line: it opens one popup, and carries the
// colour of the kind it opens.
//
// `kind` says which tooltip it explains, `sessionID` is the session it belongs
// to, `fg` is the terminal colour token applied to the piece, `onToggle`
// reports a click released over it, `onRegister` reports the element it draws
// into, and `children` is the text it draws.
function StatsTarget(props: {
  readonly kind: StatsGroupKind;
  readonly sessionID: string;
  readonly fg: string;
  readonly onToggle: (kind: StatsGroupKind, sessionID: string) => void;
  readonly onRegister: (kind: StatsGroupKind, element: TextRenderable) => void;
  readonly children: JSX.Element;
}) {
  // Record the piece's element, so the tooltip can place itself against
  // whichever element is drawn for this group while it is on screen.
  const register = (node: TextRenderable): void => {
    props.onRegister(props.kind, node);
  };

  return (
    // Keyed on the colour: the host applies `fg` when the text is created, so a
    // changed colour needs a fresh renderable.
    <Show keyed when={props.fg}>
      {(fg) => (
        <text
          ref={register}
          fg={fg}
          selectable={false}
          wrapMode="none"
          truncate
          onMouseUp={(event) => {
            if (event.button !== 0) {
              return;
            }
            props.onToggle(props.kind, props.sessionID);
          }}
        >
          {props.children}
        </text>
      )}
    </Show>
  );
}

// The tooltip for one count group.
//
// Reads the session's counters, totals, and DCP compression summary, so the
// tooltip follows both the session and the compression state while it is open.
function StatsTooltip(props: {
  // State of the popup this group opens.
  // The caller keeps it for the process, so the panel hides rather than
  // unmounting while no session has this group open.
  readonly state: PopupState;
  // Count group this popup explains.
  readonly kind: StatsGroupKind;
  readonly revision: Accessor<number>;
}) {
  const tuiCtx = usePlugin();

  // Builds what the panel draws for the cells its body may use.
  // Reading the revision here subscribes the body to DCP's state-file watcher.
  const buildBody = (contentWidth: number): PopupBody | undefined => {
    void props.revision();
    const sessionID = sessionOnScreen(tuiCtx);
    // Nothing to describe off a session route; the panel is hidden then, and
    // showing a placeholder is left to it.
    if (sessionID === undefined) {
      return undefined;
    }
    const view = buildTooltipView(
      tuiCtx,
      { kind: props.kind, sessionID },
      contentWidth,
    );
    return {
      width: view.width,
      bodyRows: view.bodyRows,
      renderContent: () => (
        <For each={view.sections}>
          {(section, index) => (
            <>
              <Show when={index() > 0}>
                <text selectable={false}>{SECTION_GAP_ROW}</text>
              </Show>
              <InsightSectionView section={section} />
            </>
          )}
        </For>
      ),
    };
  };

  return (
    <Popup
      when={props.state.when()}
      anchorRef={props.state.anchor}
      side="onTop"
      preferredBodyWidth={TOOLTIP_MAX_WIDTH}
      title={insightGroupTitle(props.kind)}
      body={buildBody}
      onClose={props.state.pinned() ? props.state.close : undefined}
      scroll={props.state.scroll}
    />
  );
}

// What the tooltip draws for an open group: the body the panel renders, plus
// the sections that body composes its content from.
type TooltipView = {
  readonly title: string;
  readonly sections: readonly InsightSection[];
  readonly bodyRows: number;
  readonly width: number;
};

// The tooltip's title, rows, and the body rows they need for an open group.
//
// Always returns a value: a failure while reading the host's stores becomes a
// titled `error` section, since the panel is a readout and a visible reason
// beats a tooltip that would blank out.
function buildTooltipView(
  tuiCtx: TuiContext,
  target: StatsGroupTarget,
  widthLimit: number,
): TooltipView {
  try {
    const group = buildTooltipGroup(tuiCtx, target, widthLimit);
    return {
      title: group.title,
      sections: group.sections,
      bodyRows: countInsightLines(group.sections),
      width: contentWidth(group.sections, widthLimit),
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const sections: readonly InsightSection[] = [
      {
        heading: "error",
        rows: [
          {
            label: "reason",
            segments: [{ text: detail.slice(0, 120) }],
          },
        ],
      },
    ];
    return {
      title: "session stats",
      sections,
      bodyRows: countInsightLines(sections),
      width: contentWidth(sections, widthLimit),
    };
  }
}

// The tooltip group for an open kind: the counters, the session's totals, the
// window usage, and DCP's compression state.
function buildTooltipGroup(
  tuiCtx: TuiContext,
  target: StatsGroupTarget,
  widthLimit: number,
): InsightGroup {
  const sessionID = target.sessionID;
  const messages = tuiCtx.data.session.message.list(sessionID) ?? [];
  const dcp = readDcpSummary(sessionID);
  const info = tuiCtx.data.session.get(sessionID);
  const systemPrompt =
    info === undefined ? undefined : agentSystemPrompt(tuiCtx, info);
  const stats = countInsights(messages, dcp.compressed, systemPrompt);
  const location = locationGroup(tuiCtx);

  return buildInsights({
    stats,
    session:
      info === undefined
        ? EMPTY_SESSION_FACTS
        : {
            costUsd: info.cost,
            familyCostUsd: tuiCtx.data.session.cost(sessionID),
            subagents: collectSubagents(tuiCtx, sessionID),
            inputTokens: info.tokens.input,
            outputTokens: info.tokens.output,
            reasoningTokens: info.tokens.reasoning,
            activeReasoningTokens: activeReasoningTokens(messages, dcp),
            cacheReadTokens: info.tokens.cache.read,
            cacheWriteTokens: info.tokens.cache.write,
            createdAt: info.time.created,
            updatedAt: info.time.updated,
            systemPrompt: stats.systemPrompt,
            systemPromptExposed: info !== undefined,
            availableSkills: location?.skill?.list?.(info.location)?.length,
            availableAgents: location
              ?.agent?.list?.(info.location)
              ?.filter((agent) => agent.hidden !== true).length,
            mcpServers: location?.mcp?.server?.list?.(info.location)?.length,
          },
    contextWindow: contextWindowOf(
      messages,
      dcp,
      info?.model,
      listModels(tuiCtx),
    ),
    dcp,
    valueWidth: valueWidth(widthLimit),
  })[target.kind];
}

// The models the host knows, or undefined when the data layer has
// not synced them yet.
//
// Read through a narrow type: the collection hangs off the data layer's
// location group, well away from anything the tooltip otherwise touches.
function listModels(tuiCtx: TuiContext): readonly ModelInfoShape[] | undefined {
  return locationGroup(tuiCtx)?.model?.list?.();
}

// The data layer's location group, narrowed to the
// collections the tooltip reads.
function locationGroup(tuiCtx: TuiContext): LocationGroup | undefined {
  return (tuiCtx.data as { readonly location?: LocationGroup }).location;
}

// The agent fields the system-prompt lookup and the available count read.
type AgentEntry = {
  readonly id: string;
  readonly system?: string;
  // Hidden agents stay callable by name but are absent from the model's
  // listings, so the available count leaves them out.
  readonly hidden?: boolean;
};

// The data layer's location group, narrowed to the model, agent, skill,
// and MCP collections.
type LocationGroup = {
  readonly model?: {
    readonly list?: () => readonly ModelInfoShape[] | undefined;
  };
  readonly agent?: {
    readonly list?: (location?: unknown) => readonly AgentEntry[] | undefined;
  };
  readonly skill?: {
    readonly list?: (location?: unknown) => readonly unknown[] | undefined;
  };
  readonly mcp?: {
    readonly server?: {
      readonly list?: (location?: unknown) => readonly unknown[] | undefined;
    };
  };
};

// The system prompt of the session's selected agent, when the host exposes it.
function agentSystemPrompt(
  tuiCtx: TuiContext,
  info: { readonly agent?: string; readonly location: unknown },
): string | undefined {
  const agents = locationGroup(tuiCtx)?.agent?.list?.(info.location);
  return agents?.find((agent) => agent.id === info.agent)?.system;
}

// The session fields the subagent walk needs.
type SessionTreeEntry = {
  readonly id: string;
  readonly parentID?: string;
  readonly agent?: string;
  readonly title?: string;
  readonly cost: number;
  readonly tokens: {
    readonly input: number;
    readonly output: number;
    readonly cache: {
      readonly read: number;
      readonly write: number;
    };
  };
  readonly time: { readonly created: number };
};

// Sessions spawned under
// `sessionID`, at any depth, in the order they were created.
//
// The host's family list is keyed by root, so it cannot answer this for a
// nested session; walking the parent links stays right at either level.
function collectSubagents(
  tuiCtx: TuiContext,
  sessionID: string,
): readonly SubagentFacts[] {
  const sessions = tuiCtx.data.session.list();
  const childIds = childSessions(sessions);
  const sessionsByID = new Map<string, SessionTreeEntry>(
    sessions.map((session) => [session.id, session]),
  );
  const seen = new Set<string>();
  const pending = [...(childIds.get(sessionID) ?? [])];
  while (pending.length > 0) {
    const nextID = pending.pop();
    if (nextID === undefined || seen.has(nextID)) {
      continue;
    }
    seen.add(nextID);
    pending.push(...(childIds.get(nextID) ?? []));
  }
  return [...seen]
    .map((id) => sessionsByID.get(id))
    .filter((session): session is SessionTreeEntry => session !== undefined)
    .sort((left, right) => left.time.created - right.time.created)
    .map((session) => ({
      agent: session.agent ?? "agent",
      title: session.title ?? "",
      // Prompt, completion, and both cache directions, matching the session's
      // token traffic line; reasoning is reported separately as thinking.
      tokenTotal:
        session.tokens.input +
        session.tokens.output +
        session.tokens.cache.read +
        session.tokens.cache.write,
      costUsd: session.cost,
      createdAt: session.time.created,
    }));
}

// Child session ids, grouped by their parent.
function childSessions(
  sessions: readonly SessionTreeEntry[],
): ReadonlyMap<string, readonly string[]> {
  const childIds = new Map<string, string[]>();
  for (const session of sessions) {
    if (session.parentID === undefined) {
      continue;
    }
    const siblings = childIds.get(session.parentID) ?? [];
    siblings.push(session.id);
    childIds.set(session.parentID, siblings);
  }
  return childIds;
}

// Tokens in the model's window, from the newest assistant step still in
// context, and the window of the model the session runs.
//
// The token split matches the host's own context-usage figure: prompt,
// completion, reasoning, and both cache directions of that step.
// The usage is returned without a limit when the model's catalogue entry is
// unknown, so the window figures still reach the tooltip; it is undefined only
// when no assistant step carries token data.
function contextWindowOf(
  messages: readonly WindowMessage[],
  dcp: DcpSummary,
  model: { readonly providerID: string; readonly id: string } | undefined,
  models: readonly ModelInfoShape[] | undefined,
): ContextWindowUsage | undefined {
  const lastAssistant = lastAssistantInContext(messages, dcp);
  if (lastAssistant?.tokens === undefined) {
    return undefined;
  }

  const tokens = lastAssistant.tokens;
  return {
    traffic: {
      input: tokens.input,
      output: tokens.output,
      reasoning: tokens.reasoning,
      cacheRead: tokens.cache.read,
      cacheWrite: tokens.cache.write,
    },
    limit: modelLimitOf(model, models),
    streamingMs: streamingTimeOf(lastAssistant),
  };
}

// Streaming time of a step: from its creation to the moment it stopped
// streaming, which is its completion when the provider reports no earlier end.
function streamingTimeOf(message: WindowMessage): number | undefined {
  const time = message.time;
  if (time?.completed === undefined) {
    return undefined;
  }
  return Math.max(0, (time.streamed ?? time.completed) - time.created);
}

// Reasoning tokens the assistant steps still in context carry.
//
// A step DCP compresses leaves the model's context, so its thinking no
// longer counts as active.
function activeReasoningTokens(
  messages: readonly WindowMessage[],
  dcp: DcpSummary,
): number {
  return messages.reduce((total, message) => {
    if (
      message.type !== "assistant" ||
      dcp.compressed.messageIds.has(message.id)
    ) {
      return total;
    }
    return total + (message.tokens?.reasoning ?? 0);
  }, 0);
}

// The model's window size, or undefined until the model list is synced or when
// it has no entry for the model.
function modelLimitOf(
  model: { readonly providerID: string; readonly id: string } | undefined,
  models: readonly ModelInfoShape[] | undefined,
): number | undefined {
  if (model === undefined || models === undefined) {
    return undefined;
  }
  return models.find(
    (candidate) =>
      candidate.providerID === model.providerID &&
      (candidate.modelID === model.id || candidate.id === model.id),
  )?.limit.context;
}

// The newest assistant step still in context: its tokens are the ones
// filling the window now.
function lastAssistantInContext(
  messages: readonly WindowMessage[],
  dcp: DcpSummary,
): WindowMessage | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined || message.type !== "assistant") {
      continue;
    }
    if (dcp.compressed.messageIds.has(message.id)) {
      continue;
    }
    if (message.tokens !== undefined) {
      return message;
    }
  }
  return undefined;
}

// The message fields the window line reads, on top of the counted ones.
type WindowMessage = CountableMessage & {
  readonly tokens?: {
    readonly input: number;
    readonly output: number;
    readonly reasoning: number;
    readonly cache: {
      readonly read: number;
      readonly write: number;
    };
  };
};

// The model fields the window line reads, matching the host's model info.
type ModelInfoShape = {
  readonly id: string;
  readonly modelID: string;
  readonly providerID: string;
  readonly limit: {
    readonly context: number;
  };
};
