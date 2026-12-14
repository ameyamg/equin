import { describe, expect, test } from "bun:test";
import type { Footprint } from "@plugins/apps/plugins/isle/plugins/buildings/core";
import {
  footprintTop,
  SIGN_CLEAR,
  SIGN_FOOT,
  signBoard,
  signLifts,
  type SignStand,
} from "./sign";

const print = (top: number): Footprint => ({
  w: 140,
  depth: 60,
  ground: [-80, -112, 80, 10],
  upper: [-70, top, 70, -112],
});

const house = (x: number, y: number, top = -200): SignStand => ({
  x,
  y,
  signX: -60,
  signHalf: 50,
  top: footprintTop(x, y, print(top)),
  bottom: y + 10,
});

const boardOf = (b: SignStand, lift: number) =>
  signBoard(b.x + b.signX, b.y + SIGN_FOOT, b.signHalf, lift);

describe("signLifts", () => {
  test("a sign with nothing in front stays as it is", () => {
    expect(signLifts([house(0, 0), house(1000, 0)])).toEqual([0, 0]);
  });

  test("a building in front lifts the board just above its top", () => {
    const back = house(0, 0);
    const front = house(0, 150, -220);
    const [lift] = signLifts([back, front]);
    const [, , , bottom] = boardOf(back, lift!);
    expect(bottom).toBeLessThanOrEqual(front.y - 220);
    expect(bottom).toBe(front.y - 220 - SIGN_CLEAR);
  });

  test("a building behind, or one the board does not overlap, never lifts it", () => {
    const back = house(0, 0);
    const behind = house(0, -150, -400);
    const aside = house(400, 150, -400);
    expect(signLifts([back, behind, aside])[0]).toBe(0);
  });

  test("only the ink under the board counts: a tall part off to the side does not lift it", () => {
    const back = house(0, 0);
    // low under the board (x -110 … -10), a tower rising to -400 at x 40 … 60
    const front: SignStand = {
      x: 0,
      y: 150,
      signX: 60,
      signHalf: 50,
      top: (x0, x1) => {
        let top: number | null = null;
        if (x0 < 30 && x1 > -120) top = 150 - 220;
        if (x0 < 60 && x1 > 40) top = Math.min(top ?? Infinity, 150 - 400);
        return top;
      },
      bottom: 160,
    };
    const [lift] = signLifts([back, front]);
    const [, , , bottom] = boardOf(back, lift!);
    expect(bottom).toBe(150 - 220 - SIGN_CLEAR);
  });

  test("lifting past one building onto a taller one keeps lifting", () => {
    const back = house(0, 0);
    const low = house(10, 100, -90);
    const tall = house(-10, 300, -330);
    const [lift] = signLifts([back, low, tall]);
    const [, , , bottom] = boardOf(back, lift!);
    expect(bottom).toBeLessThanOrEqual(tall.y - 330);
  });
});
