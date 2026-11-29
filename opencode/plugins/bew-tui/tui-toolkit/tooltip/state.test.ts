// Tests for the popup and tooltip state.

import { describe, expect, jest, test } from "bun:test";
import type { Context } from "@opencode/plugin/tui/context";
import type { AnchorRef } from "./anchor";
import { createPopupState, createTooltipState, pinPerSession } from "./state";

// An anchor that never resolves: these tests exercise the state, not placement.
const NO_ANCHOR: AnchorRef = () => undefined;

// Plugin context stub: the session its route shows, and how many frames the
// state asked for.
function fakePluginContext(route: () => unknown): {
  readonly pluginCtx: Context;
  readonly frameCount: () => number;
} {
  let frames = 0;
  const pluginCtx = {
    ui: { router: { current: route } },
    renderer: {
      requestRender: () => {
        frames += 1;
      },
    },
  } as unknown as Context;
  return { pluginCtx, frameCount: () => frames };
}

// Route that reports the session a test switches to, or another route while it
// is set to nothing.
function sessionRoute(onScreen: { sessionID: string | undefined }) {
  return () =>
    onScreen.sessionID === undefined
      ? { type: "home" }
      : { type: "session", sessionID: onScreen.sessionID };
}

describe("createPopupState", () => {
  test("leaves a panel with no rule unpinnable", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    const state = createPopupState({ pluginCtx, anchor: NO_ANCHOR });

    expect(state.pin()).toBeUndefined();
    state.open();
    expect(state.pinned()).toBe(false);
  });

  test("merges rules in order with later fields winning", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [() => ({ session: "a", group: "session" }), () => ({ group: "context" })],
    });

    expect(state.pin()).toEqual({ session: "a", group: "context" });
  });

  test("makes the panel unpinnable when a rule declines it", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [() => undefined, () => ({ session: "a" })],
    });

    expect(state.pin()).toBeUndefined();
    state.open();
    expect(state.pinned()).toBe(false);
  });

  test("pins only the session on screen", () => {
    const onScreen: { sessionID: string | undefined } = { sessionID: "a" };
    const { pluginCtx } = fakePluginContext(sessionRoute(onScreen));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });

    state.open();
    expect(state.pinned()).toBe(true);

    onScreen.sessionID = "b";
    expect(state.pinned()).toBe(false);

    onScreen.sessionID = "a";
    expect(state.pinned()).toBe(true);
  });

  test("closes only the pin of the session on screen", () => {
    const onScreen: { sessionID: string | undefined } = { sessionID: "a" };
    const { pluginCtx } = fakePluginContext(sessionRoute(onScreen));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });

    state.open();
    onScreen.sessionID = "b";
    state.open();
    state.close();
    expect(state.pinned()).toBe(false);

    onScreen.sessionID = "a";
    expect(state.pinned()).toBe(true);
  });

  test("pins nothing off a session route", () => {
    const onScreen: { sessionID: string | undefined } = { sessionID: undefined };
    const { pluginCtx } = fakePluginContext(sessionRoute(onScreen));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });

    state.open();
    expect(state.pinned()).toBe(false);
  });

  test("follows a pin rebuilt with the same field values", () => {
    const onScreen: { sessionID: string | undefined; swapped: boolean } = {
      sessionID: "a",
      swapped: false,
    };
    const { pluginCtx } = fakePluginContext(sessionRoute(onScreen));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [
        // A fresh record per read, with its fields listed in another order once
        // the test swaps them.
        () => {
          const session = onScreen.sessionID as string;
          return onScreen.swapped
            ? { session, group: "session" }
            : { group: "session", session };
        },
      ],
    });

    state.open();
    onScreen.swapped = true;
    expect(state.pinned()).toBe(true);
  });

  test("defaults when to the pin", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });

    expect(state.when()).toBe(false);
    state.open();
    expect(state.when()).toBe(true);
  });

  test("keeps a caller's when", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    let visible = false;
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
      when: () => visible,
    });

    state.open();
    expect(state.when()).toBe(false);
    visible = true;
    expect(state.when()).toBe(true);
  });

  test("asks for a frame only when a pin changes", () => {
    const { pluginCtx, frameCount } = fakePluginContext(
      sessionRoute({ sessionID: "a" }),
    );
    const state = createPopupState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });

    state.open();
    expect(frameCount()).toBe(1);
    state.open();
    expect(frameCount()).toBe(1);
    state.close();
    expect(frameCount()).toBe(2);
    state.close();
    expect(frameCount()).toBe(2);
  });
});

describe("createTooltipState", () => {
  // A tooltip whose pin a click takes on the session on screen.
  function tooltipState(onScreen: { sessionID: string | undefined }) {
    const { pluginCtx, frameCount } = fakePluginContext(sessionRoute(onScreen));
    const state = createTooltipState({
      pluginCtx,
      anchor: NO_ANCHOR,
      pins: [pinPerSession],
    });
    return { state, frameCount };
  }

  test("opens on hover and closes after the grace", () => {
    jest.useFakeTimers();
    const { state } = tooltipState({ sessionID: "a" });

    state.mouseHandlers.onMouseOver();
    expect(state.when()).toBe(true);

    state.mouseHandlers.onMouseOut();
    expect(state.when()).toBe(true);
    jest.advanceTimersByTime(150);
    expect(state.when()).toBe(false);

    jest.useRealTimers();
  });

  test("pins on click and dismisses on the next one", () => {
    jest.useFakeTimers();
    const { state } = tooltipState({ sessionID: "a" });

    state.mouseHandlers.onMouseOver();
    state.mouseHandlers.onMouseUp({ button: 0 });
    expect(state.pinned()).toBe(true);

    // The hover leaving does not close a pinned panel.
    state.mouseHandlers.onMouseOut();
    jest.advanceTimersByTime(150);
    expect(state.when()).toBe(true);

    state.mouseHandlers.onMouseUp({ button: 0 });
    expect(state.pinned()).toBe(false);
    expect(state.when()).toBe(false);

    jest.useRealTimers();
  });

  test("keeps a dismissed panel shut until the pointer leaves and returns", () => {
    jest.useFakeTimers();
    const { state } = tooltipState({ sessionID: "a" });

    state.mouseHandlers.onMouseOver();
    state.mouseHandlers.onMouseUp({ button: 0 });
    state.mouseHandlers.onMouseUp({ button: 0 });

    state.mouseHandlers.onMouseOver();
    expect(state.when()).toBe(false);

    state.mouseHandlers.onMouseOut();
    jest.advanceTimersByTime(150);
    state.mouseHandlers.onMouseOver();
    expect(state.when()).toBe(true);

    jest.useRealTimers();
  });

  test("ignores buttons other than the primary", () => {
    const { state } = tooltipState({ sessionID: "a" });

    state.mouseHandlers.onMouseUp({ button: 2 });
    expect(state.pinned()).toBe(false);
  });

  test("stays hover-only while unpinnable", () => {
    const { pluginCtx } = fakePluginContext(sessionRoute({ sessionID: "a" }));
    const state = createTooltipState({ pluginCtx, anchor: NO_ANCHOR });

    state.mouseHandlers.onMouseOver();
    state.mouseHandlers.onMouseUp({ button: 0 });
    expect(state.pinned()).toBe(false);
    expect(state.when()).toBe(true);
  });

  test("drops a pending close on dispose", () => {
    jest.useFakeTimers();
    const { state } = tooltipState({ sessionID: "a" });

    state.mouseHandlers.onMouseOver();
    state.mouseHandlers.onMouseOut();
    state.dispose();
    jest.advanceTimersByTime(150);
    expect(state.when()).toBe(true);

    jest.useRealTimers();
  });
});
