// Overlay state: when a panel shows, which facts pin it open, and the pointer
// events that drive a hover.
//
// Each layer widens the one before it: an overlay decides visibility, a popup
// can be pinned, and a tooltip opens on hover. A widget builds its state once,
// in the plugin factory, never inside a slot component: the host recreates a slot
// subtree on its own schedule, and state created there dies with it.
//
// What the state owns, and what stays a panel prop:
//
// The state holds what must outlive a drawn panel, or what no prop can carry:
// the pin set, the hover grace timer, the dismissal latch, the scroll offsets, and
// the pointer handlers, which spread on the anchor rather than on the panel.
// It also answers what a panel cannot decide for itself: whether it shows, and
// which identity holds it open.
// The panel keeps what only describes a drawing — side, width, body, fill — and
// reads it from props at measure time.
//
// `when` and the anchor sit on both sides, since the panel needs their current
// value and the state owns the answer.
// That overlap is deliberate: a panel given the state would know about pins,
// sessions, and routes, so it would stop being a generic overlay and could not
// be drawn without a plugin context.
// Raw props are what let it be drawn and tested from literals, at the price of
// the caller wiring the close control: it is a popup decision, so a widget hands
// `close` to the panel only while `pinned`.

import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import type { Context as TuiContext } from "@opencode/plugin/tui/context";
import type { AnchorRef } from "./anchor";
import { requestOverlayFrame } from "./component";

// Milliseconds the pointer must stay away before a hover closes the panel.
const DEFAULT_GRACE_MS = 150;

// Separator between the field pairs of a pin key.
// A field value carrying it, or the assignment sign twice, could collide with
// another pair; the ids and counters the rules supply never do.
const PIN_FIELD_SEPARATOR = "\u0000";

// Sign between a field's name and its value inside a pin key.
const PIN_FIELD_ASSIGNMENT = "=";

// The first layer of a panel's state: whether it shows now.
// A panel opened by something other than a pin or a hover starts from this
// shape, and its own code owns the signal behind `when`.
export type OverlayState = {
  // Whether the panel should be drawn.
  // Flipping it schedules no frame of its own, so whatever flips it asks the
  // renderer for one with `requestOverlayFrame`.
  readonly when: Accessor<boolean>;
};

// Fields naming a pinned panel: one value per field a caller's rules contribute.
export type PinFields = Record<string, string | number | boolean>;

// Contributes fields to a pin, or nothing when the panel cannot be pinned.
//
// A caller's rules are merged in order with later fields winning, so a field
// belongs to exactly one rule, and a caller that wants another value passes its
// own rule after the one it overrides.
// A rule yielding nothing makes the whole panel unpinnable, rather than pinning
// it on the fields the remaining rules contributed.
export type PinRule = (tuiCtx: TuiContext) => PinFields | undefined;

// Pin rule keyed on the session the route shows.
// Leaving a session hides its panel while keeping the pin, so returning to that
// session brings the panel back, and off a session route nothing is pinned.
export function pinPerSession(tuiCtx: TuiContext): PinFields | undefined {
  const route = tuiCtx.ui.router.current();
  return route.type === "session" ? { session: route.sessionID } : undefined;
}

// A pointer event as the anchor handlers read it.
export type AnchorClick = {
  // Button the event reports; only the primary one counts.
  readonly button: number;
};

// Handlers the caller spreads onto the renderable its panel points at.
export type AnchorHandlers = {
  // Pointer entered the renderable.
  readonly onMouseOver: () => void;
  // Pointer left the renderable.
  readonly onMouseOut: () => void;
  // Pointer released a click over the renderable.
  readonly onMouseUp: (event: AnchorClick) => void;
};

// Where a panel's scroll sits, held by the state rather than the panel.
//
// A panel is destroyed and rebuilt whenever its placement or its body changes,
// and a fresh scrollbox always starts at the top; the offset therefore lives with
// the pin, outside the panel, so a panel too tall to fit does not jump to the top
// on every update. The panel reads it when its scrollbox mounts and writes it
// back as the reader scrolls.
export type ScrollMemory = {
  // Top row the panel shows, in rows.
  top: number;
};

// A panel a click can pin open, on top of whether it shows.
export type PopupState = OverlayState & {
  // Ref for the element the panel points at.
  // A pin whose identity no longer matches the anchored element leaves the panel
  // undrawn, which is how a pin outlives the session it belongs to.
  readonly anchor: AnchorRef;
  // Fields naming the panel where it is anchored now, or nothing while no rule
  // names it and a click therefore pins nothing.
  readonly pin: Accessor<PinFields | undefined>;
  // Whether a pin holds the panel open now.
  readonly pinned: Accessor<boolean>;
  // Pins the panel for the identity it has now.
  readonly open: () => void;
  // Drops the pin of the identity it has now.
  readonly close: () => void;
  // Scroll cell of the pin the panel is anchored to now.
  // The pin owns the place, so switching back to a pinned session returns to
  // where its panel was left, and dropping the pin forgets it.
  readonly scroll: Accessor<ScrollMemory>;
};

// A popup whose panel a hover opens as well as a click pins.
export type TooltipState = PopupState & {
  // Handlers for the renderable the panel points at.
  readonly mouseHandlers: AnchorHandlers;
  // Drops a pending close; call from the caller's cleanup.
  readonly dispose: () => void;
};

// Create the visibility and pinning state of one panel.
//
// `pins` defaults to no rules, which leaves the panel unpinnable: `when` alone
// decides what shows, and a click changes nothing.
// Pins live for the process and are never evicted, so a widget keying them per
// session keeps one short entry per session it pinned.
// The scroll place of each pin is kept alongside it, and dropped with the pin.
export function createPopupState(options: {
  // Plugin context, which the pin rules read the route from.
  readonly tuiCtx: TuiContext;
  // Ref for the element the panel points at.
  readonly anchor: AnchorRef;
  // Rules naming the panel's pin fields, in merge order.
  readonly pins?: readonly PinRule[];
  // Whether the panel shows; the pin alone decides when left out.
  readonly when?: Accessor<boolean>;
}): PopupState {
  const pins = options.pins ?? [];

  // Keys of the identities this panel is pinned for.
  // Plain keys rather than the records they came from, so a rule building a fresh
  // record on every read still compares by value.
  const [pinnedKeys, setPinnedKeys] = createSignal<ReadonlySet<string>>(
    new Set(),
  );

  // Where each pinned identity left its panel's scroll.
  // The pin owns the place, so leaving a session and coming back returns to it.
  const scrollByPin = new Map<string, ScrollMemory>();

  // Cell handed out while no pin names the panel.
  // Such a panel is never drawn, so nothing reads or writes it.
  const unpinnedScroll: ScrollMemory = { top: 0 };

  // Scroll cell of the identity the panel is anchored to now, outside the panel
  // so a rebuild does not lose it.
  const scroll: Accessor<ScrollMemory> = () => {
    const key = pinKeyNow();
    if (key === undefined) {
      return unpinnedScroll;
    }
    return scrollByPin.get(key) ?? unpinnedScroll;
  };

  // Fields naming the panel where it is anchored now, or nothing while it cannot
  // be pinned.
  function pinNow(): PinFields | undefined {
    // A panel no rule names has no identity to pin, so a click leaves it shut.
    if (pins.length === 0) {
      return undefined;
    }
    let fields: PinFields = {};
    for (const rule of pins) {
      const contributed = rule(options.tuiCtx);
      if (contributed === undefined) {
        return undefined;
      }
      fields = { ...fields, ...contributed };
    }
    return fields;
  }

  // Key of the identity the panel has now, or nothing while unpinnable.
  function pinKeyNow(): string | undefined {
    const fields = pinNow();
    return fields === undefined ? undefined : pinKeyOf(fields);
  }

  // Whether a pin holds the panel open now.
  const pinned: Accessor<boolean> = () => {
    const key = pinKeyNow();
    return key !== undefined && pinnedKeys().has(key);
  };

  // Pin the panel for the identity it has now.
  // An unpinnable or already pinned panel is left alone, so no frame is asked
  // for.
  function open(): void {
    const key = pinKeyNow();
    if (key === undefined || pinnedKeys().has(key)) {
      return;
    }
    // A panel opened again starts at the top, and the new pin owns the place.
    scrollByPin.set(key, { top: 0 });
    setPinnedKeys((keys) => new Set(keys).add(key));
    requestOverlayFrame(options.tuiCtx);
  }

  // Drop the pin of the identity the panel has now.
  // The pin of another session is kept, so switching back to it shows the panel
  // again.
  function close(): void {
    const key = pinKeyNow();
    if (key === undefined || !pinnedKeys().has(key)) {
      return;
    }
    // Drop the pin's scroll with the pin.
    scrollByPin.delete(key);
    setPinnedKeys((keys) => {
      const next = new Set(keys);
      next.delete(key);
      return next;
    });
    requestOverlayFrame(options.tuiCtx);
  }

  return {
    when: options.when ?? pinned,
    anchor: options.anchor,
    pin: pinNow,
    pinned,
    open,
    close,
    scroll,
  };
}

// Create the hover and click state of one tooltip.
//
// `pins` defaults to no rules, which leaves the panel hover-only: it opens while
// the pointer rests on the anchor and closes after the grace once it leaves.
export function createTooltipState(options: {
  // Plugin context, which the pin rules read the route from.
  readonly tuiCtx: TuiContext;
  // Ref for the element the panel points at.
  readonly anchor: AnchorRef;
  // Rules naming the panel's pin fields, in merge order.
  readonly pins?: readonly PinRule[];
  // Milliseconds the pointer must stay away before a hover closes.
  readonly graceMs?: number;
}): TooltipState {
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
  const popup = createPopupState({
    tuiCtx: options.tuiCtx,
    anchor: options.anchor,
    pins: options.pins,
  });

  const [hovered, setHovered] = createSignal(false);
  // Whether a click just dismissed the panel, so the pointer still resting on the
  // anchor keeps it shut until it leaves and comes back.
  const [dismissed, setDismissed] = createSignal(false);

  // Pending close, so a pointer crossing the anchor's own renderables does not
  // close the panel.
  let closeTimer: ReturnType<typeof setTimeout> | undefined;

  // Ask for the frame that draws or erases the panel: toggling it changes nothing
  // else on screen, so the host has no reason of its own to repaint.
  function repaint(): void {
    requestOverlayFrame(options.tuiCtx);
  }

  // Drop a pending close, so the pointer staying on the anchor keeps the panel.
  function cancelClose(): void {
    if (closeTimer !== undefined) {
      clearTimeout(closeTimer);
      closeTimer = undefined;
    }
  }

  // Close the panel and its pin, dropping the hover behind it.
  // The dismissal keeps the pointer that closed the panel from opening it again,
  // until that pointer really leaves and comes back.
  function close(): void {
    cancelClose();
    popup.close();
    setHovered(false);
    setDismissed(true);
    repaint();
  }

  function handleHoverOver(): void {
    cancelClose();
    setHovered(true);
    repaint();
  }

  function handleHoverOut(): void {
    cancelClose();
    closeTimer = setTimeout(() => {
      closeTimer = undefined;
      setHovered(false);
      // The pointer really left, so the next entry counts as a fresh hover and
      // may open a panel a click dismissal had closed.
      setDismissed(false);
      repaint();
    }, graceMs);
  }

  // A click pins the panel, or dismisses the pinned one.
  // A click on an unpinnable panel changes nothing, so the hover keeps ruling it.
  function handleClick(event: AnchorClick): void {
    if (event.button !== 0) {
      return;
    }
    if (popup.pinned()) {
      close();
      return;
    }
    if (popup.pin() === undefined) {
      return;
    }
    cancelClose();
    setDismissed(false);
    popup.open();
    repaint();
  }

  return {
    when: () => (hovered() && !dismissed()) || popup.pinned(),
    anchor: popup.anchor,
    pin: popup.pin,
    pinned: popup.pinned,
    open: popup.open,
    close,
    scroll: popup.scroll,
    mouseHandlers: {
      onMouseOver: handleHoverOver,
      onMouseOut: handleHoverOut,
      onMouseUp: handleClick,
    },
    dispose: cancelClose,
  };
}

// Key of a pin: its fields sorted by name, so two rules naming the same fields in
// another order produce the same key.
function pinKeyOf(fields: PinFields): string {
  const names = Object.keys(fields).sort();
  return names
    .map((name) => `${name}${PIN_FIELD_ASSIGNMENT}${String(fields[name])}`)
    .join(PIN_FIELD_SEPARATOR);
}
