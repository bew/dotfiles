/** @jsxImportSource @opentui/solid */
// Overlay: an element drawn over the host's surface, placed against the element
// its caller points at and kept inside the room that element leaves.
//
// The caller owns the visibility (see `when`), the size, and what is drawn; the
// overlay owns where it goes, how much room it may take, and when it is on
// screen.
// The caller renders this in a slot that allows absolute positioning: the `app`
// slot's box is the whole main area.

import type { Context as TuiContext } from "@opencode/plugin/tui/context";
import { useRenderer, useTerminalDimensions } from "@opentui/solid";
import type { BoxRenderable } from "@opentui/core";
import {
  For,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  Show,
} from "solid-js";
import type { JSX } from "solid-js";
import { availableRows, defaultSide } from "./room";
import type { ContainerExtent, Side } from "./room";
import {
  OVERLAY_LEFT_MARGIN,
  OVERLAY_RIGHT_MARGIN,
  resolvePosition,
} from "./position";
import { rectOf } from "./anchor";
import type { AnchorRef } from "./anchor";
import { PLACEHOLDER_ROWS, placeholderWidth } from "./placeholder";

// Renderer event emitted once a frame has been laid out and presented.
// A renderable's box is only trustworthy from then on.
const RENDER_FRAME_EVENT = "frame";

// Minimum time between two element rebuilds while the anchor keeps
// moving, in milliseconds.
// A rebuild is what moves the element, so this caps how often a burst of layout
// changes recreates it.
const REBUILD_INTERVAL_MS = 20;

// What the body builder returns: what the caller draws, the cells it needs,
// and how many rows it takes.
export type OverlayBody = {
  // Cells the content needs, its own chrome excluded; the overlay narrows this
  // to the cells the terminal leaves and never widens it.
  readonly width: number;
  // Heading the caller draws above the content; a caller that draws none pays
  // for no heading rows.
  readonly title?: string;
  // Rows the content occupies.
  readonly bodyRows: number;
  // Draws the content.
  // Drawn inside the placed element, since a placement rebuilds it and takes
  // its children with it: content built ahead of the element would be inserted
  // as nodes a destroyed element already took away.
  readonly renderContent: () => JSX.Element;
};

// Cells and rows a placement leaves the element: the width the terminal margins
// allow, and the rows its side of the anchor leaves.
export type OverlayBudget = {
  readonly maxWidth: number;
  readonly room: number;
};

// The size an element takes on screen, decided by the body and the budget.
export type OverlaySize = {
  readonly width: number;
  readonly height: number;
  // Opaque tag the overlay compares from one placement to the next.
  // The runtime applies a node's props when it creates that node, so anything the
  // caller draws from props has to come back rebuilt when those props change: the
  // caller folds what it draws into this tag, and a change re-creates the element
  // instead of editing it.
  readonly signature?: string;
};

// Where the overlay placed the element, and the body it was sized from.
export type OverlayPlacement = OverlaySize & {
  readonly top: number;
  readonly left: number;
  readonly body: OverlayBody;
};

// Everything the overlay needs to render.
export type OverlayProps = {
  // Whether the overlay is drawn at all.
  // A caller that keeps its state while the overlay is off screen hides it here
  // rather than unmounting it.
  // Neither the anchor nor the body is read while hidden.
  // The overlay asks for the frame that draws or erases it when this flips.
  readonly when?: boolean;
  // Ref for the element the overlay points at.
  // Its box is read from the renderer's frames, so the overlay follows that
  // element when the layout moves it, and a ref yielding no box
  // leaves the overlay undrawn.
  readonly anchorRef: AnchorRef;
  // Side of the anchor to draw the overlay on.
  // Left out, the overlay takes the side the anchor leaves the room for:
  // `onTop` when the anchor sits in the lower half of the area, `onBottom`
  // otherwise.
  readonly side?: Side;
  // Builds the content, given the cells the terminal margins leave; the caller
  // narrows its own width to what it wants inside that, so it never deals in
  // cells it cannot have.
  // Called again whenever that width changes, so content can wrap to the room
  // rather than past it.
  // Returning nothing shows the overlay's placeholder instead.
  readonly body: (maxWidth: number) => OverlayBody | undefined;
  // Size the element takes, from the body it draws and the cells and rows the
  // placement leaves.
  // The overlay places what this returns, so the caller owns the padding, cap,
  // and heading arithmetic without ever seeing the coordinates.
  // A `signature` that differs from the one the element was drawn with rebuilds
  // it, since the runtime applies a node's props only when it creates it.
  readonly size: (body: OverlayBody, budget: OverlayBudget) => OverlaySize;
  // Draws the placed element, at the coordinates and size the overlay settled
  // on, from the body that size was taken from.
  readonly children: (placed: OverlayPlacement) => JSX.Element;
};

// Ask the host for the frame that draws or erases an overlay.
//
// An overlay's visibility is decided by its caller, and nothing else on screen
// changes with it, so the host has no reason of its own to repaint: toggling one
// from an app-slot handler schedules no frame, and the toggle would sit undrawn
// until the next keystroke or pointer move.
// A state factory asks for that frame here when it opens or closes an overlay on
// its own, and `Overlay` asks for one whenever the `when` it is given flips.
export function requestOverlayFrame(tuiCtx: TuiContext): void {
  tuiCtx.renderer.requestRender();
}

// The element's box as decided for one placement: a rebuild draws it at these
// coordinates and this size.
type ElementPlacement = {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  // What the caller said it draws, so a change in that re-creates the element.
  readonly signature?: string;
};

// The overlay places what its caller builds, near the element its ref points at.
//
// The element is drawn on the side of the anchor the caller asks for, and on the
// side the anchor leaves the room for when the caller states none.
// It stays on that side rather than swapping when its content does not fit, and
// is centred on the anchor while staying inside the terminal margins.
//
// The anchor is sampled from the renderer's frame events, since a renderable
// that was just mounted or moved still reports the terminal origin until the
// next frame has been laid out.
// The element therefore appears on the frame after it mounts.
//
// Moving the element means rebuilding it, so consecutive moves are rate limited:
// it follows a resize roughly, and lands once the anchor settles.
//
// A terminal resize places it again before the frame that lays the new size out,
// so it is never painted against the screen it used to fit.
//
// The element sizes itself: the caller states the cells its content needs and
// how many rows it takes, and the size callback turns that into a box inside the
// cells the terminal and the anchor leave.
//
// The rows are cut to those the anchor's side leaves, so content with more rows
// than room keeps its place and scrolls, instead of moving over its anchor.
//
// The area is the host's main area, which the overlay measures: it is not the
// whole terminal, so bottom bars the host draws take rows off it.
export function Overlay(props: OverlayProps) {
  const renderer = useRenderer();
  const viewport = useTerminalDimensions();

  // Whether the caller wants the element on screen; a hidden overlay is not laid
  // out, so nothing reads the anchor or builds a body.
  const shown = () => props.when !== false;

  // Ask for the frame that draws or erases the element when the caller's `when`
  // flips: nothing else on screen changes with it, so the host has no reason of
  // its own to repaint, and a state factory cannot observe an accessor it did
  // not create.
  createEffect(
    on(
      () => props.when,
      (next, previous) => {
        if (next !== previous) {
          renderer.requestRender();
        }
      },
      { defer: true },
    ),
  );

  // Cells the element may use inside the terminal margins.
  const availableWidth = createMemo(() =>
    Math.max(1, viewport().width - OVERLAY_LEFT_MARGIN - OVERLAY_RIGHT_MARGIN),
  );

  // What the caller draws, built for the cells the terminal leaves, so rows wrap
  // to the room instead of running past it.
  // A caller with nothing to show gets the placeholder, which is a body of its
  // own so sizing stays uniform.
  const bodyView = createMemo(
    () => props.body(availableWidth()) ?? placeholderBody(availableWidth()),
  );

  // Where the overlay area starts and how many rows it has, read from the
  // probe box below; undefined until that box has been laid out once.
  //
  // The slot publishes no geometry, and the terminal dimensions report the
  // whole terminal, while the host's own bottom bars take rows off the area an
  // overlay may occupy: the overlay measures the area instead of assuming it.
  // Bookkeeping the element never renders from, so it is not a signal.
  let areaExtent: ContainerExtent | undefined;

  // The box the probe is drawn as, kept from the renderer so the frame handler
  // can read the area it stretches across.
  let probeBox: BoxRenderable | undefined;

  // Records the probe box.
  const registerProbe = (node: BoxRenderable): void => {
    probeBox = node;
  };

  // Reads the area's extent from the probe box, which reports the screen origin
  // until the frame that lays it out, and is gone once replaced.
  const measureArea = (): void => {
    const box = probeBox;
    if (box === undefined || box.isDestroyed || box.height <= 0) {
      return;
    }
    areaExtent = { top: box.screenY, height: box.height };
  };

  // The area the element may occupy: where it has been measured, and the whole
  // terminal otherwise, which is what it fits in until the host's bottom bars
  // are known to take rows off it.
  const areaOf = (): ContainerExtent =>
    areaExtent ?? { top: 0, height: viewport().height };

  // Where the element belongs and how big it is, from the anchored element's box
  // as of the current layout; nothing while that box is unavailable.
  const measurePlacement = (): ElementPlacement | undefined => {
    if (!shown()) {
      return undefined;
    }
    const box = props.anchorRef();
    if (box === undefined) {
      return undefined;
    }

    // Where the element points, which side of the anchor it takes, and the room
    // there.
    const anchor = rectOf(box);
    const area = areaOf();
    const side = props.side ?? defaultSide(anchor, area);

    // The rows the anchor's side leaves: the element is cut to them rather than
    // moved, so what does not fit scrolls.
    const room = availableRows(anchor, side, area);
    const size = props.size(bodyView(), {
      maxWidth: availableWidth(),
      room,
    });

    const at = resolvePosition({
      anchor,
      side,
      size,
      area,
      viewportWidth: viewport().width,
    });
    return {
      top: at.top,
      left: at.left,
      width: size.width,
      height: size.height,
      signature: size.signature,
    };
  };

  // Whether, and where, the element is drawn; undefined until the anchor has a
  // laid-out box, or once it is gone.
  const [placement, setPlacement] = createSignal<ElementPlacement>();

  // When the element was last rebuilt, and the pending rebuild a burst delayed.
  // Both are plain locals: they are bookkeeping the element never renders from.
  let rebuiltAt = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  // Places the element unless the placement would rebuild it for the same box.
  const applyPlacement = (at: ElementPlacement | undefined): void => {
    const previous = placement();
    // The size counts too: a narrower terminal gives the element a narrower box,
    // and the cap rows are drawn once, when the element is created.
    // The signature counts with it: the caller folds what it draws from props
    // into it, so a panel that gains a close control comes back rebuilt instead
    // of keeping the props it was created with.
    if (
      previous?.top === at?.top &&
      previous?.left === at?.left &&
      previous?.width === at?.width &&
      previous?.height === at?.height &&
      previous?.signature === at?.signature
    ) {
      return;
    }
    setPlacement(() => at);
    rebuiltAt = performance.now();
  };

  // Applies the placement a frame held back, measured again so it uses the
  // geometry the anchor has by the time it runs.
  const flushPlacement = (): void => {
    settleTimer = undefined;
    applyPlacement(measurePlacement());
  };

  // Follows the anchor across frames, rate limiting the rebuilds that follow.
  const onFrame = (): void => {
    // The area is read first, so a placement decided now is measured against
    // the geometry the frame this event reports has just laid out.
    measureArea();
    const at = measurePlacement();
    // The first placement and the removal of the element skip the interval: there
    // is no element on screen for a rebuild to disturb.
    if (at === undefined || placement() === undefined) {
      applyPlacement(at);
      return;
    }
    const elapsed = performance.now() - rebuiltAt;
    if (elapsed >= REBUILD_INTERVAL_MS) {
      applyPlacement(at);
      return;
    }
    // One timer at a time: later frames refresh the measured anchor, not the
    // deadline, so a long resize still rebuilds about once per interval.
    if (settleTimer === undefined) {
      settleTimer = setTimeout(flushPlacement, REBUILD_INTERVAL_MS - elapsed);
    }
  };

  renderer.on(RENDER_FRAME_EVENT, onFrame);
  onCleanup(() => {
    renderer.off(RENDER_FRAME_EVENT, onFrame);
    if (settleTimer !== undefined) {
      clearTimeout(settleTimer);
    }
  });

  // Drops the placement while the caller hides the element, so showing it again
  // measures the anchor afresh instead of flashing at the old spot.
  //
  // Deferred because the first run would only drop an element the frame
  // handler has not placed yet.
  createEffect(
    on(
      shown,
      (isShown) => {
        if (!isShown) {
          applyPlacement(undefined);
        }
      },
      { defer: true },
    ),
  );

  // Re-place the element as soon as the terminal changes size, before the frame
  // that lays the new size out: a element still placed against the old, larger
  // screen is painted past the edge, and its rows wrap onto the next line.
  //
  // The probe box still describes the screen being replaced, so the measured
  // area is dropped here: the placement is made against the live terminal
  // dimensions until the frame that stretches the probe across the new area has
  // been laid out.
  //
  // Deferred because the first run would only place a element the frame
  // handler has not placed yet.
  createEffect(
    on(
      () => [viewport().width, viewport().height] as const,
      () => {
        areaExtent = undefined;
        applyPlacement(measurePlacement());
      },
      { defer: true },
    ),
  );

  // No placement means no anchor yet (nothing laid out), or an element the host
  // has destroyed; either way there is nothing to place the element against.
  //
  // Keyed on the placement: the runtime applies a node's props
  // when it creates that node, so moving the element through
  // `top`/`left` alone would leave it where it first landed.
  // A fresh element per placement is what makes a move take effect, and the only
  // way its size follows the terminal, at the cost of rebuilding its content.
  //
  // The probe is drawn whether or not the element is: it reports the area a
  // placement is measured against, so it has to be laid out before the element
  // needs that measurement, and it spans no cells, so it costs nothing on
  // screen and takes no click meant for the host.
  return (
    <>
      <box
        ref={registerProbe}
        position="absolute"
        top={0}
        left={0}
        bottom={0}
        width={0}
      />
      <Show keyed when={placement()}>
        {(at) => (
          <box position="absolute" top={at.top} left={at.left} zIndex={6000}>
            {props.children({ ...at, body: bodyView() })}
          </box>
        )}
      </Show>
    </>
  );
}

// The body drawn when the caller has nothing to show: a centred note between
// blank rows, so the element still has a size of its own.
function placeholderBody(contentWidth: number): OverlayBody {
  return {
    width: placeholderWidth(contentWidth),
    bodyRows: PLACEHOLDER_ROWS.length,
    renderContent: () => <OverlayPlaceholder />,
  };
}

// The placeholder rows, centred.
function OverlayPlaceholder() {
  return (
    <box flexDirection="column" width="100%" alignItems="center">
      <For each={PLACEHOLDER_ROWS}>
        {(row) => <text selectable={false}>{row}</text>}
      </For>
    </box>
  );
}
