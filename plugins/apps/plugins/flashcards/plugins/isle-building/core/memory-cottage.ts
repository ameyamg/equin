// Flashcards' building on Isle: the memory cottage — a small half-timbered
// scholar's cottage, cream lime plaster in a dark oak frame under a
// persimmon-clay roof, the app's mark (a dark card with a persimmon card
// behind it, up and to the right) on a plaque over its teal door, and a
// card-catalogue cabinet standing in its yard. It is the app at work: on the
// ridge a great flashcard hangs on its pivot between two posts and now and
// then turns over — the cream face (the word) gives way to the teal back (its
// meaning) and back again — while one drawer of the cabinet slides out to
// show its cards and slides home.

import {
  bbox,
  bench,
  castShadow,
  dark,
  doorArch,
  fittings,
  grain,
  ink,
  jit,
  lantern,
  mix,
  moss,
  oblique,
  planks,
  poly,
  rectPts,
  shingles,
  shrub,
  snow,
  steps,
  stones,
  tufts,
  wash,
  windowRect,
  type Box,
  type BuildingSpec,
  type Ctx2D,
  type PaintState,
  type Pt,
  type Rnd,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";

const { INK, BRASS, BRASS_D, IRON, clamp01, ease, disc, seg, bar, glowPane } =
  fittings;

/** The app's own palette: its ground ink, cream card, persimmon and teal-green. */
const NIGHT_INK = "#131210";
const CREAM = "#f1ede3";
const PERSIMMON = "#e4572e";
const TEAL = "#3fa58a";
/** The cottage's materials. */
const PLASTER = "#e6ddc8";
const OAK = "#3d3229";
const TILE = mix(PERSIMMON, "#8a5a44", 0.45);
const CAB = "#7a5d40";

const GRAIN_BOX: Box = [-130, -215, 135, 45];
/** The front's half-width, its depth, the eave, the timber mid-rail. */
const HW = 58;
const D = 24;
const EAVE = -104;
const RAIL = -60;
const ROOF = oblique.gableRoof({
  x0: -HW - 9,
  x1: HW + 9,
  y: EAVE,
  d: D,
  rise: 44,
});
/** The middle of the ridge, the pivot the card turns on, the card's size and its posts' half-spread. */
const RC: Pt = [(ROOF.ridge[0][0] + ROOF.ridge[1][0]) / 2, ROOF.ridge[0][1]];
const PIVOT_Y = RC[1] - 22;
const CW = 44;
const CH = 28;
const POST = CW / 2 + 4;
/** The chimney: a brick stack rising behind the front slope. */
const CHIM = { x0: -44, x1: -32, yb: EAVE - 22, yt: -176, d: 10 } as const;
/** The card cabinet in the yard: its front box, a drawer bay's size, the bay that slides. */
const CABX0 = -112;
const CABX1 = -78;
const CABYB = 10;
const CABYT = -30;
const CABD = 14;
const BW = 13;
const BH = 9;
/** The top-left corner of drawer bay (column, row). */
const bay = (c: number, row: number): Pt => [
  CABX0 + 3 + c * (BW + 2),
  CABYT + 3 + row * (BH + 3),
];
const SLIDE = bay(1, 1);
/** How long one turn of the card takes, and one slide of the drawer (seconds). */
const TURN = 9;
const SLIDE_T = 13;

/** 0 → 1 between `a` and `b`, eased. */
const ss = (a: number, b: number, x: number): number =>
  ease(clamp01((x - a) / (b - a)));

/** A timber of the frame: a dark oak bar from (x0, y0) to (x1, y1), `w` wide. */
function timber(
  g: Ctx2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  w = 5,
): void {
  seg(g, x0, y0, x1, y1);
  bar(g, w, OAK, "rgba(255,236,200,.14)");
}

/** A drawer front, (x, y) its top-left: oak, a brass label holder with its card, a brass pull. */
function drawerFront(g: Ctx2D, x: number, y: number, lit: boolean): void {
  g.fillStyle = CAB;
  g.fillRect(x, y, BW, BH);
  ink(g, 0.8, 0.7);
  g.strokeRect(x, y, BW, BH);
  g.fillStyle = BRASS;
  g.fillRect(x + BW / 2 - 3.5, y + 1.5, 7, 3.4);
  g.fillStyle = lit ? "#ffe2a0" : CREAM;
  g.fillRect(x + BW / 2 - 2.6, y + 2.2, 5.2, 2);
  disc(g, x + BW / 2, y + BH - 2.2, 1.2);
  g.fillStyle = BRASS_D;
  g.fill();
}

/**
 * One face of the great card, centred on (0, 0): the word side cream with the
 * word in ink and a persimmon tab, the meaning side teal with its gloss in
 * cream. Handwriting is a scribble: at Isle's scale a word is its rhythm.
 */
function cardFace(g: Ctx2D, s: PaintState, back: boolean): void {
  const base = back ? TEAL : CREAM;
  g.fillStyle = s.night ? dark(base, 0.25) : base;
  g.fillRect(-CW / 2, -CH / 2, CW, CH);
  g.fillStyle = back ? CREAM : PERSIMMON;
  g.fillRect(CW / 2 - 9, -CH / 2, 9, 4);
  g.strokeStyle = back ? "rgba(241,237,227,.9)" : NIGHT_INK;
  g.lineWidth = back ? 1.3 : 2;
  g.lineCap = "round";
  g.lineJoin = "round";
  g.beginPath();
  if (back) {
    // the gloss: two quiet lines
    g.moveTo(-14, -3);
    g.lineTo(12, -3);
    g.moveTo(-14, 4);
    g.lineTo(5, 4);
  } else {
    // the word: four letters' loops
    g.moveTo(-14, 2);
    for (let k = 0; k < 4; k++) {
      const x = -14 + k * 7;
      g.quadraticCurveTo(x + 2, -7, x + 3.5, 2);
      g.quadraticCurveTo(x + 5, 5, x + 7, 0);
    }
  }
  g.stroke();
  g.strokeStyle = INK;
  g.lineWidth = 1.1;
  g.strokeRect(-CW / 2, -CH / 2, CW, CH);
}

/** The app's mark on a plaque centred on (x, y): a dark card, a persimmon card behind it up and to the right. */
function markPlaque(g: Ctx2D, r: Rnd, x: number, y: number): void {
  planks(g, x - 13, y - 12, x + 13, y + 12, r, {
    base: "#cfc5aa",
    vertical: false,
    pw: 6,
  });
  ink(g, 1.1);
  g.strokeRect(x - 13, y - 12, 26, 24);
  g.fillStyle = PERSIMMON;
  g.fillRect(x - 3, y - 9, 11, 11);
  g.fillStyle = NIGHT_INK;
  g.beginPath();
  g.roundRect(x - 8, y - 4, 13, 13, 2.5);
  g.fill();
  ink(g, 0.7, 0.6);
  g.stroke();
}

export const memoryCottage: BuildingSpec = {
  door: { kind: "leaf", w: 30, h: 54, head: 15 },
  footprint: {
    w: 126,
    depth: 60,
    ground: [-116, -112, 150, 50],
    upper: [-71, -267, 95, -112],
  },
  setting: ["lane", "square"],
  sign: { left: -124, right: 126 },
  chimney: { x: CHIM.x0 + 11, y: CHIM.yt - 4, puffs: 5, spread: 0.8 },
  lights: [
    [0, -30, 20],
    [-39, -77, 13],
    [39, -77, 13],
    [26, -46, 10],
    [-95, -18, 9],
  ],
  paint(g, s) {
    const r = s.rnd;
    const lit = s.night;
    castShadow(
      g,
      [
        [-60, 3],
        [60, 3],
        [130, 30],
        [140, 8],
        [80, -16],
      ],
      0.26,
    );
    // the right side wall: plaster in its oak frame, receding, in shade
    oblique.onSide(g, HW, () => {
      wash(
        g,
        () => {
          g.beginPath();
          g.rect(0, EAVE, D, -EAVE);
        },
        [0, EAVE, D, 0],
        dark(PLASTER, 0.1),
        r,
        { blob: 4, var: 12, stipple: 10, lw: 0 },
      );
      g.fillStyle = OAK;
      g.fillRect(D - 4, EAVE, 4, -EAVE);
      g.fillRect(0, RAIL - 2, D, 4);
      g.fillRect(0, EAVE, D, 4);
      g.fillStyle = "rgba(30,26,20,.38)";
      g.fillRect(0, EAVE, D, -EAVE);
    });
    oblique.inkFace(g, oblique.sideFace(HW, 0, EAVE, D), 1.2);
    // the front: lime plaster, the oak frame, braces in the side panels
    wash(
      g,
      () => {
        g.beginPath();
        g.rect(-HW, EAVE, 2 * HW, -EAVE);
      },
      [-HW, EAVE, HW, 0],
      PLASTER,
      r,
      { blob: 6, var: 12, stipple: 30, shadeA: 0.12, lw: 1.3 },
    );
    for (const x of [-HW + 2.5, HW - 2.5, -22, 22])
      timber(g, x, -10, x, EAVE + 2);
    timber(g, -HW, RAIL, HW, RAIL);
    timber(g, -HW, EAVE + 2, HW, EAVE + 2, 4);
    // the braces are no receding edges: they stiffen the front's lower panels
    oblique.diagonal(g, () => {
      timber(g, -HW + 3, -12, -24, RAIL + 2, 3.5);
      timber(g, HW - 3, -12, 24, RAIL + 2, 3.5);
    });
    // a stone plinth along the front and the side
    stones(g, -HW - 2, -10, HW + 2, 0, r, {
      rowH: 5,
      blockW: 14,
      base: "#a8a08e",
    });
    oblique.fill(g, oblique.sideFace(HW + 2, 0, -10, D), (sp) =>
      wash(g, () => poly(g, sp), bbox(sp), "#7b7466", r, {
        blob: 3,
        var: 12,
        lw: 1.1,
      }),
    );
    // windows either side, upstairs of the rail
    windowRect(g, -48, -64, 18, 26, r, { lit, frame: OAK, sill: "#b9ae94" });
    windowRect(g, 30, -64, 18, 26, r, { lit, frame: OAK, sill: "#b9ae94" });
    // the plaque with the app's mark over the door, the door, its step
    markPlaque(g, r, 0, -80);
    doorArch(g, 0, 0, 30, 54, r, { col: dark(TEAL, 0.32), surround: false });
    steps(g, 0, 2, 34, 1, r);
    // the lantern on its bracket by the door
    timber(g, 22, -58, 30, -58, 2);
    lantern(g, 28, -46, lit);
    // the chimney rising behind the front slope
    oblique.solid(g, CHIM, {
      side: (d, yt, yb) => {
        g.fillStyle = "#6f4334";
        g.fillRect(0, yt, d, yb - yt);
      },
      top: (x0, x1, d) => {
        g.fillStyle = "#2a201b";
        g.fillRect(x0, 0, x1 - x0, d);
        if (s.snow) snow.cover(g, rectPts(x0, 0, x1, d), { eave: null });
      },
      front: ([x0, yt, x1, yb]) => {
        stones(g, x0, yt, x1, yb, r, {
          rowH: 4,
          blockW: 6,
          base: "#94604a",
        });
      },
    });
    // the gable end: plaster, a king post
    oblique.fill(g, ROOF.gable, (pts) => {
      wash(g, () => poly(g, pts), bbox(pts), dark(PLASTER, 0.22), r, {
        blob: 3,
        var: 10,
        lw: 0,
      });
    });
    oblique.onSide(g, HW + 9, () => {
      g.fillStyle = OAK;
      g.fillRect(D / 2 - 2, RC[1] + 2, 4, EAVE - RC[1] - 2);
    });
    oblique.inkFace(g, ROOF.gable, 1.3);
    // the front slope: persimmon clay tiles
    oblique.fill(g, ROOF.slope, (pts) => {
      shingles(g, pts, r, { base: TILE, rowH: 6, w: 9, var: 26 });
      if (s.snow) snow.cover(g, pts);
    });
    oblique.inkFace(g, ROOF.slope, 1.5);
    seg(g, ROOF.ridge[0][0], RC[1], ROOF.ridge[1][0], RC[1]);
    bar(g, 3, dark(TILE, 0.35), "rgba(255,236,200,.25)");
    seg(g, -HW - 9, EAVE, HW + 9, EAVE);
    bar(g, 2.4, OAK, null);
    // the card's posts on the ridge (the card itself turns: animated)
    for (const x of [RC[0] - POST, RC[0] + POST]) {
      seg(g, x, RC[1], x, PIVOT_Y - 6);
      bar(g, 3, OAK, "rgba(255,236,200,.18)");
      disc(g, x, PIVOT_Y, 2.2);
      g.fillStyle = IRON;
      g.fill();
    }
    // the card cabinet in the yard: oak, two columns of drawers on short legs
    g.fillStyle = OAK;
    for (const x of [CABX0 + 2, CABX1 - 5]) g.fillRect(x, CABYB, 3, 5);
    oblique.solid(
      g,
      { x0: CABX0, x1: CABX1, yb: CABYB, yt: CABYT, d: CABD },
      {
        side: (d, yt, yb) => {
          planks(g, 0, yt, d, yb, r, { base: dark(CAB, 0.2), pw: 5 });
        },
        top: (x0, x1, d) => {
          g.fillStyle = mix(CAB, "#c9b089", 0.35);
          g.fillRect(x0, 0, x1 - x0, d);
          if (s.snow) snow.cover(g, rectPts(x0, 0, x1, d), { eave: null });
        },
        front: ([x0, yt, x1, yb]) => {
          g.fillStyle = dark(CAB, 0.25);
          g.fillRect(x0, yt, x1 - x0, yb - yt);
          for (let c = 0; c < 2; c++)
            for (let row = 0; row < 3; row++) {
              const [bx, by] = bay(c, row);
              if (bx === SLIDE[0] && by === SLIDE[1]) {
                g.fillStyle = lit ? "#5a3a1c" : "#1e1812";
                g.fillRect(bx, by, BW, BH);
              } else drawerFront(g, bx, by, lit);
            }
        },
      },
    );
    // a stack of cards on the cabinet, tied with a persimmon band
    for (let k = 0; k < 3; k++) {
      g.fillStyle = jit(CREAM, r, 8);
      g.fillRect(-104 + k * 0.6, CABYT - 3 - k * 2, 16, 2);
      ink(g, 0.5, 0.6);
      g.strokeRect(-104 + k * 0.6, CABYT - 3 - k * 2, 16, 2);
    }
    g.fillStyle = PERSIMMON;
    g.fillRect(-97, CABYT - 9, 2.5, 6);
    // a bench on the right, a pot of herbs
    bench(g, 74, 24, 34, r);
    shrub(g, 70, 4, 8, r, 1);
    moss(g, -HW - 2, HW + 2, 1, r, 14);
    tufts(g, -HW - 8, HW + 20, 3, r, 24);
    for (const [x, y, z, k] of [
      [-74, 36, 9, 0],
      [100, 42, 8, 2],
    ] as const)
      shrub(g, x, y, z, r, k);
    grain(g, GRAIN_BOX, r);
  },
  animate(g, s) {
    const t = s.t;
    const lit = s.night;
    // the drawer slides out toward us, shows its cards, slides home
    const c = t % SLIDE_T;
    const pull = 11 * (ss(2, 3.6, c) - ss(8, 9.6, c));
    const [ox, oy] = oblique.back([0, 0], -pull);
    g.save();
    g.translate(ox, oy);
    oblique.solid(
      g,
      {
        x0: SLIDE[0],
        x1: SLIDE[0] + BW,
        yb: SLIDE[1] + BH,
        yt: SLIDE[1],
        d: pull,
      },
      {
        side: (d, yt, yb) => {
          g.fillStyle = dark(CAB, 0.3);
          g.fillRect(0, yt, d, yb - yt);
        },
        top: (x0, x1, d) => {
          g.fillStyle = "#2a2018";
          g.fillRect(x0, 0, x1 - x0, d);
          // the cards standing in it, their tops seen from above
          for (let y = 1.5; y < d - 1; y += 2.5) {
            g.fillStyle = y < 3 ? TEAL : CREAM;
            g.fillRect(x0 + 1, y, x1 - x0 - 2, 1.4);
          }
        },
        front: () => drawerFront(g, SLIDE[0], SLIDE[1], lit),
        ink: 0.8,
      },
    );
    g.restore();
    // the great card turns over on its pivot: the word, then its meaning
    const k = Math.floor(t / TURN);
    const ph = (k + ss(TURN - 1.6, TURN, t - k * TURN)) * Math.PI;
    const sway = Math.sin(t * 1.7) * 0.05;
    const cos = Math.cos(ph + sway);
    g.save();
    g.translate(RC[0], PIVOT_Y);
    g.scale(1, Math.max(0.05, Math.abs(cos)));
    cardFace(g, s, cos < 0);
    g.restore();
    // the pins hold it either side
    for (const x of [RC[0] - POST + 2, RC[0] + POST - 2]) {
      seg(g, x - 2, PIVOT_Y, x + 2, PIVOT_Y);
      bar(g, 2, IRON, null);
    }
    // lamplight breathing in the windows and the drawer labels
    glowPane(g, s, -46, -88, 14, 22, 0.6);
    glowPane(g, s, 32, -88, 14, 22, 1.9);
  },
};
