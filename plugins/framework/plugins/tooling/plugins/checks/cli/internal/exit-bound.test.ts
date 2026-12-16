import { afterEach, expect, test } from "bun:test";
import { readLiveHandles } from "./exit-bound";

let timer: ReturnType<typeof setTimeout> | undefined;
afterEach(() => clearTimeout(timer));

test("names a live timer by its callback, and counts it as a Timeout", () => {
  timer = setTimeout(function leakedByThisTest() {}, 3_600_000);
  const read = readLiveHandles();
  expect(
    read.liveHandles.find((h) => h.type === "Timeout")?.count,
  ).toBeGreaterThan(0);
  if (!read.heap.read) throw new Error(`heap not read: ${read.heap.reason}`);
  expect(read.heap.timerCallbacks.map((c) => c.name)).toContain(
    "leakedByThisTest",
  );
});

test("an anonymous callback is named anonymous", () => {
  timer = setTimeout(() => {}, 3_600_000);
  const read = readLiveHandles();
  if (!read.heap.read) throw new Error(`heap not read: ${read.heap.reason}`);
  expect(read.heap.timerCallbacks.map((c) => c.name)).toContain("anonymous");
});
