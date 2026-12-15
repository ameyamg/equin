import { describe, expect, it } from "bun:test";
import { stepInOrder } from "./step";

describe("stepInOrder", () => {
  it("steps along its axis", () => {
    expect(stepInOrder(3, 0, "ArrowDown", "vertical")).toEqual({
      kind: "to",
      index: 1,
    });
    expect(stepInOrder(3, 2, "ArrowUp", "vertical")).toEqual({
      kind: "to",
      index: 1,
    });
    expect(stepInOrder(3, 0, "ArrowRight", "horizontal")).toEqual({
      kind: "to",
      index: 1,
    });
    expect(stepInOrder(3, 1, "ArrowLeft", "both")).toEqual({
      kind: "to",
      index: 0,
    });
  });

  it("passes the other axis' arrows and other keys", () => {
    expect(stepInOrder(3, 0, "ArrowRight", "vertical")).toEqual({
      kind: "pass",
    });
    expect(stepInOrder(3, 0, "ArrowDown", "horizontal")).toEqual({
      kind: "pass",
    });
    expect(stepInOrder(3, 0, "a", "both")).toEqual({ kind: "pass" });
    expect(stepInOrder(0, 0, "ArrowDown", "both")).toEqual({ kind: "pass" });
  });

  it("stops at the ends without wrapping", () => {
    expect(stepInOrder(3, 2, "ArrowDown", "vertical")).toEqual({
      kind: "edge",
      direction: "down",
    });
    expect(stepInOrder(3, 0, "ArrowUp", "vertical")).toEqual({
      kind: "edge",
      direction: "up",
    });
  });

  it("goes Home and End", () => {
    expect(stepInOrder(3, 1, "Home", "vertical")).toEqual({
      kind: "to",
      index: 0,
    });
    expect(stepInOrder(3, 1, "End", "horizontal")).toEqual({
      kind: "to",
      index: 2,
    });
    expect(stepInOrder(3, 0, "Home", "vertical")).toEqual({
      kind: "edge",
      direction: "home",
    });
    expect(stepInOrder(3, 2, "End", "vertical")).toEqual({
      kind: "edge",
      direction: "end",
    });
  });
});
