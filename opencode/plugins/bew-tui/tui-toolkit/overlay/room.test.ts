// Tests for the overlay room maths.

import { describe, expect, test } from "bun:test";
import { availableRows, defaultSide } from "./room";
import type { ContainerExtent, Rect } from "./room";

// The area a panel is placed in: the whole terminal for most cases.
const AREA: ContainerExtent = { top: 0, height: 40 };

// An anchor sitting in the middle of the area, on a row with room above.
function makeAnchor(overrides: Partial<Rect> = {}): Rect {
  return { x: 50, y: 20, width: 10, height: 1, ...overrides };
}

describe("defaultSide", () => {
  test("draws above an anchor in the lower half of the area", () => {
    expect(defaultSide(makeAnchor({ y: 25 }), AREA)).toBe("onTop");
  });

  test("draws below an anchor in the upper half of the area", () => {
    expect(defaultSide(makeAnchor({ y: 5 }), AREA)).toBe("onBottom");
  });

  test("draws above an anchor straddling the middle", () => {
    // Rows 19 and 20, whose middle row is the area's own middle row.
    expect(defaultSide(makeAnchor({ y: 19, height: 2 }), AREA)).toBe("onTop");
  });

  test("counts the middle from the area's own top", () => {
    const area: ContainerExtent = { top: 10, height: 20 };

    expect(defaultSide(makeAnchor({ y: 25 }), area)).toBe("onTop");
    expect(defaultSide(makeAnchor({ y: 15 }), area)).toBe("onBottom");
  });
});

describe("availableRows", () => {
  test("leaves the rows above the anchor", () => {
    expect(availableRows(makeAnchor({ y: 20 }), "onTop", AREA)).toBe(20);
  });

  test("leaves the rows below the anchor", () => {
    expect(availableRows(makeAnchor({ y: 20 }), "onBottom", AREA)).toBe(19);
  });

  test("leaves nothing at either edge of the area", () => {
    expect(availableRows(makeAnchor({ y: 0 }), "onTop", AREA)).toBe(0);
    expect(availableRows(makeAnchor({ y: 39 }), "onBottom", AREA)).toBe(0);
  });

  test("counts from the area's own edges", () => {
    const area: ContainerExtent = { top: 5, height: 30 };
    const anchor = makeAnchor({ y: 20 });

    expect(availableRows(anchor, "onTop", area)).toBe(15);
    expect(availableRows(anchor, "onBottom", area)).toBe(14);
  });
});
