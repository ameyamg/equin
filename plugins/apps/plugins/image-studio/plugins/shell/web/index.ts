import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { imageStudioApp } from "../core";
import { ImageStudioLayout } from "./components/image-studio-layout";
import { imageStudioTheme } from "./internal/theme";

export default {
  description:
    "The Image Studio's rail entry and frame: the sidebar-less app shell around the full-pane renderer (the gallery and the canvas are its panes), and the app's own theme from its mockup — near-black surfaces (near-white in light), Inter and one amber accent — which the image-studio app selects.",
  contributions: [
    Apps.App({ app: imageStudioApp, component: ImageStudioLayout }),
    // Selected for the app in `config/ui/theme-engine/@app/image-studio/theme.jsonc`.
    ThemeEngine.Theme(imageStudioTheme),
  ],
} satisfies PluginDefinition;
