import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { generationsServed } from "./internal/resources";

export { _flashcardsGenerations } from "./internal/tables";

export default {
  description:
    "More cards for a lesson, the record: flashcards_generations (each lesson's last press of \"10 more\" — running, done with how many were added and refused, or failed with why), served live as flashcards.generations per deck. Portable: a host without the computer (the website's demo) still reads it; writing the cards is the machine half's.",
  contributions: [...generationsServed.declare],
} satisfies ServerPluginDefinition;
