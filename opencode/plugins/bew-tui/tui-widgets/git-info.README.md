# git info label

## Purpose
The footer widget that shows the current directory's git branch, with ahead and behind markers and a dirty colouring; the label reads ` main ↑1 ↓2`.
`tui.tsx` composes it into the host's `prompt.footer.status` slot, after the running indicator and the directory label.
The widget claims no footer slot itself, but does claim the `app` slot for the hover tooltip it opens above its own row.

## Responsibilities
- The branch name, read from the host's VCS data rather than spawned.
- The working-tree state — dirty, ahead, behind — from the widget's own `git status` call.
- Cadence: re-read when the directory or the branch changes, after a batch of finished tools, otherwise on an adaptive poll.
- The hover tooltip that lists those same facts, one row each.

## Architecture
The branch name comes from the host's VCS info for the current location, which is reactive and costs no process.
Everything else comes from `git status --porcelain=v2 --branch`, spawned in the labelled directory, so the markers follow the whole repository rather than one subdirectory of it.

The poll that drives those spawns adapts: it starts at a few seconds and doubles towards minutes each time the status comes back unchanged, resetting to the floor when it moves.
A batch of tool calls, and the end of a turn, also return the poll to its floor, since the backoff belongs to the quiet that follows the work rather than to the traffic during it.
The host's event stream does not drive it: token and part deltas say nothing about the working tree, so they would pin the poll at its floor for the whole of a turn.
Instead, finished tool calls are counted, and once `GIT_TOOL_CALLS_PER_STATUS` of them land in the labelled directory one run is armed after a short trailing debounce, so a batch of tools costs a single spawn.
At most one `git status` is in flight; a directory or branch change during a run collapses into one follow-up run.
A braille loader appears beside the label after a second of waiting, and a green bullet blinks for a moment after each finished run so the poll is visible.

The hover tooltip is claimed from the widget's factory, in the `app` slot, since that slot holds the whole main area and so paints above the footer row.
It is transient: the pointer resting on the label opens it, and it closes shortly after the pointer leaves.
A click pins the panel open for the session the label belongs to, and a second click or the close control in its header band clears that pin.
The close control is drawn only while a pin holds the panel: the hover that opens it has nothing to dismiss, since leaving the label closes it.
The pin is held per session, so switching sessions hides the panel and coming back to that one shows it again; only the home composer, which has no session, stays transient whatever the click.
The state behind all that comes from the toolkit's `createTooltipState`, with `pinPerSession` deciding the session a pin belongs to; the label spreads the state's mouse handlers on its own box.
Its header band reads `GIT INFO`.
The row reports its own box as the anchor and hands the panel its branch and status as soon as the branch is known; the panel lists one fact per row: branch, tree state, ahead, behind.
Below a blank separator it also shows how the poller runs: `git watcher` reads `idle` or `running`, muted while idle, `interval` reads the poll the watcher has armed, and `last run` reads how long the previous poll took, or `unknown` before the first one.
The watcher reports that interval whenever it schedules, so the panel follows the backoff rather than repeating the configured floor.
The status each directory last resolved is cached in the factory, so a label drawing a directory it already described shows its markers before its own first run lands.
The pointer entering or leaving the label opens and closes the panel, with a short grace on the way out because the glyph, name, and counts are separate renderables that each report a leave.
The update marker sits outside that hover target, so its blink cannot open the panel.

Both the row and the panel draw from one fact object in `lib/git-status`, so a fact is worded the same in either place; each fact is referenced by name and paints in the colour its own state carries.
The row hides the tree fact and carries that state as the branch cell's colour instead, and hides the divergence facts it has no commits to report.
The panel keeps the branch name plain and colours the tree fact, since it has a row of its own to carry that state.

## Failure behaviour
- A failed or timed-out `git status`, an absent git binary, and a directory outside any repository all leave the branch visible without its markers.
- A failed run does not blink the update marker, so it never claims an update that did not land.
- The tooltip shows an unresolved fact as `unknown` rather than dropping its row, and falls back to the panel's placeholder while no branch resolves.

## Conventions
- A directory with no branch still reports a resolved status, so the poller backs off instead of polling it forever.
- The poller belongs to the factory, so `dispose` stops it along with its tool-call subscription.
- A status report for a directory that is no longer current is ignored.
- Only tool calls in the labelled directory count towards the batch; another session's tools say nothing about this tree.

## Trade-offs
- The status is spawned rather than pushed by the host, so it can lag a change by up to the current poll interval.
- `git status` reports the whole repository, so the dirty colour follows a change anywhere in it.
