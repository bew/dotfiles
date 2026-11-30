// Tests for the git-schedule formatting.

import { describe, expect, test } from "bun:test";
import { formatDuration, formatInterval } from "./git-schedule";

describe("formatInterval", () => {
  test("words the poll floor in seconds", () => {
    expect(formatInterval(3000)).toBe("3s");
  });

  test("words a sub-minute interval in seconds", () => {
    expect(formatInterval(45_000)).toBe("45s");
  });

  test("words a whole minute in minutes", () => {
    expect(formatInterval(60_000)).toBe("1m");
  });

  test("words a minute and a half in both units", () => {
    expect(formatInterval(90_000)).toBe("1m30s");
  });

  test("words the poll ceiling in minutes", () => {
    expect(formatInterval(180_000)).toBe("3m");
  });
});

describe("formatDuration", () => {
  test("words a sub-second run in milliseconds", () => {
    expect(formatDuration(850)).toBe("850ms");
  });

  test("words a run of about a second with one decimal", () => {
    expect(formatDuration(1250)).toBe("1.3s");
  });

  test("words a slow run in seconds", () => {
    expect(formatDuration(12_000)).toBe("12.0s");
  });

  test("words a run past a minute like an interval", () => {
    expect(formatDuration(90_000)).toBe("1m30s");
  });
});
