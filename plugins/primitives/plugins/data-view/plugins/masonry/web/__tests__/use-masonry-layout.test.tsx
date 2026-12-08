/**
 * The band's layout across a paged read's releases and landings: tiles that
 * stay keep their column and their place relative to the band's head,
 * whichever page lands back first.
 */

import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type {
  DataViewPagePlaceholders,
  DataViewSection,
} from "@plugins/primitives/plugins/data-view/core";
import { layoutMasonry, masonryGeometry, type MasonryLayout } from "../../core";
import { useMasonryLayout } from "../internal/use-masonry-layout";

const SECTION = { key: null } as unknown as DataViewSection<unknown>;
const GEOMETRY = masonryGeometry(1000, 200);
const KEYS = Array.from({ length: 60 }, (_, i) => `r${i}`);
const ASPECTS = KEYS.map((_, i) => 0.5 + ((i * 37) % 23) / 10);

function placeholders(pages: number): DataViewPagePlaceholders {
  return {
    before: Array.from({ length: pages }, (_, i) => ({
      key: `page-${i}`,
      rows: 20,
    })),
    after: [],
  } as unknown as DataViewPagePlaceholders;
}

interface Props {
  from: number;
  pages: number;
}

function render() {
  return renderHook(
    ({ from, pages }: Props) =>
      useMasonryLayout(
        SECTION,
        placeholders(pages),
        KEYS.slice(from),
        ASPECTS.slice(from),
        GEOMETRY,
      ),
    { initialProps: { from: 0, pages: 0 } },
  );
}

/** Every tile of `band` (starting at `from`) sits where `full` put it, less
 *  the band head's top. */
function expectInPhase(full: MasonryLayout, band: MasonryLayout, from: number) {
  const shift = full.top[from]!;
  for (let i = 0; i < band.top.length; i++) {
    expect(band.column[i]).toBe(full.column[from + i]);
    expect(band.top[i]).toBe(full.top[from + i]! - shift);
  }
}

describe("useMasonryLayout", () => {
  const full = layoutMasonry(ASPECTS, GEOMETRY);

  it("keeps the survivors in place when the head pages are released", () => {
    const hook = render();
    hook.rerender({ from: 40, pages: 2 });
    expectInPhase(full, hook.result.current, 40);
  });

  it("continues the layout when a later page lands back before an earlier one", () => {
    const hook = render();
    hook.rerender({ from: 40, pages: 2 });
    // Page B (20–39) lands; page A is still released above it.
    hook.rerender({ from: 20, pages: 1 });
    expectInPhase(full, hook.result.current, 20);
    // Then A: everything is back, laid out from the top.
    hook.rerender({ from: 0, pages: 0 });
    expectInPhase(full, hook.result.current, 0);
  });
});
