import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { roundIdKind } from "../core";

export default {
  description:
    "Flashcards memory, web half: registers the fcround id kind. The screens read the rounds and progress live (flashcards.round, flashcards.progress) and derive a round's queue with roundState, all from core.",
  contributions: [IdKinds.Kind({ kind: roundIdKind })],
} satisfies PluginDefinition;
