import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { diffPaletteGroup } from "../core";

export default {
  description:
    "Diff colour token group: the row tint, word mark and gutter of an insertion and a deletion (--diff-insert-*, --diff-delete-*), and the row tint and word mark of each side of a three-way merge (--diff-yours-*, --diff-theirs-*, --diff-merged-*). Every diff surface reads these instead of its own tints. Its customizer section is the `customizer` child.",
  contributions: [
    ThemeEngine.TokenGroup({
      id: "diff-palette",
      label: "Diffs",
      descriptor: diffPaletteGroup,
    }),
  ],
} satisfies PluginDefinition;
