import { expect, test } from "bun:test";
import { describeE2eHolders, type E2eHolderMarker } from "./e2e-holders";

const NOW = 1_800_000_000_000;
const holder = (words: string, heldMs: number): E2eHolderMarker => ({
  v: 1,
  pid: 100,
  holder: words,
  since: NOW - heldMs,
});

test("names every holder, longest-held first, with how long it has held", () => {
  expect(
    describeE2eHolders(
      [
        holder("browser call of conv-b", 2_000),
        holder("e2e film/e2e/render.ts (att-a)", 41 * 60_000),
        holder("e2e e2e/shot.ts (att-c)", 3 * 3_600_000),
      ],
      { size: 4, backgroundLimit: 3 },
      NOW,
    ),
  ).toBe(
    "e2e slots 3 of 4 held (1 kept for agent-browser calls): e2e e2e/shot.ts (att-c) for 3.0 h, " +
      "e2e film/e2e/render.ts (att-a) for 41 min, " +
      "browser call of conv-b for 2 s",
  );
});

test("a wait with no marker in place says no holder is recorded, rather than nothing", () => {
  expect(
    describeE2eHolders([], { size: 3, backgroundLimit: 3 }, NOW),
  ).toContain("no holder recorded");
});
