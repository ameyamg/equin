import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Apps } from "@plugins/apps-core/web";
import { ThemeEngine } from "@plugins/ui/plugins/theme-engine/web";
import { flashcardsApp } from "../core";
import { FlashcardsLayout } from "./components/flashcards-layout";
import { FlashcardsMark } from "./components/flashcards-mark";
import { flashcardsTheme } from "./internal/theme";

export default {
  description:
    "The Flashcards app's rail entry and frame: the standard sidebar-less app shell around the full-pane renderer (the home pane's header carries the app launcher), and the app's own theme measured off the prototype — its warm dark palette (the light one kept as the light side), the persimmon accent, the system face and Fraunces for display.",
  contributions: [
    Apps.App({
      app: flashcardsApp,
      mark: FlashcardsMark,
      component: FlashcardsLayout,
    }),
    // Selected for the flashcards app in `config/ui/theme-engine/@app/flashcards/theme.jsonc`.
    ThemeEngine.Theme(flashcardsTheme),
  ],
} satisfies PluginDefinition;
