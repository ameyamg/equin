import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ThemeCustomizer } from "@plugins/ui/plugins/theme-engine/plugins/theme-customizer/web";
import { tokenGroupMatchesSearch } from "@plugins/ui/plugins/theme-engine/core";
import { TopSearchSection } from "./components/top-search-section";
import { topSearchGroup } from "@plugins/ui/plugins/tokens/plugins/top-search/core";

export default {
  description: "Customizer section for the top search token group.",
  contributions: [
    ThemeCustomizer.Section({
      companion: true,
      id: "top-search",
      label: "Top search",
      component: TopSearchSection,
      // No token in this group answers the search box ⇒ no card, rather
      // than a titled bar over a filtered-to-empty list.
      useAvailable: ({ search }) =>
        tokenGroupMatchesSearch(topSearchGroup, search),
    }),
  ],
} satisfies PluginDefinition;
