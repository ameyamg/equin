import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { idChip } from "@plugins/active-data/plugins/id-chip/web";
import { imgIdKind } from "@plugins/media/plugins/image-gen/plugins/images/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { IMAGE_CHIP_SURFACES } from "../core";
import { useImagePane, useImageReferent } from "./internal/presenter";

export default {
  description:
    "Renders a bare `img-<id>` (a generated image) in a transcript as the generic id chip — the image's prompt — that opens the image peek beside the text (the picture and its details; Expand is its canvas in Image Studio), and presents the generated-image id kind to the id registry.",
  contributions: [
    ...idChip({
      presenter: {
        kind: imgIdKind,
        icon: symbol("image"),
        useReferent: useImageReferent,
        usePane: useImagePane,
      },
      surfaces: IMAGE_CHIP_SURFACES,
    }),
  ],
} satisfies PluginDefinition;
