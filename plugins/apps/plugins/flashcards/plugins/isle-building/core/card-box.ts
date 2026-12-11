// Flashcards' building on Isle: the card box — a great index-card box in the
// app's night-dark lacquer, its lid thrown back, cream cards standing in it
// between coloured tab dividers, a persimmon door in its front under the brass
// label holder, a note paper-clipped to its rim and a pencil as tall as the
// house planted in the yard. It is the app at work: every so often a card
// rises out of the front of the box, shows its word (a sitelen pona glyph),
// turns over to its meaning, and is filed further back, where cards rest
// longer — except the one in four it misses, which drops straight back in
// front to be asked again soon.

import {
  castShadow,
  dark,
  doorArch,
  fittings,
  grain,
  ink,
  jit,
  lantern,
  light,
  mix,
  moss,
  oblique,
  planks,
  poly,
  rectPts,
  shrub,
  snow,
  steps,
  tufts,
  windowRect,
  type Box,
  type BuildingSpec,
  type Ctx2D,
  type PaintState,
  type Rnd,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";

const {
  INK,
  BRASS,
  BRASS_D,
  BRASS_L,
  clamp01,
  ease,
  disc,
  seg,
  bar,
  rivet,
  ellShadow,
  glowPane,
} = fittings;

/** The app's own palette: its ground ink, cream card, persimmon, teal-green and far blue. */
const NIGHT_INK = "#1b1917";
const CREAM = "#f1ede3";
const PERSIMMON = "#e4572e";
const TEAL = "#3fa58a";
const FAR = "#6f8fc0";
/** The box's lacquered wood, its lining, the pencil's paint. */
const LACQUER = "#39342f";
const LINING = "#221f1c";
const PENCIL = "#e0a23a";

const GRAIN_BOX: Box = [-170, -300, 220, 70];
/** The box: its front's half-width, its top (the rim), how deep it is, how thick its walls are. */
const HW = 90;
const TOP = -98;
const D = 58;
const WALL = 4;
/** The lid standing open behind it: how far it rises above the rim, how thick it is. */
const LID = 62;
const LID_D = 5;
/** A card: the x it spans in the front plane, how tall it is. */
const CX0 = -HW + WALL + 3;
const CX1 = HW - WALL - 3;
const CARD_H = 90;

/** Where the rim is on screen `z` px back from the front, and how far right that depth carries. */
const rimY = (z: number): number => TOP - oblique.rise(z);

/**
 * What stands in the box, front to back, one every `PITCH` px of depth from
 * `ROW_Z`: a card (`h` above the rim), a tab divider (its tab at `tab`, in
 * `col`), or a free slot the turned card is filed into (`slot`: its
 * compartment). The compartments rest longer the further back they are.
 */
type Standing =
  | { readonly kind: "card"; readonly h: number; readonly lean?: number }
  | {
      readonly kind: "tab";
      readonly h: number;
      readonly tab: number;
      readonly col: string;
    }
  | { readonly kind: "slot" };
const ROW: readonly Standing[] = [
  { kind: "card", h: 22 },
  { kind: "tab", h: 23, tab: -64, col: PERSIMMON },
  { kind: "card", h: 22 },
  { kind: "card", h: 25 },
  { kind: "slot" },
  { kind: "tab", h: 24, tab: -16, col: TEAL },
  { kind: "card", h: 23 },
  { kind: "card", h: 26, lean: -0.035 },
  { kind: "slot" },
  { kind: "tab", h: 24, tab: 34, col: FAR },
  { kind: "card", h: 23 },
  { kind: "card", h: 27 },
  { kind: "card", h: 24 },
  { kind: "slot" },
];
const ROW_Z = 10;
const PITCH = 3.5;
const TAB_W = 28;
const TAB_H = 6;
const zOf = (i: number): number => ROW_Z + i * PITCH;
/** The slot in front of everything, where the next card comes up; the slots it can be filed into. */
const FRONT_Z = 5.5;
const SLOTS = ROW.flatMap((it, i) => (it.kind === "slot" ? [zOf(i)] : []));
/**
 * Where the turned card goes, cycle after cycle: one compartment back, two,
 * missed (back in front), three.
 */
const FILED: readonly number[] = [SLOTS[0]!, SLOTS[1]!, FRONT_Z, SLOTS[2]!];

/**
 * The screen y above which a card standing `z` px back shows: what stands in
 * front of it (the front wall's rim, then every card nearer than it) hides the
 * rest.
 */
function shownAbove(z: number): number {
  let y = rimY(WALL);
  ROW.forEach((it, i) => {
    if (it.kind !== "slot" && zOf(i) < z - 0.5)
      y = Math.min(y, rimY(zOf(i)) - it.h);
  });
  return y;
}

/** 0 → 1 between `a` and `b`, eased. */
const ss = (a: number, b: number, x: number): number =>
  ease(clamp01((x - a) / (b - a)));

/**
 * A sitelen pona glyph, centred on (0, 0), about 36 px across, stroked in the
 * current pen: pona (good — a smile), suno (sun), telo (water), pilin
 * (heart), sona (knowing), toki (speech).
 */
const GLYPHS: readonly ((g: Ctx2D) => void)[] = [
  (g) => {
    g.beginPath();
    g.arc(0, -10, 18, 0.14 * Math.PI, 0.86 * Math.PI);
    g.stroke();
  },
  (g) => {
    disc(g, 0, 0, 8);
    g.stroke();
    g.beginPath();
    for (const [x, y] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      g.moveTo(x * 12.5, y * 12.5);
      g.lineTo(x * 19, y * 19);
    }
    g.stroke();
  },
  (g) => {
    g.beginPath();
    for (const y of [-6, 6]) {
      g.moveTo(-18, y);
      g.bezierCurveTo(-9, y - 11, -3, y + 11, 6, y);
      g.quadraticCurveTo(12, y - 7, 18, y - 1);
    }
    g.stroke();
  },
  (g) => {
    g.beginPath();
    g.moveTo(0, 15);
    g.bezierCurveTo(-26, -3, -12, -22, 0, -7);
    g.bezierCurveTo(12, -22, 26, -3, 0, 15);
    g.closePath();
    g.stroke();
  },
  (g) => {
    g.strokeRect(-9, -3, 18, 18);
    rays(g, -8);
  },
  (g) => {
    disc(g, 0, 6, 9);
    g.stroke();
    rays(g, -8);
  },
];

/** The three short rays of sona and toki, fanning up from y. */
function rays(g: Ctx2D, y: number): void {
  g.beginPath();
  g.moveTo(0, y);
  g.lineTo(0, y - 9);
  g.moveTo(-9, y + 1);
  g.lineTo(-15, y - 6);
  g.moveTo(9, y + 1);
  g.lineTo(15, y - 6);
  g.stroke();
}

/** A line of handwriting from (x, y), `n` letters of `w`: at Isle's scale a word is its rhythm. */
function scribble(g: Ctx2D, x: number, y: number, n: number, w: number): void {
  g.beginPath();
  g.moveTo(x, y);
  for (let k = 0; k < n; k++) {
    const xx = x + k * w;
    g.quadraticCurveTo(xx + w * 0.3, y - w, xx + w * 0.5, y);
    g.quadraticCurveTo(xx + w * 0.7, y + w * 0.4, xx + w, y - w * 0.2);
  }
  g.stroke();
}

/**
 * The card in the air, centred on (0, 0): its word side cream under a
 * persimmon rule, the glyph in ink; its meaning side the app's own dark card,
 * the gloss in cream beside a persimmon mark.
 */
function cardFace(g: Ctx2D, s: PaintState, back: boolean, glyph: number): void {
  const w = CX1 - CX0;
  g.fillStyle = back ? NIGHT_INK : s.night ? "#fff3d6" : CREAM;
  g.beginPath();
  g.roundRect(-w / 2, -CARD_H / 2, w, CARD_H, 3);
  g.fill();
  g.lineCap = "round";
  g.lineJoin = "round";
  if (back) {
    g.fillStyle = PERSIMMON;
    g.beginPath();
    g.roundRect(-w / 2 + 12, -CARD_H / 2 + 12, 16, 16, 3);
    g.fill();
    g.strokeStyle = "rgba(241,237,227,.92)";
    g.lineWidth = 2.6;
    scribble(g, -w / 2 + 42, -14, 9, 9);
    g.strokeStyle = "rgba(241,237,227,.5)";
    g.lineWidth = 2;
    scribble(g, -w / 2 + 14, 12, 14, 8);
    scribble(g, -w / 2 + 14, 29, 8, 8);
  } else {
    g.fillStyle = PERSIMMON;
    g.fillRect(-w / 2 + 6, -CARD_H / 2 + 11, w - 12, 2);
    g.strokeStyle = NIGHT_INK;
    g.lineWidth = 3.6;
    g.save();
    g.translate(0, 7);
    g.scale(1.3, 1.3);
    GLYPHS[glyph % GLYPHS.length]!(g);
    g.restore();
    if (s.night) {
      // by night the word side glows like a paper lantern
      g.save();
      g.globalCompositeOperation = "lighter";
      g.fillStyle = "rgba(255,206,140,.2)";
      g.fillRect(-w / 2, -CARD_H / 2, w, CARD_H);
      g.restore();
    }
  }
  g.strokeStyle = INK;
  g.lineWidth = 1.3;
  g.beginPath();
  g.roundRect(-w / 2, -CARD_H / 2, w, CARD_H, 3);
  g.stroke();
}

/** One thing standing in the box, `z` back: a card, or a divider with its tab. */
function standing(g: Ctx2D, r: Rnd, it: Standing, z: number, first: boolean) {
  if (it.kind === "slot") return;
  const y1 = rimY(z) + 3;
  const y0 = rimY(z) - it.h;
  const x0 = CX0 + z;
  const x1 = CX1 + z;
  g.save();
  if (it.kind === "card" && it.lean) {
    g.translate((x0 + x1) / 2, y1);
    g.rotate(it.lean);
    g.translate(-(x0 + x1) / 2, -y1 - 3);
  }
  g.beginPath();
  if (it.kind === "tab") {
    const tx = it.tab + z;
    g.moveTo(x0, y1);
    g.lineTo(x0, y0);
    g.lineTo(tx, y0);
    g.lineTo(tx + 2, y0 - TAB_H);
    g.lineTo(tx + TAB_W - 2, y0 - TAB_H);
    g.lineTo(tx + TAB_W, y0);
    g.lineTo(x1, y0);
    g.lineTo(x1, y1);
    g.closePath();
    g.fillStyle = jit(mix(it.col, "#d9c9a8", 0.18), r, 6);
  } else {
    g.rect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = jit(CREAM, r, 9);
  }
  g.fill();
  ink(g, 0.9, 0.7);
  g.stroke();
  if (it.kind === "tab") {
    // the tab's label
    g.fillStyle = CREAM;
    g.fillRect(it.tab + z + 5, y0 - TAB_H + 1.6, TAB_W - 10, 3);
  } else if (first) {
    // the front card shows its face: a rule, a word
    g.fillStyle = PERSIMMON;
    g.fillRect(x0 + 5, y0 + 5, x1 - x0 - 10, 1.2);
    g.strokeStyle = "rgba(27,25,23,.75)";
    g.lineWidth = 1.5;
    scribble(g, x0 + 14, y0 + 15, 10, 5.5);
    scribble(g, x0 + 92, y0 + 15, 6, 5.5);
  }
  g.restore();
}

/** A brass corner plate at the corner (x, y) of a face, its arms going `sx`, `sy`. */
function cornerPlate(g: Ctx2D, x: number, y: number, sx: number, sy: number) {
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + 13 * sx, y);
  g.lineTo(x + 13 * sx, y + 4 * sy);
  g.lineTo(x + 4 * sx, y + 4 * sy);
  g.lineTo(x + 4 * sx, y + 13 * sy);
  g.lineTo(x, y + 13 * sy);
  g.closePath();
  g.fillStyle = BRASS;
  g.fill();
  ink(g, 0.8, 0.7);
  g.stroke();
  rivet(g, x + 9.5 * sx - 0.5, y + 2 * sy - 0.5, 0.9);
  rivet(g, x + 2 * sx - 0.5, y + 9.5 * sy - 0.5, 0.9);
}

/** The lacquered boards of a wall, flat from (x0, y0) to (x1, y1). */
function lacquer(
  g: Ctx2D,
  r: Rnd,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  base = LACQUER,
): void {
  planks(g, x0, y0, x1, y1, r, { base, vertical: false, pw: 12 });
  // the lacquer's sheen: a soft light along the top boards
  const gl = g.createLinearGradient(0, y0, 0, y1);
  gl.addColorStop(0, "rgba(255,240,214,.10)");
  gl.addColorStop(0.5, "rgba(255,240,214,0)");
  gl.addColorStop(1, "rgba(0,0,0,.14)");
  g.fillStyle = gl;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
}

/** The note paper-clipped over the rim, right of the door: a heart on it. */
function clippedNote(g: Ctx2D): void {
  g.save();
  g.translate(60, TOP + 3);
  g.rotate(0.06);
  g.fillStyle = "rgba(20,16,12,.3)";
  g.fillRect(-13, 1.5, 28, 22);
  g.fillStyle = CREAM;
  g.fillRect(-14, 0, 28, 22);
  ink(g, 0.9, 0.7);
  g.strokeRect(-14, 0, 28, 22);
  g.strokeStyle = PERSIMMON;
  g.lineWidth = 2;
  g.lineJoin = "round";
  g.save();
  g.translate(0, 12);
  g.scale(0.36, 0.36);
  g.lineWidth = 5.5;
  GLYPHS[3]!(g);
  g.restore();
  // the paper clip, over the rim: two loops of wire
  g.lineCap = "round";
  for (const [lw, col] of [
    [3, "rgba(40,34,28,.8)"],
    [1.6, "#c5c8cc"],
  ] as const) {
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.beginPath();
    g.moveTo(-7, 9);
    g.lineTo(-7, -9);
    g.arc(-3.5, -9, 3.5, Math.PI, 0);
    g.lineTo(0, 11);
    g.arc(-2.5, 11, 2.5, 0, Math.PI);
    g.lineTo(-5, -5);
    g.stroke();
  }
  g.restore();
}

/** The pencil planted in the yard, point up, its foot at (x, y), `h` tall. */
function pencil(g: Ctx2D, r: Rnd, x: number, y: number, h: number): void {
  ellShadow(g, x + 5, y + 1, 12, 4, 0.3);
  const w = 5;
  const neck = y - h + 15;
  // the eraser in its ferrule, at the foot
  g.fillStyle = "#d98a80";
  g.fillRect(x - w, y - 7, 2 * w, 7);
  g.fillStyle = BRASS_L;
  g.fillRect(x - w, y - 15, 2 * w, 8);
  g.fillStyle = BRASS_D;
  for (const yy of [y - 13, y - 10]) g.fillRect(x - w, yy, 2 * w, 1);
  // the painted shaft, three of its six sides showing
  for (const [x0, x1, k] of [
    [-w, -w / 3, 0.1],
    [-w / 3, w / 2.2, 0],
    [w / 2.2, w, -0.18],
  ] as const) {
    g.fillStyle = k > 0 ? light(PENCIL, k) : dark(PENCIL, -k);
    g.fillRect(x + x0, neck, x1 - x0, y - 15 - neck);
  }
  // the cut wood and the lead
  g.beginPath();
  g.moveTo(x - w, neck);
  g.lineTo(x - 1.4, neck - 11);
  g.lineTo(x + 1.4, neck - 11);
  g.lineTo(x + w, neck);
  g.closePath();
  g.fillStyle = jit("#e3c79c", r, 6);
  g.fill();
  g.beginPath();
  g.moveTo(x - 1.4, neck - 11);
  g.lineTo(x, neck - 15);
  g.lineTo(x + 1.4, neck - 11);
  g.closePath();
  g.fillStyle = NIGHT_INK;
  g.fill();
  ink(g, 1.1);
  g.beginPath();
  g.moveTo(x - w, y);
  g.lineTo(x - w, neck);
  g.lineTo(x, neck - 15);
  g.lineTo(x + w, neck);
  g.lineTo(x + w, y);
  g.closePath();
  g.stroke();
}

/** The lid's box: it stands on the back wall, a little past upright. */
const LID_BOX = {
  x0: -HW + D,
  x1: HW + D,
  yb: rimY(D),
  yt: rimY(D) - LID,
  d: LID_D,
} as const;
/** The bundle of spare cards in the yard, tied with a persimmon ribbon. */
const BUNDLE = { x0: -82, x1: -46, yb: 40, yt: 25, d: 22 } as const;

export const cardBox: BuildingSpec = {
  door: { kind: "leaf", w: 34, h: 58, head: 17 },
  footprint: {
    w: 180,
    depth: 62,
    ground: [-138, -112, 181, 51],
    upper: [-92, -264, 157, -112],
  },
  setting: ["lane", "square"],
  sign: { left: -146, right: 154 },
  lights: [
    [0, -30, 22],
    [-61, -43, 14],
    [-32, -62, 9],
    [HW + 30, -73, 12],
  ],
  paint(g, s) {
    const r = s.rnd;
    const lit = s.night;
    castShadow(
      g,
      [
        [-HW, 3],
        [HW, 3],
        [HW + 44, 24],
        [HW + D + 24, -10],
        [HW + D, -38],
      ],
      0.26,
    );
    // the lid, thrown back: it stands behind the cards
    oblique.solid(g, LID_BOX, {
      side: (d, yt, yb) => lacquer(g, r, 0, yt, d, yb, dark(LACQUER, 0.1)),
      top: (x0, x1, d) => {
        g.fillStyle = light(LACQUER, 0.12);
        g.fillRect(x0, 0, x1 - x0, d);
        if (s.snow) snow.cover(g, rectPts(x0, 0, x1, d), { eave: null });
      },
      front: ([x0, yt, x1, yb]) => {
        lacquer(g, r, x0, yt, x1, yb, LINING);
        // its lip, and what somebody chalked inside it: toki pona
        g.strokeStyle = light(LACQUER, 0.16);
        g.lineWidth = 3;
        g.strokeRect(x0 + 2.5, yt + 2.5, x1 - x0 - 5, yb - yt - 3);
        g.strokeStyle = "rgba(241,237,227,.78)";
        g.lineCap = "round";
        g.lineJoin = "round";
        for (const [gx, k] of [
          [x0 + 44, 5],
          [x0 + 70, 0],
        ] as const) {
          g.save();
          g.translate(gx, yt + 19);
          g.scale(0.5, 0.5);
          g.lineWidth = 3.4;
          GLYPHS[k]!(g);
          g.restore();
        }
      },
    });
    if (s.snow) snow.cap(g, LID_BOX.x0 + 3, LID_BOX.x1 - 3, LID_BOX.yt);
    // the brass stay that holds it open
    seg(g, HW + D - 5, rimY(D) - 30, HW + D - 26, rimY(D - 26) - 1);
    bar(g, 2.2, BRASS, "rgba(255,244,214,.4)");
    // the box: its right side going back, a window in it
    const body = { x0: -HW, x1: HW, yb: 0, yt: TOP, d: D } as const;
    oblique.solid(g, body, {
      side: (d, yt, yb) => {
        lacquer(g, r, 0, yt, d, yb);
        windowRect(g, 20, -38, 19, 28, r, {
          lit,
          frame: BRASS_D,
          sill: BRASS,
        });
        g.fillStyle = BRASS;
        g.fillRect(d - 4, yb - 13, 4, 13);
        g.fillRect(d - 4, yt, 4, 13);
      },
      front: () => {},
      ink: 0,
    });
    oblique.inkFace(g, oblique.sideFace(HW, 0, TOP, D), 1.2);
    // inside, seen from above: the dark lining, then everything standing in it, back to front
    oblique.onTop(g, TOP, () => {
      g.fillStyle = LINING;
      g.fillRect(-HW, 0, 2 * HW, D);
    });
    // the left wall's rim first: the cards stand in front of its far end
    const rim = (x0: number, x1: number, d: number) => {
      const f = oblique.topFace(x0, x1, TOP, d);
      oblique.fill(g, f, (pts) => {
        poly(g, pts);
        g.fillStyle = light(LACQUER, 0.14);
        g.fill();
      });
      oblique.inkFace(g, f, 0.9);
    };
    rim(-HW, -HW + WALL, D);
    for (let i = ROW.length - 1; i >= 0; i--)
      standing(g, r, ROW[i]!, zOf(i), i === 0);
    // the right and the front wall's rims, over the cards' feet
    rim(HW - WALL, HW, D);
    rim(-HW, HW, WALL);
    if (s.snow) snow.cap(g, -HW + 2, HW - 2, TOP - 1);
    // the front: lacquered boards, the box joints showing at either end
    lacquer(g, r, -HW, TOP, HW, 0);
    for (let y = TOP + 3, k = 0; y < -14; y += 9, k++)
      if (k % 2 === 0)
        for (const x of [-HW, HW - 5]) {
          g.fillStyle = light(LACQUER, 0.13);
          g.fillRect(x, y, 5, 9);
          ink(g, 0.6, 0.5);
          g.strokeRect(x, y, 5, 9);
        }
    ink(g, 1.4);
    g.strokeRect(-HW, TOP, 2 * HW, -TOP);
    cornerPlate(g, -HW, 0, 1, -1);
    cornerPlate(g, HW, 0, -1, -1);
    cornerPlate(g, -HW, TOP, 1, 1);
    cornerPlate(g, HW, TOP, -1, 1);
    // the label holder over the door: a brass frame, the box's label in it
    g.fillStyle = BRASS;
    g.fillRect(-23, TOP + 7, 46, 18);
    ink(g, 1, 0.8);
    g.strokeRect(-23, TOP + 7, 46, 18);
    g.fillStyle = lit ? "#ffe9b8" : CREAM;
    g.fillRect(-20, TOP + 9.5, 40, 13);
    g.fillStyle = PERSIMMON;
    g.fillRect(-18, TOP + 12.5, 36, 1);
    g.strokeStyle = "rgba(27,25,23,.8)";
    g.lineWidth = 1.3;
    g.lineCap = "round";
    scribble(g, -15, TOP + 19, 7, 4.2);
    for (const x of [-21.5, 21.5]) rivet(g, x - 0.5, TOP + 15.5, 0.8);
    // the door: persimmon in a card-paper surround, a brass pull
    g.strokeStyle = "#d8d0bd";
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-19, 0);
    g.lineTo(-19, -41);
    g.arc(0, -41, 19, Math.PI, 0);
    g.lineTo(19, 0);
    g.stroke();
    ink(g, 0.8, 0.6);
    g.beginPath();
    g.moveTo(-21, 0);
    g.lineTo(-21, -41);
    g.arc(0, -41, 21, Math.PI, 0);
    g.lineTo(21, 0);
    g.stroke();
    doorArch(g, 0, 0, 34, 58, r, {
      col: mix(PERSIMMON, "#8a4a30", 0.3),
      surround: false,
    });
    steps(g, 0, 2, 40, 1, r);
    // an index-card window on the left, the lantern between it and the door
    windowRect(g, -76, -32, 30, 22, r, {
      lit,
      frame: BRASS_D,
      sill: BRASS,
    });
    seg(g, -39, -70, -32, -70);
    bar(g, 2, BRASS_D, null);
    lantern(g, -32, -58, lit);
    // and on the right, a note clipped over the rim
    clippedNote(g);
    // the yard: the pencil, a bundle of spare cards, green
    pencil(g, r, -114, 16, 108);
    castShadow(
      g,
      [
        [BUNDLE.x0, BUNDLE.yb + 2],
        [BUNDLE.x1, BUNDLE.yb + 2],
        [BUNDLE.x1 + 30, BUNDLE.yb - 8],
        [BUNDLE.x1 + BUNDLE.d, BUNDLE.yb - 17],
      ],
      0.2,
    );
    oblique.solid(g, BUNDLE, {
      side: (d, yt, yb) => {
        g.fillStyle = dark(CREAM, 0.12);
        g.fillRect(0, yt, d, yb - yt);
        g.fillStyle = "rgba(60,50,40,.35)";
        for (let y = yt + 2; y < yb; y += 2.5) g.fillRect(0, y, d, 0.6);
        g.fillStyle = dark(PERSIMMON, 0.15);
        g.fillRect(d / 2 - 2, yt, 4, yb - yt);
      },
      top: (x0, x1, d) => {
        g.fillStyle = CREAM;
        g.fillRect(x0, 0, x1 - x0, d);
        g.fillStyle = "rgba(111,143,192,.6)";
        for (let y = 6; y < d - 2; y += 4)
          g.fillRect(x0 + 3, y, x1 - x0 - 6, 0.7);
        g.fillStyle = PERSIMMON;
        g.fillRect(x0, d / 2 - 2, x1 - x0, 4);
        g.fillRect((x0 + x1) / 2 - 2, 0, 4, d);
        if (s.snow)
          snow.cover(g, rectPts(x0, 0, x1, d), { eave: null, thick: 0.8 });
      },
      front: ([x0, yt, x1, yb]) => {
        g.fillStyle = jit(CREAM, r, 6);
        g.fillRect(x0, yt, x1 - x0, yb - yt);
        g.fillStyle = "rgba(60,50,40,.4)";
        for (let y = yt + 2; y < yb; y += 2.5)
          g.fillRect(x0, y + (r() - 0.5) * 0.6, x1 - x0, 0.6);
        g.fillStyle = PERSIMMON;
        g.fillRect((x0 + x1) / 2 - 2, yt, 4, yb - yt);
      },
      shade: 0.2,
      ink: 1.1,
    });
    oblique.contact(g, body, 0.3);
    moss(g, -HW, HW, 1, r, 10);
    tufts(g, -HW - 10, HW + 20, 3, r, 26);
    for (const [x, y, z, k] of [
      [64, 34, 9, 0],
      [-128, 36, 7, 2],
      [116, 30, 8, 1],
    ] as const)
      shrub(g, x, y, z, r, k);
    grain(g, GRAIN_BOX, r);
  },
  animate(g, s) {
    const T = 13;
    const k = Math.floor(s.t / T);
    const c = s.t - k * T;
    const target = FILED[k % FILED.length]!;
    const missed = target === FRONT_Z;
    // up out of the front, across to its slot, down into it
    const up = ss(0.3, 1.8, c);
    const down = ss(8.8, 10.4, c);
    const across = ss(7.3, 8.8, c);
    const z = FRONT_Z + (target - FRONT_Z) * across;
    const lift = 34;
    const sunk = -CARD_H - 4;
    const b =
      (down > 0 ? lift + (sunk - lift) * down : sunk + (lift - sunk) * up) +
      (up >= 1 && down <= 0 ? Math.sin(s.t * 1.6) * 1.6 : 0);
    // a missed card shakes its head before it goes back
    const shake = missed
      ? Math.sin((c - 7.3) * 9) * 4 * ss(7.3, 7.6, c) * (1 - ss(8.4, 8.8, c))
      : 0;
    // it turns over once: the word, then its meaning
    const turn = ss(4.2, 5.1, c) * Math.PI;
    const cos = Math.cos(turn);
    if (c > 0.3 && c < 10.4) {
      const [cx, by] = oblique.at(shake, z, -TOP + b);
      g.save();
      g.beginPath();
      g.rect(-400, -600, 800, 600 + shownAbove(z));
      g.clip();
      g.translate(cx, by - CARD_H / 2);
      g.scale(Math.max(0.04, Math.abs(cos)), 1);
      cardFace(g, s, cos < 0, k);
      g.restore();
    }
    // lamplight breathing in the windows
    glowPane(g, s, -74, -52, 26, 18, 0.6);
    oblique.onSide(g, HW, () => glowPane(g, s, 22, -64, 15, 24, 1.9));
  },
};
