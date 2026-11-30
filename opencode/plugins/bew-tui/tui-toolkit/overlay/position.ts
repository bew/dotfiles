// Placement maths for the overlay: where its box lands on screen once its size
// is known.
//
// Kept free of renderer imports so the decision can be tested on its own.

import type { ContainerExtent, Rect, Side } from "./room";

// Gap kept between the overlay's left edge and the terminal border, in cells.
export const OVERLAY_LEFT_MARGIN = 2;

// Gap kept between the overlay's right edge and the terminal border, in cells.
// Wider than the left gap, matching the spacing the composer's right edge uses.
export const OVERLAY_RIGHT_MARGIN = 4;

// Width and height in terminal cells.
export type Size = {
  readonly width: number;
  readonly height: number;
};

// Where the overlay lands, in cells from the area's top-left corner.
export type Position = {
  readonly top: number;
  readonly left: number;
};

// Everything the placement decision reads.
export type PositionInput = {
  // The box the overlay points at, in terminal cells.
  readonly anchor: Rect;
  // The side drawn on; the panel stays there even when that side leaves it less
  // room than its content needs.
  readonly side: Side;
  // The panel's own size, already cut to the rows `side` leaves it.
  readonly size: Size;
  // The area the panel may occupy.
  readonly area: ContainerExtent;
  // Terminal width, in cells, that the horizontal margins are kept inside.
  readonly viewportWidth: number;
};

// Places an overlay against its anchor, on the side it was given.
//
// The panel is drawn on that side whether or not the whole of it fits there: an
// overlay taller than the room is cut to the room by its caller and scrolls,
// rather than moving to the other side of its anchor.
// Horizontally it is centred on the anchor, then nudged back inside the
// terminal so its left edge keeps `OVERLAY_LEFT_MARGIN` and its right edge
// keeps `OVERLAY_RIGHT_MARGIN`.
// A terminal narrower than the right margin plus the overlay leaves the overlay
// at the left margin.
//
// Both coordinates are relative to `area`'s top-left corner, which is where an
// overlay inside the host's positioned box is drawn from.
export function resolvePosition(input: PositionInput): Position {
  const { anchor, side, size, area, viewportWidth } = input;
  const anchorRow = anchor.y - area.top;
  const wanted =
    side === "onTop" ? anchorRow - size.height : anchorRow + anchor.height;
  // A panel the area cannot hold, which only happens when the room is smaller
  // than the panel's own frame, is pulled back to sit inside the area.
  const lowestTop = Math.max(0, area.height - size.height);
  const top = Math.min(Math.max(0, wanted), lowestTop);
  const centred = anchor.x + (anchor.width - size.width) / 2;
  const maxLeft = viewportWidth - OVERLAY_RIGHT_MARGIN - size.width;
  const left = Math.min(Math.max(OVERLAY_LEFT_MARGIN, centred), maxLeft);

  return {
    top,
    left: Math.max(0, left),
  };
}
