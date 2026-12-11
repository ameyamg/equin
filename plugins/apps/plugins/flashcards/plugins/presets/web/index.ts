import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { presetIdKind } from "../core";

export default {
  description:
    "Flashcards presets, web half: registers the fcpreset id kind. The selector reads a deck's presets live (flashcards.presets) and saves / deletes them through core's endpoints.",
  contributions: [IdKinds.Kind({ kind: presetIdKind })],
} satisfies PluginDefinition;
