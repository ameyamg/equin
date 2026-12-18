import { act, Activity } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdScrollRoom } from "../hold-scroll-room";
import { keepInPlace } from "../keep-in-place";
import { scrollChainBy } from "../scroll-chain-by";
import {
  declareLayoutMotion,
  OwnedScrollRoom,
  ScrollOwnedError,
  scrollOwnerOf,
} from "../scroll-owner";

/**
 * jsdom has no layout. Each row is laid out at its `data-y` (content px),
 * 40 px tall unless `data-h` says otherwise; one carrying `data-pinned` is
 * stuck at that screen top whatever the offset (a sticky header). The
 * viewport is 0–200 px on screen. The marker's place in the flow is the
 * content's top: its bottom is its `top` offset, in content coordinates. The
 * scroll height is the further of the content's end and the marker's, and the
 * offset clamps as a browser clamps it.
 */
const VIEW = 200;
const realRect = HTMLElement.prototype.getBoundingClientRect;
let scroller: HTMLDivElement;
let root: Root;
let top = 0;
let content = 0;
/** Offsets the scroller takes: exact, or snapped to whole CSS px as Chrome snaps some. */
let snap = (v: number) => v;
let writes = 0;

function markerOffset(): number {
  const m = scroller.querySelector<HTMLElement>("[data-scroll-room]");
  return m === null ? 0 : parseFloat(m.style.top) || 0;
}

beforeEach(() => {
  scroller = document.createElement("div");
  top = 0;
  content = 800;
  snap = (v) => v;
  writes = 0;
  const height = () => Math.max(VIEW, content, markerOffset());
  const clamp = () => Math.min(top, Math.max(0, height() - VIEW));
  Object.defineProperties(scroller, {
    scrollTop: {
      get: clamp,
      set: (v: number) => {
        writes++;
        top = Math.max(0, snap(v));
      },
    },
    scrollHeight: { get: height },
    clientHeight: { get: () => VIEW },
    offsetHeight: { get: () => VIEW },
    clientTop: { get: () => 0 },
  });
  document.body.append(scroller);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === scroller) return DOMRect.fromRect({ y: 0, height: VIEW });
    if (this.dataset.scrollRoom !== undefined)
      return DOMRect.fromRect({ y: markerOffset() - 1 - clamp(), height: 1 });
    const h = Number(this.dataset.h ?? 40);
    if (this.dataset.pinned !== undefined)
      return DOMRect.fromRect({ y: Number(this.dataset.pinned), height: h });
    const y = this.dataset.y;
    if (y === undefined) return realRect.call(this);
    // `dy`: drawn displaced (a bounce's transform), its layout unmoved.
    const dy = Number(this.dataset.dy ?? 0);
    return DOMRect.fromRect({ y: Number(y) - clamp() + dy, height: h });
  };
  root = createRoot(scroller);
});

afterEach(() => {
  act(() => root.unmount());
  HTMLElement.prototype.getBoundingClientRect = realRect;
  document.body.replaceChildren();
});

const ROWS = Array.from({ length: 20 }, (_, i) => i);

function renderRows(extra?: React.ReactNode): void {
  act(() =>
    root.render(
      <>
        <OwnedScrollRoom />
        {extra}
        {ROWS.map((i) => (
          <div key={i} data-row={i} data-y={i * 40} />
        ))}
      </>,
    ),
  );
}

function row(i: number): HTMLElement {
  return scroller.querySelector<HTMLElement>(`[data-row="${i}"]`)!;
}

/** A primary click: pressed and released where it is, no drag. */
function press(el: Element): void {
  el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
  window.dispatchEvent(new MouseEvent("pointerup", { button: 0 }));
}

/** Rows below `from` move down by `by` (content grew above them), as a mutation. */
async function growAbove(from: number, by: number): Promise<void> {
  for (const i of ROWS)
    if (i >= from) row(i).dataset.y = String(Number(row(i).dataset.y) + by);
  content += by;
  row(from - 1).style.height = `${40 + by}px`;
  // The mutation observer delivers in a microtask; the reconcile runs at once
  // (jsdom has no frame to wait for).
  await act(async () => {
    await Promise.resolve();
  });
}

describe("the scroll owner", () => {
  it("marks its scroller and renders the room marker as its first child", () => {
    renderRows();
    expect(scroller.hasAttribute("data-scroll-owned")).toBe(true);
    expect(scroller.firstElementChild?.hasAttribute("data-scroll-room")).toBe(
      true,
    );
    act(() => root.unmount());
    expect(scroller.hasAttribute("data-scroll-owned")).toBe(false);
    root = createRoot(scroller);
  });

  it("the marker takes no room in the flow: its bottom margin is written, so no sibling-margin class (space-y-*) gives it one", async () => {
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    const marker = scroller.querySelector<HTMLElement>("[data-scroll-room]")!;
    expect(marker.style.marginBottom).toBe("0px");
  });

  it("in a flex column, the marker's bottom margin takes back the row gap", async () => {
    scroller.style.display = "flex";
    scroller.style.flexDirection = "column";
    scroller.style.rowGap = "8px";
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    const marker = scroller.querySelector<HTMLElement>("[data-scroll-room]")!;
    expect(marker.style.marginBottom).toBe("-8px");
  });

  it("keeps a pressed row where it is when content grows above it", async () => {
    top = 300;
    renderRows();
    press(row(10)); // on screen at 100
    expect(scroller.style.overflowAnchor).toBe("none");
    await growAbove(5, 50);
    expect(scroller.scrollTop).toBe(350);
    expect(row(10).getBoundingClientRect().top).toBe(100);
  });

  it("hidden and shown again (<Activity>), the same owner starts fresh and still keeps the press", async () => {
    top = 300;
    const draw = (mode: "visible" | "hidden") =>
      act(() =>
        root.render(
          <Activity mode={mode}>
            <OwnedScrollRoom />
            {ROWS.map((i) => (
              <div key={i} data-row={i} data-y={i * 40} />
            ))}
          </Activity>,
        ),
      );
    draw("visible");
    // Hidden mid-press: the claim and the held press must not survive it.
    press(row(10));
    row(10).dispatchEvent(new Event("pointerdown", { bubbles: true }));
    draw("hidden");
    expect(scroller.hasAttribute("data-scroll-owned")).toBe(false);
    expect(scroller.style.overflowAnchor).toBe("");
    draw("visible");
    expect(scroller.hasAttribute("data-scroll-owned")).toBe(true);
    press(row(10));
    expect(scroller.style.overflowAnchor).toBe("none");
    await growAbove(5, 50);
    expect(scroller.scrollTop).toBe(350);
  });

  it("the scroll the browser makes for typing (the caret kept in view) is the reader's: not undone", async () => {
    top = 300;
    // No press: the anchor is the first row on screen, read at attach.
    renderRows(<input data-y="320" data-field="" />);
    const field = scroller.querySelector<HTMLInputElement>("[data-field]")!;
    field.dispatchEvent(
      new KeyboardEvent("keydown", { key: "a", bubbles: true }),
    );
    // The browser scrolls the caret into view.
    scroller.scrollTop = 340;
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(340);
  });

  it("a write the scroller snaps back is not repeated: a correction that cannot move stops", async () => {
    const dpr = window.devicePixelRatio;
    window.devicePixelRatio = 2;
    try {
      snap = Math.round;
      top = 300;
      renderRows();
      press(row(10));
      await growAbove(5, 50.3); // wants 350.3: 350 is the nearest offset
      expect(scroller.scrollTop).toBe(350);
      const look = async (i: number) => {
        row(2).style.height = `${41 + i}px`;
        await act(async () => {
          await Promise.resolve();
        });
      };
      // The first write moved the offset (300 → 350), so the next look asks
      // for 350.3 once more, and sees it snap back.
      await look(0);
      expect(scroller.scrollTop).toBe(350);
      const after = writes;
      // More looks with nothing changed: no write asks for 350.3 again.
      for (let i = 1; i < 4; i++) await look(i);
      expect(writes).toBe(after);
    } finally {
      window.devicePixelRatio = dpr;
    }
  });

  it("raises the end room before the write: content shrinking at the end does not move the pressed row", async () => {
    top = 600; // at the end: 800 - 200
    renderRows();
    press(row(17)); // on screen at 80
    // Rows 18 and 19 fold away: the content ends at 720 and the offset
    // would clamp to 520.
    content = 720;
    row(18).style.height = "0px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(600);
    expect(row(17).getBoundingClientRect().top).toBe(80);
    expect(markerOffset()).toBeGreaterThanOrEqual(800);
  });

  it("a bounce drawing the content displaced is not content moving: nothing written until it ends", async () => {
    top = 300;
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    press(row(9));
    const before = writes;
    scroller.setAttribute("data-overscroll-bounce", "");
    await growAbove(5, 40);
    expect(writes).toBe(before);
    scroller.removeAttribute("data-overscroll-bounce");
    // The bounce's release puts the layers' styles back: a mutation.
    row(0).style.top = "";
    row(0).style.position = "relative";
    await act(async () => {
      await Promise.resolve();
    });
    expect(row(9).getBoundingClientRect().top).toBe(360 - 300);
  });

  it("a press during a bounce is read once the bounce lets go, never from the displaced drawing", async () => {
    top = 300;
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    const before = writes;
    scroller.setAttribute("data-overscroll-bounce", "");
    for (const i of ROWS) row(i).dataset.dy = "30";
    press(row(9));
    await act(async () => {
      await Promise.resolve();
    });
    expect(writes).toBe(before);
    scroller.removeAttribute("data-overscroll-bounce");
    for (const i of ROWS) delete row(i).dataset.dy;
    row(0).style.position = "relative"; // the release: a mutation
    await act(async () => {
      await Promise.resolve();
    });
    // Anchored where its layout has it: nothing to write.
    expect(row(9).getBoundingClientRect().top).toBe(360 - 300);
    expect(scroller.scrollTop).toBe(300);
  });

  it("moves the content where a pinned anchor went, once", async () => {
    top = 300;
    renderRows(<div data-header="" data-pinned="10" />);
    const header = scroller.querySelector<HTMLElement>("[data-header]")!;
    press(header);
    // It pins up to the top: a move no offset can undo.
    header.dataset.pinned = "0";
    header.style.height = "41px";
    await act(async () => {
      await Promise.resolve();
    });
    // The content came down with it: the header is in the flow where it pinned.
    expect(scroller.scrollTop).toBe(310);
    // The next change writes nothing for it.
    header.style.height = "42px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(310);
  });
});

describe("offset mode: a reload restore held by the owner", () => {
  it("holds the offset as content arrives, until the reader presses — then says so, once", async () => {
    content = 400; // the offset can reach 200 only
    renderRows();
    let ended = 0;
    const release = scrollOwnerOf(row(0)).restore(500, {
      onEnd: () => ended++,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(200);
    expect(scroller.style.overflowAnchor).toBe("none");
    // Content arrives: the offset is reached, then held.
    content = 1000;
    row(19).style.height = "41px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(500);
    expect(ended).toBe(0);
    press(row(13)); // on screen at 20
    expect(ended).toBe(1);
    // The pressed row is kept now, not the offset.
    await growAbove(5, 50);
    expect(scroller.scrollTop).toBe(550);
    expect(row(13).getBoundingClientRect().top).toBe(20);
    release(); // after the end: nothing
    expect(ended).toBe(1);
  });

  it("released before the reader acts, it ends without onEnd and writes nothing more", async () => {
    content = 400;
    renderRows();
    let ended = 0;
    const release = scrollOwnerOf(row(0)).restore(300, {
      onEnd: () => ended++,
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(200);
    release();
    content = 1000;
    row(19).style.height = "41px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(200);
    expect(ended).toBe(0);
  });
});

describe("offset mode: holds that follow one another", () => {
  it("a new hold is not ended by the release of the one before it", async () => {
    content = 400;
    renderRows();
    const owner = scrollOwnerOf(row(0));
    const first = owner.restore(100);
    await act(async () => {
      await Promise.resolve();
    });
    // Released and replaced in one go (the keep's key changed).
    first();
    let ended = 0;
    owner.restore(150, { onEnd: () => ended++ });
    content = 1000;
    row(19).style.height = "41px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(150);
    expect(ended).toBe(0);
  });

  it("the owner going away ends its hold, once", () => {
    content = 400;
    renderRows();
    let ended = 0;
    scrollOwnerOf(row(0)).restore(100, { onEnd: () => ended++ });
    act(() => root.unmount());
    expect(ended).toBe(1);
    root = createRoot(scroller);
  });
});

const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 200));
  });

/** The reader's wheel moves the scroller to `to`. */
async function wheelTo(to: number): Promise<void> {
  scroller.dispatchEvent(new Event("wheel", { bubbles: true }));
  scroller.scrollTop = to;
  scroller.dispatchEvent(new Event("scroll"));
  await act(async () => {
    await Promise.resolve();
  });
}

describe("windowed regions", () => {
  it("a region that does not hold its rows (a windowed table's marker) names them by `at`: a reader drive keeps the first one", async () => {
    // data-table: the window's region is an empty marker at the head of its
    // rows, which are the grid's children beside it.
    act(() =>
      root.render(
        <>
          <OwnedScrollRoom />
          <div data-region data-y={0} data-h={0} />
          {ROWS.map((i) => (
            <div key={i} data-row={i} data-virtual-key={i} data-y={i * 40} />
          ))}
        </>,
      ),
    );
    const region = scroller.querySelector<HTMLElement>("[data-region]")!;
    const located = scrollOwnerOf(region).locate(region, {
      attr: "data-virtual-key",
      at: (key) => {
        const el = scroller.querySelector<HTMLElement>(
          `[data-virtual-key="${key}"]`,
        );
        return el === null ? null : Number(el.dataset.y);
      },
      wrote: () => {},
    });
    await wheelTo(300);
    // Rows above the reader measured larger than estimated, mid-drive.
    await growAbove(5, 50);
    expect(scroller.scrollTop).toBe(350);
    located.release();
  });
});

describe("end mode: the stick-to-bottom follower (plan task 10)", () => {
  it("follows growing content, a press changes nothing, the reader's scroll up parks, jump follows again", async () => {
    renderRows();
    const modes: string[] = [];
    const handle = scrollOwnerOf(row(0)).follow({
      threshold: 50,
      onMode: (m) => modes.push(m),
    });
    expect(modes).toEqual(["following"]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(600);
    content = 900;
    row(19).style.height = "140px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(700);
    press(row(18));
    await settle();
    expect(modes).toEqual(["following"]);
    await wheelTo(400);
    expect(modes.at(-1)).toBe("driving");
    await settle();
    expect(modes.at(-1)).toBe("anchored");
    // Content arriving at the end no longer moves a parked reader.
    content = 1000;
    row(19).style.height = "240px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(400);
    act(() => handle.jump());
    expect(modes.at(-1)).toBe("following");
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(800);
  });

  it("the browser's clamp at the end, its scroll event delivered after a press, is not the reader's: still following", async () => {
    // follower.ts at 2x (task-1797403812-hux9fg): the streaming row settled
    // shorter, the browser clamped the offset (already the end: no write, so
    // it is not `lastWritten`), the press opened the reader window, and the
    // clamp's scroll event — at the next rendering update — read as the
    // reader's. The drive showed the jump button, the viewport shrank, and
    // frames painted 12–37 px short of the end until it settled.
    renderRows();
    const modes: string[] = [];
    scrollOwnerOf(row(0)).follow({
      threshold: 50,
      onMode: (m) => modes.push(m),
    });
    await act(async () => {
      await Promise.resolve();
    });
    content = 900;
    row(19).style.height = "140px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(700);
    // The write's own scroll event, as a browser delivers it: ours.
    scroller.dispatchEvent(new Event("scroll"));
    // The last row settles shorter: the offset clamps to the new end, read
    // by the reconcile its mutation queues.
    content = 880;
    row(19).style.height = "120px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(680);
    press(row(18));
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(modes).toEqual(["following"]);
    // Still the end's: content arriving is followed.
    content = 960;
    row(19).style.height = "200px";
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(760);
  });

  it("a click on content held while the browser clamps — its event after content grew again — is not the reader's: still following", async () => {
    // follower.ts, frames pace: the clamp's event came with the content
    // already regrown (25 px from the end). Read as the reader's under the
    // held press (or in the window it opened), it drove and settled PARKED.
    renderRows();
    const modes: string[] = [];
    scrollOwnerOf(row(0)).follow({
      threshold: 50,
      onMode: (m) => modes.push(m),
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(600);
    scroller.dispatchEvent(new Event("scroll")); // the write's own: ours
    row(18).dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
    );
    // The last row settles shorter (the offset clamps), then the next line
    // lands before the clamp's scroll event is delivered.
    content = 780;
    top = 580;
    content = 805;
    scroller.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new MouseEvent("pointerup", { button: 0 }));
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(modes).toEqual(["following"]);
    row(19).style.height = "65px"; // a mutation: the reconcile looks
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(605);
  });

  for (const [how, pressAndMove] of [
    [
      "a press on the scroller itself (its scrollbar)",
      () =>
        scroller.dispatchEvent(
          new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
        ),
    ],
    [
      "a press on content that drags (drag-select autoscroll)",
      () => {
        row(18).dispatchEvent(
          new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            clientY: 100,
          }),
        );
        window.dispatchEvent(new MouseEvent("pointermove", { clientY: 0 }));
      },
    ],
  ] as const)
    it(`${how} scrolls: its scroll is the reader's, it drives`, async () => {
      renderRows();
      const modes: string[] = [];
      scrollOwnerOf(row(0)).follow({
        threshold: 50,
        onMode: (m) => modes.push(m),
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(scroller.scrollTop).toBe(600);
      pressAndMove();
      scroller.scrollTop = 400;
      scroller.dispatchEvent(new Event("scroll"));
      await act(async () => {
        await Promise.resolve();
      });
      expect(modes.at(-1)).toBe("driving");
      expect(scroller.scrollTop).toBe(400);
      window.dispatchEvent(new MouseEvent("pointerup", { button: 0 }));
    });

  it("joins a held reload restore, parked; the keep giving it up leaves it parked", async () => {
    renderRows();
    const owner = scrollOwnerOf(row(0));
    const release = owner.restore(300);
    const modes: string[] = [];
    owner.follow({ onMode: (m) => modes.push(m) });
    await act(async () => {
      await Promise.resolve();
    });
    expect(modes).toEqual(["anchored"]);
    expect(scroller.scrollTop).toBe(300);
    act(() => release());
    await act(async () => {
      await Promise.resolve();
    });
    // No reader asked for the end: it stays parked where it shows.
    expect(modes).toEqual(["anchored"]);
    expect(scroller.scrollTop).toBe(300);
  });

  it("a second follower on one scroller is a bug, loudly; a stopped one may follow again", () => {
    renderRows();
    const owner = scrollOwnerOf(row(0));
    const first = owner.follow();
    expect(() => owner.follow()).toThrow(/already has a follower/);
    first.stop();
    expect(() => owner.follow()).not.toThrow();
  });
});

describe("a reader scroll whose event comes late (WebKit: at the next rendering update)", () => {
  // Measured in Playwright's WebKit: the wheel is handled with scrollTop
  // already moved, and its scroll event comes at the next rendering update,
  // 300–400 ms later. Judged by wall clock (150 ms) the owner read it as
  // nobody's and undid every notch (task-1797374219-g6rkgs).
  // The clock is faked too, so the wall-clock rule this replaced sees the
  // 400 ms pass (and fails the first assertion).
  let frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  const realRaf = window.requestAnimationFrame;
  const realCaf = window.cancelAnimationFrame;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    frames = new Map();
    window.requestAnimationFrame = (cb) => {
      frames.set(nextFrame, cb);
      return nextFrame++;
    };
    window.cancelAnimationFrame = (id) => {
      frames.delete(id);
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    window.requestAnimationFrame = realRaf;
    window.cancelAnimationFrame = realCaf;
  });

  /** The update's scroll steps (the scroll event), then its frame callbacks. */
  async function renderingUpdate(scrolled: boolean): Promise<void> {
    if (scrolled) scroller.dispatchEvent(new Event("scroll"));
    const due = [...frames.values()];
    frames = new Map();
    for (const cb of due) cb(performance.now());
    await act(async () => {
      await Promise.resolve();
    });
  }

  for (const [input, fire] of [
    [
      "a wheel notch",
      () => scroller.dispatchEvent(new Event("wheel", { bubbles: true })),
    ],
    [
      "a scroll key",
      () =>
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
        ),
    ],
  ] as const)
    it(`${input} then a 400 ms frame: its scroll is the reader's, kept`, async () => {
      top = 100;
      renderRows();
      await act(async () => {
        await Promise.resolve();
      });
      fire();
      scroller.scrollTop = 300;
      vi.advanceTimersByTime(400);
      await renderingUpdate(true);
      expect(scroller.scrollTop).toBe(300);
      // A later scroll nothing explains is still undone.
      vi.advanceTimersByTime(400);
      await renderingUpdate(false);
      scroller.scrollTop = 500;
      await renderingUpdate(true);
      expect(scroller.scrollTop).toBe(300);
    });

  it("following, a clamp at the end inside a gesture's window does not keep the window open", async () => {
    // A clamp the machine ignores (it lands at the end) is no reader
    // scroll: re-arming on it, every clamp of a streaming row extended the
    // window, and a later scroll nobody made read as the reader's.
    renderRows();
    const modes: string[] = [];
    scrollOwnerOf(row(0)).follow({
      threshold: 50,
      onMode: (m) => modes.push(m),
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(600);
    await renderingUpdate(true); // the write's own event: ours
    // A wheel at the end moves nothing, but opens the window.
    scroller.dispatchEvent(new Event("wheel", { bubbles: true }));
    vi.advanceTimersByTime(100);
    content = 780; // the streaming row settles shorter: clamped to 580
    await renderingUpdate(true);
    expect(modes).toEqual(["following"]);
    // Past the wheel's window: a scroll nobody made is put back.
    vi.advanceTimersByTime(100);
    await renderingUpdate(false);
    content = 900;
    top = 400;
    await renderingUpdate(true);
    expect(modes).toEqual(["following"]);
    expect(scroller.scrollTop).toBe(700);
  });
});

describe("the browser's own scrolls the reader asked for", () => {
  it("a focus moving inside (Tab, focus()) arms: the scroll it makes is the reader's", async () => {
    top = 300;
    renderRows(<button data-y="700" data-field="" />);
    await act(async () => {
      await Promise.resolve();
    });
    const field = scroller.querySelector<HTMLElement>("[data-field]")!;
    field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    scroller.scrollTop = 560;
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(560);
  });

  it("a focus() the press itself made (the editor it opened, autofocused, while content grew above the pressed toggle) does not move what was pressed", async () => {
    top = 300;
    renderRows(<div data-y="700" data-field="" contentEditable />);
    await act(async () => {
      await Promise.resolve();
    });
    press(row(10)); // on screen at 100
    // The press's commit: content grows above the row, and the editor it
    // mounted takes the focus — the browser scrolling it into view in the
    // same task, before the owner's reconcile.
    for (const i of ROWS)
      if (i >= 5) row(i).dataset.y = String(Number(row(i).dataset.y) + 80);
    content += 80;
    row(4).style.height = "120px";
    const field = scroller.querySelector<HTMLElement>("[data-field]")!;
    field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    scroller.scrollTop = 312;
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(row(10).getBoundingClientRect().top).toBe(100);
  });

  it("a Tab during a press claim moves the focus the reader's way: its scroll is kept", async () => {
    top = 300;
    renderRows(<div data-y="700" data-field="" tabIndex={0} />);
    await act(async () => {
      await Promise.resolve();
    });
    press(row(10));
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    const field = scroller.querySelector<HTMLElement>("[data-field]")!;
    field.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    scroller.scrollTop = 312;
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(312);
  });

  it("a scroll nothing explains is still undone", async () => {
    top = 300;
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    scroller.scrollTop = 560;
    scroller.dispatchEvent(new Event("scroll"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(scroller.scrollTop).toBe(300);
  });

  it("a fragment navigation to an element inside brings it to the top, announced", async () => {
    renderRows();
    await act(async () => {
      await Promise.resolve();
    });
    // jsdom scrolls nothing: the funnel's scrollTo writes the offset.
    scroller.scrollTo = ((to: ScrollToOptions) => {
      scroller.scrollTop = to.top ?? scroller.scrollTop;
    }) as typeof scroller.scrollTo;
    row(10).id = "r10";
    // jsdom fires `hashchange` for it in a task.
    window.location.hash = "#r10";
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(row(10).getBoundingClientRect().top).toBe(0);
    window.location.hash = "";
  });
});

describe("one writer: the compensators leave an owned scroller alone", () => {
  it("keepInPlace hands its anchor to the owner (an act) and writes nothing itself", async () => {
    top = 300;
    renderRows();
    const before = writes;
    keepInPlace(scroller, row(10), () => {});
    expect(writes).toBe(before);
    await growAbove(5, 50);
    expect(row(10).getBoundingClientRect().top).toBe(100);
  });

  it("scrollChainBy (an unbounded window's reveal) takes an owned link's step as the owner's navigation", () => {
    // An owned scroller bounded only by a max-height, in a shorter clip: the
    // window reveals a row through the chain, and the owned link moves.
    scroller.scrollTo = ((o: ScrollToOptions) => {
      scroller.scrollTop = o.top ?? 0;
    }) as typeof scroller.scrollTo;
    top = 100;
    renderRows();
    expect(() => scrollChainBy([scroller], 150)).not.toThrow();
    expect(scroller.scrollTop).toBe(250);
  });

  it("holdScrollRoom throws ScrollOwnedError", () => {
    renderRows();
    expect(() => holdScrollRoom(scroller, { anchor: row(17) })).toThrow(
      ScrollOwnedError,
    );
  });

  it("a declared layout motion (the fold clock's) has the owner hold the end, with one marker", () => {
    top = 600;
    renderRows();
    const motion = declareLayoutMotion(row(17));
    expect(scroller.querySelectorAll("[data-scroll-room]")).toHaveLength(1);
    // The owner's own room covers the viewport's bottom through the motion.
    expect(markerOffset()).toBe(801);
    expect(scroller.style.overflowAnchor).toBe("none");
    motion.end();
    expect(scroller.scrollTop).toBe(600);
  });
});
