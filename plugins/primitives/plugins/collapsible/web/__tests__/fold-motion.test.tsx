import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FoldMotion,
} from "../internal/collapsible";
import { useCollapsible } from "../internal/use-collapsible";

// jsdom has neither the Web Animations API nor layout: stand in for both, and
// hold animation frames so a test decides when the next one runs.
interface FakeAnimation {
  keyframes: Keyframe[];
  onfinish: (() => void) | null;
  cancel: () => void;
}
const setupAnimate = Element.prototype.animate;
let animations: FakeAnimation[] = [];
let frames: Map<number, FrameRequestCallback> = new Map();
let nextFrameId = 0;

beforeEach(() => {
  animations = [];
  frames = new Map();
  Element.prototype.animate = function (keyframes) {
    const anim: FakeAnimation = {
      keyframes: keyframes as Keyframe[],
      onfinish: null,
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
  // The box's settled size, measured with the tween's cap released.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const height = this.style.maxHeight === "" ? 120 : 0;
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

function Harness({ defaultOpen }: { defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger>Queue</CollapsibleTrigger>
      <CollapsibleContent>rows</CollapsibleContent>
    </Collapsible>
  );
}

const region = () =>
  document.querySelector<HTMLElement>('[data-slot="collapsible-content"]');

/** An observer entry as the browser hands it: its boxes' size (the observer
 *  hands a handler only an element whose size changed). */
function sized(target: Element, height: number): ResizeObserverEntry {
  const box = [{ inlineSize: 0, blockSize: height }];
  return {
    target,
    borderBoxSize: box,
    contentBoxSize: box,
  } as unknown as ResizeObserverEntry;
}

describe("CollapsibleContent fold motion", () => {
  it("does not animate content that starts open", () => {
    render(<Harness defaultOpen />);
    expect(region()).not.toBeNull();
    expect(frames.size).toBe(0);
    expect(animations).toHaveLength(0);
  });

  it("pins an unfold at its first frame and starts the tween on the next frame", () => {
    render(<Harness defaultOpen={false} />);
    expect(region()).toBeNull();

    fireEvent.click(screen.getByText("Queue"));
    // The commit: content mounted, held at height 0, no tween yet — one
    // created here would be dated before a slow mount and elapse unseen.
    expect(region()!.style.maxHeight).toBe("0px");
    expect(region()!.style.opacity).toBe("0");
    expect(animations).toHaveLength(0);

    nextFrame();
    expect(animations).toHaveLength(1);
    expect(animations[0]!.keyframes).toEqual([
      { maxHeight: "0px", opacity: 0 },
      { maxHeight: "120px", opacity: 1 },
    ]);
    // The pin is released to the tween, and the box settles unclipped.
    expect(region()!.style.maxHeight).toBe("");
    act(() => animations[0]!.onfinish!());
    expect(region()!.style.overflow).toBe("");
  });

  it("folds away from the natural height and unmounts when the tween ends", () => {
    render(<Harness defaultOpen />);
    fireEvent.click(screen.getByText("Queue"));
    expect(region()!.style.maxHeight).toBe("120px");

    nextFrame();
    expect(animations[0]!.keyframes).toEqual([
      { maxHeight: "120px", opacity: 1 },
      { maxHeight: "0px", opacity: 0 },
    ]);
    expect(region()).not.toBeNull();
    act(() => animations[0]!.onfinish!());
    expect(region()).toBeNull();
  });

  it("folds away the content it last drew open, though its owner drops it on close", () => {
    // A live DataView section releases its rows read in the commit that
    // collapses it: the content is gone before the fold-away measures.
    function Dropping() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button onClick={() => setOpen((o) => !o)}>Toggle</button>
          <FoldMotion open={open}>
            {open ? <span>row one</span> : null}
          </FoldMotion>
        </>
      );
    }
    render(<Dropping />);
    fireEvent.click(screen.getByText("Toggle"));
    const box = screen.getByText("row one").parentElement!;
    expect(box.getAttribute("data-state")).toBe("closed");
    nextFrame();
    expect(screen.queryByText("row one")).not.toBeNull();
    act(() => animations[0]!.onfinish!());
    expect(screen.queryByText("row one")).toBeNull();
    // Reopened, it draws what its owner draws now.
    fireEvent.click(screen.getByText("Toggle"));
    expect(screen.queryByText("row one")).not.toBeNull();
  });

  it("reverses from the pinned frame when flipped before the tween starts", () => {
    render(<Harness defaultOpen={false} />);
    fireEvent.click(screen.getByText("Queue"));
    // Flipped back before any frame ran: the fold-away starts from the pinned
    // height 0, not from the full height.
    fireEvent.click(screen.getByText("Queue"));
    nextFrame();
    expect(animations).toHaveLength(1);
    expect(animations[0]!.keyframes[0]).toEqual({
      maxHeight: "0px",
      opacity: 0,
    });
  });

  it("folds useCollapsible's content bag, controlled by its trigger", () => {
    function Own() {
      const { triggerProps, contentProps } = useCollapsible();
      return (
        <>
          <button {...triggerProps}>Own</button>
          <FoldMotion {...contentProps}>body</FoldMotion>
        </>
      );
    }
    render(<Own />);
    fireEvent.click(screen.getByText("Own"));
    const content = screen.getByRole("region");
    expect(content.textContent).toBe("body");
    expect(screen.getByText("Own").getAttribute("aria-controls")).toBe(
      content.id,
    );
    nextFrame();
    expect(animations).toHaveLength(1);
  });

  it("on a scroller not owned yet, a fold-away holds its end (startFold), an unfold holds nothing", () => {
    // Content folding away at the end of a scroller would clamp its offset:
    // until the scroll owner owns every scroller, the fold clock takes
    // auto-scroll's old hold for a closing fold on an unowned one.
    function InScroller() {
      const [open, setOpen] = useState(false);
      return (
        <div data-testid="scroller" style={{ overflowY: "auto" }}>
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger>Queue</CollapsibleTrigger>
            <CollapsibleContent>rows</CollapsibleContent>
          </Collapsible>
        </div>
      );
    }
    render(<InScroller />);
    // Scrolled: at the top no offset can clamp, so nothing is held there.
    Object.defineProperty(screen.getByTestId("scroller"), "scrollTop", {
      value: 200,
    });
    const marker = () =>
      screen.getByTestId("scroller").querySelector("[data-scroll-room]");
    fireEvent.click(screen.getByText("Queue"));
    nextFrame();
    expect(marker()).toBeNull();
    fireEvent.click(screen.getByText("Queue"));
    // Held from the commit, before the tween starts.
    expect(marker()).not.toBeNull();
    expect(screen.getByTestId("scroller").firstElementChild).toBe(marker());
  });

  it("on an owned scroller a fold takes no hold of its own: the owner keeps the view", () => {
    // The fold only declares its motion; the old hold would be a second
    // writer (and throws on an owned scroller).
    function InOwned() {
      const [open, setOpen] = useState(true);
      return (
        <div
          data-testid="scroller"
          data-scroll-owned=""
          style={{ overflowY: "auto" }}
        >
          <Collapsible open={open} onOpenChange={setOpen}>
            <CollapsibleTrigger>Queue</CollapsibleTrigger>
            <CollapsibleContent>rows</CollapsibleContent>
          </Collapsible>
        </div>
      );
    }
    render(<InOwned />);
    Object.defineProperty(screen.getByTestId("scroller"), "scrollTop", {
      value: 200,
    });
    fireEvent.click(screen.getByText("Queue"));
    expect(
      screen.getByTestId("scroller").querySelector("[data-scroll-room]"),
    ).toBeNull();
    nextFrame();
    expect(animations).toHaveLength(1);
  });

  it("retargets an unfold when its content changes size mid-tween", () => {
    // A stand-in observer the test drives: the content sizing itself late (a
    // fitted iframe reporting its document's height).
    const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        targets: Element[] = [];
        constructor(cb: ResizeObserverCallback) {
          observers.push({ cb, targets: this.targets });
        }
        observe(t: Element) {
          this.targets.push(t);
        }
        unobserve(t: Element) {
          this.targets.splice(this.targets.indexOf(t), 1);
        }
        disconnect() {
          this.targets.length = 0;
        }
      },
    );
    let natural = 120;
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(
      function (this: HTMLElement) {
        const height = this.style.maxHeight === "" ? natural : 40;
        return { height, top: 0, bottom: height } as DOMRect;
      },
    );
    function Toggle() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <FoldMotion open={open} data-testid="fold">
            <div>body</div>
          </FoldMotion>
        </>
      );
    }
    render(<Toggle />);
    fireEvent.click(screen.getByText("Open"));
    nextFrame();
    nextFrame(); // the watcher's first measure: the content is as measured
    expect(animations).toHaveLength(1);
    // The content's own box is watched, not the capped wrapper.
    const observer = observers.at(-1)!;
    expect(observer.targets.map((t) => t.textContent)).toEqual(["body"]);
    // The observer's initial delivery: the height the content starts at.
    act(() =>
      observer.cb([sized(observer.targets[0]!, natural)], {} as ResizeObserver),
    );
    nextFrame();
    expect(animations).toHaveLength(1);

    // The content grows: the tween restarts from the frame it is at.
    const box = screen.getByTestId("fold");
    box.style.maxHeight = "40px"; // the in-flight frame
    natural = 2000;
    act(() =>
      observer.cb([sized(observer.targets[0]!, natural)], {} as ResizeObserver),
    );
    nextFrame();
    expect(animations).toHaveLength(2);
    expect(animations[1]!.keyframes.at(-1)).toEqual({
      maxHeight: "2000px",
      opacity: 1,
    });
    expect(animations[1]!.keyframes[0]!.maxHeight).toBe("40px");

    // Settled: the content is no longer watched.
    act(() => animations[1]!.onfinish!());
    expect(observer.targets).toEqual([]);
    vi.unstubAllGlobals();
  });

  it("does not restart an unfold whose box its parent sizes apart from its content", () => {
    // report-1796387248-81y2tz: the sidebar's "More" fold, a flex item its
    // column shrinks to 82px over 128px of items. The far end (the box) never
    // matched the content's height, so every restart re-watched the content
    // and its first measure restarted it again: 50 after-layout passes, every
    // frame. A restart is now decided by the content's height CHANGING.
    const observers: { cb: ResizeObserverCallback; targets: Element[] }[] = [];
    let observed = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        targets: Element[] = [];
        constructor(cb: ResizeObserverCallback) {
          observers.push({ cb, targets: this.targets });
        }
        observe(t: Element) {
          observed++;
          this.targets.push(t);
        }
        unobserve(t: Element) {
          this.targets.splice(this.targets.indexOf(t), 1);
        }
        disconnect() {
          this.targets.length = 0;
        }
      },
    );
    // The box: 82px released, 40px under the tween's cap. Each item: the
    // content's height (never capped).
    let content = 128;
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(
      function (this: HTMLElement) {
        const height =
          this.dataset.testid === "fold"
            ? this.style.maxHeight === ""
              ? 82
              : 40
            : content;
        return { height, top: 0, bottom: height } as DOMRect;
      },
    );
    function Toggle() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <FoldMotion open={open} data-testid="fold">
            {/* Slot item boxes: watched through, never as themselves. */}
            <div style={{ display: "contents" }}>
              <div>a</div>
            </div>
            <div style={{ display: "contents" }}>
              <div>b</div>
            </div>
          </FoldMotion>
        </>
      );
    }
    render(<Toggle />);
    fireEvent.click(screen.getByText("Open"));
    nextFrame();
    nextFrame(); // the watcher's first measures
    nextFrame();
    expect(animations).toHaveLength(1);
    const observer = observers.at(-1)!;
    expect(observer.targets.map((t) => t.textContent)).toEqual(["a", "b"]);
    expect(observed).toBe(2);
    // The observer's initial delivery, for each box: the box's 82px far end
    // is not the content's 128px, and that is no reason to restart.
    act(() =>
      observer.cb(
        observer.targets.map((target) => sized(target, content)),
        {} as ResizeObserver,
      ),
    );
    nextFrame();
    expect(animations).toHaveLength(1);

    // The content really grows: one restart, and no new watch (so no first
    // measure of its own to answer).
    content = 400;
    act(() =>
      observer.cb([sized(observer.targets[0]!, content)], {} as ResizeObserver),
    );
    nextFrame();
    nextFrame();
    expect(animations).toHaveLength(2);
    expect(observed).toBe(2);
    vi.unstubAllGlobals();
  });

  it("a peek keeps its content live while closed and tweens the clamp, one element throughout", () => {
    // Clamped inline to 4lh: 40px. Released: 120px. Pinned: 0.
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(
      function (this: HTMLElement) {
        const max = this.style.maxHeight;
        const height = max === "4lh" ? 40 : max === "" ? 120 : 0;
        return { height, top: 0, bottom: height } as DOMRect;
      },
    );
    const closed = vi.fn();
    function Peek() {
      const { triggerProps, contentProps } = useCollapsible();
      return (
        <>
          <button {...triggerProps}>Peek</button>
          <FoldMotion {...contentProps} peek="4lh" onClosed={closed}>
            <textarea aria-label="body" defaultValue="text" />
          </FoldMotion>
        </>
      );
    }
    render(<Peek />);
    const editor = screen.getByLabelText("body");
    const box = editor.parentElement!;
    // Closed: drawn, live (not inert), at its clamp.
    expect(box.getAttribute("data-state")).toBe("closed");
    expect(box.hasAttribute("inert")).toBe(false);
    expect(box.style.maxHeight).toBe("4lh");
    expect(box.style.overflow).toBe("hidden");

    fireEvent.click(screen.getByText("Peek"));
    // Pinned at the clamp it rested at, not at 0.
    expect(box.style.maxHeight).toBe("40px");
    nextFrame();
    expect(animations[0]!.keyframes).toEqual([
      { maxHeight: "40px", opacity: 1 },
      { maxHeight: "120px", opacity: 1 },
    ]);
    act(() => animations[0]!.onfinish!());

    fireEvent.click(screen.getByText("Peek"));
    nextFrame();
    expect(animations[1]!.keyframes).toEqual([
      { maxHeight: "120px", opacity: 1 },
      { maxHeight: "40px", opacity: 1 },
    ]);
    act(() => animations[1]!.onfinish!());
    // Settled closed: still mounted, the same editor, at its clamp.
    expect(screen.getByLabelText("body")).toBe(editor);
    expect(box.style.maxHeight).toBe("4lh");
    expect(box.style.overflow).toBe("hidden");
    expect(box.hasAttribute("inert")).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("a peek's clamp follows a changed peek while it rests closed, before and after a fold", () => {
    // A line measured inside the content (Mail's history, reported by its
    // frame): the peek is not known at mount and moves later.
    function Peek({ at }: { at: string }) {
      const { triggerProps, contentProps } = useCollapsible();
      return (
        <>
          <button {...triggerProps}>Peek</button>
          <FoldMotion {...contentProps} peek={at} peekEdge="cut">
            <div>body</div>
          </FoldMotion>
        </>
      );
    }
    const { rerender } = render(<Peek at="0px" />);
    const box = screen.getByText("body").parentElement!;
    expect(box.style.maxHeight).toBe("0px");
    rerender(<Peek at="111px" />);
    expect(box.style.maxHeight).toBe("111px");
    // A plain edge: no fade class.
    expect(box.className).not.toContain("mask-image");

    fireEvent.click(screen.getByText("Peek"));
    nextFrame();
    act(() => animations[0]!.onfinish!());
    fireEvent.click(screen.getByText("Peek"));
    nextFrame();
    act(() => animations[1]!.onfinish!());
    expect(box.style.maxHeight).toBe("111px");
    // Settled closed after a fold: a new line still moves the clamp.
    rerender(<Peek at="130px" />);
    expect(box.style.maxHeight).toBe("130px");
  });

  it("a peek fades at its foot by default", () => {
    function Peek() {
      const { contentProps } = useCollapsible();
      return (
        <FoldMotion {...contentProps} peek="4lh">
          <div>body</div>
        </FoldMotion>
      );
    }
    render(<Peek />);
    expect(screen.getByText("body").parentElement!.className).toContain(
      "mask-image",
    );
  });
});
