/** @jsxImportSource @opentui/solid */
// Global V2 TUI plugin: a bundle of widgets for the OpenCode TUI.
//
// A widget owns one topic and lives in `tui-widgets/`: a multi-file widget sits
// under `tui-widgets/<name>/` and always exposes `widget.tsx` as its entrypoint,
// a single-file widget sits directly as `tui-widgets/<name>.tsx`.
// A widget directory holds only what its own topic needs; a piece shared by two
// widgets lives in `tui-toolkit/` instead.
// This entry claims the footer and composer slots it fills itself, and composes the widgets that render into them.
// A widget that paints an overlay claims the `app` slot from its own factory, since that slot holds the whole main area and outlives the row its panel was opened from.
//
// Adding a widget means importing its factory, composing it here, claiming its slot here, and adding its disposer to the cleanup returned below.
// A widget that claims no slot, such as the running indicator, exposes no
// factory; the widget that owns a slot renders it directly.
//
// The plugin can only claim slots the host publishes; it cannot publish new
// slots for other plugins.

import { Plugin } from "@opencode/plugin/tui";
import type { Context as TuiContext } from "@opencode/plugin/tui/context";
import { createDiraliasFooter } from "./tui-widgets/diralias/widget";
import { createGitInfo } from "./tui-widgets/git-info";
import { RunningIndicator } from "./tui-widgets/running-indicator";
import { createSessionStats } from "./tui-widgets/session-stats/widget";

export default Plugin.define({
  id: "bew-tui.tui",
  setup(tuiCtx: TuiContext) {
    // Replaces the footer's left region — the location label and the running
    // indicator — with the running sweep, a diralias-aware path label, and a
    // git info label.
    // The shared prompt composer renders this slot both in a session and on the
    // home screen, so one claim covers the prompt and home footers.
    // `home.footer.status` is a different region — the home screen's health and
    // version row — not the composer footer.
    const diraliasFooter = createDiraliasFooter();
    const gitInfo = createGitInfo(tuiCtx);
    const sessionStats = createSessionStats(tuiCtx);

    const disposeSlots = [
      tuiCtx.ui.slot({
        replace: "prompt.footer.status",
        render: (input) => (
          <box
            flexDirection="row"
            // Two cells separate the path label from the branch label.
            gap={2}
            flexGrow={1}
            flexShrink={1}
            minWidth={0}
          >
            <RunningIndicator sessionID={input.sessionID} />
            {diraliasFooter.render(input.sessionID)}
            {gitInfo.render(input.sessionID)}
          </box>
        ),
      }),
      // The composer header in a session: message and tool counts for the
      // whole session and for its active context after DCP compression.
      // The wrapper fills the region so the line sits at its right edge.
      tuiCtx.ui.slot({
        append: "session.composer.top",
        render: (input) => (
          <box flexDirection="row" justifyContent="flex-end" width="100%">
            {sessionStats.render(input.sessionID)}
          </box>
        ),
      }),
    ];

    return () => {
      disposeSlots.forEach((dispose) => dispose());
      diraliasFooter.dispose();
      gitInfo.dispose();
      sessionStats.dispose();
    };
  },
});
