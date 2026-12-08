import { describe, expect, it } from "bun:test";
import { assertViewerActions, matchActionShortcut } from "./action-shortcuts";

const key = (
  k: string,
  mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, ...mods });

describe("assertViewerActions", () => {
  it("accepts free keys and actions without one", () => {
    expect(() =>
      assertViewerActions(
        [
          { id: "iterate", shortcut: "e" },
          { id: "remix", shortcut: "r" },
          { id: "plain" },
        ],
        { details: true },
      ),
    ).not.toThrow();
  });
  it("refuses a key the viewer answers", () => {
    expect(() =>
      assertViewerActions([{ id: "x", shortcut: "G" }], { details: false }),
    ).toThrow(/Grid of every image/);
    expect(() =>
      assertViewerActions([{ id: "x", shortcut: "+" }], { details: false }),
    ).toThrow(/Zoom in/);
  });
  it("refuses I only where the viewer has a details panel", () => {
    expect(() =>
      assertViewerActions([{ id: "x", shortcut: "i" }], { details: false }),
    ).not.toThrow();
    expect(() =>
      assertViewerActions([{ id: "x", shortcut: "i" }], { details: true }),
    ).toThrow(/Details panel/);
  });
  it("does not count ⌘C: a plain C is free", () => {
    expect(() =>
      assertViewerActions([{ id: "x", shortcut: "c" }], { details: false }),
    ).not.toThrow();
  });
  it("refuses two actions on one key, whatever the case", () => {
    expect(() =>
      assertViewerActions(
        [
          { id: "a", shortcut: "e" },
          { id: "b", shortcut: "E" },
        ],
        { details: false },
      ),
    ).toThrow(/"a" and "b"/);
  });
  it("refuses a shortcut that is not one printable key", () => {
    for (const shortcut of ["", " ", "ab", "Enter"]) {
      expect(() =>
        assertViewerActions([{ id: "x", shortcut }], { details: false }),
      ).toThrow(/one printable key/);
    }
  });
});

describe("assertViewerActions, beyond shortcuts", () => {
  it("refuses two actions with one id", () => {
    expect(() =>
      assertViewerActions([{ id: "a" }, { id: "a" }], { details: false }),
    ).toThrow(/two actions have the id "a"/);
  });
  it("refuses more than one primary action", () => {
    expect(() =>
      assertViewerActions(
        [
          { id: "a", emphasis: "primary" },
          { id: "b", emphasis: "primary" },
        ],
        { details: false },
      ),
    ).toThrow(/at most one/);
  });
});

describe("matchActionShortcut", () => {
  const actions = [{ id: "iterate", shortcut: "e" }, { id: "remix" }];
  it("matches the key in either case", () => {
    expect(matchActionShortcut(key("e"), actions)).toBe("iterate");
    expect(matchActionShortcut(key("E"), actions)).toBe("iterate");
  });
  it("ignores the key with a modifier, and keys no action has", () => {
    expect(
      matchActionShortcut(key("e", { metaKey: true }), actions),
    ).toBeUndefined();
    expect(
      matchActionShortcut(key("e", { altKey: true }), actions),
    ).toBeUndefined();
    expect(matchActionShortcut(key("x"), actions)).toBeUndefined();
  });
});
