import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ThemeCustomizer } from "@plugins/ui/plugins/theme-engine/plugins/theme-customizer/web";
import { tokenGroupMatchesSearch } from "@plugins/ui/plugins/theme-engine/core";
import { DiffPaletteSection } from "./components/diff-palette-section";
import { diffPaletteGroup } from "@plugins/ui/plugins/tokens/plugins/diff-palette/core";

export default {
  description:
    "Customizer section for the diff colour token group (--diff-insert-*, --diff-delete-*, --diff-yours-*, --diff-theirs-*, --diff-merged-*).",
  contributions: [
    ThemeCustomizer.Section({
      companion: true,
      id: "diff-palette",
      label: "Diffs",
      component: DiffPaletteSection,
      useAvailable: ({ search }) =>
        tokenGroupMatchesSearch(diffPaletteGroup, search),
    }),
  ],
} satisfies PluginDefinition;
