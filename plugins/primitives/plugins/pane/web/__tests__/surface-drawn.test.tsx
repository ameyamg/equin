import { afterEach, describe, expect, test } from "vitest";
import { useContext } from "react";
import { cleanup, render } from "@testing-library/react";
import { SurfaceDrawnContext } from "../pane";
import {
  createTestSurfaceStore,
  TestSurface,
} from "@plugins/primitives/plugins/pane/web/testing";

// Whether a surface counts as drawn decides whether a mounting pane holds its
// lazy chunks (a navigation) or shows its own loading state (a first draw). A
// surface drawn without its panes (a tab's frame before its app mounts, an
// unloaded tab) has not drawn them: the app's next mount is a first draw.

/** Every value the probe rendered with, in order. */
const seen: boolean[] = [];
function Probe() {
  seen.push(useContext(SurfaceDrawnContext));
  return null;
}

afterEach(() => {
  cleanup();
  seen.length = 0;
});

describe("surface drawn", () => {
  test("a surface drawing its panes is drawn after its first commit", () => {
    const store = createTestSurfaceStore();
    render(
      <TestSurface store={store}>
        <Probe />
      </TestSurface>,
    );
    expect(seen[0]).toBe(false);
    expect(seen.at(-1)).toBe(true);
  });

  test("a surface drawn without its panes is not drawn, and the panes' first mount reads not drawn", () => {
    const store = createTestSurfaceStore();
    const view = render(
      <TestSurface store={store} drawsPanes={false}>
        <Probe />
      </TestSurface>,
    );
    expect(seen.every((d) => !d)).toBe(true);

    seen.length = 0;
    view.rerender(
      <TestSurface store={store} drawsPanes>
        <Probe />
      </TestSurface>,
    );
    // The commit mounting the panes reads not drawn; drawn once it committed.
    expect(seen[0]).toBe(false);
    expect(seen.at(-1)).toBe(true);

    // Unloaded again: the next mount is a first draw too.
    seen.length = 0;
    view.rerender(
      <TestSurface store={store} drawsPanes={false}>
        <Probe />
      </TestSurface>,
    );
    expect(seen.at(-1)).toBe(false);
    seen.length = 0;
    view.rerender(
      <TestSurface store={store} drawsPanes>
        <Probe />
      </TestSurface>,
    );
    expect(seen[0]).toBe(false);
    expect(seen.at(-1)).toBe(true);
  });
});
