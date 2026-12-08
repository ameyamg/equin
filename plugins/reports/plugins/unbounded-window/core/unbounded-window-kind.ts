import { z } from "zod";

// The unbounded-window report payload, stored in the generic `data` jsonb
// column and validated on ingest by the unbounded-window ReportKind. Mirrors
// `UnboundedWindowFault`, the neutral body virtual-rows emits into
// `unboundedWindowReportSink` when a windowed list's scroller grows with its
// content: the window's viewport is then the whole list, and every row is
// drawn. A DUPLICATE of the fault's shape rather than an import (the fault is
// on the primitive's WEB barrel, this file is `core`); the web collector maps
// one onto the other under `satisfies`.
export const UnboundedWindowPayloadSchema = z.object({
  // Where the list is written: the innermost UI-context node above it
  // (`plugin@slot`, or `plugin#region`). Absent where no node is stamped.
  origin: z.string().optional(),
  // The full lineage path. Carries per-instance region ids: not fingerprinted.
  originPath: z.string().optional(),
  // The innermost region (`apps.places.places-map#pane`), in its stable
  // spelling: every DataView list has the same `origin`, the pane tells the
  // hosts apart.
  region: z.string().optional(),
  // The scroller that grew, described (`div.overflow-auto.part-reset…`).
  scroller: z.string(),
  rows: z.number(),
  items: z.number(),
  extent: z.number(),
  viewportHeight: z.number(),
  screenHeight: z.number(),
  // The primitive's own sentence. Not fingerprinted: it quotes sizes, which
  // vary with the data and the screen.
  message: z.string(),
});
export type UnboundedWindowPayload = z.infer<
  typeof UnboundedWindowPayloadSchema
>;

// Fingerprint = sha256(region + "\0" + origin), first 16 hex. The (pane,
// list) pair IS the defect: one host whose box does not pass its height down.
// The scroller's description is display only: it carries an element id and
// classes that can differ per instance. Sizes and counts vary with the data
// and the screen.
export async function unboundedWindowFingerprint(
  data: UnboundedWindowPayload,
): Promise<string> {
  return sha256Hex(`${data.region ?? ""}\0${data.origin ?? ""}`).then((h) =>
    h.slice(0, 16),
  );
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(buf);
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}
