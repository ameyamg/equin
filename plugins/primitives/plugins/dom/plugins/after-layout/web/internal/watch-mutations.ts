import { layoutRead, type AfterLayoutRead } from "./after-layout";

/**
 * What changed under a watched node since the last run: the records, or
 * `"overflow"` when more than {@link MAX_HELD_RECORDS} arrived before a frame
 * ran (a hidden tab renders no frame, so a busy one would otherwise hold every
 * record — and every node a record removed — until it is shown). On overflow
 * the records are dropped: re-read the subtree itself.
 */
export type MutationChanges = readonly MutationRecord[] | "overflow";

/** The most records held between two runs; past it a run gets `"overflow"`. */
const MAX_HELD_RECORDS = 2_000;

/**
 * Watch `target` for DOM changes (`init` as `MutationObserver.observe` takes
 * it): `onChange` runs at most once per frame, after layout and before paint
 * ({@link afterLayout}), with every change since its last run.
 *
 * A raw `MutationObserver` runs its callback in a microtask after EACH script
 * that mutated: a subtree watch over a list with live rows runs it many times
 * a frame, and whatever it does — a `getComputedStyle`, a walk of the subtree
 * — is paid per delivery, with style dirty. That froze the agent manager's
 * sidebar (the divider's orphan rule, report-1796472203-9ljo1f: 800 style
 * reads for a 100-mutation burst) and made the icon rail re-sort its whole
 * subtree per delivery (report-1796472395-3arahh). Here a delivery only
 * appends its records; the work runs once per frame, where layout reads are
 * free, batched with every other after-layout read. `onChange` may return a
 * write (a DOM mutation built from what it read), run after every read.
 *
 * In a hidden tab nothing runs until it is shown again (no frame renders).
 * Under jsdom it runs at once, per delivery (see {@link afterLayout}).
 * Returns the stop (disconnects; a pending run is cancelled).
 */
export function watchMutations(
  target: Node,
  init: MutationObserverInit,
  onChange: (changes: MutationChanges) => ReturnType<AfterLayoutRead>,
): () => void {
  let held: MutationRecord[] = [];
  let overflowed = false;
  // Queued at most once, by the handle: a read the phase dropped on a loop
  // leaves it idle, so the next delivery queues again with every record held
  // since (a flag of our own stayed set and the watch never ran again).
  const read = layoutRead(
    () => {
      const changes: MutationChanges = overflowed ? "overflow" : held;
      held = [];
      overflowed = false;
      return onChange(changes);
    },
    () => (target instanceof Element ? target : null),
  );
  const observer = new MutationObserver((records) => {
    if (!overflowed) {
      if (held.length + records.length > MAX_HELD_RECORDS) {
        overflowed = true;
        held = [];
      } else {
        for (const r of records) held.push(r);
      }
    }
    read.queue();
  });
  observer.observe(target, init);
  return () => {
    observer.disconnect();
    read.cancel();
    held = [];
  };
}
