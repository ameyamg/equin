import { describe, expect, test } from "bun:test";
import {
  afterWrite,
  chooseAnchor,
  END_SLACK_PX,
  followModeOf,
  holdsClaim,
  initialOwnerState,
  PRESS_CLAIM_CAP_MS,
  reconcile,
  step,
  type AnchorPosition,
  type Candidate,
  type Frame,
  type Geometry,
  type Intent,
  type Reconciled,
  type OwnerState,
  type Sight,
} from "./scroll-owner-machine";

type S = OwnerState<string>;

const geo = (p: Partial<Geometry> = {}): Geometry => ({
  scrollTop: 500,
  viewportHeight: 800,
  scrollHeight: 3000,
  contentEnd: p.scrollHeight ?? 3000,
  devicePixelRatio: 1,
  ...p,
});

const cand = (
  ref: string,
  top: number,
  before?: [string, number],
): Candidate<string> => ({
  el: { ref, top, bottom: top + 40 },
  before: before
    ? { ref: before[0], top: before[1], bottom: before[1] + 40 }
    : null,
});

const sight = (p: Partial<Sight<string>> = {}): Sight<string> => ({
  geometry: geo(),
  pressed: null,
  focusVisible: null,
  opener: null,
  firstOnScreen: cand("first", 10),
  contentTop: 0,
  pinHead: null,
  ...p,
});

const frame = (
  p: Partial<Omit<Frame<string>, "topOf">> & {
    tops?: Record<string, number>;
  } = {},
): Frame<string> => {
  const tops = p.tops ?? {};
  return {
    geometry: p.geometry ?? geo(),
    motion: p.motion ?? false,
    held: p.held ?? false,
    now: p.now ?? 0,
    viewMoved: p.viewMoved ?? 0,
    topOf: (ref) => tops[ref] ?? null,
    precedingOf: p.precedingOf ?? (() => null),
    firstOnScreen: p.firstOnScreen ?? (() => null),
    windowRow: p.windowRow ?? (() => null),
    offsetInWindow: p.offsetInWindow ?? (() => null),
  };
};

const anchored = (
  target: string,
  wantedTop: number,
  extra: Partial<S> = {},
): S => ({
  ...initialOwnerState<string>(),
  position: { kind: "anchor", target, wantedTop, handover: null },
  ...extra,
});

const follower = (threshold = 50): S =>
  step(initialOwnerState<string>(), { t: "follow", threshold, at: "end" });

const anchorOf = (s: S): AnchorPosition<string> => {
  if (s.position.kind !== "anchor")
    throw new Error(`expected an anchor, got ${s.position.kind}`);
  return s.position;
};

// ── The resolution chain ────────────────────────────────────────────────────

describe("chooseAnchor — what the reader acted on does not move", () => {
  test("the pressed element wins over everything", () => {
    const s = sight({
      pressed: cand("pressed", 300),
      focusVisible: cand("focus", 100),
      opener: cand("opener", 50),
    });
    expect(chooseAnchor(s)).toEqual({
      by: "pressed",
      candidate: cand("pressed", 300),
    });
  });

  test("then the focus-visible element, only while on screen", () => {
    expect(
      chooseAnchor(
        sight({ focusVisible: cand("focus", 100), opener: cand("o", 1) }),
      )?.by,
    ).toBe("focus-visible");
    // Scrolled away from: not what the reader looks at.
    for (const top of [-500, 900])
      expect(
        chooseAnchor(
          sight({ focusVisible: cand("focus", top), opener: cand("o", 1) }),
        )?.by,
      ).toBe("opener");
  });

  test("then a portal's opener, then the first element on screen", () => {
    expect(chooseAnchor(sight({ opener: cand("o", 1) }))?.by).toBe("opener");
    expect(chooseAnchor(sight())?.by).toBe("first-on-screen");
    expect(chooseAnchor(sight({ firstOnScreen: null }))).toBeNull();
  });
});

// ── Intent ──────────────────────────────────────────────────────────────────

describe("step — act", () => {
  test("a press anchors the pressed element at its top now, with a claim", () => {
    const s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: cand("row", 120, ["prev", 60]) }),
      now: 1000,
    });
    expect(s.position).toEqual({
      kind: "anchor",
      target: "row",
      wantedTop: 120,
      handover: { ref: "prev", offset: -60 },
    });
    expect(s.press).toEqual({
      until: 1000 + PRESS_CLAIM_CAP_MS,
      disturbed: false,
    });
    expect(holdsClaim(s)).toBe(true);
  });

  test("pressed partly above the top: wanted at the top, the heir kept beside it", () => {
    const s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: cand("header", -30, ["prev", -90]) }),
      now: 0,
    });
    expect(s.position).toEqual({
      kind: "anchor",
      target: "header",
      wantedTop: 0,
      handover: { ref: "prev", offset: -60 },
    });
  });

  test("acted on by no press (actOn: a zoom around a tile partly above the top): kept where it is, with the claim", () => {
    const s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: false,
      sight: sight({ pressed: cand("tile", -30, ["prev", -90]) }),
      now: 0,
    });
    expect(anchorOf(s).wantedTop).toBe(-30);
    expect(holdsClaim(s)).toBe(true);
  });

  test("the edge is the content edge: under a top padding, where a sticky header pins", () => {
    for (const [top, wanted] of [
      [-30, 12],
      [5, 12],
      [12, 12],
      [40, 40],
    ] as const) {
      const s = step(initialOwnerState<string>(), {
        t: "act",
        reveal: true,
        sight: sight({ pressed: cand("header", top), contentTop: 12 }),
        now: 0,
      });
      expect(anchorOf(s).wantedTop).toBe(wanted);
    }
  });

  test("pressed inside a pin head: the head is revealed whole, the press keeps its place in it", () => {
    const s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({
        pressed: cand("row", -28),
        pinHead: { ref: "head", top: -40, bottom: 12 },
      }),
      now: 0,
    });
    expect(anchorOf(s).wantedTop).toBe(12);
  });

  test("pressed taller than the viewport, or wholly on screen: kept where it is", () => {
    const tall: Candidate<string> = {
      el: { ref: "card", top: -30, bottom: 900 },
      before: null,
    };
    for (const pressed of [tall, cand("row", 0), cand("row", 300)]) {
      const s = step(initialOwnerState<string>(), {
        t: "act",
        reveal: true,
        sight: sight({ pressed }),
        now: 0,
      });
      expect(anchorOf(s).wantedTop).toBe(pressed.el.top);
    }
  });

  test("an act with nothing acted on re-captures without a claim", () => {
    const s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight(),
      now: 0,
    });
    expect(anchorOf(s).target).toBe("first");
    expect(s.press).toBeNull();
  });

  test("not applied while following the end: a click must not park a follower", () => {
    const f = follower();
    expect(
      step(f, {
        t: "act",
        reveal: true,
        sight: sight({ pressed: cand("card", 300) }),
        now: 0,
      }),
    ).toBe(f);
  });

  test("an act keeps the room (it is the anchor's) and ends a drive", () => {
    const s = step(
      anchored("a", 0, {
        room: 4000,
        drive: { why: "reader", fromEnd: false, last: null },
      }),
      {
        t: "act",
        reveal: true,
        sight: sight({ pressed: cand("b", 10) }),
        now: 0,
      },
    );
    expect(s.room).toBe(4000);
    expect(s.drive).toBeNull();
  });
});

describe("step — reader scroll lowers the room, and only it", () => {
  test("the room follows the viewport's bottom up, never down", () => {
    const s = anchored("a", 0, { room: 4000 });
    const up = step(s, {
      t: "reader-scroll",
      geometry: geo({
        scrollTop: 2000,
        viewportHeight: 800,
        scrollHeight: 4000,
      }),
      movedDown: false,
    });
    expect(up.room).toBe(2801); // 2800, snapped, + 1
    const down = step(up, {
      t: "reader-scroll",
      geometry: geo({ scrollTop: 2600, scrollHeight: 4000 }),
      movedDown: true,
    });
    expect(down.room).toBe(2801);
  });

  test("at the top the room is released", () => {
    const s = step(anchored("a", 0, { room: 4000 }), {
      t: "reader-scroll",
      geometry: geo({ scrollTop: 0 }),
      movedDown: false,
    });
    expect(s.room).toBeNull();
  });

  test("it drives, ends the press claim, keeps the anchor until it settles", () => {
    const s = step(
      anchored("a", 5, { press: { until: 9e9, disturbed: true } }),
      { t: "reader-scroll", geometry: geo(), movedDown: true },
    );
    expect(s.press).toBeNull();
    expect(s.drive?.why).toBe("reader");
    expect(anchorOf(s).target).toBe("a");
    expect(followModeOf(s)).toBe("driving");
  });
});

describe("step — settle", () => {
  const driving = anchored("old", 0, {
    drive: {
      why: "reader",
      fromEnd: false,
      last: { distance: 900, movedDown: false },
    },
  });

  test("re-captures through the chain, without a claim", () => {
    const s = step(driving, {
      t: "settle",
      sight: sight({ focusVisible: cand("f", 200) }),
    });
    expect(anchorOf(s)).toMatchObject({ target: "f", wantedTop: 200 });
    expect(s.drive).toBeNull();
    expect(s.press).toBeNull();
  });

  test("at the top is the start", () => {
    const s = step(driving, {
      t: "settle",
      sight: sight({ geometry: geo({ scrollTop: 0.25, devicePixelRatio: 2 }) }),
    });
    expect(s.position).toEqual({ kind: "start" });
  });

  test("an empty scroller at its top is the start", () => {
    expect(
      step(driving, {
        t: "settle",
        sight: sight({ firstOnScreen: null, geometry: geo({ scrollTop: 0 }) }),
      }).position,
    ).toEqual({ kind: "start" });
  });

  test("scrolled with nothing to anchor on, it holds the offset it has — never the start", () => {
    expect(
      step(driving, { t: "settle", sight: sight({ firstOnScreen: null }) })
        .position,
    ).toEqual({ kind: "held" });
  });

  test("without a drive it is nothing", () => {
    const s = anchored("a", 1);
    expect(step(s, { t: "settle", sight: sight() })).toBe(s);
  });
});

describe("step — restore, jump, navigate", () => {
  test("restore sets the position and drops room, claim and drive", () => {
    const s = step(
      anchored("a", 1, { room: 5000, press: { until: 1, disturbed: false } }),
      {
        t: "restore",
        position: { kind: "offset", px: 1234 },
      },
    );
    expect(s).toEqual({
      ...initialOwnerState<string>(),
      position: { kind: "offset", px: 1234 },
    });
    expect(holdsClaim(s)).toBe(true);
  });

  test("jump on a scroller that does not follow is a bug, loudly", () => {
    expect(() => step(initialOwnerState<string>(), { t: "jump" })).toThrow(
      /does not follow/,
    );
  });

  test("navigate drives whatever the position, so no write fights it", () => {
    for (const s of [follower(), anchored("a", 0), initialOwnerState<string>()])
      expect(followModeOf(step(s, { t: "navigate" }))).toBe("driving");
  });
});

// ── Reconcile ───────────────────────────────────────────────────────────────

describe("reconcile — anchor", () => {
  test("a correction is against the wanted top, never a running delta", () => {
    const s = anchored("a", 100);
    const r = reconcile(s, frame({ tops: { a: 160 } }));
    expect(r.write).toEqual({ kind: "top", px: 560 });
    // The same frame again: the same answer, not another +60.
    expect(reconcile(r.state, frame({ tops: { a: 160 } })).write).toEqual(
      r.write,
    );
    // After the write landed, nothing.
    expect(
      reconcile(
        r.state,
        frame({ geometry: geo({ scrollTop: 560 }), tops: { a: 100 } }),
      ).write,
    ).toBeNull();
  });

  test("an error under half a device pixel is the browser's snap: no write", () => {
    const g = geo({ devicePixelRatio: 2 });
    expect(
      reconcile(anchored("a", 100), frame({ geometry: g, tops: { a: 100.25 } }))
        .write,
    ).toBeNull();
    expect(
      reconcile(anchored("a", 100), frame({ geometry: g, tops: { a: 100.5 } }))
        .write,
    ).toEqual({
      kind: "top",
      px: 500.5,
    });
  });

  test("the room is raised, before the write, to what the anchor needs", () => {
    // Content shrank: the end is at 1200, the anchor wants scrollTop 900.
    const r = reconcile(
      anchored("a", 100),
      frame({
        geometry: geo({ scrollTop: 400, scrollHeight: 1200 }),
        tops: { a: 600 },
      }),
    );
    expect(r.write).toEqual({ kind: "top", px: 900 });
    expect(r.state.room).toBe(1701);
  });

  test("no room when the content reaches, or the anchor wants the top", () => {
    expect(
      reconcile(anchored("a", 100), frame({ tops: { a: 150 } })).state.room,
    ).toBeNull();
    const r = reconcile(
      anchored("a", 100),
      frame({
        geometry: geo({ scrollTop: 50, scrollHeight: 600 }),
        tops: { a: 0 },
      }),
    );
    expect(r.write).toEqual({ kind: "top", px: 0 });
    expect(r.state.room).toBeNull();
  });

  test("an anchor a layout moved, the content not grown: not kept past the offset it had", () => {
    // A `fill` pane: its column is exactly the viewport, the composer docked
    // at its bottom. A fold in the composer collapses: the transcript above
    // takes its height, the pressed header goes 200 px down. Nothing scrolls.
    const s = anchored("a", 214, {
      shown: { top: 0, contentEnd: 855 },
      press: { until: 1e9, disturbed: false },
    });
    const g = geo({
      scrollTop: 0,
      scrollHeight: 855,
      contentEnd: 855,
      viewportHeight: 855,
    });
    for (const motion of [true, false]) {
      const r = reconcile(s, frame({ geometry: g, tops: { a: 414 }, motion }));
      expect(r.write).toBeNull();
      expect(r.state.room).toBeNull();
      // Kept from where it landed: the next frame writes nothing either.
      expect(anchorOf(r.state).wantedTop).toBe(414);
    }
  });

  test("content grown above the anchor in a scroller too short to scroll: kept, by room", () => {
    // Mail's thread: 140 px of content in an 800 px view; the history above
    // the pressed "…" unfolds by 228 px.
    const r = reconcile(
      anchored("a", 100, { shown: { top: 0, contentEnd: 140 } }),
      frame({
        geometry: geo({ scrollTop: 0, scrollHeight: 800, contentEnd: 368 }),
        tops: { a: 328 },
      }),
    );
    expect(r.write).toEqual({ kind: "top", px: 228 });
    expect(r.state.room).toBe(1029);
  });

  test("a clamp is undone: the offset the scroller had is in reach", () => {
    // Scrolled to 900, rows below the anchor removed: the browser clamped
    // the offset to 400, and the anchor went 500 px down with it.
    const r = reconcile(
      anchored("a", 100, { shown: { top: 900, contentEnd: 2000 } }),
      frame({
        geometry: geo({ scrollTop: 400, scrollHeight: 1200 }),
        tops: { a: 600 },
      }),
    );
    expect(r.write).toEqual({ kind: "top", px: 900 });
    expect(r.state.room).toBe(1701);
    expect(r.state.shown).toEqual({ top: 900, contentEnd: 1200 });
  });

  test("the room is released when the content alone reaches past it", () => {
    const s = anchored("a", 100, { room: 1701 });
    expect(
      reconcile(
        s,
        frame({
          geometry: geo({ scrollTop: 900, scrollHeight: 1701 }),
          tops: { a: 100 },
        }),
      ).state.room,
    ).toBe(1701);
    expect(
      reconcile(
        s,
        frame({
          geometry: geo({ scrollTop: 900, scrollHeight: 2500 }),
          tops: { a: 100 },
        }),
      ).state.room,
    ).toBeNull();
  });

  test("a gone anchor hands over to its predecessor, the screen unmoved", () => {
    const s: S = {
      ...initialOwnerState<string>(),
      position: {
        kind: "anchor",
        target: "done",
        wantedTop: 300,
        handover: { ref: "prev", offset: -80 },
      },
    };
    const r = reconcile(s, frame({ tops: { prev: 220 } }));
    expect(r.state.position).toEqual({
      kind: "anchor",
      target: "prev",
      wantedTop: 220,
      handover: null,
    });
    expect(r.write).toBeNull();
    // It moved while handing over: corrected against the inherited top.
    expect(reconcile(s, frame({ tops: { prev: 250 } })).write).toEqual({
      kind: "top",
      px: 530,
    });
  });

  test("the heir is re-measured every frame, so a resize above is not replayed", () => {
    // `prev` grows by 300 while `a` is held; then `a` leaves.
    let s = anchored("a", 300);
    s = reconcile(
      s,
      frame({
        tops: { a: 300, prev: 240 },
        precedingOf: () => ({ ref: "prev", top: 240, bottom: 300 }),
      }),
    ).state;
    s = reconcile(
      s,
      frame({
        tops: { a: 300, prev: -60 },
        precedingOf: () => ({ ref: "prev", top: -60, bottom: 300 }),
      }),
    ).state;
    const r = reconcile(s, frame({ tops: { prev: -60 } }));
    expect(r.write).toBeNull();
    expect(r.state.position).toMatchObject({ target: "prev", wantedTop: -60 });
  });

  test("two quick Dones: the heir gets an heir of its own", () => {
    const rows: Record<string, [string, number] | null> = {
      c: ["b", 200],
      b: ["a", 100],
      a: null,
    };
    const preceding = (ref: string) => {
      const p = rows[ref];
      return p ? { ref: p[0], top: p[1], bottom: p[1] + 100 } : null;
    };
    let s = anchored("c", 300);
    s = reconcile(
      s,
      frame({ tops: { c: 300, b: 200, a: 100 }, precedingOf: preceding }),
    ).state;
    s = reconcile(
      s,
      frame({ tops: { b: 200, a: 100 }, precedingOf: preceding }),
    ).state;
    expect(s.position).toMatchObject({
      target: "b",
      wantedTop: 200,
      handover: { ref: "a", offset: -100 },
    });
    const r = reconcile(s, frame({ tops: { a: 100 }, precedingOf: preceding }));
    expect(r.state.position).toMatchObject({ target: "a", wantedTop: 100 });
    expect(r.write).toBeNull();
  });

  test("an anchor lost with its handover re-captures what is on screen, writing nothing", () => {
    const r = reconcile(
      anchored("gone", 300, { press: { until: 9e9, disturbed: true } }),
      frame({ firstOnScreen: () => cand("x", 42) }),
    );
    expect(r.write).toBeNull();
    expect(anchorOf(r.state)).toMatchObject({ target: "x", wantedTop: 42 });
    expect(r.state.press).toBeNull();
    // Nothing on screen: the offset it has is held (scrolled), the start
    // only at the top.
    expect(reconcile(anchored("gone", 1), frame()).state.position).toEqual({
      kind: "held",
    });
    expect(
      reconcile(anchored("gone", 1), frame({ geometry: geo({ scrollTop: 0 }) }))
        .state.position,
    ).toEqual({ kind: "start" });
  });

  test("nothing is written while a drive is in flight", () => {
    const s = anchored("a", 100, {
      drive: { why: "navigation", fromEnd: false, last: null },
    });
    expect(reconcile(s, frame({ tops: { a: 900 } })).write).toBeNull();
  });
});

describe("reconcile — the press claim", () => {
  const pressed = (): S =>
    step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: cand("p", 100) }),
      now: 0,
    });

  test("lasts through motion, ends at the first still frame after it", () => {
    let s = pressed();
    // Before the click acts: still, undisturbed — the claim waits.
    s = reconcile(s, frame({ now: 50, tops: { p: 100 } })).state;
    expect(s.press).not.toBeNull();
    s = reconcile(s, frame({ now: 100, motion: true, tops: { p: 100 } })).state;
    expect(s.press?.disturbed).toBe(true);
    // Moved with no motion declared: still held.
    s = reconcile(s, frame({ now: 150, tops: { p: 130 } })).state;
    expect(s.press).not.toBeNull();
    s = reconcile(s, frame({ now: 200, tops: { p: 100 } })).state;
    expect(s.press).toBeNull();
    // Nothing else on screen to fall back to: the anchor stays.
    expect(anchorOf(s).target).toBe("p");
  });

  test("waits for the release: a still frame while held ends nothing", () => {
    let s = pressed();
    // The button's own :active transition: motion, then still — held.
    s = reconcile(
      s,
      frame({ now: 10, motion: true, held: true, tops: { p: 100 } }),
    ).state;
    s = reconcile(s, frame({ now: 30, held: true, tops: { p: 100 } })).state;
    expect(s.press).not.toBeNull();
    // Released, the click's layout moves the pressed element: kept.
    const r = reconcile(s, frame({ now: 60, tops: { p: 164 } }));
    expect(r.state.press).not.toBeNull();
    expect(r.write).toEqual({ kind: "top", px: 564 });
    // The first still frame after the release ends the claim.
    s = reconcile(r.state, frame({ now: 80, tops: { p: 100 } })).state;
    expect(s.press).toBeNull();
  });

  test("when it ends, the anchor falls back to the first element on screen", () => {
    let s = reconcile(
      pressed(),
      frame({ now: 10, motion: true, tops: { p: 100 } }),
    ).state;
    s = reconcile(
      s,
      frame({
        now: 20,
        tops: { p: 100 },
        firstOnScreen: () => cand("top-row", 4),
      }),
    ).state;
    expect(s.press).toBeNull();
    expect(s.position).toMatchObject({ target: "top-row", wantedTop: 4 });
  });

  test("capped mid-motion, the pressed element stays the anchor for that frame's write", () => {
    const r = reconcile(
      pressed(),
      frame({
        now: PRESS_CLAIM_CAP_MS,
        motion: true,
        tops: { p: 130 },
        firstOnScreen: () => cand("top-row", 4),
      }),
    );
    expect(r.state.press).toBeNull();
    expect(r.write).toEqual({ kind: "top", px: 530 });
    // The tops on screen were read before the write: no re-capture from them.
    expect(r.state.position).toMatchObject({ target: "p", wantedTop: 100 });
  });

  test("is capped", () => {
    const s = reconcile(
      pressed(),
      frame({ now: PRESS_CLAIM_CAP_MS, motion: true, tops: { p: 100 } }),
    ).state;
    expect(s.press).toBeNull();
  });

  test("keeps the pressed element on screen when the scroller itself moves down", () => {
    // The click grew a header above the scroller by 30 px: the row is where
    // it was in the viewport, so 30 px lower on screen.
    const r = reconcile(
      pressed(),
      frame({ now: 50, viewMoved: 30, tops: { p: 100 } }),
    );
    expect(r.write).toEqual({ kind: "top", px: 530 });
    expect(r.state.press?.disturbed).toBe(true);
    // Its wanted top is in the moved viewport from now on: never moved back.
    expect(anchorOf(r.state).wantedTop).toBe(70);
    const after = reconcile(r.state, frame({ now: 60, tops: { p: 70 } }));
    expect(after.write).toBeNull();
    expect(after.state.press).toBeNull();
    expect(anchorOf(after.state)).toMatchObject({ target: "p", wantedTop: 70 });
  });

  test("a drag ends the claim: a sheet dragged by the finger is not written against", () => {
    // A row pressed in a bottom sheet, then the finger drags the sheet down
    // 30 px (a translate): the scroller moves on screen, its content with it.
    const dragged = step(pressed(), { t: "drag" });
    expect(dragged.press).toBeNull();
    const r = reconcile(
      dragged,
      frame({ now: 50, viewMoved: 30, tops: { p: 100 } }),
    );
    expect(r.write).toBeNull();
    expect(anchorOf(r.state).wantedTop).toBe(100);
  });

  test("at rest, the scroller moving keeps its anchor in the viewport", () => {
    const r = reconcile(
      anchored("a", 100),
      frame({ viewMoved: 30, tops: { a: 100 } }),
    );
    expect(r.write).toBeNull();
    expect(anchorOf(r.state).wantedTop).toBe(100);
  });
});

describe("reconcile — start, end, offset", () => {
  test("start holds 0", () => {
    const s = initialOwnerState<string>();
    expect(
      reconcile(s, frame({ geometry: geo({ scrollTop: 40 }) })).write,
    ).toEqual({ kind: "top", px: 0 });
    expect(
      reconcile(s, frame({ geometry: geo({ scrollTop: 0 }) })).write,
    ).toBeNull();
  });

  test("end writes the end when more than the slack away", () => {
    const f = follower();
    expect(
      reconcile(f, frame({ geometry: geo({ scrollTop: 2100 }) })).write,
    ).toEqual({ kind: "end" });
    expect(
      reconcile(f, frame({ geometry: geo({ scrollTop: 2200 - END_SLACK_PX }) }))
        .write,
    ).toBeNull();
  });

  test("offset writes what is reachable, and stops once it is there", () => {
    const s = step(initialOwnerState<string>(), {
      t: "restore",
      position: { kind: "offset", px: 5000 },
    });
    expect(
      reconcile(s, frame({ geometry: geo({ scrollTop: 0 }) })).write,
    ).toEqual({ kind: "top", px: 2200 });
    expect(
      reconcile(s, frame({ geometry: geo({ scrollTop: 2200 }) })).write,
    ).toBeNull();
    expect(
      reconcile(
        s,
        frame({ geometry: geo({ scrollTop: 2200, scrollHeight: 9000 }) }),
      ).write,
    ).toEqual({
      kind: "top",
      px: 5000,
    });
  });
});

// ── Invariants, by enumeration ──────────────────────────────────────────────

/** A small alphabet of after-layout frames: clamps, snaps, motion, shrinks. */
/**
 * A small alphabet of after-layout frames: clamps, snaps, motion, shrinks,
 * the anchor leaving (its heir `prev` above it), the press cap passing.
 * Something is always on screen (`first`), so a lost anchor re-captures.
 */
const FRAMES: Frame<string>[] = (() => {
  const out: Frame<string>[] = [];
  for (const scrollTop of [0, 43.5, 1700.5])
    for (const scrollHeight of [900, 5000])
      for (const aTop of [-300, 99.75, 160.5, 1200, null])
        for (const [motion, now, held] of [
          [false, 10, false],
          [true, 10, false],
          [false, 10, true],
          [false, 5000, false],
        ] as const)
          out.push({
            geometry: geo({
              scrollTop,
              scrollHeight,
              viewportHeight: 858.84,
              devicePixelRatio: 2,
            }),
            motion,
            held,
            now,
            viewMoved: 0,
            topOf: (ref) =>
              ref === "a" ? aTop : ref === "prev" ? (aTop ?? 50) - 50 : null,
            precedingOf: (ref) =>
              ref === "a"
                ? { ref: "prev", top: (aTop ?? 50) - 50, bottom: aTop ?? 50 }
                : null,
            firstOnScreen: () => cand("first", 5),
            // A windowed row on screen, its offset in its region moved by
            // a row measured above it in some frames, gone in others.
            windowRow: () => ({ ref: "w", offset: 400 }),
            offsetInWindow: (ref) =>
              ref !== "w" || aTop === null
                ? null
                : 400 + (aTop === 160.5 ? 37.25 : 0),
          });
  return out;
})();

const INTENTS: Intent<string>[] = [
  { t: "act", sight: sight({ pressed: cand("p", 300) }), now: 0, reveal: true },
  {
    t: "act",
    sight: sight({ pressed: cand("p", -20) }),
    now: 0,
    reveal: false,
  },
  { t: "reader-scroll", geometry: geo({ scrollTop: 300 }), movedDown: false },
  { t: "reader-scroll", geometry: geo({ scrollTop: 2190 }), movedDown: true },
  { t: "settle", sight: sight() },
  { t: "drag" },
  { t: "navigate" },
  { t: "find" },
  { t: "jump" },
  { t: "follow", threshold: 50, at: "end" },
  { t: "unfollow", sight: sight() },
  { t: "restore", position: { kind: "offset", px: 10 } },
  { t: "edit", sight: sight() },
];

const STARTS: S[] = [
  anchored("a", 100),
  anchored("a", 100, { shown: { top: 500, contentEnd: 3000 } }),
  anchored("a", 100, {
    shown: { top: 0, contentEnd: 800 },
    press: { until: 1e9, disturbed: false },
  }),
  anchored("a", 100, { room: 3000 }),
  anchored("a", 100, { press: { until: 1e9, disturbed: false } }),
  anchored("a", 100, { press: { until: 1e9, disturbed: true }, room: 1801 }),
  {
    ...anchored("a", 100, { room: 1801 }),
    position: {
      kind: "anchor",
      target: "a",
      wantedTop: 100,
      handover: { ref: "prev", offset: -50 },
    },
  },
  anchored("a", 100, {
    drive: { why: "reader", fromEnd: false, last: null },
    windowRow: { ref: "w", offset: 400 },
  }),
  anchored("a", 100, {
    drive: { why: "navigation", fromEnd: false, last: null },
    windowRow: { ref: "w", offset: 400 },
  }),
];

/**
 * What one frame may do, and nothing else. Returns why not, or null.
 *
 * - The anchor stays, with its wanted top — except when it is gone (its heir
 *   takes over at its distance, else what is on screen is re-captured with
 *   no write) or its press claim ends (rule 5: the first on screen).
 * - The room is kept, raised, or released by the content or the top: never
 *   lowered.
 * - Every write is against the wanted top.
 */
function frameViolation(
  s: S,
  f: Frame<string>,
  r: Reconciled<string>,
): string | null {
  if (s.drive !== null) {
    if (r.state.position !== s.position) return "a drive's position changed";
    // The one write a drive makes: a reader's, putting back the windowed
    // row on screen where content inside its region moved it.
    const kept = s.drive.why === "reader" && !f.motion ? s.windowRow : null;
    const now = kept === null ? null : f.offsetInWindow(kept.ref);
    const moved = kept === null || now === null ? 0 : now - kept.offset;
    const want =
      Math.abs(moved) > 0.5 / f.geometry.devicePixelRatio
        ? Math.max(0, f.geometry.scrollTop + moved)
        : null;
    if (want === null && r.write !== null) return "a write during a drive";
    if (want !== null && (r.write?.kind !== "top" || r.write.px !== want))
      return "a drive's write is not the windowed row's move";
  }
  if (s.room !== null && r.state.room !== null && r.state.room < s.room)
    return "the room fell";
  if (s.position.kind !== "anchor" || s.drive !== null) {
    if (s.position.kind !== "anchor" && r.state.position !== s.position)
      return "a frame changed a non-anchor position";
    return null;
  }
  const before = s.position;
  const after = r.state.position;
  if (after.kind !== "anchor") return "an anchor became " + after.kind;
  const top = f.topOf(before.target);
  const heirTop = before.handover ? f.topOf(before.handover.ref) : null;
  const claimEnded = s.press !== null && r.state.press === null;
  let held: { target: string; wantedTop: number; top: number } | null = null;
  if (top !== null)
    held = { target: before.target, wantedTop: before.wantedTop, top };
  else if (before.handover && heirTop !== null)
    held = {
      target: before.handover.ref,
      wantedTop: before.wantedTop + before.handover.offset,
      top: heirTop,
    };
  if (held === null) {
    if (r.write !== null) return "a write for a lost anchor";
    if (after.target !== "first" || after.wantedTop !== 5)
      return "a lost anchor not re-captured";
    return null;
  }
  // Kept no further than the reader's reach: past it, the anchor is kept
  // from where it lands.
  const g = f.geometry;
  const reach =
    s.shown === null
      ? Infinity
      : Math.max(
          Math.max(0, g.scrollHeight - g.viewportHeight),
          g.scrollTop,
          s.shown.top + Math.max(0, g.contentEnd - s.shown.contentEnd),
        );
  const wanted = Math.max(0, g.scrollTop + held.top - held.wantedTop);
  const capped = wanted > reach + 0.5 / g.devicePixelRatio;
  const keptTop = capped ? held.top - (reach - g.scrollTop) : held.wantedTop;
  const kept = after.target === held.target && after.wantedTop === keptTop;
  const recaptured =
    claimEnded && after.target === "first" && after.wantedTop === 5;
  if (!kept && !recaptured)
    return `the anchor changed to ${after.target}@${after.wantedTop}`;
  const desired = Math.min(wanted, reach);
  if (
    s.room !== null &&
    r.state.room === null &&
    !(f.geometry.scrollHeight > s.room + 1 || desired <= 0)
  )
    return "the room was released while needed";
  if (r.write !== null && (r.write.kind !== "top" || r.write.px !== desired))
    return "a write not against the wanted top";
  return null;
}

describe("invariants — no sequence of non-reader signals changes intent", () => {
  test("frames alone: the anchor holds, the room never falls, writes are against the wanted top", () => {
    // Plain checks inside the walk: an expect() per frame is slow.
    let checked = 0;
    for (const start of STARTS) {
      const go = (s: S, d: number, path: string) => {
        if (d === 0) return;
        FRAMES.forEach((f, i) => {
          const r = reconcile(s, f);
          const why = frameViolation(s, f, r);
          if (why) throw new Error(`${why} — frames ${path}${i}`);
          checked++;
          go(r.state, d - 1, `${path}${i},`);
        });
      };
      go(start, 3, "");
    }
    expect(checked).toBeGreaterThan(1_000_000);
  }, 120_000);

  test("a follower stays following through any frames", () => {
    const go = (s: S, d: number) => {
      expect(followModeOf(s)).toBe("following");
      if (d > 0) for (const f of FRAMES) go(reconcile(s, f).state, d - 1);
    };
    go(follower(), 2);
  });

  test("mixed with intents: frames obey the same rules, the room only falls at a reader scroll", () => {
    const alphabet = [
      ...FRAMES.filter((_, i) => i % 5 === 0).map((f) => ({ frame: f })),
      ...INTENTS.map((i) => ({ intent: i })),
    ];
    const go = (s: S, d: number, path: string) => {
      if (d === 0) return;
      alphabet.forEach((a, i) => {
        let next: S;
        if ("frame" in a) {
          const r = reconcile(s, a.frame);
          const why = frameViolation(s, a.frame, r);
          if (why) throw new Error(`${why} — ${path}${i}`);
          next = r.state;
        } else {
          if (a.intent.t === "jump" && s.follow === null) return;
          // Intents never write: `step` returns a state, nothing else.
          next = step(s, a.intent);
          if (
            s.room !== null &&
            next.room !== null &&
            next.room < s.room &&
            a.intent.t !== "reader-scroll"
          )
            throw new Error(`${a.intent.t} lowered the room — ${path}${i}`);
        }
        go(next, d - 1, `${path}${i},`);
      });
    };
    for (const start of [...STARTS, follower()]) go(start, 4, "");
  }, 120_000);
});

// ── A browser, at 2x with a fractional box ──────────────────────────────────

/**
 * A scroller as Chrome lays it out at DPR 2: its box at a fractional screen
 * top (43.25), a fractional height (858.84), offsets snapped to device pixels
 * and clamped to an end that is the content's or the room's, `scrollHeight`
 * rounded.
 */
class FakeScroller {
  readonly dpr = 2;
  readonly boxTop = 43.25;
  readonly height = 858.84;
  scrollTop = 0;
  room: number | null = null;
  writes = 0;
  constructor(public rows: { key: string; h: number }[]) {}

  private contentEnd(): number {
    return this.rows.reduce((y, r) => y + r.h, 0);
  }
  private end(): number {
    return Math.max(this.contentEnd(), this.room ?? 0);
  }
  private max(): number {
    return Math.max(
      0,
      Math.floor((this.end() - this.height) * this.dpr) / this.dpr,
    );
  }
  /** The browser clamps after every layout. */
  layout(): void {
    this.scrollTop = Math.min(this.scrollTop, this.max());
  }
  set(px: number): void {
    this.scrollTop = Math.min(
      this.max(),
      Math.max(0, Math.round(px * this.dpr) / this.dpr),
    );
    this.writes++;
  }
  geometry(): Geometry {
    return {
      scrollTop: this.scrollTop,
      viewportHeight: this.height,
      scrollHeight: Math.round(this.end()),
      contentEnd: this.contentEnd(),
      devicePixelRatio: this.dpr,
    };
  }
  /** Measured as the wiring will: the element's screen top minus the box's. */
  topOf(key: string): number | null {
    let y = 0;
    for (const r of this.rows) {
      if (r.key === key) return this.boxTop + y - this.scrollTop - this.boxTop;
      y += r.h;
    }
    return null;
  }
  frame(motion: boolean, now: number): Frame<string> {
    return {
      geometry: this.geometry(),
      motion,
      held: false,
      now,
      viewMoved: 0,
      topOf: (k) => this.topOf(k),
      precedingOf: (k) => {
        const i = this.rows.findIndex((r) => r.key === k);
        if (i <= 0) return null;
        const prev = this.rows[i - 1]!;
        const top = this.topOf(prev.key)!;
        return { ref: prev.key, top, bottom: top + prev.h };
      },
      firstOnScreen: () => null,
      // The rows are one windowed region starting at the content's top.
      windowRow: () => {
        let y = 0;
        for (const r of this.rows) {
          if (y + r.h - this.scrollTop > 0) return { ref: r.key, offset: y };
          y += r.h;
        }
        return null;
      },
      offsetInWindow: (k) => {
        let y = 0;
        for (const r of this.rows) {
          if (r.key === k) return y;
          y += r.h;
        }
        return null;
      },
    };
  }
  /** One after-layout pass: the room first, then the write. */
  apply(s: S, motion: boolean, now: number): S {
    const r = reconcile(s, this.frame(motion, now));
    this.room = r.state.room;
    this.layout();
    if (r.write?.kind === "top") this.set(r.write.px);
    if (r.write?.kind === "end") this.set(Infinity);
    return r.state;
  }
  row(key: string): { key: string; h: number } {
    return this.rows.find((r) => r.key === key)!;
  }
}

const messages = (n: number) =>
  Array.from({ length: n }, (_, i) => [
    { key: `h${i}`, h: 48.5 },
    { key: `b${i}`, h: 301.37 },
  ]).flat();

describe("a browser at 2x, box at 43.25, height 858.84", () => {
  test("a fold at the end of a scrolled thread: nothing moves, during or after", () => {
    const b = new FakeScroller(messages(6));
    b.scrollTop = 1e9;
    b.layout();
    const press = cand("h5", b.topOf("h5")!);
    let s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: press, geometry: b.geometry() }),
      now: 0,
    });
    const wanted = press.el.top;
    const tol = 0.5 / b.dpr + 1e-9;
    let room = 0;
    // The last body folds away over 12 frames.
    for (let i = 1; i <= 12; i++) {
      b.row("b5").h = 301.37 * (1 - i / 12);
      b.layout(); // the browser's clamp
      s = b.apply(s, true, i * 8);
      expect(Math.abs(b.topOf("h5")! - wanted)).toBeLessThanOrEqual(tol);
      expect(s.room ?? 0).toBeGreaterThanOrEqual(room);
      room = s.room ?? 0;
    }
    // 600 frames at rest, the browser re-laying out each: no creep, no writes.
    const settledTop = b.scrollTop;
    const writes = b.writes;
    for (let i = 0; i < 600; i++) {
      b.layout();
      s = b.apply(s, false, 200 + i * 8);
      expect(b.scrollTop).toBe(settledTop);
      expect(s.room).toBe(room);
    }
    expect(b.writes).toBe(writes);
    expect(s.press).toBeNull();
  });

  test("opening the first message of a scrolled thread: its header, pressed partly above the top, comes down to it once and stays", () => {
    const b = new FakeScroller([
      { key: "title", h: 40.25 },
      { key: "h0", h: 48.5 },
      { key: "preview0", h: 20 },
      { key: "b0", h: 0 },
      ...messages(5),
    ]);
    b.set(62);
    const press = cand("h0", b.topOf("h0")!);
    expect(press.el.top).toBeLessThan(0);
    let s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: press, geometry: b.geometry() }),
      now: 0,
    });
    // The press frame: no layout yet, the header comes down to the top.
    s = b.apply(s, true, 0);
    expect(Math.abs(b.topOf("h0")!)).toBeLessThanOrEqual(0.25 + 1e-9);
    for (let i = 1; i <= 10; i++) {
      b.row("preview0").h = 20 * (1 - i / 10);
      b.row("b0").h = 600.3 * (i / 10);
      b.layout();
      s = b.apply(s, true, i * 8);
      expect(Math.abs(b.topOf("h0")!)).toBeLessThanOrEqual(0.25 + 1e-9);
    }
    // The body starts under the header.
    expect(b.topOf("b0")! - b.topOf("h0")!).toBeCloseTo(48.5);
  });

  test("never ratchets: our own writes and the clamps fed back for 2000 frames", () => {
    const b = new FakeScroller(messages(4));
    b.scrollTop = 1e9;
    b.layout();
    const press = cand("h3", b.topOf("h3")!);
    let s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({ pressed: press, geometry: b.geometry() }),
      now: 0,
    });
    b.row("b3").h = 0;
    b.layout();
    s = b.apply(s, false, 1);
    const top = b.scrollTop;
    const room = s.room;
    for (let i = 0; i < 2000; i++) {
      // A sub-pixel jiggle in content above (a late-settling block).
      b.row("b0").h = 301.37 + (i % 3) * 0.125;
      b.layout();
      s = b.apply(s, i % 5 === 0, 10 + i);
      expect(Math.abs(b.topOf("h3")! - press.el.top)).toBeLessThanOrEqual(
        0.25 + 1e-9,
      );
      expect(s.room).toBeGreaterThanOrEqual(room!);
    }
    expect(Math.abs(b.scrollTop - top)).toBeLessThanOrEqual(0.25);
  });

  test("the reader scrolling up gives the room back, and nothing moves as it goes", () => {
    const b = new FakeScroller(messages(4));
    b.scrollTop = 1e9;
    b.layout();
    let s = step(initialOwnerState<string>(), {
      t: "act",
      reveal: true,
      sight: sight({
        pressed: cand("h3", b.topOf("h3")!),
        geometry: b.geometry(),
      }),
      now: 0,
    });
    b.row("b3").h = 0;
    b.layout();
    s = b.apply(s, false, 1);
    const held = s.room!;
    b.set(b.scrollTop - 100);
    s = step(s, {
      t: "reader-scroll",
      geometry: b.geometry(),
      movedDown: false,
    });
    expect(s.room!).toBeLessThan(held);
    const at = b.scrollTop;
    b.room = s.room;
    b.layout();
    expect(b.scrollTop).toBe(at);
  });
});

describe("a windowed region while the reader scrolls (virtual-rows)", () => {
  const rows = () =>
    Array.from({ length: 80 }, (_, i) => ({ key: `r${i}`, h: 32 }));

  test("a row first measured above the reader, larger than its estimate, moves nothing on screen", () => {
    const b = new FakeScroller(rows());
    b.set(1600);
    let s = b.apply(initialOwnerState<string>(), false, 0);
    s = step(s, {
      t: "reader-scroll",
      geometry: b.geometry(),
      movedDown: false,
    });
    // The reader scrolls up a notch; the window draws and measures rows
    // above them, each 20 px taller than its estimate.
    b.set(b.scrollTop - 120);
    s = step(s, {
      t: "reader-scroll",
      geometry: b.geometry(),
      movedDown: false,
    });
    s = b.apply(s, false, 1);
    const first = s.windowRow!;
    const top = b.topOf(first.ref)!;
    for (const k of ["r40", "r41", "r42"]) b.row(k).h = 52;
    b.layout();
    s = b.apply(s, false, 2);
    expect(Math.abs(b.topOf(first.ref)! - top)).toBeLessThanOrEqual(0.25);
    // The next frame, nothing moved: no write.
    const writes = b.writes;
    s = b.apply(s, false, 3);
    expect(b.writes).toBe(writes);
    expect(s.drive).not.toBeNull();
  });

  test("a navigation's drive keeps nothing: the window's command lands it", () => {
    const b = new FakeScroller(rows());
    b.set(1600);
    let s = b.apply(initialOwnerState<string>(), false, 0);
    s = step(s, { t: "navigate" });
    for (const k of ["r40", "r41"]) b.row(k).h = 52;
    b.layout();
    const writes = b.writes;
    b.apply(s, false, 1);
    expect(b.writes).toBe(writes);
  });
});

// ── The follower, as this machine's end mode ────────────────────────────────

describe("follower — `useStickyScroll`'s rules as end mode", () => {
  const T = 50;
  const scrolled = (s: S, distance: number, movedDown: boolean): S =>
    step(s, {
      t: "reader-scroll",
      geometry: geo({ scrollTop: 3000 - 800 - distance, scrollHeight: 3000 }),
      movedDown,
    });
  const settled = (s: S) => step(s, { t: "settle", sight: sight() });

  test("jump resumes following from anywhere", () => {
    for (const s of [
      follower(T),
      scrolled(follower(T), 400, false),
      settled(scrolled(follower(T), 400, false)),
    ])
      expect(followModeOf(step(s, { t: "jump" }))).toBe("following");
  });

  test("a scroll up drives; settling away parks, even inside the margin", () => {
    const d = scrolled(follower(T), 40, false);
    expect(followModeOf(d)).toBe("driving");
    expect(followModeOf(settled(d))).toBe("anchored");
  });

  test("settling inside the margin on the way down follows", () => {
    const d = scrolled(scrolled(follower(T), 400, false), 300, true);
    expect(followModeOf(d)).toBe("driving");
    expect(followModeOf(settled(d))).toBe("anchored");
    const d2 = {
      ...d,
      drive: { ...d.drive!, last: { distance: 30, movedDown: true } },
    };
    expect(followModeOf(settled(d2))).toBe("following");
    // At the very end, whatever the direction.
    const d3 = {
      ...d,
      drive: { ...d.drive!, last: { distance: 0, movedDown: false } },
    };
    expect(followModeOf(settled(d3))).toBe("following");
  });

  test("a reader scroll arriving at the end resumes at once", () => {
    const parked = settled(scrolled(follower(T), 400, false));
    expect(followModeOf(scrolled(parked, 20, true))).toBe("following");
  });

  test("a navigation that moves keeps the reader where it took them", () => {
    // Its scroll events are the drive's: fed as reader scrolls.
    const nav = step(follower(T), { t: "navigate" });
    expect(followModeOf(settled(scrolled(nav, 2000, false)))).toBe("anchored");
  });

  test("a settle never anchors on a press, whatever the wiring left in it", () => {
    const d = scrolled(follower(T), 400, false);
    const stale = { ...sight({ pressed: cand("scrollbar-press", 9) }) };
    expect(anchorOf(step(d, { t: "settle", sight: stale })).target).toBe(
      "first",
    );
  });

  test("a navigation that moved nothing settles back to following", () => {
    expect(followModeOf(settled(step(follower(T), { t: "navigate" })))).toBe(
      "following",
    );
  });

  test("find parks for good, even at the end", () => {
    const f = scrolled(step(follower(T), { t: "find" }), 0, true);
    expect(followModeOf(f)).toBe("driving");
    expect(followModeOf(settled(f))).toBe("anchored");
  });

  test("unfollow at the end anchors on what is on screen", () => {
    const s = step(follower(T), { t: "unfollow", sight: sight() });
    expect(s.follow).toBeNull();
    expect(anchorOf(s).target).toBe("first");
  });
});

describe("follower — ported from `sticky-scroll-machine.test.ts` (plan task 10)", () => {
  // The old machine's modes are `followModeOf`; its `scroll-to-bottom`
  // action is a reconcile's `end` write; its `scroll` signal with
  // `armed: false` has no intent at all (the wiring only queues a look), so
  // it is a frame here. Every rule below is the old test's, case for case.
  const T = 50;
  const H = 3000;
  const V = 800;
  const at = (distance: number, p: Partial<Geometry> = {}) =>
    geo({
      scrollTop: H - V - distance,
      scrollHeight: H,
      viewportHeight: V,
      ...p,
    });
  const scrolled = (s: S, distance: number, movedDown: boolean): S =>
    step(s, { t: "reader-scroll", geometry: at(distance), movedDown });
  const settled = (s: S) => step(s, { t: "settle", sight: sight() });
  const following = follower(T);
  const driving = scrolled(following, 400, false);
  const parked = settled(driving);

  test("the three starting modes are what they say", () => {
    expect(followModeOf(following)).toBe("following");
    expect(followModeOf(driving)).toBe("driving");
    expect(followModeOf(parked)).toBe("anchored");
  });

  test("jump resumes following from every mode, and the next frame writes the end", () => {
    for (const s of [following, driving, parked]) {
      const j = step(s, { t: "jump" });
      expect(followModeOf(j)).toBe("following");
      expect(reconcile(j, frame({ geometry: at(700) })).write).toEqual({
        kind: "end",
      });
    }
  });

  test("following, a scroll that lands at the end leaves nothing: the browser's clamp is no drive", () => {
    // The content at the end shrank: the offset clamped UP to the new end,
    // its event in the window a press opened (follower.ts at 2x).
    for (const distance of [0, 0.5, END_SLACK_PX]) {
      const s = scrolled(following, distance, false);
      expect(s).toBe(following);
      expect(followModeOf(s)).toBe("following");
    }
    // Past the slack it is the reader leaving, however short.
    expect(followModeOf(scrolled(following, END_SLACK_PX + 1, false))).toBe(
      "driving",
    );
    // A drive in flight keeps its scrolls (a navigation leaving the end).
    const nav = step(following, { t: "navigate" });
    expect(followModeOf(scrolled(nav, 0.5, false))).toBe("driving");
  });

  test("an armed scroll up from the end drives, and nothing is written", () => {
    // Even inside the margin: a smooth navigation leaving the end starts
    // within it, and a write would cancel it.
    const d = scrolled(following, 10, false);
    expect(followModeOf(d)).toBe("driving");
    for (const g of [at(10), at(0), at(700)])
      expect(reconcile(d, frame({ geometry: g })).write).toBeNull();
  });

  test("settling inside the margin on the way down follows; beyond it parks", () => {
    const down = (distance: number) =>
      settled(scrolled(parked, distance, true));
    expect(followModeOf(down(30))).toBe("following");
    expect(followModeOf(down(400))).toBe("anchored");
  });

  test("a short scroll up parks, even inside the margin; up into the very end follows", () => {
    // One wheel notch up from the end stops ~40px away: the reader left.
    expect(followModeOf(settled(scrolled(following, 40, false)))).toBe(
      "anchored",
    );
    expect(followModeOf(settled(scrolled(following, 0, false)))).toBe(
      "following",
    );
  });

  test("an armed scroll arriving at the end resumes at once", () => {
    expect(followModeOf(scrolled(parked, 20, true))).toBe("following");
  });

  test("an armed scroll down that stops short drives, then parks", () => {
    const d = scrolled(parked, 300, true);
    expect(followModeOf(d)).toBe("driving");
    expect(followModeOf(settled(d))).toBe("anchored");
  });

  test("while driving every scroll is the reader's: it stays a drive", () => {
    expect(followModeOf(scrolled(driving, 500, false))).toBe("driving");
    expect(followModeOf(scrolled(driving, 500, true))).toBe("driving");
  });

  test("an announced navigation hands a follower to the reader at once", () => {
    // Before its first scroll event: a frame in between must not write the
    // end over it (a pinned prompt expanding in place, 2026-11-19).
    const nav = step(following, { t: "navigate" });
    expect(followModeOf(nav)).toBe("driving");
    expect(reconcile(nav, frame({ geometry: at(700) })).write).toBeNull();
    // One that moved nothing settles at the end: following again.
    expect(followModeOf(settled(nav))).toBe("following");
  });

  test("CHANGED: a navigation from a parked reader drives too, and settles back to parked", () => {
    // The old machine left `driving` / `anchored` as they were. The owner
    // drives from any position, so nothing it holds (an anchor's
    // correction) is written over the navigation's scroll.
    const nav = step(parked, { t: "navigate" });
    expect(followModeOf(nav)).toBe("driving");
    expect(followModeOf(settled(nav))).toBe("anchored");
    expect(followModeOf(step(driving, { t: "navigate" }))).toBe("driving");
  });

  test("find parks, and a reader scroll after it cannot resume following before the settle", () => {
    const f = step(following, { t: "find" });
    expect(followModeOf(f)).toBe("driving");
    // CHANGED: the old machine parked at once; here the drive is find's
    // until it settles — and arriving at the end mid-find does not follow.
    expect(followModeOf(scrolled(f, 0, true))).toBe("driving");
    expect(followModeOf(settled(scrolled(f, 0, true)))).toBe("anchored");
  });

  test("a scroll nobody asked for is put back at the end", () => {
    // The clamp as a card collapses, the browser's anchoring, a focus():
    // no intent, only a frame — and the frame writes the end.
    expect(reconcile(following, frame({ geometry: at(240) })).write).toEqual({
      kind: "end",
    });
    expect(reconcile(following, frame({ geometry: at(0) })).write).toBeNull();
  });

  test("no sequence of non-reader signals ever leaves following", () => {
    const g = [at(0), at(30), at(700), at(0, { scrollHeight: 900 })];
    const alphabet: ((s: S) => S)[] = [
      ...g.map((geometry) => (s: S) => reconcile(s, frame({ geometry })).state),
      ...g.map(
        (geometry) => (s: S) =>
          reconcile(s, frame({ geometry, motion: true })).state,
      ),
      // A settle with no drive in flight (the timer after a click).
      (s) => step(s, { t: "settle", sight: sight() }),
      // Typing in an editable: not a scroll.
      (s) => step(s, { t: "edit", sight: sight() }),
    ];
    const walk = (s: S, depth: number) => {
      expect(followModeOf(s)).toBe("following");
      if (depth > 0) for (const next of alphabet) walk(next(s), depth - 1);
    };
    walk(following, 4);
  });

  test("a click without a scroll changes nothing while following", () => {
    const clicked = step(following, {
      t: "act",
      reveal: true,
      sight: sight({ pressed: cand("card", 300) }),
      now: 0,
    });
    expect(clicked).toBe(following);
  });

  test("no observation writes while not following (2026-05-25)", () => {
    // The file-pane bug: content reflows taller, the end leaves the
    // viewport. A size-based hook read that as new content and scrolled.
    // Driving: nothing at all. Parked: never the end — only what keeps the
    // row the reader is on where it is.
    for (const f of FRAMES) {
      expect(reconcile(driving, f).write).toBeNull();
      const w = reconcile(parked, f).write;
      expect(w === null || w.kind === "top").toBe(true);
    }
  });

  test("a parked reader stays parked through any frames", () => {
    const go = (s: S, d: number) => {
      expect(followModeOf(s)).toBe("anchored");
      if (d > 0) for (const f of FRAMES) go(reconcile(s, f).state, d - 1);
    };
    go(parked, 2);
  });

  test("following joins a held reload restore, parked, until the reader asks for the end", () => {
    const held = step(initialOwnerState<string>(), {
      t: "restore",
      position: { kind: "offset", px: 700 },
    });
    const f = step(held, { t: "follow", threshold: T, at: "end" });
    expect(f.position).toEqual({ kind: "offset", px: 700 });
    expect(followModeOf(f)).toBe("anchored");
    expect(followModeOf(step(f, { t: "jump" }))).toBe("following");
  });

  test("following `here` keeps the position the owner has", () => {
    const a = anchored("a", 100);
    const f = step(a, { t: "follow", threshold: T, at: "here" });
    expect(f.position).toBe(a.position);
    expect(f.follow).toEqual({ threshold: T });
  });

  test("a follower's reader settled at the top keeps the row, never the start", () => {
    // Its older history is paged in above: the start would show it.
    const top = step(scrolled(following, H - V, false), {
      t: "settle",
      sight: sight({ geometry: at(H - V) }),
    });
    expect(anchorOf(top).target).toBe("first");
    // Not a follower: the start.
    const plain = step(
      step(anchored("a", 100), {
        t: "reader-scroll",
        geometry: at(H - V),
        movedDown: false,
      }),
      { t: "settle", sight: sight({ geometry: at(H - V) }) },
    );
    expect(plain.position).toEqual({ kind: "start" });
  });
});

describe("step — edit ends only a held offset", () => {
  test("an offset restore is let go, anchored on what is on screen", () => {
    const s = step(initialOwnerState<string>(), {
      t: "restore",
      position: { kind: "offset", px: 900 },
    });
    const next = step(s, { t: "edit", sight: sight() });
    expect(anchorOf(next).target).toBe("first");
  });
  test("an anchor, the end and a drive are kept", () => {
    const a = anchored("a", 100);
    expect(step(a, { t: "edit", sight: sight() })).toBe(a);
    const f = follower();
    expect(step(f, { t: "edit", sight: sight() })).toBe(f);
  });
});

describe("afterWrite — a correction is never repeated", () => {
  const seen = (
    before: number,
    applied: number,
    topBefore: number,
    topAfter: number | null,
  ) => ({
    before,
    applied,
    topBefore,
    topAfter,
    geometry: geo({ devicePixelRatio: 2 }),
  });
  test("an anchor that followed the write: nothing changes", () => {
    const s = anchored("a", 100);
    const r = afterWrite(s, seen(480, 20, 120, 100.2));
    expect(r.rewrite).toBeNull();
    expect(r.state).toBe(s);
  });
  test("a pinned anchor that did not follow: the content goes where it went, the anchor is kept where it is", () => {
    // Pressed at -10, it pinned down to 0; the write (+10) moved only the content.
    const s = anchored("a", -10);
    const r = afterWrite(s, seen(300, 10, 0, 0));
    expect(r.rewrite).toBe(290);
    expect(anchorOf(r.state).wantedTop).toBe(0);
    // The next frame sees the anchor at its wanted top: no write.
    const again = reconcile(r.state, frame({ tops: { a: 0 } }));
    expect(again.write).toBeNull();
  });
  test("a write that went most of the way: kept, the anchor rebased", () => {
    const s = anchored("a", 100);
    const r = afterWrite(s, seen(460, 40, 140, 110));
    expect(r.rewrite).toBeNull();
    expect(anchorOf(r.state).wantedTop).toBe(110);
  });
  test("an anchor gone after the write, or a write under half a device pixel: nothing", () => {
    const s = anchored("a", 100);
    expect(afterWrite(s, seen(470, 30, 130, null)).state).toBe(s);
    expect(afterWrite(s, seen(500, 0.2, 100.2, 100.2)).state).toBe(s);
  });
});

describe("reconcile — layout motion holds the viewport's bottom", () => {
  test("while motion runs the room covers the viewport's bottom, though the content reaches past it", () => {
    const s = anchored("a", 100);
    const r = reconcile(
      s,
      frame({
        motion: true,
        geometry: geo({ scrollTop: 500 }),
        tops: { a: 100 },
      }),
    );
    expect(r.write).toBeNull();
    expect(r.state.room).toBe(1301);
    // The next motion frame keeps it, whatever the content.
    const next = reconcile(
      r.state,
      frame({
        motion: true,
        geometry: geo({ scrollTop: 500 }),
        tops: { a: 100 },
      }),
    );
    expect(next.state.room).toBe(1301);
    // After the motion, content past it releases it.
    const after = reconcile(
      next.state,
      frame({ geometry: geo({ scrollTop: 500 }), tops: { a: 100 } }),
    );
    expect(after.state.room).toBeNull();
  });
  test("at the top nothing is held", () => {
    const s = anchored("a", 100);
    const r = reconcile(
      s,
      frame({
        motion: true,
        geometry: geo({ scrollTop: 0 }),
        tops: { a: 100 },
      }),
    );
    expect(r.state.room).toBeNull();
  });
});

describe("reconcile — an anchor at rest at the very end raises no room", () => {
  test("no write, no room: the browser's anchoring stays on", () => {
    // At the end of 3000 px: the anchor is where it is wanted.
    const s = anchored("a", 100);
    const r = reconcile(
      s,
      frame({ geometry: geo({ scrollTop: 2200 }), tops: { a: 100 } }),
    );
    expect(r.write).toBeNull();
    expect(r.state.room).toBeNull();
    expect(holdsClaim(r.state)).toBe(false);
  });
});

describe("held — scrolled with no anchor candidate, the offset stays", () => {
  const held: S = {
    ...initialOwnerState<string>(),
    position: { kind: "held" },
  };

  test("a settle with no candidate writes nothing, and stays held", () => {
    const driving: S = {
      ...anchored("old", 0),
      drive: {
        why: "reader",
        fromEnd: false,
        last: { distance: 900, movedDown: true },
      },
    };
    const settled = step(driving, {
      t: "settle",
      sight: sight({ firstOnScreen: null, geometry: geo({ scrollTop: 1500 }) }),
    });
    expect(settled.position).toEqual({ kind: "held" });
    const r = reconcile(settled, frame({ geometry: geo({ scrollTop: 1500 }) }));
    expect(r.write).toBeNull();
    expect(r.state.position).toEqual({ kind: "held" });
  });

  test("content resizing writes nothing", () => {
    for (const scrollHeight of [1600, 3000, 9000]) {
      const r = reconcile(
        held,
        frame({ geometry: geo({ scrollTop: 700, scrollHeight }) }),
      );
      expect(r.write).toBeNull();
      expect(r.state.position).toEqual({ kind: "held" });
    }
  });

  test("layout motion writes nothing, frame after frame", () => {
    let s = held;
    for (let i = 0; i < 10; i++) {
      const r = reconcile(
        s,
        frame({ motion: true, now: i * 16, geometry: geo({ scrollTop: 700 }) }),
      );
      expect(r.write).toBeNull();
      s = r.state;
    }
    expect(s.position).toEqual({ kind: "held" });
  });

  test("it keeps a room it holds, and never raises one", () => {
    const r = reconcile(
      { ...held, room: 1301 },
      frame({ geometry: geo({ scrollTop: 500, scrollHeight: 1200 }) }),
    );
    expect(r.state.room).toBe(1301);
    expect(reconcile(held, frame()).state.room).toBeNull();
  });

  test("it is no claim: the browser's anchoring stays on", () => {
    expect(holdsClaim(held)).toBe(false);
  });

  test("an act with nothing to anchor on changes nothing; with a candidate it anchors", () => {
    expect(
      step(held, {
        t: "act",
        reveal: true,
        sight: sight({ firstOnScreen: null }),
        now: 0,
      }).position,
    ).toEqual({ kind: "held" });
    expect(
      anchorOf(
        step(held, {
          t: "act",
          reveal: true,
          sight: sight({ pressed: cand("p", 90) }),
          now: 0,
        }),
      ).target,
    ).toBe("p");
  });

  test("the next settle with a candidate anchors on it", () => {
    const driving: S = {
      ...held,
      drive: {
        why: "reader",
        fromEnd: false,
        last: { distance: 400, movedDown: false },
      },
    };
    expect(
      anchorOf(step(driving, { t: "settle", sight: sight() })).target,
    ).toBe("first");
  });
});
