import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { idChipServer } from "@plugins/active-data/plugins/id-chip/server";
import { imgIdKind } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { IMAGE_CHIP_SURFACES } from "../core";
import { resolveImageReferent } from "./internal/referent";

export default {
  description:
    "The generated-image id chip's server half (idChipServer): resolves an `img-<id>` to its prompt for the id registry and for model-read text.",
  contributions: [
    ...idChipServer({
      kind: imgIdKind,
      surfaces: IMAGE_CHIP_SURFACES,
      resolve: resolveImageReferent,
    }),
  ],
} satisfies ServerPluginDefinition;
