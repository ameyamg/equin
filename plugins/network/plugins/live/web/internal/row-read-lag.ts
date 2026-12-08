import { createContext } from "react";
import { z } from "zod";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";

// How late a list row's reads land, split in two (B0 of
// research/2026-12-08-global-conversation-progress-on-the-row.md): (1) the
// row drawn / seen on screen → the list publishing it as on screen to its
// `LiveRowsHost` (the settle the measurement waits for), and (2) published →
// the first answer of each read made for it (the round trip, and the load of
// the whole `{ ids }` tuple the row's id joined). Written to the `row-reads`
// clientLog channel; read by `data-view/e2e/row-read-lag.ts`.
//
// Off unless the page-wide debug flag is set — set the key
// `s:live.row-read-lag:` to {"v":true,"ts":<now>} (the e2e does it before
// load). Off, every hook below costs one null check: no timing kept, no line.
// On, the work is per published set and per answer, never per frame, and
// bounded by the rows on screen.
//
// Times are `performance.now()` (an IntersectionObserver entry's `time` is
// on the same clock); durations are logged in whole ms.

export const ROW_READS_CHANNEL = "row-reads";

const rowReadLagFlag = defineStore({
  owner: "live.row-read-lag",
  pageWide: { reason: "a page-level debug flag" },
  label: "Debug flags",
  area: "local",
  cap: "1 KB",
  ttl: Infinity,
  whenFull: "refuse",
  schema: z.boolean(),
});

/** Whether the `row-reads` measurement is on for this page (read at mount). */
export function rowReadLagOn(): boolean {
  const read = rowReadLagFlag.read();
  return read.kind === "value" && read.value;
}

/**
 * When one row was drawn (enrolled by the list's watcher) and came on screen
 * (`null`: not on screen yet — published ahead of it, from the margin).
 */
export interface RowTiming {
  drawnAt: number;
  seenAt: number | null;
}

/** One measurement of a list's rows on screen, as the list took it. */
export interface MeasuredRows {
  /** When the measurement was published. */
  at: number;
  /** What the list is (its nearest label), for telling lists apart in the log. */
  list: string;
  /** Each published row's timing, by row key. */
  rows: ReadonlyMap<string, RowTiming>;
  /**
   * The rows on screen NOW, each from when (kept current by the list): how
   * long a row answered after it came on screen.
   */
  seen: ReadonlyMap<string, number>;
}

// Keyed by the very set the list publishes — the set its host is handed —
// so a host finds its measurement's timing without any other channel.
const measured = new WeakMap<ReadonlySet<string>, MeasuredRows>();

/**
 * The list measuring its rows on screen notes the timing of the set it
 * publishes (only while the measurement is on: {@link rowReadLagOn}).
 */
export function noteRowsMeasured(
  keys: ReadonlySet<string>,
  info: MeasuredRows,
): void {
  measured.set(keys, info);
}

let nextHost = 1;

/** A duration as logged: whole ms. */
export const lagMs = (d: number): number => Math.round(d);
const ms = lagMs;

/**
 * One list host's measurement: the rows it has published on screen (each
 * row's visit, from its publish), and the first answer each read source
 * gave a row in its visit.
 */
export class RowReadLag {
  readonly host = nextHost++;
  private list = "?";
  private first = true;
  private seen: ReadonlyMap<string, number> = new Map();
  /** Row key → its visit on screen: when published, and the sources answered since. */
  private readonly visits = new Map<
    string,
    { publishedAt: number; answered: Set<string> }
  >();

  /** The host was handed `keys` as its rows on screen (`null`: not measured). */
  published(keys: ReadonlySet<string> | null): void {
    if (keys === null) {
      this.visits.clear();
      return;
    }
    const now = performance.now();
    for (const k of this.visits.keys()) if (!keys.has(k)) this.visits.delete(k);
    const m = measured.get(keys);
    if (m !== undefined) {
      this.list = m.list;
      this.seen = m.seen;
    }
    // [key, drawn → published, seen → published (null: published before it
    // came on screen)] for each row newly published.
    const rows: [string, number | null, number | null][] = [];
    for (const k of keys) {
      if (this.visits.has(k)) continue;
      this.visits.set(k, { publishedAt: now, answered: new Set() });
      const t = m?.rows.get(k);
      rows.push([
        k,
        t === undefined ? null : ms(now - t.drawnAt),
        t === undefined || t.seenAt === null ? null : ms(now - t.seenAt),
      ]);
    }
    const first = this.first;
    this.first = false;
    if (rows.length === 0) return;
    this.log({
      k: "settle",
      first,
      onScreen: keys.size,
      // The list's publish → this host handed it (a render of the body).
      handMs: m === undefined ? null : ms(now - m.at),
      rows,
    });
  }

  /**
   * `source` answered the row keyed `rowKey` (a non-loading answer), the
   * first answer of `source` in the row's current visit: `[ms since the row
   * was published, ms since it came on screen — null: answered before it
   * did]`. `null`: not published now, or answered before in this visit.
   */
  answered(
    source: string,
    rowKey: string,
    now: number,
  ): [number, number | null] | null {
    const visit = this.visits.get(rowKey);
    if (visit === undefined || visit.answered.has(source)) return null;
    visit.answered.add(source);
    const seenAt = this.seen.get(rowKey);
    return [
      ms(now - visit.publishedAt),
      seenAt === undefined ? null : ms(Math.max(0, now - seenAt)),
    ];
  }

  log(entry: Record<string, unknown>): void {
    clientLog(
      ROW_READS_CHANNEL,
      JSON.stringify({ host: this.host, list: this.list, ...entry }),
    );
  }
}

/** When a batched `{ ids }` tuple started loading, for its answer line. */
export interface TupleTiming {
  key: string;
  since: number;
  /** Ids of the tuple already answered when it started (loaded again). */
  reloaded: number;
  /**
   * Of those, the ids answered only by a kept answer: released, no tuple
   * reading them any more, so loading them is not a reload of a held id.
   */
  revived: number;
  done: boolean;
}

/**
 * The measurement of the list this subtree is drawn in (`LiveRowsHost`) —
 * `null` when off, or outside every list.
 */
export const RowReadLagContext = createContext<RowReadLag | null>(null);
