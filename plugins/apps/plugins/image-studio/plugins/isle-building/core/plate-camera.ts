// Image Studio's building on Isle: a giant bellows plate camera standing in
// profile on its darkroom — a mahogany rear standard, a pleated leather
// bellows tapering to the front standard, a brass lens pointing right, all on
// a racked bed that oversails a boarded darkroom with a red safelight over its
// door. It is the app at work: the flash pan on the front standard goes off,
// and a print on the drying line in the yard comes out of noise (coarse
// blocks, then fine, then the picture), hangs a while, and is taken again;
// the lens's iris breathes and snaps at the flash; the focusing cloth over
// the back stirs; the prints sway on their pegs; smoke drifts off the pan.

import {
  accent,
  barrel,
  castShadow,
  crate,
  dark,
  doorArch,
  fittings,
  grain,
  hline,
  ink,
  ivy,
  light,
  mix,
  moss,
  oblique,
  planks,
  poly,
  shrub,
  snow,
  steps,
  stones,
  tufts,
  type Box,
  type BuildingSpec,
  type Ctx2D,
  type Pt,
  type Rnd,
} from "@plugins/apps/plugins/isle/plugins/buildings/core";

const {
  TAU,
  INK,
  BRASS,
  BRASS_D,
  BRASS_L,
  IRON,
  clamp01,
  ease,
  disc,
  seg,
  ellShadow,
  bar,
  rivet,
  streaks,
  porthole,
  gust,
  glowPane,
  puff,
} = fittings;

const GRAIN_BOX: Box = [-210, -320, 190, 50];

/** Every volume is D deep; what sits on the camera's axis (the lens, the flash pole) is Z back. */
const D = 44;
const Z = D / 2;
/** How far up the screen a point on the axis sits. */
const ZS = oblique.rise(Z);

/** The darkroom the camera stands on: its front from -BASE to BASE, BASE_H tall. */
const BASE = 78;
const BASE_H = 104;
/** The camera's bed: from BED_X0 to BED_X1, its top at BED_Y. */
const BED_X0 = -124;
const BED_X1 = 128;
const BED_Y = -BASE_H - 12;
/** The rear standard (the plate holder) and the front standard (the lens board): x0, x1, top. */
const REAR = [-116, -78, -252] as const;
const FRONT = [58, 84, -238] as const;
/** The bellows: its top and bottom at the rear standard, and at the front one. */
const BELLOWS_REAR = [-240, -128] as const;
const BELLOWS_FRONT = [-216, -152] as const;
const PLEATS = 9;
const PLEAT = 6;
/** The bellows is narrower than the standards: it starts this far back, and is this deep. */
const BELLOWS_Z = 6;
const BELLOWS_D = D - 2 * BELLOWS_Z;

/** The lens: its axis's height, the barrel (radius, length) and the hood on its end. */
const LENS_Y = -177;
const BARREL = [18, 32] as const;
const HOOD = [22, 12] as const;
const LENS_END = FRONT[1] + BARREL[1] + HOOD[1];
/** The flash pan on its pole, stepped on the front standard: x, the pole's foot, the pan's y. */
const FLASH: Pt = [(FRONT[0] + FRONT[1]) / 2 + Z, -298];
const FLASH_FOOT = FRONT[2] - ZS;
/** The flash goes off this often (seconds); each print on the line is taken every other flash. */
const FLASH_EVERY = 15;

/** The drying line: from the camera's back to the tall post in the yard, sagging between. */
const LINE_A: Pt = [-116, -170];
const LINE_B: Pt = [-200, -172];
const LINE_C = -160;
/** The y of the line at `x`. */
function lineY(x: number): number {
  const u = (x - LINE_A[0]) / (LINE_B[0] - LINE_A[0]);
  return (
    (1 - u) * (1 - u) * LINE_A[1] + 2 * u * (1 - u) * LINE_C + u * u * LINE_B[1]
  );
}
/** The prints pegged on it (their x), a print's paper and the picture on it. */
const PRINTS = [-141, -177] as const;
const PAPER = [32, 41] as const;
const PIC = 26;
const CELL = 3.25;
/** A print's life: it comes out of noise, hangs, fades for the next exposure. */
const PRINT_LIFE = FLASH_EVERY * PRINTS.length;
const DEVELOP = 6;
const FADE = 3;

type Rgb3 = readonly [number, number, number];

const lerp3 = (a: Rgb3, b: Rgb3, t: number): Rgb3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** A fixed pseudo-random value in [0, 1) for a cell at a step: the animation takes no random stream. */
function hash(i: number, j: number, k: number): number {
  const n = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

/** The pictures that come out on the prints: the colour at (u, v), both 0..1 from the top-left. */
const SCENES: readonly ((u: number, v: number) => Rgb3)[] = [
  // a sun going down into the sea
  (u, v) => {
    if (v > 0.64) {
      const glint = Math.abs(u - 0.6) < 0.1 * (1.4 - v) ? 60 : 0;
      return [52 + glint * 2.6, 84 + glint * 1.6, 122 + (v - 0.64) * 40];
    }
    if (Math.hypot(u - 0.6, v - 0.5) < 0.16) return [250, 226, 150];
    return lerp3([92, 96, 150], [238, 146, 92], clamp01(v / 0.64));
  },
  // green hills under a cloud
  (u, v) => {
    const far = 0.52 + 0.1 * Math.sin(u * 5.2 + 1);
    const near = 0.72 + 0.09 * Math.sin(u * 3.4 + 3.6);
    if (v > near) return [94, 132, 70];
    if (v > far) return [128, 160, 92];
    const cloud =
      Math.hypot((u - 0.3) * 0.6, v - 0.24) < 0.1 ||
      Math.hypot((u - 0.45) * 0.6, v - 0.28) < 0.08;
    return cloud ? [244, 242, 232] : lerp3([120, 170, 214], [196, 220, 230], v);
  },
  // a mountain under the moon
  (u, v) => {
    const peak = 0.34 + Math.abs(u - 0.42) * 1.05;
    if (v > peak) return v < peak + 0.12 ? [226, 230, 238] : [70, 78, 104];
    if (Math.hypot(u - 0.8, v - 0.2) < 0.1) return [246, 240, 210];
    return lerp3([28, 34, 66], [64, 72, 118], v / 0.7);
  },
  // a red sail on a green sea
  (u, v) => {
    if (v > 0.7) return [60, 128, 124];
    if (v > 0.62 && Math.abs(u - 0.5) < 0.22) return [92, 62, 44];
    if (u > 0.5 && u < 0.5 + (v - 0.14) * 0.62 && v < 0.6) return [206, 84, 62];
    if (u < 0.47 && u > 0.47 - (v - 0.26) * 0.5 && v < 0.6)
      return [236, 226, 200];
    return lerp3([150, 196, 220], [232, 226, 200], v / 0.7);
  },
];

/** Where the top (and the bottom) of the sheared circle a tube shows sits, per px of its radius. */
const TUBE_X = 0.7 / Math.hypot(1, 0.7);
const TUBE_Y = 1 / Math.hypot(1, 0.7) + 0.7 * TUBE_X;
/** The angles, in the tube's cross-section, between which its near half is seen. */
const TUBE_NEAR = Math.atan2(1, -0.7);

/**
 * A brass tube lying along the camera's axis from `x0`, `len` long and `rad`
 * in radius: round, so it has no side wall — its body is the sweep of the
 * circle its cross-section shows on a face that looks right, and its end is
 * that circle. `rings`: turned rings along it (0..1).
 */
function tube(
  g: Ctx2D,
  x0: number,
  len: number,
  rad: number,
  rings: readonly number[],
): void {
  const cy = LENS_Y - ZS;
  const kx = TUBE_X * rad;
  const ky = TUBE_Y * rad;
  const b = x0 + Z;
  const end = (x: number, r: number) =>
    oblique.onSide(g, x, () => disc(g, Z, LENS_Y, r));
  const gr = g.createLinearGradient(0, cy - ky, 0, cy + ky);
  gr.addColorStop(0, BRASS_L);
  gr.addColorStop(0.3, BRASS);
  gr.addColorStop(0.72, BRASS_D);
  gr.addColorStop(1, dark(BRASS_D, 0.35));
  g.fillStyle = gr;
  end(x0, rad);
  g.fill();
  // the sweep: its top and bottom run level; its ends are the circle's own tangents, never a receding edge
  oblique.diagonal(g, () => {
    g.beginPath();
    g.moveTo(b + kx, cy - ky);
    g.lineTo(b + len + kx, cy - ky);
    g.lineTo(b + len - kx, cy + ky);
    g.lineTo(b - kx, cy + ky);
    g.closePath();
    g.fill();
  });
  ink(g, 1.4);
  seg(g, b + kx, cy - ky, b + len + kx, cy - ky);
  g.stroke();
  seg(g, b - kx, cy + ky, b + len - kx, cy + ky);
  g.stroke();
  for (const k of [0, ...rings])
    oblique.onSide(g, x0 + len * k, () => {
      g.beginPath();
      g.arc(Z, LENS_Y, rad, TUBE_NEAR, TUBE_NEAR + Math.PI);
      g.strokeStyle = k ? "rgba(48,38,28,.5)" : INK;
      g.lineWidth = k ? 0.9 : 1.3;
      g.stroke();
    });
  end(x0 + len, rad);
  g.fillStyle = gr;
  g.fill();
  ink(g, 1.4);
  g.stroke();
}

/** Brass corner plates on the rectangle from (x0, y0) to (x1, y1), `c` their size. */
function corners(
  g: Ctx2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  c: number,
): void {
  for (const [x, y] of [
    [x0, y0],
    [x1 - c, y0],
    [x0, y1 - c],
    [x1 - c, y1 - c],
  ] as const) {
    g.fillStyle = BRASS;
    g.fillRect(x, y, c, c);
    g.fillStyle = "rgba(255,244,210,.3)";
    g.fillRect(x, y, c, 1.4);
    ink(g, 0.8, 0.75);
    g.strokeRect(x, y, c, c);
    rivet(g, x + c / 2 - 0.5, y + c / 2 - 0.5, 1);
  }
}

/** A wooden face from (x0, y0) to (x1, y1): boards of `col`, weathered. */
function wood(
  g: Ctx2D,
  r: Rnd,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  col: string,
  vertical: boolean,
  pw = 9,
): void {
  planks(g, x0, y0, x1, y1, r, { base: col, vertical, pw });
  g.save();
  g.beginPath();
  g.rect(x0, y0, x1 - x0, y1 - y0);
  g.clip();
  streaks(
    g,
    r,
    [x0, y0, x1, y1],
    (x1 - x0) / 16,
    "40,28,20",
    0.12,
    (y1 - y0) * 0.5,
  );
  g.restore();
}

/** A four-pointed spark centred on (x, y), `s` its reach. */
function spark(g: Ctx2D, x: number, y: number, s: number): void {
  const k = s * 0.24;
  g.beginPath();
  g.moveTo(x, y - s);
  g.lineTo(x + k, y - k);
  g.lineTo(x + s, y);
  g.lineTo(x + k, y + k);
  g.lineTo(x, y + s);
  g.lineTo(x - k, y + k);
  g.lineTo(x - s, y);
  g.lineTo(x - k, y - k);
  g.closePath();
}

/** The bellows' pleated edges, rear to front: the top (peaks up) and the bottom (peaks down). */
const BELLOWS: { top: Pt[]; bottom: Pt[] } = (() => {
  const top: Pt[] = [];
  const bottom: Pt[] = [];
  const n = PLEATS * 2;
  for (let k = 0; k <= n; k++) {
    const u = k / n;
    const x = REAR[1] + (FRONT[0] - REAR[1]) * u;
    const out = k % 2 ? PLEAT : 0;
    top.push([
      x,
      BELLOWS_REAR[0] + (BELLOWS_FRONT[0] - BELLOWS_REAR[0]) * u - out,
    ]);
    bottom.push([
      x,
      BELLOWS_REAR[1] + (BELLOWS_FRONT[1] - BELLOWS_REAR[1]) * u + out,
    ]);
  }
  return { top, bottom };
})();

export const plateCamera: BuildingSpec = {
  door: { kind: "leaf", w: 30, h: 54, head: 15 },
  footprint: {
    w: 200,
    depth: 70,
    ground: [-210, -112, 182, 38],
    upper: [-213, -349, 176, -112],
  },
  setting: ["square", "lane", "hill"],
  sign: { left: -176, right: 192 },
  lights: [
    [0, -30, 18],
    [-46, -50, 13],
    [46, -50, 13],
    [0, -76, 12],
    [LENS_END + Z, LENS_Y - ZS, 16],
  ],
  paint(g, s) {
    const r = s.rnd;
    const lit = s.night;
    const A = accent(s.hue);
    const MAHOGANY = "#8c5638";
    const BOARDS = "#6e4a3a";
    const TIMBER = "#6a5440";
    const LEATHER = mix("#7a2e2c", A, 0.16);
    castShadow(
      g,
      [
        [-BASE + 6, 5],
        [BASE + 2, 5],
        [BASE + 62, 26],
        [BASE + 66, -10],
        [BASE + D, -24],
      ],
      0.3,
    );
    ellShadow(g, 128, 14, 44, 7, 0.16);
    // the drying line's post in the yard, and the line (animate hangs the prints)
    seg(g, LINE_B[0], 6, LINE_B[0], LINE_B[1] - 8);
    bar(g, 4, TIMBER, "rgba(255,240,214,.25)");
    seg(g, LINE_B[0] - 8, LINE_B[1] - 2, LINE_B[0] + 4, LINE_B[1] - 2);
    bar(g, 2.6, TIMBER, null);
    seg(g, LINE_B[0], -16, LINE_B[0] + 11, 5);
    bar(g, 2.6, TIMBER, null);
    ellShadow(g, LINE_B[0] + 6, 7, 12, 3, 0.2);
    if (s.snow) snow.cap(g, LINE_B[0] - 4, LINE_B[0] + 4, LINE_B[1] - 10, 2.6);
    g.beginPath();
    g.moveTo(LINE_A[0], LINE_A[1]);
    g.quadraticCurveTo(
      (LINE_A[0] + LINE_B[0]) / 2,
      LINE_C,
      LINE_B[0],
      LINE_B[1],
    );
    g.strokeStyle = "rgba(60,48,36,.9)";
    g.lineWidth = 1.1;
    g.stroke();
    // the darkroom: boarded, on a stone plinth, brass-strapped at its corners
    oblique.solid(
      g,
      { x0: -BASE, x1: BASE, yb: 0, yt: -BASE_H, d: D },
      {
        side: (d, yt, yb) => {
          wood(g, r, 0, yt, d, yb - 10, dark(BOARDS, 0.08), true);
          stones(g, 0, yb - 10, d, yb, r, { rowH: 5, blockW: 11 });
        },
        front: ([x0, yt, x1, yb]) => {
          wood(g, r, x0, yt, x1, yb - 10, BOARDS, true);
          stones(g, x0, yb - 10, x1, yb, r, { rowH: 5, blockW: 13 });
          // the bed's shadow on the boards
          const sh = g.createLinearGradient(0, yt, 0, yt + 30);
          sh.addColorStop(0, "rgba(24,18,14,.5)");
          sh.addColorStop(1, "rgba(24,18,14,0)");
          g.fillStyle = sh;
          g.fillRect(x0, yt, x1 - x0, 30);
          for (const x of [x0, x1 - 8]) {
            g.fillStyle = BRASS_D;
            g.fillRect(x, yt, 8, yb - yt - 10);
            g.fillStyle = "rgba(255,240,200,.22)";
            g.fillRect(x, yt, 2, yb - yt - 10);
            ink(g, 0.9, 0.7);
            g.strokeRect(x, yt, 8, yb - yt - 10);
            for (let y = yt + 12; y < yb - 14; y += 16)
              rivet(g, x + 3.4, y, 1.2);
          }
        },
      },
    );
    porthole(g, -46, -50, 9, lit);
    porthole(g, 46, -50, 9, lit);
    doorArch(g, 0, 0, 30, 54, r, { col: mix(A, "#4a3a2c", 0.4) });
    steps(g, 0, 2, 38, 2, r);
    // the safelight over the door: a red glass in an iron cage (animate lights it)
    seg(g, 0, -88, 0, -82);
    bar(g, 2, IRON, null);
    g.beginPath();
    g.roundRect(-5, -83, 10, 13, 3);
    g.fillStyle = lit ? "#e2483a" : "#a3382e";
    g.fill();
    ink(g, 1.1);
    g.stroke();
    g.fillStyle = "rgba(255,220,200,.4)";
    g.fillRect(-3, -81, 2, 8);
    g.fillStyle = IRON;
    g.fillRect(-6.5, -85, 13, 2.5);
    g.fillRect(-6.5, -70.5, 13, 2);
    // the braces under the bed's two ends
    for (const d of [-1, 1]) {
      seg(g, d * BASE, -64, d < 0 ? BED_X0 + 10 : BED_X1 - 12, -BASE_H);
      bar(g, 5, TIMBER, "rgba(255,240,214,.22)");
    }
    // the bed: a mahogany board with a brass rack along it and the focusing wheel
    const bed = oblique.solid(
      g,
      { x0: BED_X0, x1: BED_X1, yb: -BASE_H, yt: BED_Y, d: D },
      {
        side: (d, yt, yb) => {
          g.fillStyle = dark(MAHOGANY, 0.12);
          g.fillRect(0, yt, d, yb - yt);
        },
        top: (x0, x1, d) =>
          wood(g, r, x0, 0, x1, d, light(MAHOGANY, 0.06), false, 8),
        front: ([x0, yt, x1, yb]) => {
          wood(g, r, x0, yt, x1, yb, MAHOGANY, false, 6);
          g.fillStyle = BRASS;
          g.fillRect(x0 + 16, yt + 3.5, x1 - x0 - 26, 4);
          ink(g, 0.6, 0.6);
          g.strokeRect(x0 + 16, yt + 3.5, x1 - x0 - 26, 4);
          g.strokeStyle = "rgba(60,44,20,.55)";
          g.lineWidth = 0.7;
          g.beginPath();
          for (let x = x0 + 18; x < x1 - 11; x += 3) {
            g.moveTo(x, yt + 3.5);
            g.lineTo(x, yt + 7.5);
          }
          g.stroke();
        },
      },
    );
    if (s.snow)
      oblique.fill(g, bed.top, (pts) => snow.cover(g, pts, { lip: 2 }));
    disc(g, 24, -BASE_H - 6, 8);
    g.fillStyle = BRASS;
    g.fill();
    ink(g, 1.2);
    g.stroke();
    for (let k = 0; k < 4; k++) {
      const a = 0.4 + (k * Math.PI) / 4;
      seg(
        g,
        24 - Math.cos(a) * 7,
        -BASE_H - 6 - Math.sin(a) * 7,
        24 + Math.cos(a) * 7,
        -BASE_H - 6 + Math.sin(a) * 7,
      );
      ink(g, 0.7, 0.5);
      g.stroke();
    }
    disc(g, 24, -BASE_H - 6, 2.6);
    g.fillStyle = BRASS_L;
    g.fill();
    ink(g, 0.8);
    g.stroke();
    // the rear standard: the plate holder, the maker's plate on it
    const rear = oblique.solid(
      g,
      { x0: REAR[0], x1: REAR[1], yb: BED_Y, yt: REAR[2], d: D },
      {
        side: (d, yt, yb) =>
          wood(g, r, 0, yt, d, yb, dark(MAHOGANY, 0.1), true),
        top: (x0, x1, d) =>
          wood(g, r, x0, 0, x1, d, light(MAHOGANY, 0.08), false, 8),
        front: ([x0, yt, x1, yb]) => {
          wood(g, r, x0, yt, x1, yb, MAHOGANY, true, 10);
          g.fillStyle = "rgba(40,22,12,.28)";
          g.fillRect(x0 + 7, yt + 12, x1 - x0 - 14, yb - yt - 24);
          ink(g, 0.9, 0.7);
          g.strokeRect(x0 + 7, yt + 12, x1 - x0 - 14, yb - yt - 24);
          corners(g, x0, yt, x1, yb, 7);
        },
      },
    );
    if (s.snow)
      oblique.fill(g, rear.top, (pts) => snow.cover(g, pts, { lip: 2 }));
    {
      const cx = (REAR[0] + REAR[1]) / 2;
      const cy = (REAR[2] + BED_Y) / 2 + 14;
      disc(g, cx, cy, 10.5);
      g.fillStyle = BRASS;
      g.fill();
      ink(g, 1.1);
      g.stroke();
      disc(g, cx, cy, 8);
      ink(g, 0.6, 0.5);
      g.stroke();
      g.fillStyle = "#3a2a1c";
      s.glyph(g, cx, cy, 10);
      // the plate holder's latch
      g.fillStyle = BRASS_D;
      g.fillRect(cx - 2, REAR[2] + 22, 4, 14);
      ink(g, 0.8);
      g.strokeRect(cx - 2, REAR[2] + 22, 4, 14);
    }
    // the bellows: pleated leather, tapering to the lens board, its thickness from the projection
    g.save();
    g.translate(BELLOWS_Z, -oblique.rise(BELLOWS_Z));
    oblique.paintRim(g, oblique.rim(BELLOWS.top, BELLOWS_D), (up) =>
      mix(dark(LEATHER, 0.3), light(LEATHER, 0.2), up),
    );
    // a pleat's edge is a fold of the leather seen flat-on, never a receding edge
    oblique.diagonal(g, () => {
      const all = [...BELLOWS.top, ...[...BELLOWS.bottom].reverse()];
      poly(g, all);
      g.fillStyle = LEATHER;
      g.fill();
      for (let k = 0; k < BELLOWS.top.length - 1; k++) {
        poly(g, [
          BELLOWS.top[k]!,
          BELLOWS.top[k + 1]!,
          BELLOWS.bottom[k + 1]!,
          BELLOWS.bottom[k]!,
        ]);
        g.fillStyle = k % 2 ? "rgba(20,6,8,.36)" : "rgba(255,226,200,.16)";
        g.fill();
      }
      g.save();
      poly(g, all);
      g.clip();
      for (let k = 0; k < 40; k++) {
        g.fillStyle = r() < 0.5 ? "rgba(255,240,230,.06)" : "rgba(10,8,10,.12)";
        g.beginPath();
        g.ellipse(
          REAR[1] + r() * (FRONT[0] - REAR[1]),
          BELLOWS_REAR[0] + r() * (BELLOWS_REAR[1] - BELLOWS_REAR[0]),
          3 + r() * 8,
          2 + r() * 5,
          r() * 3,
          0,
          TAU,
        );
        g.fill();
      }
      const vg = g.createLinearGradient(0, BELLOWS_REAR[0], 0, BELLOWS_REAR[1]);
      vg.addColorStop(0, "rgba(255,240,230,.12)");
      vg.addColorStop(0.35, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(8,6,8,.4)");
      g.fillStyle = vg;
      g.fillRect(REAR[1], BELLOWS_REAR[0] - PLEAT, FRONT[0] - REAR[1], 130);
      g.restore();
      poly(g, all);
      ink(g, 1.5);
      g.stroke();
    });
    for (let k = 1; k < BELLOWS.top.length - 1; k++) {
      const a = BELLOWS.top[k]!;
      const b = BELLOWS.bottom[k]!;
      ink(g, k % 2 ? 0.9 : 0.6, k % 2 ? 0.7 : 0.4);
      hline(g, a[0], a[1], b[0], b[1], r, 0.3);
    }
    g.restore();
    // the front standard: its right face is the lens board, the brass flange on it
    const front = oblique.solid(
      g,
      { x0: FRONT[0], x1: FRONT[1], yb: BED_Y, yt: FRONT[2], d: D },
      {
        shade: 0.2,
        side: (d, yt, yb) => {
          wood(g, r, 0, yt, d, yb, MAHOGANY, true, 11);
          g.fillStyle = "rgba(40,22,12,.25)";
          g.fillRect(5, yt + 12, d - 10, yb - yt - 24);
          ink(g, 0.8, 0.6);
          g.strokeRect(5, yt + 12, d - 10, yb - yt - 24);
          disc(g, Z, LENS_Y, BARREL[0] + 3);
          g.fillStyle = BRASS_D;
          g.fill();
          ink(g, 1);
          g.stroke();
        },
        top: (x0, x1, d) =>
          wood(g, r, x0, 0, x1, d, light(MAHOGANY, 0.08), false, 8),
        front: ([x0, yt, x1, yb]) => {
          wood(g, r, x0, yt, x1, yb, MAHOGANY, true, 9);
          corners(g, x0, yt, x1, yb, 6);
          // the rise-and-fall slot and its thumbscrew
          g.fillStyle = "rgba(30,18,10,.55)";
          g.fillRect((x0 + x1) / 2 - 1.5, yt + 26, 3, 56);
          disc(g, (x0 + x1) / 2, yt + 62, 5);
          g.fillStyle = BRASS;
          g.fill();
          ink(g, 1);
          g.stroke();
          disc(g, (x0 + x1) / 2, yt + 62, 1.8);
          g.fillStyle = BRASS_L;
          g.fill();
        },
      },
    );
    if (s.snow)
      oblique.fill(g, front.top, (pts) => snow.cover(g, pts, { lip: 2 }));
    // the lens: a brass barrel, a hood on its end, the glass's dark seat (animate opens the iris in it)
    tube(g, FRONT[1], BARREL[1], BARREL[0], [0.3, 0.38, 0.8]);
    tube(g, FRONT[1] + BARREL[1], HOOD[1], HOOD[0], []);
    oblique.onSide(g, LENS_END, () => {
      disc(g, Z, LENS_Y, HOOD[0] - 4.5);
      g.fillStyle = "#15181d";
      g.fill();
      ink(g, 1);
      g.stroke();
    });
    if (s.snow) {
      const cy = LENS_Y - ZS - TUBE_Y * BARREL[0];
      snow.cap(g, FRONT[1] + Z + 14, FRONT[1] + Z + BARREL[1] + 6, cy, 3);
    }
    // the flash pan on its pole
    seg(g, FLASH[0], FLASH_FOOT, FLASH[0], FLASH[1]);
    bar(g, 2.6, BRASS, BRASS_L);
    seg(g, FLASH[0] - 14, FLASH[1], FLASH[0] + 14, FLASH[1]);
    bar(g, 4.5, IRON, "rgba(230,230,220,.25)");
    seg(g, FLASH[0] - 14, FLASH[1], FLASH[0] - 14, FLASH[1] - 5);
    bar(g, 2, IRON, null);
    seg(g, FLASH[0] + 14, FLASH[1], FLASH[0] + 14, FLASH[1] - 5);
    bar(g, 2, IRON, null);
    // the yard: a plate crate and a keg of fixer under the lens
    crate(g, 100, 18, 15, r);
    barrel(g, 140, 12, 7, r);
    ivy(g, -BASE + 12, 0, -62, r, 12);
    moss(g, -BASE, BASE, 1, r, 14);
    tufts(g, -BASE - 4, BASE + 8, 3, r, 22);
    for (const [x, y, z, k] of [
      [-140, 24, 9, 0],
      [162, -8, 10, 1],
      [58, 30, 7, 2],
    ] as const)
      shrub(g, x, y, z, r, k);
    grain(g, GRAIN_BOX, r);
  },
  animate(g, s) {
    const t = s.t;
    const sinceFlash = t % FLASH_EVERY;
    // the prints on the line: each comes out of noise after its flash, hangs, fades for the next exposure
    PRINTS.forEach((x, i) => {
      const at = t + PRINT_LIFE - i * FLASH_EVERY;
      const c = at % PRINT_LIFE;
      const scene = SCENES[(Math.floor(at / PRINT_LIFE) + i) % SCENES.length]!;
      const p =
        c < DEVELOP
          ? ease(c / DEVELOP)
          : c < PRINT_LIFE - FADE
            ? 1
            : 1 - ease((c - (PRINT_LIFE - FADE)) / FADE);
      const coarse = p < 0.4;
      const step = Math.floor(t * 6) + i * 31;
      g.save();
      g.translate(x, lineY(x));
      g.rotate(
        Math.sin(t * 1.2 + i * 1.7) * 0.05 * (0.4 + Math.max(0, gust(t, i))),
      );
      g.fillStyle = "#efe8d6";
      g.fillRect(-PAPER[0] / 2, 3, PAPER[0], PAPER[1]);
      g.strokeStyle = INK;
      g.lineWidth = 1;
      g.lineJoin = "round";
      g.strokeRect(-PAPER[0] / 2, 3, PAPER[0], PAPER[1]);
      const n = PIC / CELL;
      for (let j = 0; j < n; j++)
        for (let k = 0; k < n; k++) {
          // a coarse block shares one sample: the picture's first guess
          const ck = coarse ? (k >> 1) * 2 + 1 : k + 0.5;
          const cj = coarse ? (j >> 1) * 2 + 1 : j + 0.5;
          const want = scene(ck / n, cj / n);
          const a = clamp01(p * 1.7 - hash(k, j, 3 + i) * 0.7);
          const h = hash(k, j, step);
          const noise: Rgb3 = [
            120 + h * 110,
            110 + hash(j, k, step) * 100,
            104 + h * 96,
          ];
          const [cr, cg, cb] = lerp3(noise, want, a);
          g.fillStyle = `rgb(${cr | 0},${cg | 0},${cb | 0})`;
          g.fillRect(-PIC / 2 + k * CELL, 6 + j * CELL, CELL, CELL);
        }
      g.strokeStyle = "rgba(48,38,28,.6)";
      g.lineWidth = 0.7;
      g.strokeRect(-PIC / 2, 6, PIC, PIC);
      // its peg, in the app's colour
      g.fillStyle = s.hue;
      g.fillRect(-2, -4, 4, 10);
      g.strokeStyle = INK;
      g.lineWidth = 0.8;
      g.strokeRect(-2, -4, 4, 10);
      g.restore();
    });
    // the iris in the lens: it breathes, and snaps shut and open at the flash
    {
      const snap = sinceFlash < 0.6 ? Math.abs(1 - sinceFlash / 0.3) : 1;
      const ra = (7 + 3.5 * Math.sin(t * 0.6)) * (0.15 + 0.85 * snap);
      oblique.onSide(g, LENS_END, () => {
        disc(g, Z, LENS_Y, ra);
        g.fillStyle = s.night ? "#8a6a3c" : "#53707c";
        g.fill();
        g.strokeStyle = INK;
        g.lineWidth = 0.8;
        g.stroke();
        g.beginPath();
        g.arc(Z, LENS_Y, ra * 0.62, 3.4, 4.6);
        g.strokeStyle = "rgba(236,244,244,.6)";
        g.lineWidth = 1.2;
        g.stroke();
      });
    }
    // the focusing cloth over the camera's back, stirring; its lining is the app's colour
    {
      const gu = 0.35 + Math.max(0, gust(t, 2.2));
      const w = (k: number) => Math.sin(t * 1.4 + k * 1.9) * 3.2 * gu;
      const x0 = REAR[0];
      const top = REAR[2];
      const hem: Pt[] = [
        [x0 - 15 + w(0), top + 56],
        [x0 - 6 + w(1), top + 62],
        [x0 + 3 + w(2), top + 54],
      ];
      g.beginPath();
      g.moveTo(REAR[1] + 6, top - 2);
      g.lineTo(x0 - 4, top - 5);
      g.quadraticCurveTo(x0 - 13, top - 2, x0 - 13 + w(3) * 0.4, top + 30);
      g.lineTo(hem[0]![0], hem[0]![1]);
      g.lineTo(hem[1]![0], hem[1]![1]);
      g.lineTo(hem[2]![0], hem[2]![1]);
      g.lineTo(x0 + 2, top + 24);
      g.quadraticCurveTo(
        x0 + 12,
        top + 15 + w(4) * 0.5,
        x0 + 22,
        top + 20 + w(5) * 0.5,
      );
      g.quadraticCurveTo(x0 + 34, top + 12 + w(6) * 0.4, REAR[1] + 4, top + 17);
      g.closePath();
      g.fillStyle = "#28242b";
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 1.3;
      g.lineJoin = "round";
      g.stroke();
      g.beginPath();
      g.moveTo(hem[0]![0] + 1, hem[0]![1] - 2);
      g.lineTo(hem[1]![0], hem[1]![1] - 2.5);
      g.lineTo(hem[2]![0] - 1, hem[2]![1] - 2);
      g.strokeStyle = s.hue;
      g.lineWidth = 2.2;
      g.stroke();
      g.strokeStyle = "rgba(255,240,236,.14)";
      g.lineWidth = 1;
      seg(g, x0 - 9, top + 6, x0 - 10 + w(3) * 0.4, top + 44);
      g.stroke();
    }
    // light, never ink: the flash going off, the safelight burning red
    g.save();
    g.globalCompositeOperation = "lighter";
    if (sinceFlash < 0.5) {
      const a = 1 - sinceFlash / 0.5;
      const rad = 30 + 60 * (sinceFlash / 0.5);
      const gr = g.createRadialGradient(
        FLASH[0],
        FLASH[1] - 6,
        2,
        FLASH[0],
        FLASH[1] - 6,
        rad,
      );
      gr.addColorStop(0, `rgba(255,252,236,${0.95 * a})`);
      gr.addColorStop(0.4, `rgba(255,236,170,${0.5 * a})`);
      gr.addColorStop(1, "rgba(255,236,170,0)");
      g.fillStyle = gr;
      disc(g, FLASH[0], FLASH[1] - 6, rad);
      g.fill();
    }
    {
      const a =
        (s.night ? 0.5 : s.dusk ? 0.36 : 0.16) *
        (0.75 + 0.25 * Math.sin(t * 1.7));
      const gr = g.createRadialGradient(0, -76, 1, 0, -76, 20);
      gr.addColorStop(0, `rgba(255,90,60,${a})`);
      gr.addColorStop(1, "rgba(255,60,40,0)");
      g.fillStyle = gr;
      disc(g, 0, -76, 20);
      g.fill();
    }
    g.restore();
    glowPane(g, s, -46, -50, 9, null, 0.4);
    glowPane(g, s, 46, -50, 9, null, 2.9);
  },
  // what drifts loose of it: never part of its shape
  ambient(g, s) {
    const t = s.t;
    const c = t % FLASH_EVERY;
    // the flash powder's smoke, drifting off the pan
    for (let k = 0; k < 5; k++) {
      const u = (c - k * 0.28) / 5.5;
      if (u <= 0 || u >= 1) continue;
      puff(
        g,
        FLASH[0] + (k - 2) * 4 + u * 20 + Math.sin(u * 6 + k) * 4,
        FLASH[1] - 6 - u * 34,
        4 + u * 8,
        0.5 * (1 - u) * Math.min(1, u * 8),
      );
    }
    // and its sparks
    if (c < 0.9)
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI * (0.15 + 0.175 * k);
        const d = 8 + c * 30;
        g.save();
        g.globalAlpha = clamp01(1 - c / 0.9);
        spark(
          g,
          FLASH[0] + Math.cos(a) * d,
          FLASH[1] - 4 + Math.sin(a) * d + c * c * 12,
          3.2 - c * 2,
        );
        g.fillStyle = "#fff3c4";
        g.fill();
        g.strokeStyle = INK;
        g.lineWidth = 0.6;
        g.stroke();
        g.restore();
      }
  },
};
