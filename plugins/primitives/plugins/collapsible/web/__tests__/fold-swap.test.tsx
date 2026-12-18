import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { SIZE_PENDING_ATTR } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { FoldSwap } from "../internal/fold-swap";

// jsdom has neither the Web Animations API nor layout: stand in for both, and
// hold animation frames so a test decides when the next one runs.
interface FakeAnimation {
  el: Element;
  keyframes: Keyframe[];
  onfinish: (() => void) | null;
  startTime: number | null;
  cancel: () => void;
}
const setupAnimate = Element.prototype.animate;
let animations: FakeAnimation[] = [];
let frames: Map<number, FrameRequestCallback> = new Map();
let nextFrameId = 0;

/** The two contents' own heights: the summary 30 px, the full text 120 px —
 *  or 0 while it carries a pending size (a fitted frame not reported yet). */
const SUMMARY_PX = 30;
const FULL_PX = 120;

beforeEach(() => {
  animations = [];
  frames = new Map();
  Element.prototype.animate = function (this: Element, keyframes) {
    const anim: FakeAnimation = {
      el: this,
      keyframes: keyframes as Keyframe[],
      onfinish: null,
      startTime: null,
      cancel: () => {},
    };
    animations.push(anim);
    return anim as unknown as Animation;
  };
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.set(++nextFrameId, cb);
    return nextFrameId;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const side = this.dataset.swapSide;
      const height =
        side === "closed"
          ? SUMMARY_PX
          : side === "open"
            ? this.querySelector(`[${SIZE_PENDING_ATTR}]`)
              ? 0
              : FULL_PX
            : // The box: its lock, else its content in the flow.
              this.style.minHeight !== ""
              ? parseFloat(this.style.minHeight)
              : SUMMARY_PX;
      return { height, top: 0, bottom: height } as DOMRect;
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Element.prototype.animate = setupAnimate;
});

function nextFrame() {
  const pending = [...frames.values()];
  frames = new Map();
  act(() => pending.forEach((cb) => cb(performance.now())));
}

const box = () => document.querySelector<HTMLElement>("[data-state]")!;
const side = (s: "open" | "closed") =>
  document.querySelector<HTMLElement>(`[data-swap-side="${s}"]`);

function Swap({
  open,
  pending = false,
  hiddenPending = false,
}: {
  open: boolean;
  pending?: boolean;
  hiddenPending?: boolean;
}) {
  return (
    <FoldSwap open={open} closed="the summary">
      <div {...{ [SIZE_PENDING_ATTR]: pending ? "" : undefined }}>
        the full text
      </div>
      {/* A pending frame under a nested closed fold: laid out nowhere. */}
      {hiddenPending ? (
        <div hidden>
          <div {...{ [SIZE_PENDING_ATTR]: "" }} />
        </div>
      ) : null}
    </FoldSwap>
  );
}

/** Under `prefers-reduced-motion`. */
function reduceMotion() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({ matches: query.includes("reduce"), media: query }) as MediaQueryList,
  );
}

describe("FoldSwap", () => {
  it("draws only the shown side at rest, with no motion", () => {
    render(<Swap open={false} />);
    expect(side("closed")!.textContent).toBe("the summary");
    expect(side("open")).toBeNull();
    expect(frames.size).toBe(0);
    expect(animations).toHaveLength(0);
  });

  it("locks the box at the outgoing height and lays the outgoing side over the incoming one", () => {
    const { rerender } = render(<Swap open={false} />);
    rerender(<Swap open />);
    // The commit: both sides drawn, the box held where it was.
    expect(box().style.minHeight).toBe(`${SUMMARY_PX}px`);
    expect(box().style.maxHeight).toBe(`${SUMMARY_PX}px`);
    expect(side("closed")!.style.position).toBe("absolute");
    expect(side("open")!.style.position).toBe("");
    expect(side("open")!.style.opacity).toBe("0");
    expect(animations).toHaveLength(0);
    // The leaving side still draws what it drew: emptied in the flipping
    // render, the box locked at 0 px and the toggle below jumped up.
    expect(side("closed")!.textContent).toBe("the summary");
  });

  it("keeps the full content drawn while it swaps away", () => {
    const { rerender } = render(<Swap open />);
    rerender(<Swap open={false} />);
    expect(side("open")!.textContent).toBe("the full text");
    expect(box().style.minHeight).toBe(`${FULL_PX}px`);
  });

  it("tweens ONE height from one content's to the other's, the fades on its clock", () => {
    const { rerender } = render(<Swap open={false} />);
    rerender(<Swap open />);
    nextFrame();
    const height = animations.find((a) => a.el === box())!;
    expect(height.keyframes).toEqual([
      { minHeight: `${SUMMARY_PX}px`, maxHeight: `${SUMMARY_PX}px` },
      { minHeight: `${FULL_PX}px`, maxHeight: `${FULL_PX}px` },
    ]);
    const fades = animations.filter((a) => a.el !== box());
    expect(fades.map((a) => a.keyframes)).toEqual([
      [{ opacity: 1 }, { opacity: 0 }],
      [{ opacity: 0 }, { opacity: 1 }],
    ]);
    expect(new Set(animations.map((a) => a.startTime)).size).toBe(1);

    act(() => height.onfinish!());
    // Settled: the lock released, the outgoing side let go.
    expect(box().style.minHeight).toBe("");
    expect(box().style.overflow).toBe("");
    expect(side("closed")).toBeNull();
    expect(side("open")!.textContent).toBe("the full text");
  });

  it("holds at the outgoing height while the incoming size is not known", () => {
    const { rerender } = render(<Swap open={false} pending />);
    rerender(<Swap open pending />);
    nextFrame();
    // Nothing moves: no tween towards the pending 0 px, nothing fading.
    expect(animations).toHaveLength(0);
    expect(box().style.minHeight).toBe(`${SUMMARY_PX}px`);
    expect(side("closed")!.style.opacity).toBe("1");
  });

  it("swaps back from the frame in flight", () => {
    const { rerender } = render(<Swap open={false} />);
    rerender(<Swap open />);
    nextFrame();
    // Mid-swap the box is locked at 70 px (the fake reads the inline lock).
    box().style.minHeight = "70px";
    rerender(<Swap open={false} />);
    expect(box().style.maxHeight).toBe("70px");
    nextFrame();
    const back = animations.filter((a) => a.el === box()).at(-1)!;
    expect(back.keyframes).toEqual([
      { minHeight: "70px", maxHeight: "70px" },
      { minHeight: `${SUMMARY_PX}px`, maxHeight: `${SUMMARY_PX}px` },
    ]);
  });

  it("ends a hold once the size is known, though its height did not change", async () => {
    const { rerender } = render(<Swap open={false} pending />);
    rerender(<Swap open pending />);
    nextFrame();
    expect(animations).toHaveLength(0);
    // The frame reports: its mark goes, and the tween starts.
    rerender(<Swap open />);
    await act(async () => {});
    expect(animations.some((a) => a.el === box())).toBe(true);
  });

  it("follows a hold under reduced motion too", async () => {
    reduceMotion();
    const { rerender } = render(<Swap open={false} pending />);
    rerender(<Swap open pending />);
    // Reduced: started at once, held.
    expect(animations).toHaveLength(0);
    rerender(<Swap open />);
    await act(async () => {});
    const height = animations.find((a) => a.el === box())!;
    expect(height).toBeDefined();
    act(() => height.onfinish!());
    expect(side("closed")).toBeNull();
  });

  it("is not held by a pending size laid out nowhere (a nested closed fold)", () => {
    const { rerender } = render(<Swap open={false} hiddenPending />);
    rerender(<Swap open hiddenPending />);
    nextFrame();
    expect(animations.some((a) => a.el === box())).toBe(true);
  });
});
