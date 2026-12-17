import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { colorPaletteGroup } from "../core";
import { defaultTheme } from "./internal/default-theme";

export default {
  description:
    "Color palette token group (surfaces, text, accents, status colors), and the Default theme (the schema defaults, with its own dark accent text). Its customizer section is the `customizer` child.",
  contributions: [
    ThemeEngine.TokenGroup({
      id: "color-palette",
      label: "Color Palette",
      descriptor: colorPaletteGroup,
    }),
    ThemeEngine.Theme(defaultTheme),
  ],
} satisfies PluginDefinition;
