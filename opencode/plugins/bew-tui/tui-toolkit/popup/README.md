# popup

## Purpose
A titled panel placed beside an element, composed from the toolkit's placement and drawing layers.
A widget states the rows it wants to show, the heading, the anchor, and the width it prefers; the popup decides the box and keeps it in step with the anchor.
It exists so that the common case is one component instead of an overlay wired to a panel in every widget.

## Responsibilities
- Composition: mounting a panel inside the overlay's placed box, with neither layer leaking into the caller.
- Width: narrowing the panel to the caller's preferred body width and to the cells the terminal leaves.
- Height: taking the panel's frame, heading, and room policy into account when sizing the box.
- Body contract: handing the caller the cells its rows may use, and drawing whatever comes back.
- Pass-through: the visibility, close control, fill colour, and click behaviour the panel and overlay expose.

## Architecture
`component.tsx` exports `Popup`, which takes `when`, `anchorRef`, `side`, `preferredBodyWidth`, `title`, `body`, `onClose`, `background`, and `swallowClicks`.
It renders an `Overlay` and hands it two callbacks: `body`, wrapped to offer the caller the final content width, and `size`, which asks `panelBoxFor` for the panel's dimensions given the cells and rows the placement leaves.
The `children` it passes draws a `Panel` at those coordinates with the caller's title, close control, fill, and click behaviour.
The size it hands the overlay also carries a signature made of whether a close control is offered, so the overlay rebuilds the panel when a pin adds or clears that glyph instead of leaving the one the panel was created with.

The width the caller packs rows against is decided before its builder runs: the preferred body width, held inside what the terminal leaves once the panel has paid for its padding.
A builder that returns nothing gets the overlay's placeholder body, drawn inside the same titled panel.
The rows themselves are the caller's: a builder that returns a narrower width narrows the panel, so a short body does not sit in a wide box.

The popup adds no placement of its own.
The side choice, the room clamp, the margins, the anchor sampling, the frame rate limiting, the area probe, and the `when` gate all belong to `overlay/`.
What the box costs in cells and rows, and how its frame is drawn, belong to `panel/`.

## Failure behaviour
- A body builder that returns nothing shows the placeholder body inside the titled panel rather than an empty box.
- An anchor that is not laid out yet, or that the host destroyed, leaves the popup undrawn; the overlay decides that, and the popup draws nothing on its own.
- A terminal too narrow for the preferred width narrows the panel and the rows wrap to the cells it kept.
- A side with less room than the body needs cuts the panel to that room and scrolls, rather than moving the popup across its anchor.

## Trade-offs
- The composition is fixed: a caller that needs an element other than a panel, or its own click handling, uses `overlay/` directly.
- The title is a prop rather than part of the body, so a body that changes heading per render is not expressible here; the heading is fixed for as long as the popup is mounted.
- Sizing costs one `panelBoxFor` call per placement, which is arithmetic only; the rows are not rebuilt while the anchor moves.
