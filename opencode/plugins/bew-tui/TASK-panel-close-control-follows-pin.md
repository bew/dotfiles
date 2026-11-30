---
created-at: 20261130T0513
---

# Make the panel's close control follow the pin

The git-info tooltip should show its ✕ when the user pins it and hide the panel on a second click.
The panel is drawn once and keeps the props it was created with, so the pin never reaches it.
Every attempt below was reverted, and `opencode/plugins/bew-tui` is back at commit `ba8bfe5f`.

## Decisions

- Keep the state layer as it is: a probe proved it pins, unpins, and hides correctly on both clicks.
- Keep `Popup` as a straight composition of `Overlay` and `Panel`; the rebuild trick does not belong in it.
- Drop the `OverlaySize.signature` field tried for the same purpose: it is far too narrow a fix for the redraw problem, and it gives the caller no way to rebuild an arbitrary part of the popup tree, which is the capability actually wanted here.
- Drop the `solid-js/dist/solid.js` import rewrite: the user rejected it as the wrong solution.
- Keep the placement `Show` unkeyed, with the position on a reactive wrapper and only a size change rebuilding the subtree; that fix stands on its own merits.

## Blockers

- The reason a signal write does not reach a `createEffect` inside `Panel` is still unknown, so any fix would be guesswork.

## Open questions

- Do plugin modules and `@opentui/solid` share one reactive instance at runtime, or does the host resolve a different `solid-js` build for plugin code?
- If they do not share one, is a keyed rebuild on the pin from the widget side the only honest option?
- Would driving the glyph from a value the panel re-reads per frame (rather than per effect) avoid the rebuild entirely?

## Artefacts

- `/Users/benoitlesellierdechezelles/self/config-projects/dotfiles/opencode/plugins/bew-tui/BUG-FINDINGS-panel-prop-reactivity.md` — every probe result, the two-instance suspicion, and the constraints learned.
- `opencode/plugins/bew-tui/tui-toolkit/panel/component.tsx` — where the close control is drawn and where the dead effect was seen.
- `opencode/plugins/bew-tui/tui-toolkit/overlay/component.tsx` — placement, the reactive wrapper box, and the size-keyed rebuild.
- `opencode/plugins/bew-tui/tui-toolkit/overlay/state.ts` — `createTooltipState`, whose pin and close calls were verified by probe.
- `opencode/plugins/bew-tui/tui-widgets/git-info.tsx` — the anchor click handler and the slot that renders the tooltip.

## Ideas raised for the next attempt

- Merge `overlay/` and `panel/`: the element-agnostic layer has one customer, and `Popup` pays for it with three callbacks (`body`, `size`, `children`). A merged component would also put drawing and placement in one place, which is where a pin-driven rebuild belongs. `panel/metrics.ts` and `overlay/{room,position}.ts` stay as pure modules, so the testability the split bought survives.
- Move state ownership into the owning component: the widget would stop building `createTooltipState`, wiring `mouseHandlers`, and passing `when`/`onClose`/`closable`, and keep only content and the anchor.
- That second idea runs into subtree recreation: state has to outlive it, which is why `pinPerSession` and the widget-factory state exist, so the component would need a scope key or a registry the widget indexes.
- For hover to work without the widget wiring events, the component would have to own the anchor element (render-prop) rather than read a ref.
- A general rebuild mechanism the caller drives, so any part of the popup tree can be re-created from fresh props; a per-field tag like `signature` is too narrow for that and is not wanted.

## Next attempt

The state layer is proven correct, so the next probe should settle the instance question first: log whether an effect created in plugin code sees a write from a signal created in the same plugin, and compare the `createEffect` identity with the one `@opentui/solid` uses.
Frames and body updates clearly reach the panel, so something in that path already lives in the right instance.
Start there instead of adding another rebuild mechanism.
