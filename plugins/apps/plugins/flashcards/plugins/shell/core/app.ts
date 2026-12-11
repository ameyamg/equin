import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

/**
 * The Flashcards app. Dark by default: the approved prototype
 * (proto-1796941087-qzib19) opens dark, so the app declares the scheme; its
 * theme keeps the prototype's light palette as its light side, for a user who
 * switches the app to light.
 */
export const flashcardsApp = defineApp({
  id: "flashcards",
  name: "Flashcards",
  basePath: "/flashcards",
  icon: symbol("style"),
  category: ["Leisure", "Learning"],
  colorMode: "dark",
});
