/**
 * A list's row reads (`LiveRowsHost` / `LiveRowScope`, task-1795743274-oyeezx):
 * every live read drawn in a row is held while the row is off screen, and a
 * row's `useLive(c, { id })` is a member of ONE `{ ids }` read per collection
 * over the rows on screen. Over `createLiveStateHarness` (a real client and
 * its QueryClient); what is subscribed is read off the client's own
 * observe / unobserve calls.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@plugins/primitives/plugins/log-channels/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    clientLog: () => {},
  }),
);

import { act, render, waitFor } from "@testing-library/react";
import { z } from "zod";
import { queryKeyFor } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  createLiveStateHarness,
  type LiveStateHarness,
} from "@plugins/network/plugins/live/plugins/live-state/web/testing";
import { liveCollection, liveValue } from "@plugins/network/plugins/live/core";
import { fieldsToZodObject } from "@plugins/fields/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import {
  LiveRowScope,
  LiveRowsHost,
  useLive,
} from "@plugins/network/plugins/live/web";
import {
  DEAD_SLACK,
  MAX_CHUNKS,
  RowBatch,
  rowsFamily,
  type RowsFamily,
} from "../internal/row-batch";

const ROW_FIELDS = {
  id: textField({ label: "Id" }),
  n: intField({ label: "N", filterable: false }),
};
const Row = fieldsToZodObject(ROW_FIELDS);
type Row = z.infer<typeof Row>;

let seq = 0;
function collection() {
  return liveCollection(`test.row-scope.${seq++}`, {
    fields: ROW_FIELDS,
    id: "id",
    sortable: ["n"],
    default: { orderBy: [["n", "asc"]], limit: 2 },
    maxLimit: 50,
  });
}
function value() {
  return liveValue(`test.row-scope.value.${seq++}`, {
    schema: z.number(),
    params: ["id"],
  });
}

const row = (i: number): Row => ({ id: `r${i}`, n: i });
const KEYS = Array.from({ length: 10 }, (_, i) => `r${i}`);

/** The tuples the client holds observed now, per key (observe − unobserve). */
function observedTuples(live: LiveStateHarness) {
  const held = new Map<string, number>();
  const id = (key: string, params: unknown) =>
    `${key} ${JSON.stringify(params ?? {})}`;
  const observe = live.notifications.observe.bind(live.notifications);
  const unobserve = live.notifications.unobserve.bind(live.notifications);
  vi.spyOn(live.notifications, "observe").mockImplementation(
    (key, params, ...rest) => {
      held.set(id(key, params), (held.get(id(key, params)) ?? 0) + 1);
      observe(key, params, ...rest);
    },
  );
  vi.spyOn(live.notifications, "unobserve").mockImplementation(
    (key, params, ...rest) => {
      const k = id(key, params);
      const n = (held.get(k) ?? 0) - 1;
      if (n > 0) held.set(k, n);
      else held.delete(k);
      unobserve(key, params, ...rest);
    },
  );
  vi.spyOn(live.notifications, "hasEverBeenReady").mockReturnValue(true);
  return (prefix: string) =>
    [...held.keys()].filter((k) => k.startsWith(`${prefix} `)).sort();
}

describe("a list's row reads", () => {
  it("rows read by id share ONE { ids } read over the rows on screen, each handed its own row", async () => {
    const c = collection();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    const seen = new Map<string, unknown>();
    const onReaders = vi.fn();
    function Probe({ id }: { id: string }) {
      seen.set(id, useLive(c, { id }));
      return null;
    }
    const List = ({ onScreen }: { onScreen: ReadonlySet<string> | null }) => (
      <live.Wrapper>
        <LiveRowsHost onScreen={onScreen} onReaders={onReaders}>
          {KEYS.map((k) => (
            <LiveRowScope key={k} rowKey={k}>
              <Probe id={k} />
            </LiveRowScope>
          ))}
        </LiveRowsHost>
      </live.Wrapper>
    );
    const view = render(<List onScreen={null} />);
    // Not measured yet: nothing read, but the list is told its rows read.
    expect(subs(`${c.key}:rows`)).toEqual([]);
    expect(onReaders).toHaveBeenCalledTimes(1);

    view.rerender(<List onScreen={new Set(["r1", "r3"])} />);
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r1,r3"}`]),
    );
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r1,r3" }),
        [row(1), row(3)],
      );
    });
    await waitFor(() =>
      expect(seen.get("r3")).toMatchObject({
        status: "ready",
        found: true,
        row: row(3),
      }),
    );
    expect(seen.get("r1")).toMatchObject({ found: true, row: row(1) });
    // Off screen: no read, loading.
    expect(seen.get("r5")).toMatchObject({ status: "loading" });
    expect(onReaders).toHaveBeenCalledTimes(1);
  });

  it("the set follows the screen in chunks: an id entering joins a new tuple, one leaving keeps its tuple, and no loaded id is loaded again", async () => {
    const c = collection();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    const seen = new Map<string, unknown>();
    function Probe({ id }: { id: string }) {
      seen.set(id, useLive(c, { id }));
      return null;
    }
    const List = ({ onScreen }: { onScreen: ReadonlySet<string> }) => (
      <live.Wrapper>
        <LiveRowsHost onScreen={onScreen} onReaders={() => {}}>
          {KEYS.map((k) => (
            <LiveRowScope key={k} rowKey={k}>
              <Probe id={k} />
            </LiveRowScope>
          ))}
        </LiveRowsHost>
      </live.Wrapper>
    );
    const view = render(<List onScreen={new Set(["r1", "r2"])} />);
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r1,r2"}`]),
    );
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r1,r2" }),
        [row(1), row(2)],
      );
    });
    await waitFor(() =>
      expect(seen.get("r1")).toMatchObject({ found: true, row: row(1) }),
    );

    // r1 leaves, r4 enters: r4 is read alone; { r1, r2 } is kept as is (r2
    // still reads it), so r2 is not loaded again.
    view.rerender(<List onScreen={new Set(["r2", "r4"])} />);
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([
        `${c.key}:rows {"ids":"r1,r2"}`,
        `${c.key}:rows {"ids":"r4"}`,
      ]),
    );
    expect(seen.get("r2")).toMatchObject({ found: true, row: row(2) });
    // r1 left: held, it keeps what it drew.
    expect(seen.get("r1")).toMatchObject({ found: true, row: row(1) });
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r4" }),
        [row(4)],
      );
    });
    await waitFor(() =>
      expect(seen.get("r4")).toMatchObject({ found: true, row: row(4) }),
    );

    // r1 comes back while its tuple lives: revived in place — no new tuple,
    // never loading.
    view.rerender(<List onScreen={new Set(["r1", "r2", "r4"])} />);
    await waitFor(() =>
      expect(seen.get("r1")).toMatchObject({ status: "ready", found: true }),
    );
    expect(subs(`${c.key}:rows`)).toEqual([
      `${c.key}:rows {"ids":"r1,r2"}`,
      `${c.key}:rows {"ids":"r4"}`,
    ]);

    // r1 and r2 both leave: their tuple is released.
    view.rerender(<List onScreen={new Set(["r4"])} />);
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r4"}`]),
    );
  });

  it("any other read in a row is held off screen: no subscription, and it keeps the value it had", async () => {
    const v = value();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    let read: unknown;
    function Probe() {
      read = useLive(v, { id: "x" });
      return null;
    }
    const List = ({ onScreen }: { onScreen: ReadonlySet<string> }) => (
      <live.Wrapper>
        <LiveRowsHost onScreen={onScreen} onReaders={() => {}}>
          <LiveRowScope rowKey="r0">
            <Probe />
          </LiveRowScope>
        </LiveRowsHost>
      </live.Wrapper>
    );
    const view = render(<List onScreen={new Set()} />);
    expect(subs(v.key)).toEqual([]);
    expect(read).toMatchObject({ status: "loading" });

    view.rerender(<List onScreen={new Set(["r0"])} />);
    await waitFor(() => expect(subs(v.key)).toEqual([`${v.key} {"id":"x"}`]));
    act(() => {
      live.queryClient.setQueryData(queryKeyFor(v.key, { id: "x" }), 7);
    });
    await waitFor(() =>
      expect(read).toMatchObject({ status: "ready", data: 7 }),
    );

    view.rerender(<List onScreen={new Set()} />);
    await waitFor(() => expect(subs(v.key)).toEqual([]));
    expect(read).toMatchObject({ status: "ready", data: 7 });
  });

  it("a read outside every row is never held", async () => {
    const v = value();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    function Probe() {
      useLive(v, { id: "y" });
      return null;
    }
    render(
      <live.Wrapper>
        <LiveRowsHost onScreen={new Set()} onReaders={() => {}}>
          <Probe />
        </LiveRowsHost>
      </live.Wrapper>,
    );
    await waitFor(() => expect(subs(v.key)).toEqual([`${v.key} {"id":"y"}`]));
  });

  it("a row scrolled back to draws its last answer at once — kept across unmount — and the set it rejoins refreshes it", async () => {
    const c = collection();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    const seen = new Map<string, unknown>();
    const drawn: unknown[] = [];
    function Probe({ id }: { id: string }) {
      const r = useLive(c, { id });
      seen.set(id, r);
      if (id === "r1") drawn.push(r);
      return null;
    }
    const List = (props: {
      onScreen: ReadonlySet<string>;
      mounted: readonly string[];
    }) => (
      <live.Wrapper>
        <LiveRowsHost onScreen={props.onScreen} onReaders={() => {}}>
          {props.mounted.map((k) => (
            <LiveRowScope key={k} rowKey={k}>
              <Probe id={k} />
            </LiveRowScope>
          ))}
        </LiveRowsHost>
      </live.Wrapper>
    );
    const view = render(
      <List onScreen={new Set(["r1", "r2"])} mounted={["r1", "r2"]} />,
    );
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r1,r2"}`]),
    );
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r1,r2" }),
        [row(1), row(2)],
      );
    });
    await waitFor(() =>
      expect(seen.get("r1")).toMatchObject({ found: true, row: row(1) }),
    );
    // r1 scrolls away and its row unmounts (a windowed list): its id is
    // released, its member's own memory gone with it — but r2 still reads
    // the tuple, which keeps r1's answer fresh.
    view.rerender(<List onScreen={new Set(["r2"])} mounted={["r2"]} />);
    const moved = { ...row(1), n: 100 };
    const moved2 = { ...row(2), n: 102 };
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r1,r2" }),
        [moved, moved2],
      );
    });
    await waitFor(() =>
      expect(seen.get("r2")).toMatchObject({ found: true, row: moved2 }),
    );
    // Back: the remounted row draws the tuple's latest answer from its
    // first render, and nothing new is read.
    drawn.length = 0;
    view.rerender(
      <List onScreen={new Set(["r1", "r2"])} mounted={["r1", "r2"]} />,
    );
    expect(drawn[0]).toMatchObject({
      status: "ready",
      found: true,
      row: moved,
    });
    expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r1,r2"}`]);

    // Both leave and unmount: the tuple is released, the answers kept.
    view.rerender(<List onScreen={new Set()} mounted={[]} />);
    await waitFor(() => expect(subs(`${c.key}:rows`)).toEqual([]));
    // Back: r1 draws its kept answer at once while its new tuple loads…
    drawn.length = 0;
    view.rerender(<List onScreen={new Set(["r1"])} mounted={["r1"]} />);
    expect(drawn[0]).toMatchObject({
      status: "ready",
      found: true,
      row: moved,
    });
    await waitFor(() =>
      expect(subs(`${c.key}:rows`)).toEqual([`${c.key}:rows {"ids":"r1"}`]),
    );
    for (const d of drawn) expect(d).toMatchObject({ status: "ready" });
    // …whose answer refreshes it.
    const movedAgain = { ...row(1), n: 200 };
    act(() => {
      live.queryClient.setQueryData(
        queryKeyFor(`${c.key}:rows`, { ids: "r1" }),
        [movedAgain],
      );
    });
    await waitFor(() =>
      expect(seen.get("r1")).toMatchObject({ found: true, row: movedAgain }),
    );
  });

  it("released answers are bounded: past the cap the least recently released is forgotten, and an id never answered keeps none", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch(null, 2);
    const refetch = () => Promise.resolve();
    const slotOf = (id: string) =>
      batch.wantedNow().find((w) => w.ids.includes(id))?.slot ?? -1;
    const answer = (ids: string[]) => {
      batch.publish(c, slotOf(ids[0] ?? ""), ids, {
        status: "ready",
        data: ids.map((id) => ({ id, n: Number(id.slice(1)) })),
        refetch,
      });
    };
    const releases = ["r1", "r2", "r3"].map((id) => {
      const release = batch.want(c, id);
      answer([id]);
      return release;
    });
    const loading = batch.want(c, "r4");
    batch.publish(c, slotOf("r4"), ["r4"], { status: "loading", refetch });
    for (const release of releases) release();
    loading();
    expect(batch.read(c.key, "r1")).toBeUndefined();
    expect(batch.read(c.key, "r2")).toMatchObject({
      status: "ready",
      data: [row(2)],
    });
    expect(batch.read(c.key, "r3")).toMatchObject({ data: [row(3)] });
    expect(batch.read(c.key, "r4")).toBeUndefined();
    // Wanted again, a kept answer is the batch's until its tuple answers…
    batch.want(c, "r2");
    batch.publish(c, slotOf("r2"), ["r2"], { status: "loading", refetch });
    expect(batch.read(c.key, "r2")).toMatchObject({ data: [row(2)] });
    // …which replaces it.
    batch.publish(c, slotOf("r2"), ["r2"], {
      status: "ready",
      data: [],
      refetch,
    });
    expect(batch.read(c.key, "r2")).toMatchObject({
      status: "ready",
      data: [],
    });
  });
});

describe("a batch's chunks", () => {
  const refetch = () => Promise.resolve();
  const ready = (batch: RowBatch, c: RowsFamily) => {
    for (const w of batch.wantedNow()) {
      batch.publish(c, w.slot, w.ids, {
        status: "ready",
        data: w.ids.map((id) => ({ id, n: Number(id.slice(1)) })),
        refetch,
      });
    }
  };
  const layout = (batch: RowBatch) =>
    batch.wantedNow().map((w) => [w.slot, w.ids.join(",")]);

  it("ids wanted before any answer share one open tuple; an answer seals it, and later ids open another", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch();
    batch.want(c, "r1");
    batch.want(c, "r2");
    const slot = batch.wantedNow()[0]?.slot;
    expect(layout(batch)).toEqual([[slot, "r1,r2"]]);
    ready(batch, c);
    batch.want(c, "r3");
    batch.want(c, "r4");
    // The sealed tuple is untouched: r1 and r2 are not loaded again.
    expect(layout(batch)).toEqual([
      [slot, "r1,r2"],
      [expect.any(Number), "r3,r4"],
    ]);
  });

  it("a released id keeps its tuple; reviving it reads nothing new; the tuple goes once all of it is released", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch();
    const r1 = batch.want(c, "r1");
    const r2 = batch.want(c, "r2");
    ready(batch, c);
    const before = batch.wantedNow();
    r1();
    expect(batch.wantedNow()).toBe(before);
    const again = batch.want(c, "r1");
    expect(batch.wantedNow()).toBe(before);
    again();
    r2();
    expect(batch.wantedNow()).toEqual([]);
  });

  it("released ids held beside live ones are bounded: past the slack the chunk holding most is dropped and its live ids move", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch();
    const n = DEAD_SLACK + 2;
    const releases = Array.from({ length: n }, (_, i) =>
      batch.want(c, `a${i}`),
    );
    ready(batch, c);
    // Release all but one: n - 1 dead > max(1, DEAD_SLACK) once past it.
    for (const release of releases.slice(1)) release();
    const ids = batch.wantedNow().flatMap((w) => w.ids);
    expect(ids).toEqual(["a0"]);
  });

  it("a collection holds at most MAX_CHUNKS tuples: a new one folds in the live ids of the chunk with the fewest", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch();
    const releases = new Map<string, () => void>();
    for (let i = 0; i < MAX_CHUNKS; i++) {
      for (const id of [`x${i}a`, `x${i}b`])
        releases.set(id, batch.want(c, id));
      ready(batch, c);
    }
    expect(batch.wantedNow()).toHaveLength(MAX_CHUNKS);
    // Chunk 3 is left with one live id: the fewest.
    releases.get("x3b")?.();
    batch.want(c, "y");
    const now = layout(batch);
    expect(now).toHaveLength(MAX_CHUNKS);
    expect(now.at(-1)?.[1]).toBe("x3a,y");
    expect(now.flatMap(([, ids]) => String(ids).split(","))).not.toContain(
      "x3b",
    );
  });

  it("an id revived in place re-derives its answer from its tuple's last one, even once its kept answer was evicted", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch(null, 1);
    const keep = batch.want(c, "r1");
    const gone = batch.want(c, "r2");
    ready(batch, c);
    gone();
    // Another id's release evicts r2's kept answer (an LRU of one).
    const other = batch.want(c, "r9");
    ready(batch, c);
    other();
    batch.want(c, "r2");
    expect(batch.read(c.key, "r2")).toMatchObject({
      status: "ready",
      data: [row(2)],
    });
    keep();
  });

  it("an answer over fewer ids than the chunk holds now leaves it open", () => {
    const c = rowsFamily(collection());
    const batch = new RowBatch();
    batch.want(c, "r1");
    const slot = batch.wantedNow()[0]?.slot ?? -1;
    batch.want(c, "r2");
    // The { r1 } tuple answers after r2 joined: not sealed.
    batch.publish(c, slot, ["r1"], {
      status: "ready",
      data: [row(1)],
      refetch,
    });
    batch.want(c, "r3");
    expect(layout(batch)).toEqual([[slot, "r1,r2,r3"]]);
  });
});

describe("a count read per a column's value", () => {
  const COUNT_FIELDS = {
    id: textField({ label: "Id" }),
    group: textField({ label: "Group" }),
    kind: textField({ label: "Kind" }),
  };
  function counted() {
    return liveCollection(`test.row-scope.count.${seq++}`, {
      fields: COUNT_FIELDS,
      id: "id",
      sortable: ["group"],
      default: { orderBy: [["group", "asc"]], limit: 2 },
      maxLimit: 50,
      count: true,
    });
  }

  it("in a list, every row's count is a member of ONE grouping over the values on screen (a value with no group is 0)", async () => {
    const c = counted();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    const seen = new Map<string, unknown>();
    function Probe({ group }: { group: string }) {
      seen.set(
        group,
        useLive(c, { count: true, where: { kind: "a" }, per: { group } }),
      );
      return null;
    }
    const List = ({ onScreen }: { onScreen: ReadonlySet<string> | null }) => (
      <live.Wrapper>
        <LiveRowsHost onScreen={onScreen} onReaders={() => {}}>
          {KEYS.map((k) => (
            <LiveRowScope key={k} rowKey={k}>
              <Probe group={`g${k.slice(1)}`} />
            </LiveRowScope>
          ))}
        </LiveRowsHost>
      </live.Wrapper>
    );
    const view = render(<List onScreen={null} />);
    expect(subs(`${c.key}:count`)).toEqual([]);
    expect(subs(`${c.key}:groups`)).toEqual([]);

    view.rerender(<List onScreen={new Set(["r1", "r3"])} />);
    const params = c.groups.groups.encode({
      groupBy: "group",
      where: { kind: "a", group: { in: ["g1", "g3"] } },
      limit: 2,
    });
    await waitFor(() =>
      expect(subs(`${c.key}:groups`)).toEqual([
        `${c.key}:groups ${JSON.stringify(params)}`,
      ]),
    );
    // No count of its own, per row.
    expect(subs(`${c.key}:count`)).toEqual([]);
    act(() => {
      live.queryClient.setQueryData(queryKeyFor(`${c.key}:groups`, params), [
        { value: "g1", count: 2 },
      ]);
    });
    await waitFor(() =>
      expect(seen.get("g1")).toMatchObject({ status: "ready", data: 2 }),
    );
    expect(seen.get("g3")).toMatchObject({ status: "ready", data: 0 });
    // Off screen: no read.
    expect(seen.get("g5")).toMatchObject({ status: "loading" });
  });

  it("outside a list, it is one count of `where` AND the column's value", async () => {
    const c = counted();
    const live = createLiveStateHarness();
    const subs = observedTuples(live);
    function Probe() {
      useLive(c, { count: true, where: { kind: "a" }, per: { group: "g1" } });
      return null;
    }
    render(
      <live.Wrapper>
        <Probe />
      </live.Wrapper>,
    );
    const params = c.count.count.encode({
      where: { kind: "a", group: { eq: "g1" } },
    });
    await waitFor(() =>
      expect(subs(`${c.key}:count`)).toEqual([
        `${c.key}:count ${JSON.stringify(params)}`,
      ]),
    );
    expect(subs(`${c.key}:groups`)).toEqual([]);
  });
});
