import { describe, expect, test } from "bun:test";
import { createTouchOwnership, PULL_SLOP } from "./touch-owner";

const yes = () => true;
const no = () => false;

describe("touch ownership", () => {
  test("a downward first movement from a pullable start is a pull", () => {
    const o = createTouchOwnership();
    o.start(100, 100, false);
    expect(o.move(100, 103, false, yes)).toBe("undecided");
    expect(o.move(100, 100 + PULL_SLOP, false, yes)).toBe("pull");
  });

  test("a scroll that reaches the top mid-gesture never becomes a pull", () => {
    const o = createTouchOwnership();
    o.start(100, 100, false);
    // The list still had room upward when the touch decided.
    expect(o.move(100, 120, false, no)).toBe("other");
    // Later moves, the list now at its top: still not a pull.
    let asked = false;
    expect(
      o.move(100, 300, false, () => {
        asked = true;
        return true;
      }),
    ).toBe("other");
    expect(asked).toBe(false);
  });

  test("an upward or sideways first movement is never a pull", () => {
    const o = createTouchOwnership();
    o.start(100, 100, false);
    expect(o.move(100, 80, false, yes)).toBe("other");
    o.end();
    o.start(100, 100, false);
    expect(o.move(130, 110, false, yes)).toBe("other");
  });

  test("a touch something else held is never a pull", () => {
    const o = createTouchOwnership();
    o.start(100, 100, true); // its start was cancelled
    expect(o.move(100, 200, false, yes)).toBe("other");
    o.end();
    o.start(100, 100, false);
    expect(o.move(100, 102, true, yes)).toBe("other"); // a swipe held a move
    expect(o.move(100, 200, false, yes)).toBe("other");
  });

  test("a second finger ends any pull decision", () => {
    const o = createTouchOwnership();
    o.start(100, 100, false);
    o.multi();
    expect(o.move(100, 200, false, yes)).toBe("other");
  });

  test("each touch decides afresh", () => {
    const o = createTouchOwnership();
    o.start(100, 100, false);
    expect(o.move(100, 200, false, no)).toBe("other");
    o.end();
    o.start(100, 100, false);
    expect(o.move(100, 200, false, yes)).toBe("pull");
  });
});
