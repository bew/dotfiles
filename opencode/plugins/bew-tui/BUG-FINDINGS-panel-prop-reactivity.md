# BUG-FINDINGS: panel props and effects do not react

## Symptom

The git-info tooltip gains its close control when the user pins it, and loses it on a second click.
The panel showed no ✕ after pinning, and a second click left the pinned panel on screen.
The state layer was not at fault: a probe in `createTooltipState` logged `pinned=false → true` on the first click and `pinned=true → closed` on the second.

## What the probes showed

- The painted panel is a live tree: a one-second counter in its title kept ticking.
- That counter reset whenever the git watcher published new data, so the panel is rebuilt on each data update.
- A prop read inside the title text (`props.onClose`) only appeared to update because the same expression also read that counter; once the counter was removed, the flag froze at its creation-time value.
- The close cell's own text never changed, whether it was a JSX child, a `content` prop, or an imperative `content` write on the renderable.
- A `createEffect` inside `Panel` ran exactly once, on mount, and never re-ran — even when it read a `createSignal` created in the same component, and its `onCleanup` never fired.
- `setPinnedKeys` was confirmed to run on click, so the signal write happened; the effect simply was not subscribed to it.
- The `Panel` was confirmed to have an owner (`getOwner() !== null`), so it was not outside a reactive scope.

## Suspected root cause

Two different `solid-js` module instances are in play.

- `solid-js`'s `package.json` maps the `node` condition to `dist/server.cjs` / `dist/server.js`, the server (SSR) build, whose reactivity is inert: effects run once and subscribe to nothing.
- `@opentui/solid` imports its primitives explicitly from `solid-js/dist/solid.js`, the browser build with real reactivity.
- Comparing the two under Bun with `require` returned different function identities for `createEffect` and `createSignal`.

That would explain every observation: an effect created by the plugin code subscribes in the inert runtime, while the state signals and the renderer's own effects live in the reactive one.

This is **not proven for the running host**: OpenCode may resolve `solid-js` for plugin code with a browser-like condition, in which case both sides share one instance.
Switching the plugin's imports to `solid-js/dist/solid.js` was tried and reverted as the wrong solution, so the real resolution path still needs to be established.

## Independent bug found on the way

`overlay/component.tsx` draws the placed element inside `<Show keyed when={placement()}>`.
A later probe narrowed what actually re-creates the subtree, and it is not the placement.

- The host renders the `app` slot once, so slot re-rendering is not the cause.
- The keyed `Show` re-runs a handful of times, while the panel is rebuilt far more often.
- Each rebuild lands next to a body change, so the re-run originates in the element's reactive children, not the slot and not the keyed `Show`.
- The exact tracked read behind that re-run is not pinned.

An earlier attempt made the `Show` unkeyed, put the position on a reactive wrapper box, and added `untrack(bodyView)` in the children factory.
It was reverted, and the keyed `Show` is what the code carries now.

## How to reproduce

1. Run the TUI with the git-info widget in the footer.
2. Hover the label, then click it to pin the panel.
3. Expected: the ✕ appears at the right of the header band.
4. Observed: no ✕, and a second click does not dismiss the panel.

## Constraints discovered while debugging

- A node reads its props when it is created; changing a prop afterwards re-reads nothing, unless some other tracked value re-runs the same expression.
- So anything an element draws from a value that can change must either be rebuilt, or be driven by an accessor that a live effect (or a re-running render) actually reads.
- `renderer.requestRender()` is coalesced and effectively a no-op while the loop runs; inserting a node schedules its own render; there is no JS layout pass in OpenTUI 0.8.1 (layout runs natively inside the frame step).
- Geometry read in the same effect that inserted a node is pre-layout.
