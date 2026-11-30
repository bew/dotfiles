// Tests for the panel's frame arithmetic.

import { describe, expect, test } from "bun:test";
import {
  bodyWidthFor,
  panelBoxFor,
  panelFrameRows,
  panelHasHeader,
  panelHeightFor,
  panelWidthFor,
} from "./metrics";

describe("panelHasHeader", () => {
  test("a title alone spends the band", () => {
    expect(panelHasHeader("branch", undefined)).toBe(true);
  });

  test("a close control alone spends it too", () => {
    expect(panelHasHeader(undefined, () => {})).toBe(true);
  });

  test("neither leaves the panel without a band", () => {
    expect(panelHasHeader(undefined, undefined)).toBe(false);
  });
});

describe("bodyWidthFor", () => {
  test("takes the padding off both sides", () => {
    expect(bodyWidthFor(20)).toBe(18);
  });

  test("never offers fewer than one cell", () => {
    expect(bodyWidthFor(2)).toBe(1);
    expect(bodyWidthFor(0)).toBe(1);
  });
});

describe("panelWidthFor", () => {
  test("pays the padding on both sides", () => {
    expect(panelWidthFor(18)).toBe(20);
  });

  test("counts an empty body as one cell", () => {
    expect(panelWidthFor(0)).toBe(3);
  });
});

describe("panelFrameRows", () => {
  test("spends the two cap rows alone", () => {
    expect(panelFrameRows(undefined, undefined)).toBe(2);
  });

  test("adds the header band", () => {
    expect(panelFrameRows("branch", undefined)).toBe(3);
  });
});

describe("panelHeightFor", () => {
  test("gives the body all its rows when the room allows", () => {
    expect(panelHeightFor(5, 40, undefined, undefined)).toBe(7);
  });

  test("cuts the body to the room its side leaves", () => {
    expect(panelHeightFor(10, 8, undefined, undefined)).toBe(8);
  });

  test("keeps the readability floor over a cramped anchor", () => {
    expect(panelHeightFor(10, 1, undefined, undefined)).toBe(4);
  });

  test("counts the header row in the floor", () => {
    expect(panelHeightFor(10, 1, "branch", undefined)).toBe(5);
  });

  test("does not grow a body smaller than the floor", () => {
    expect(panelHeightFor(1, 1, undefined, undefined)).toBe(3);
  });
});

describe("panelBoxFor", () => {
  test("adds the padding to the width the body asks for", () => {
    const box = panelBoxFor(
      { width: 10, bodyRows: 5 },
      { maxWidth: 40, room: 40 },
      undefined,
    );
    expect(box).toEqual({ width: 12, height: 7 });
  });

  test("narrows the panel to the cells the placement offers", () => {
    const box = panelBoxFor(
      { width: 10, bodyRows: 5 },
      { maxWidth: 6, room: 40 },
      undefined,
    );
    expect(box.width).toBe(6);
  });

  test("cuts the height to the room and counts a header band", () => {
    const box = panelBoxFor(
      { width: 10, bodyRows: 10, title: "GIT INFO" },
      { maxWidth: 40, room: 6 },
      undefined,
    );
    expect(box.height).toBe(6);
  });
});
