import { OUTAGES_MAX, type InternetOutage } from "../../core";

/** What one probe found: through to the outside, or not (no route, no answer, a captive portal). */
export type ProbeResult = "online" | "offline";

export interface MonitorDeps {
  /** One confirming probe. Throws only for a bug (never for "offline"). */
  probe: () => Promise<ProbeResult>;
  now: () => number;
  /** The outages changed: publish them. */
  changed: (outages: readonly InternetOutage[]) => void;
  /** An outage is open after a probe: ask again later (no local signal tells an ISP outage ended). */
  scheduleReprobe: () => void;
}

/**
 * The machine's internet state, as an outage timeline driven by probes.
 *
 * - A failure that never reached its host (`noteUnreachable(at)`) asks for
 *   ONE probe; it is answered by any probe started at or after `at`, so a
 *   burst of failures shares one. A failure inside a known outage asks for
 *   nothing: it is already explained.
 * - A probe that fails opens an outage at the earliest failure it answered
 *   (else its own start), never before the last probe that got through; one
 *   that succeeds closes the open outage at its answer. A failure from
 *   before that answer asks nothing: the internet was up after it.
 * - A network change the OS told of (`noteNetworkChange()`) asks for a probe
 *   whatever the state: the wifi going off opens the outage before any row
 *   fails, and coming back closes it.
 * - A call through some client that reached its host (`noteReached()`) and
 *   the scheduled re-probe (`reprobe()`) ask for one only while an outage is
 *   open: they are how it ends when the OS says nothing (an ISP outage).
 *
 * One host unreachable is not the internet down (a user's own box away):
 * only the probe opens an outage.
 */
export interface InternetMonitor {
  outages(): readonly InternetOutage[];
  noteUnreachable(at: number): Promise<void>;
  noteNetworkChange(): Promise<void>;
  noteReached(): Promise<void>;
  reprobe(): Promise<void>;
}

export function createInternetMonitor(deps: MonitorDeps): InternetMonitor {
  let outages: InternetOutage[] = [];
  /** The probe in flight, and when it started. */
  let running: { startedAt: number; done: Promise<void> } | null = null;
  /** A signal came after the running probe started: probe again once it ends. */
  let again = false;
  /**
   * When a probe last got through: the internet was up then, so no outage
   * starts before it, and no failure before it asks a probe.
   */
  let onlineAt = -Infinity;
  /** Times of failures no probe has answered yet (a probe answers those before its start). */
  let unanswered: number[] = [];

  const open = (): InternetOutage | undefined =>
    outages.find((o) => o.to === undefined);

  const explained = (at: number): boolean =>
    outages.some((o) => o.from <= at && (o.to === undefined || at <= o.to));

  const settle = (result: ProbeResult, startedAt: number): void => {
    const mine = unanswered.filter((at) => at <= startedAt);
    const later = unanswered.filter((at) => at > startedAt);
    // Only the earliest of each side is ever read.
    unanswered = later.length === 0 ? [] : [Math.min(...later)];
    const answered = mine.length === 0 ? null : Math.min(...mine);
    const current = open();
    if (result === "online") {
      onlineAt = deps.now();
      if (current === undefined) return;
      outages = outages.map((o) =>
        o === current ? { ...o, to: deps.now() } : o,
      );
      deps.changed(outages);
      return;
    }
    const from = Math.max(
      answered === null ? startedAt : Math.min(answered, startedAt),
      onlineAt,
    );
    if (current === undefined) {
      outages = [...outages, { from }].slice(-OUTAGES_MAX);
      deps.changed(outages);
    } else if (from < current.from) {
      // A failure from before the outage was opened (by a network change),
      // reported since and confirmed offline: the outage started with it.
      outages = outages.map((o) => (o === current ? { from } : o));
      deps.changed(outages);
    }
    deps.scheduleReprobe();
  };

  const run = (): Promise<void> => {
    const startedAt = deps.now();
    const done = (async () => {
      try {
        settle(await deps.probe(), startedAt);
      } finally {
        running = null;
      }
      if (again) {
        again = false;
        await run();
      }
    })();
    running = { startedAt, done };
    return done;
  };

  /** A probe that answers a question asked at `since`. */
  const ask = (since: number): Promise<void> => {
    if (running === null) return run();
    if (running.startedAt < since) again = true;
    return running.done;
  };

  return {
    outages: () => outages,
    noteUnreachable: (at) => {
      if (explained(at) || at <= onlineAt) return Promise.resolve();
      unanswered.push(at);
      return ask(at);
    },
    noteNetworkChange: () => ask(deps.now()),
    noteReached: () => {
      if (open() === undefined) return Promise.resolve();
      return ask(deps.now());
    },
    reprobe: () => {
      if (open() === undefined) return Promise.resolve();
      return ask(deps.now());
    },
  };
}
