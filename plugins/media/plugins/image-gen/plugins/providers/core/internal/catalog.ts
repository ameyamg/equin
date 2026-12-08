import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";
import { ImageModelsSchema, ImageProviderIdSchema } from "./model";

/**
 * One provider as the catalog lists it. Data only: generating is the
 * provider's server half.
 */
export const ImageProviderEntrySchema = z.object({
  id: ImageProviderIdSchema,
  /** "Runware". */
  label: z.string().min(1),
  /**
   * The auth account the provider calls with (`Auth.Provider` id), `null` for
   * one that needs none. Whether it is connected is auth's live state, read
   * beside this — not a status served here: no server code can observe a
   * connect (auth/CLAUDE.md), so a served status could only be stale or
   * polled.
   */
  authProviderId: z.string().min(1).nullable(),
  models: ImageModelsSchema,
});
export type ImageProviderEntry = z.output<typeof ImageProviderEntrySchema>;

export const ImageModelCatalogSchema = z.object({
  providers: wholeList(ImageProviderEntrySchema, {
    reason: "every ImageGen.Provider contribution — one or two",
  }),
});
export type ImageModelCatalog = z.output<typeof ImageModelCatalogSchema>;

/**
 * Every image provider and its models, in contribution order. Fixed for the
 * process: providers and their curated models are contributions, registered
 * at boot.
 */
export const imageModelCatalog = liveValue("image-gen.models", {
  schema: ImageModelCatalogSchema,
});
