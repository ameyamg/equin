import { describe, expect, it } from "bun:test";
import type { StopActivation } from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import {
  openActivation,
  runStopActivation,
  stopActivation,
  stopActivationHref,
} from "./stop-activation";

describe("stopActivation", () => {
  it("seals an action: nothing on the seal to call, it runs through the stop helpers", () => {
    const runs: string[] = [];
    const seal = stopActivation(() => {
      runs.push("ran");
    });
    expect(typeof seal).toBe("object");
    expect(Object.keys(seal)).toEqual([]);
    runStopActivation(seal, PLAIN_GESTURE);
    expect(runs).toEqual(["ran"]);
    expect(stopActivationHref(seal)).toBeUndefined();
  });

  it("keeps a link a link: its open gets the gesture, its href survives", () => {
    const opened: boolean[] = [];
    const seal = stopActivation({
      open: (g) => opened.push(g.keepOthers),
      href: () => "/runs/1",
    });
    runStopActivation(seal, { keepOthers: true });
    expect(opened).toEqual([true]);
    expect(stopActivationHref(seal)?.()).toBe("/runs/1");
  });

  it("passes an unsealed activation through", () => {
    const link = { open: () => {}, href: () => "/x" };
    expect(openActivation(link)).toBe(link);
    expect(stopActivationHref(undefined)).toBeUndefined();
  });

  it("throws on a seal it never made", () => {
    const forged = Object.freeze({}) as StopActivation;
    expect(() => openActivation(forged)).toThrow(/stopActivation/);
  });
});
