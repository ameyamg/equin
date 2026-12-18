import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

/** Rows in the scroller: a heavy page, every row drawn (not windowed). */
const ROWS = 2000;
/** Rows whose content changes every frame while churning. */
const CHURNING = 60;

/**
 * The churn clock: one tick per animation frame while
 * `window.__ownerCostChurn` is true (set by the cost script), so the work it
 * drives is the same owned and unowned.
 */
const churn = (() => {
  let tick = 0;
  const listeners = new Set<() => void>();
  return {
    subscribe(l: () => void): () => void {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    read: (): number => tick,
    step(): void {
      tick++;
      for (const l of listeners) l();
    },
  };
})();

function useChurnClock(): void {
  useEffect(() => {
    let raf = 0;
    const frame = (): void => {
      if ((window as Window & { __ownerCostChurn?: boolean }).__ownerCostChurn)
        churn.step();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
}

/** A row's changing part: one or two lines, every churning row switching
 *  together each tick — a child added and removed (what the owner's
 *  mutation watch sees) and the content above the reader growing or
 *  shrinking by 60 lines (what it corrects, as the browser's anchoring
 *  does unowned). */
function Churning(): ReactNode {
  const tick = useSyncExternalStore(churn.subscribe, churn.read, churn.read);
  return tick % 2 === 0 ? (
    <Text variant="caption">tick {tick}</Text>
  ) : (
    <>
      <Text variant="caption">tick {tick}</Text>
      <Text variant="caption">a second line</Text>
    </>
  );
}

function Row({ i }: { i: number }): ReactNode {
  return (
    <div data-cost-row={i} className="border-b px-md py-sm">
      <Text variant="label">Row {i}</Text>
      <Text variant="body">
        A row of a heavy page: a title, a line of body text and, for the first
        rows, a part that changes on every frame while the script churns.
      </Text>
      {i < CHURNING ? <Churning /> : null}
    </div>
  );
}

/**
 * What the scroll owner costs on a heavy page: one `<Scroll>` of 2000 drawn
 * rows, owned or not, the first 60 changing their child list and height on
 * every animation frame while `window.__ownerCostChurn` is true — all
 * together, so the content above a reader parked below them changes height.
 * Driven by
 * `dom/auto-scroll/e2e/owner-cost.ts`, which reads the page's script, layout
 * and task time for the same churn and wheel on both exhibits.
 *
 * The scroller is `[data-cost-scroller]`.
 */
export function OwnerCost({ own }: { own: boolean }): ReactNode {
  useChurnClock();
  return (
    <Scroll
      own={own}
      unowned={own ? undefined : { why: "test-control" }}
      className="h-dvh"
      data-cost-scroller=""
    >
      {Array.from({ length: ROWS }, (_, i) => (
        <Row key={i} i={i} />
      ))}
    </Scroll>
  );
}

export default function OwnedCost(): ReactNode {
  return <OwnerCost own />;
}
