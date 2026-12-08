import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTouchMode } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { LONG_PRESS_MS } from "../../core";
import { onFingerPress, type FingerPress } from "../internal/finger-press";
import { installLongPressMenu } from "../internal/long-press-menu";

let el: HTMLElement;
let inner: HTMLElement;
let detach: () => void;
let presses: FingerPress[];
let decide: (press: FingerPress) => void;
/** Every event type that reached the inner element (the page's listener). */
let seen: string[];

function pointer(
  type: string,
  init: { id?: number; kind?: string; button?: number } = {},
): PointerEvent {
  return new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 0,
    pointerId: init.id ?? 1,
    pointerType: init.kind ?? "touch",
    isPrimary: (init.id ?? 1) === 1,
  });
}

function touch(type: string, identifier = 0): TouchEvent {
  const e = new TouchEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "changedTouches", { value: [{ identifier }] });
  return e;
}

beforeEach(() => {
  el = document.createElement("div");
  inner = document.createElement("div");
  el.append(inner);
  document.body.append(el);
  presses = [];
  seen = [];
  decide = (p) => p.watch({});
  for (const type of [
    "pointerdown",
    "pointermove",
    "pointerup",
    "touchstart",
    "touchmove",
    "touchend",
    "mousedown",
    "mousemove",
    "mouseup",
    "click",
    "dblclick",
  ])
    inner.addEventListener(type, () => seen.push(type));
  detach = onFingerPress(el, (p) => {
    presses.push(p);
    decide(p);
  });
});

afterEach(() => {
  detach();
  el.remove();
  setTouchMode("auto");
});

describe("onFingerPress", () => {
  it("hands over a touch and leaves a mouse alone", () => {
    inner.dispatchEvent(pointer("pointerdown"));
    inner.dispatchEvent(pointer("pointerup"));
    inner.dispatchEvent(pointer("pointerdown", { id: 2, kind: "mouse" }));
    inner.dispatchEvent(pointer("pointerdown", { id: 3, kind: "pen" }));
    expect(presses.map((p) => p.down.pointerType)).toEqual(["touch"]);
  });

  it("takes a mouse as a finger in Touch mode, its main button only", () => {
    setTouchMode("on");
    inner.dispatchEvent(pointer("pointerdown", { kind: "mouse", button: 2 }));
    inner.dispatchEvent(pointer("pointerdown", { kind: "mouse" }));
    expect(presses).toHaveLength(1);
    expect(presses[0]!.down.pointerType).toBe("mouse");
  });

  it("follows a watched press without stopping anything", () => {
    const moves: string[] = [];
    decide = (p) =>
      p.watch({
        onMove: (e) => moves.push(e.type),
        onEnd: (e) => moves.push(e.type),
      });
    inner.dispatchEvent(pointer("pointerdown"));
    inner.dispatchEvent(touch("touchstart"));
    inner.dispatchEvent(pointer("pointermove"));
    inner.dispatchEvent(pointer("pointerup"));
    expect(moves).toEqual(["pointermove", "pointerup"]);
    expect(seen).toEqual([
      "pointerdown",
      "touchstart",
      "pointermove",
      "pointerup",
    ]);
  });

  it("owns a touch: its pointer and touch events stop, touches cancelled", () => {
    const ends: string[] = [];
    decide = (p) => {
      p.own({ onEnd: (e) => ends.push(e.type) });
    };
    inner.dispatchEvent(pointer("pointerdown"));
    const start = touch("touchstart");
    inner.dispatchEvent(start);
    inner.dispatchEvent(pointer("pointermove"));
    const move = touch("touchmove");
    inner.dispatchEvent(move);
    inner.dispatchEvent(pointer("pointerup"));
    const end = touch("touchend");
    inner.dispatchEvent(end);
    expect(seen).toEqual([]);
    expect(start.defaultPrevented).toBe(true);
    expect(move.defaultPrevented).toBe(true);
    expect(end.defaultPrevented).toBe(true);
    expect(ends).toEqual(["pointerup"]);
    // The next touch is the page's.
    decide = (p) => p.watch({});
    inner.dispatchEvent(pointer("pointerdown", { id: 2 }));
    inner.dispatchEvent(touch("touchstart", 1));
    expect(seen).toEqual(["pointerdown", "touchstart"]);
  });

  it("owns a mouse finger: its mouse events and the click and dblclick after", () => {
    setTouchMode("on");
    decide = (p) => {
      p.own({});
    };
    inner.dispatchEvent(pointer("pointerdown", { kind: "mouse" }));
    inner.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    inner.dispatchEvent(pointer("pointermove", { kind: "mouse" }));
    inner.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    inner.dispatchEvent(pointer("pointerup", { kind: "mouse" }));
    inner.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    inner.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    inner.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(seen).toEqual([]);
    // Hover after the release is the page's again.
    inner.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
    expect(seen).toEqual(["mousemove"]);
  });

  it("hands a released press back to the page", () => {
    let release = () => {};
    decide = (p) => {
      release = p.own({}).release;
    };
    inner.dispatchEvent(pointer("pointerdown"));
    inner.dispatchEvent(touch("touchstart"));
    release();
    inner.dispatchEvent(pointer("pointermove"));
    inner.dispatchEvent(touch("touchmove"));
    expect(seen).toEqual(["pointermove", "touchmove"]);
  });

  it("stands the long-press menu down under an owned press", () => {
    vi.useFakeTimers();
    const uninstall = installLongPressMenu();
    const menus: Event[] = [];
    inner.addEventListener("contextmenu", (e) => menus.push(e));
    try {
      decide = (p) => {
        p.own({});
      };
      inner.dispatchEvent(pointer("pointerdown"));
      inner.dispatchEvent(touch("touchstart"));
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      expect(menus).toHaveLength(0);
      inner.dispatchEvent(pointer("pointerup"));
      // A watched press still long-presses.
      decide = (p) => p.watch({});
      inner.dispatchEvent(pointer("pointerdown"));
      vi.advanceTimersByTime(LONG_PRESS_MS + 10);
      expect(menus).toHaveLength(1);
    } finally {
      uninstall();
      vi.useRealTimers();
    }
  });

  it("eats a released mouse finger's click only shortly after", () => {
    setTouchMode("on");
    decide = (p) => {
      p.own({});
    };
    inner.dispatchEvent(pointer("pointerdown", { kind: "mouse" }));
    const up = pointer("pointerup", { kind: "mouse" });
    inner.dispatchEvent(up);
    const late = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(late, "timeStamp", { value: up.timeStamp + 5000 });
    inner.dispatchEvent(late);
    expect(seen).toEqual(["click"]);
  });

  it("refuses a decision made after onPress returned", () => {
    inner.dispatchEvent(pointer("pointerdown"));
    expect(() => presses[0]!.own({})).toThrow(/inside onPress/);
  });
});
