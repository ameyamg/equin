import { z } from "zod";

// What the collector knows of the trigger, read with ui-context's
// `collectMeta`: its description, its plugin lineage, the source line that
// rendered it and the component that owns it (the last two only when the
// source-location transform is active).
const ElementInfoSchema = z.object({
  // e.g. "button — Interview".
  element: z.string(),
  // Composition lineage outer→inner — which plugin / slot / pane it is in.
  path: z.string().optional(),
  source: z.string().optional(),
  owner: z.string().optional(),
  // A short CSS path, for finding it in the DOM.
  selector: z.string().optional(),
});

// The unanimated-disclosure report payload, stored in the generic `data`
// jsonb column and validated on ingest by the ReportKind. Mirrors
// collapsible's `UnanimatedDisclosureFault`, which carries the trigger as an
// ELEMENT — the collector turns it into this description.
export const UnanimatedDisclosurePayloadSchema = z.object({
  // `no-fold`: no FoldMotion held the collapsible's fold token after the flip
  // (the content bag was never spread on one, or that one was not rendered).
  // `mounted-open`: one did, but it mounted already open in the flip's
  // commit — gated on `open` above it.
  cause: z.enum(["no-fold", "mounted-open"]),
  // The trigger whose `aria-controls` names the region; null when no element
  // on the page names it (the bag was not spread on a host).
  trigger: ElementInfoSchema.nullable(),
  message: z.string(),
});
export type UnanimatedDisclosurePayload = z.infer<
  typeof UnanimatedDisclosurePayloadSchema
>;

// Fingerprint = sha256(cause, trigger), first 16 hex. The trigger is named by
// its source line when known (stable across labels and counts), else by its
// lineage, else its description: two triggers of one component are one
// defect, two components are two.
export async function unanimatedDisclosureFingerprint(
  data: UnanimatedDisclosurePayload,
): Promise<string> {
  const trigger =
    data.trigger === null
      ? ""
      : (data.trigger.source ?? data.trigger.path ?? data.trigger.element);
  return sha256Hex([data.cause, trigger].join("\0")).then((h) =>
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
