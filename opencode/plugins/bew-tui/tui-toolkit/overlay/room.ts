// Room maths for the overlay: which side of its anchor it draws on, and how
// many rows that side leaves it.
//
// Kept free of renderer imports so the decision can be tested on its own.

// A box in terminal cells, in absolute screen coordinates.
export type Rect = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

// The area an overlay may occupy: the host's main area, which stops above the
// host's own bottom bars.
export type ContainerExtent = {
  // Row the area starts at, in terminal cells.
  readonly top: number;
  // Rows the area spans.
  readonly height: number;
};

// The side of its anchor an overlay is drawn on: `onTop` draws it above the
// anchor, `onBottom` below it.
// The names state the edge of the anchor the panel is placed at, so a panel can
// later be placed at its left or right edge without renaming these.
export type Side = "onTop" | "onBottom";

// The side to draw on when the caller states no preference.
//
// Draws `onTop` when the anchor's middle row sits in the area's lower half,
// `onBottom` otherwise: an anchor near the bottom, such as the composer, gets a
// panel above it, and one near the top gets a panel below.
export function defaultSide(anchor: Rect, area: ContainerExtent): Side {
  const anchorMiddle = anchor.y + anchor.height / 2;
  const areaMiddle = area.top + area.height / 2;
  return anchorMiddle >= areaMiddle ? "onTop" : "onBottom";
}

// Rows the area leaves on `side` of the anchor, the panel's frame included.
//
// Counted from the anchor's facing edge to the area's own edge, so an anchor on
// or past that edge leaves nothing rather than a negative count.
// A caller cuts its panel to this, which is what makes an overlay with more
// content than room scroll instead of moving.
export function availableRows(
  anchor: Rect,
  side: Side,
  area: ContainerExtent,
): number {
  if (side === "onTop") {
    return Math.max(0, anchor.y - area.top);
  }
  return Math.max(0, area.top + area.height - (anchor.y + anchor.height));
}
