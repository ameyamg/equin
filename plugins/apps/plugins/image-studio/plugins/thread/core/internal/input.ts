import { z } from "zod";
import { igrIdKind } from "@plugins/media/plugins/image-gen/plugins/images/core";

/** What a Studio thread is launched with: the request it was opened about. */
export const StudioThreadInputSchema = z.object({
  requestId: igrIdKind.schema,
});
export type StudioThreadInput = z.infer<typeof StudioThreadInputSchema>;
