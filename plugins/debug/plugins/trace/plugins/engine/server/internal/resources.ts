import { serveCollection } from "@plugins/network/plugins/live/server";
import { traceById, traceEvents } from "../../core";
import { _traces } from "./tables";

// Both read `traces`, whose changes arrive from the engine's change producer
// (./producer), never a trigger: the routes these compile are identity routes
// over `traces.id`, which carry no column, so the ids a producer emits are all
// they need (A3p). A new trace or the sweep's delete reaches every open window
// and lookup within the producer's 2 s window.
//
// The list row reads plain columns only — `wallTime` / `windowSpanMs` are
// written at insert (persist-trace.ts) — so it never touches the TOASTed
// `snapshot` blob; only the by-id detail does.
export const traceEventsServed = serveCollection(traceEvents, {
  from: _traces,
});

export const traceByIdServed = serveCollection(traceById, {
  from: _traces,
});
