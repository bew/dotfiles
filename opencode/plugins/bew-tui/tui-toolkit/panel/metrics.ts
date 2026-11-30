// The cells and rows the panel spends on its own frame.
//
// Placement asks this module how much of the room it has a panel may take, so
// the padding, cap, and header arithmetic stays here, next to the box that
// draws it.

// Cells the panel pads its body by on each side.
// A caller only deals in the cells its rows get: the panel pays for this, and
// state the width it offers through `bodyWidthFor` rather than as a constant.
export const BODY_PADDING_X = 1;

// Rows taken by the two half-block cap rows.
const CAP_ROWS = 2;

// Rows the header band takes when the panel has a title or a close control.
const HEADER_ROWS = 1;

// Rows the body shows even when the placement leaves less room than that:
// below this the panel stops being readable, so it overlaps its anchor rather
// than shrinking further.
const MIN_BODY_ROWS = 2;

// Whether the panel spends a header band on its frame.
export function panelHasHeader(
  title: string | undefined,
  onClose: (() => void) | undefined,
): boolean {
  return title !== undefined || onClose !== undefined;
}

// Cells the body may use inside a panel given that many cells of width.
export function bodyWidthFor(panelWidth: number): number {
  return Math.max(1, panelWidth - 2 * BODY_PADDING_X);
}

// Cells the panel takes for a body of that width.
// The requested width only narrows the panel: it is never widened past what the
// caller asked for.
export function panelWidthFor(bodyWidth: number): number {
  return Math.max(1, bodyWidth) + 2 * BODY_PADDING_X;
}

// Rows the panel spends on its own frame: the two cap rows, plus a header band
// when it has one.
function frameHeight(hasHeader: boolean): number {
  return CAP_ROWS + (hasHeader ? HEADER_ROWS : 0);
}

// Rows the panel spends on its own frame for these props: the rows a placement
// must already have paid for before it hands the panel its height.
export function panelFrameRows(
  title: string | undefined,
  onClose: (() => void) | undefined,
): number {
  return frameHeight(panelHasHeader(title, onClose));
}

// Rows a panel takes for a body of that many rows: its frame, its body, cut to
// the room its side of the anchor leaves, but never below the readability floor.
// A panel that still cannot fit, which only happens when the room is smaller
// than its frame rows, is given the floor and overlaps its anchor.
export function panelHeightFor(
  bodyRows: number,
  room: number,
  title: string | undefined,
  onClose: (() => void) | undefined,
): number {
  const frame = frameHeight(panelHasHeader(title, onClose));
  return Math.min(frame + bodyRows, Math.max(frame + MIN_BODY_ROWS, room));
}

// The box a panel needs for that body, given the cells a placement has to
// offer and the rows the panel's side of the anchor leaves.
//
// What a caller hands an overlay as its sizing: the panel states the size, the
// overlay places it.
export function panelBoxFor(
  body: {
    readonly width: number;
    readonly bodyRows: number;
    readonly title?: string;
  },
  budget: {
    readonly maxWidth: number;
    readonly room: number;
  },
  onClose: (() => void) | undefined,
): { readonly width: number; readonly height: number } {
  return {
    width: Math.min(budget.maxWidth, panelWidthFor(body.width)),
    height: panelHeightFor(body.bodyRows, budget.room, body.title, onClose),
  };
}
