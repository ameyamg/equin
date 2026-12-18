import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { afterLayout } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  manualPhase,
  MAX_PASSES,
} from "@plugins/primitives/plugins/dom/plugins/after-layout/web/testing";

/**
 * The after-layout phase as the browser runs it, which jsdom does not (its
 * reads run at once, where they are queued): every read queued for the
 * frame runs in a pass — all its reads, THEN the writes they returned — and
 * a read queued during a pass runs in the next one, still before paint.
 * Two owners reading in one pass read the same layout. The module's own
 * drain, run when the test says (`phase()`).
 */
let manual: ReturnType<typeof manualPhase>;
const phase = (): void => manual.runPhase();

const { declareLayoutMotion, OwnedScrollRoom } =
  await import("../scroll-owner");

/**
 * jsdom has no layout. A box carrying `data-y` is laid out at that content
 * offset inside the nearest element carrying `data-mock-scroller` (its
 * `data-h` tall, 40 by default); a scroller's screen top is its own `data-y`
 * in the scroller around it, less that one's offset — the outermost at 0.
 * Each scroller shows `VIEW` px; its scroll height is the further of its
 * content's end (`data-end`) and its room marker's, its offset clamped as a
 * browser clamps it.
 */
const VIEW = 300;
const realRect = HTMLElement.prototype.getBoundingClientRect;
const offsets = new WeakMap<Element, number>();
let outer: HTMLDivElement;
let root: Root;

function markerOffset(s: Element): number {
  const m = [...s.children].find(
    (c): c is HTMLElement =>
      c instanceof HTMLElement && c.dataset.scrollRoom !== undefined,
  );
  return m === undefined ? 0 : parseFloat(m.style.top) || 0;
}

function mockScroller(s: HTMLDivElement): void {
  s.dataset.mockScroller = "";
  const height = () =>
    Math.max(VIEW, Number(s.dataset.end ?? 0), markerOffset(s));
  const clamp = () =>
    Math.min(offsets.get(s) ?? 0, Math.max(0, height() - VIEW));
  Object.defineProperties(s, {
    scrollTop: {
      get: clamp,
      set: (v: number) => offsets.set(s, Math.max(0, v)),
    },
    scrollHeight: { get: height },
    clientHeight: { get: () => VIEW },
    offsetHeight: { get: () => VIEW },
    clientTop: { get: () => 0 },
  });
}

function screenTop(el: Element): number {
  const s = el.parentElement?.closest<HTMLElement>("[data-mock-scroller]");
  if (!s) return 0;
  const y =
    el instanceof HTMLElement && el.dataset.scrollRoom !== undefined
      ? markerOffset(s) - 1
      : Number((el as HTMLElement).dataset.y ?? 0);
  return screenTop(s) + y - s.scrollTop;
}

beforeEach(() => {
  manual = manualPhase();
  outer = document.createElement("div");
  mockScroller(outer);
  outer.dataset.end = String(VIEW);
  document.body.append(outer);
  root = createRoot(outer);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === outer) return DOMRect.fromRect({ y: 0, height: VIEW });
    if (this.dataset.y === undefined && this.dataset.scrollRoom === undefined)
      return realRect.call(this);
    const h =
      this.dataset.scrollRoom !== undefined ? 1 : Number(this.dataset.h ?? 40);
    return DOMRect.fromRect({ y: screenTop(this), height: h });
  };
});

afterEach(() => {
  act(() => root.unmount());
  HTMLElement.prototype.getBoundingClientRect = realRect;
  document.body.replaceChildren();
  manual.restore();
});

/**
 * The stage (`outer`) holding a `spacer` px block, then the thread: an
 * owned scroller as tall as the view, holding a block (`block` px) and the
 * pressed button under it, scrolled to `innerTop`. `box`: the thread is
 * styled to scroll, so while it overflows the stage's owner keeps it as one
 * box (`actedBox`); else the stage's owner keeps the button itself. Returns
 * the thread, its block, the spacer and the button, once both owners have
 * attached and the button was pressed.
 */
async function mountPressed(o: {
  spacer: number;
  block: number;
  outerTop: number;
  innerTop?: number;
  box?: boolean;
}) {
  outer.dataset.end = String(o.spacer + VIEW);
  offsets.set(outer, o.outerTop);
  let inner: HTMLDivElement | null = null;
  // The button is a keyed row (`data-row-key`); a new `gen` re-creates it,
  // a twin under the same key, where the block now ends.
  const tree = (gen: number, buttonY: number) => (
    <>
      <OwnedScrollRoom />
      <div data-spacer="" data-y="0" data-h={o.spacer} />
      <div
        ref={(el) => {
          if (el === null || el === inner) return;
          inner = el;
          mockScroller(el);
          offsets.set(el, o.innerTop ?? 0);
        }}
        style={o.box === true ? { overflowY: "auto" } : undefined}
        data-y={o.spacer}
        data-h={VIEW}
        data-end={o.block + 40}
      >
        <OwnedScrollRoom />
        <div data-block="" data-y="0" data-h={o.block} />
        <button key={gen} data-row-key="b" data-y={buttonY} />
      </div>
    </>
  );
  act(() => root.render(tree(0, o.block)));
  await act(async () => {
    await Promise.resolve();
    phase();
  });
  const thread = inner as unknown as HTMLDivElement;
  expect(thread.hasAttribute("data-scroll-owned")).toBe(true);
  expect(outer.hasAttribute("data-scroll-owned")).toBe(true);
  const button = thread.querySelector("button")!;
  const block = thread.querySelector<HTMLElement>("[data-block]")!;
  const spacer = outer.querySelector<HTMLElement>("[data-spacer]")!;
  button.dispatchEvent(
    new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
  );
  window.dispatchEvent(new MouseEvent("pointerup", { button: 0 }));
  await act(async () => {
    await Promise.resolve();
    phase();
  });
  const recreate = (gen: number): void =>
    act(() => root.render(tree(gen, Number(block.dataset.h))));
  return { thread, block, spacer, button, recreate };
}

/** The block becomes `h` px tall: the button follows it inside the thread. */
function resize(
  { thread, block, button }: Awaited<ReturnType<typeof mountPressed>>,
  h: number,
): void {
  block.dataset.h = String(h);
  block.style.height = `${h}px`;
  button.dataset.y = String(h);
  thread.dataset.end = String(h + 40);
}

describe("nested owned scrollers", () => {
  it("what the reader pressed inside a scroller too short to scroll is kept once, by its own owner first, as far as its content reaches", async () => {
    // Mail's thread, too short to scroll, in the owned exhibit stage: the
    // block above the pressed "…" grows by 228 px (the quoted history
    // unfolding), queued through the mutation — the stage's owner first.
    // The thread's content now ends at 368: it scrolls to that end (68),
    // and the "…" comes down by the 160 px no offset reaches.
    const m = await mountPressed({ spacer: 0, block: 100, outerTop: 0 });
    expect(m.button.getBoundingClientRect().top).toBe(100);
    resize(m, 328);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(260);
    // Kept by the thread's owner; the stage's, keeping the button inside
    // the thread, read after it and found nothing it could scroll by.
    expect(m.thread.scrollTop).toBe(68);
    expect(outer.scrollTop).toBe(0);
  });

  it("the same when the thread's owner is queued first (a fold's declared motion walks up from its box)", async () => {
    const m = await mountPressed({ spacer: 0, block: 100, outerTop: 0 });
    let motion: { end(): void } | null = null;
    act(() => {
      motion = declareLayoutMotion(m.block);
    });
    resize(m, 328);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(260);
    expect(m.thread.scrollTop).toBe(68);
    expect(outer.scrollTop).toBe(0);
    act(() => motion!.end());
  });

  it("a scroller that overflows, moved down the screen by a header growing above it, is kept once, as one box", async () => {
    // Places' tag tree under its filter header: a pick adds a 28 px row
    // above the tree's scroller. The stage's owner keeps the tree as one
    // box; the tree's owner sees its viewport move by as much and must not
    // keep the row a second time (both scrolled 28 px: tag-sidebar-pick).
    const m = await mountPressed({
      spacer: 0,
      block: 400,
      outerTop: 0,
      innerTop: 140,
      box: true,
    });
    expect(m.button.getBoundingClientRect().top).toBe(260);
    // Both owners are pending in the phase (motion inside the tree).
    let motion: { end(): void } | null = null;
    act(() => {
      motion = declareLayoutMotion(m.block);
    });
    m.spacer.dataset.h = "28";
    m.spacer.style.height = "28px";
    m.thread.dataset.y = "28";
    outer.dataset.end = String(28 + VIEW);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(260);
    // Kept by the stage's owner, as the box it is; the tree's, reading
    // after it, found its viewport where it was.
    expect(outer.scrollTop).toBe(28);
    expect(m.thread.scrollTop).toBe(140);
    act(() => motion!.end());
  });

  it("the pressed row re-created by its key while the block above it grows is still kept once", async () => {
    // The stage's owner keeps the pressed row, found again by its key once
    // the element it held was replaced: it is still inside the thread, so
    // the stage's owner still waits for the thread's (it did not: both
    // corrected, the button 228 px up).
    const m = await mountPressed({ spacer: 0, block: 100, outerTop: 0 });
    let motion: { end(): void } | null = null;
    act(() => {
      motion = declareLayoutMotion(m.block);
    });
    resize(m, 328);
    m.recreate(1);
    const twin = m.thread.querySelector("button")!;
    expect(twin).not.toBe(m.button);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(twin.getBoundingClientRect().top).toBe(260);
    expect(m.thread.scrollTop).toBe(68);
    expect(outer.scrollTop).toBe(0);
    act(() => motion!.end());
  });

  it("what the thread's owner cannot keep (a shrink above, the thread at 0) the stage's owner keeps", async () => {
    // The stage scrolled by 100, the thread at its top: the block above
    // the pressed button shrinks by 50, and the thread has nothing to
    // scroll back by.
    const m = await mountPressed({ spacer: 100, block: 100, outerTop: 100 });
    expect(m.button.getBoundingClientRect().top).toBe(100);
    resize(m, 50);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(100);
    expect(m.thread.scrollTop).toBe(0);
    expect(outer.scrollTop).toBe(50);
  });
});

/**
 * A phase that loops: a read re-queues itself every pass until after-layout
 * gives up at MAX_PASSES and drops whatever is queued then. `atLast` runs in
 * the last pass that still runs, so what it queues is dropped.
 */
function loopingPhase(atLast: () => void): void {
  let pass = 0;
  const loop = (): void => {
    pass++;
    if (pass === MAX_PASSES) atLast();
    afterLayout(loop);
  };
  afterLayout(loop);
  expect(phase).toThrow(/after 50 passes .* dropped/);
}

describe("an owner whose read a looping phase dropped", () => {
  // task-1797581097-hmd0wf: the owner kept its own "my read is queued" flag,
  // which only the read running cleared; a dropped read left it set, and
  // every later trigger returned early — that scroller was never corrected
  // again until the page reloaded.
  it("corrects again at its next trigger (one owner)", async () => {
    const m = await mountPressed({ spacer: 100, block: 100, outerTop: 100 });
    const spacer = outer.querySelector<HTMLElement>('[data-y="0"]')!;
    let motion: { end(): void } | null = null;
    act(() =>
      loopingPhase(() => {
        // Queues the stage's owner only: the spacer is not in the thread.
        motion = declareLayoutMotion(spacer);
      }),
    );
    act(() => motion!.end());
    // The next trigger: the block above the pressed button shrinks, the
    // thread at 0 — the stage's owner keeps it.
    resize(m, 50);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(100);
    expect(outer.scrollTop).toBe(50);
  });

  it("corrects again at its next trigger (two nested owners, both dropped)", async () => {
    const m = await mountPressed({ spacer: 0, block: 100, outerTop: 0 });
    let motion: { end(): void } | null = null;
    act(() =>
      loopingPhase(() => {
        // Walks up from the block: queues the thread's owner and the stage's.
        motion = declareLayoutMotion(m.block);
      }),
    );
    act(() => motion!.end());
    resize(m, 328);
    await act(async () => {
      await Promise.resolve();
      phase();
    });
    expect(m.button.getBoundingClientRect().top).toBe(260);
    expect(m.thread.scrollTop).toBe(68);
    expect(outer.scrollTop).toBe(0);
  });
});
