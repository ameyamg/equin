import { describe, expect, test } from "bun:test";
import { stepActive } from "./navigation";

describe("stepActive", () => {
  test("moves down and wraps to the first row", () => {
    expect(stepActive(0, 3, "down")).toBe(1);
    expect(stepActive(2, 3, "down")).toBe(0);
  });
  test("moves up and wraps to the last row", () => {
    expect(stepActive(1, 3, "up")).toBe(0);
    expect(stepActive(0, 3, "up")).toBe(2);
  });
  test("stays on 0 with no row", () => {
    expect(stepActive(0, 0, "down")).toBe(0);
  });
});
