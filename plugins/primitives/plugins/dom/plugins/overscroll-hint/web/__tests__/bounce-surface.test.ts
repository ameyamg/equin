import { afterEach, describe, expect, it } from "vitest";
import { lockSurface } from "../internal/bounce-surface";

afterEach(() => {
  document.body.replaceChildren();
});

/** A scroller whose first child is a scroll room marker, then content. */
function surface(): {
  el: HTMLElement;
  room: HTMLElement;
  content: HTMLElement;
} {
  const el = document.createElement("div");
  const room = document.createElement("div");
  room.setAttribute("data-scroll-room", "");
  room.style.position = "relative";
  const content = document.createElement("div");
  el.append(room, content);
  document.body.append(el);
  return { el, room, content };
}

describe("lockSurface", () => {
  it("never moves a scroll room marker: its holder writes its top (Mail's Inbox, 354 px at the end)", () => {
    const { el, room, content } = surface();
    // A pull at the start (no end anchor needed in jsdom, which has no layout).
    const bounce = lockSurface(el, "y", -40)!;
    expect(bounce).not.toBeNull();
    bounce.draw(12);
    expect(content.style.top).toBe("12px");
    expect(room.style.top).toBe("");
    expect(room.childElementCount).toBe(0);
    bounce.release();
    expect(content.style.top).toBe("");
  });

  it("a surface holding only a room marker has nothing to move", () => {
    const el = document.createElement("div");
    const room = document.createElement("div");
    room.setAttribute("data-scroll-room", "");
    el.append(room);
    document.body.append(el);
    expect(lockSurface(el, "y", -40)).toBeNull();
  });

  it("marks the surface while it draws its content displaced, and clears it on release", () => {
    const { el } = surface();
    const bounce = lockSurface(el, "y", -40)!;
    expect(el.hasAttribute("data-overscroll-bounce")).toBe(true);
    bounce.draw(8);
    bounce.release();
    expect(el.hasAttribute("data-overscroll-bounce")).toBe(false);
  });
});
