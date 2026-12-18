import { z } from "zod";
import { sha256Hex } from "@plugins/packages/plugins/string-hash/core";

// An element as ui-context's `collectMeta` names it: its description, its
// plugin lineage, the source line that rendered it and the component that
// owns it (the last two only when the source-location transform is active).
const ElementInfoSchema = z.object({
  // e.g. "div — Prototype card".
  element: z.string(),
  path: z.string().optional(),
  source: z.string().optional(),
  owner: z.string().optional(),
  selector: z.string().optional(),
});

const SideSchema = z.enum(["top", "right", "bottom", "left"]);

// The ring-cut report payload, stored in the generic `data` jsonb column and
// validated on ingest by the ReportKind.
export const RingCutPayloadSchema = z.object({
  // `clipped`: a clipping ancestor (or the window) cuts the ring on a side
  // where the element itself is whole. `covered`: something opaque in the
  // same scroller paints over the ring's band.
  cause: z.enum(["clipped", "covered"]),
  // The element that paints the ring.
  element: ElementInfoSchema,
  // The ring as the browser computed it, e.g.
  // "box-shadow: rgb(59, 130, 246) 0px 0px 0px 2px".
  ring: z.string(),
  // The sides lost.
  sides: z.array(SideSchema).min(1),
  // What cuts or covers it; null = the window's own edge.
  by: ElementInfoSchema.nullable(),
  message: z.string(),
});
export type RingCutPayload = z.infer<typeof RingCutPayloadSchema>;

// Fingerprint = sha256(cause, element), first 16 hex. The element is named by
// its source line when known (stable across labels, colours and positions),
// else by its lineage AND its description (a lineage alone is a whole pane):
// one component's ring is one defect wherever it lands.
export function ringCutFingerprint(data: RingCutPayload): string {
  const e = data.element;
  return sha256Hex(
    [data.cause, e.source ?? `${e.path ?? ""}\0${e.element}`].join("\0"),
  ).slice(0, 16);
}
