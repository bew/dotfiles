# panel

## Purpose
The drawn panel: half-block caps around an optional title band and a scrolling body.
It draws a box the caller has already decided on, from rows it has already packed.
`overlay/` places it beside an anchor, which is what every current caller uses.

## Responsibilities
- Drawing: the top and bottom cap rows, the title band with its optional close control, and the fill.
- The body frame: a scrollbox sized to the rows the caller hands it, so content taller than the panel stays reachable.
- The cell arithmetic around the body: the padding it adds, the width it needs for a given body width, and how many rows its own frame takes.

## Architecture
`component.tsx` exports `Panel`, which takes `width`, `height`, `title`, `onClose`, `background`, `swallowClicks`, and `children`.
`width` and `height` count cells and rows of the whole drawn panel, caps and padding included, so the caller never adds the panel's own frame twice.
The panel does not clamp the height it is given: it spends its frame rows out of that height and hands the rest to the scrollbox, so a caller passing a raw body row count gets a body crushed by its own frame.
`background` is the fill; it falls back to the neutral panel grey, which is what makes a panel over the composer look like a surface rather than a gap.
`children` are rows the caller already built against the body width it derived with `bodyWidthFor`, not a builder: the panel has no idea what its content means, and a caller that re-packs its rows does so when that width changes.
`metrics.ts` holds what both sides of the contract must agree on: `BODY_PADDING_X`, `bodyWidthFor`/`panelWidthFor` for the two conversions between a body width and a panel width, `panelHasHeader`/`panelFrameRows` for the rows the panel adds, `panelHeightFor` for the room policy, and `panelBoxFor` for both dimensions at once.
The panel draws its frame from its props once, when it is created: the runtime applies a node's props at creation, so a caller that adds a close control mid-life rebuilds the panel rather than repainting it.
Keeping that arithmetic here is what lets a placement treat the panel as a black box: `panelBoxFor` turns a body and the cells and rows a placement offers into the width and height the panel draws at.

The close control is the ✕ glyph in the title band, drawn only when `onClose` is given: a hover-opened panel is given none, so the caller decides per render whether the panel can be dismissed from itself.
A click on the panel is swallowed where it lands, so it never reaches what sits behind the overlay; `swallowClicks={false}` leaves it to rise to the caller's ancestors instead.

The panel paints its own border as the two cap rows, and nothing on its left or right edge.
The caps are drawn in the panel colour without a background, so the half each glyph leaves free shows the terminal through it, and the body rows carry their own padding instead of a drawn frame.
A panel therefore reads as a capped block of colour rather than a box outline.

## Failure behaviour
- `panelHeightFor` keeps a minimum body even where the room is smaller than the panel's frame, so a caller with almost no room gets a small panel that overlaps its anchor rather than an unreadable one or a thrown error.
- A height smaller than the panel's frame leaves the scrollbox with no rows at all, and the panel draws its caps over content that is no longer reachable.
- A body wider than the panel is truncated at the panel edge by the scrollbox, so a stale row never widens the drawing.

## Trade-offs
- The panel takes built rows rather than a builder, so a caller that needs to re-pack on width changes wires that itself, through `bodyWidthFor` and `panelBoxFor`.
- Widths count code units, so a row with wide glyphs or emoji is measured as if every cell were single-width.
- Rows die with the panel that drew them, so a caller that rebuilds a panel must rebuild its rows too.
