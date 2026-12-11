import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { flashcardsApp } from "@plugins/apps/plugins/flashcards/plugins/shell/core";

/**
 * The Flashcards app's index pane — what bare `/flashcards` shows. Its
 * standard pane header, titled with the app's name, is the surface's top
 * chrome: the app shell hands it the launcher at its leading edge. A page
 * (`layout="page"`), its column and insets the Flashcards theme's.
 */
export const homePane = Pane.define({
  title: flashcardsApp.name,
  route: defineRoute({ id: "flashcards-home", segment: "" }),
  app: flashcardsApp,
  appIndex: true,
  component: HomePane,
});

function HomePane() {
  // Empty until the decks land (step 5 of research/2026-12-11-apps-flashcards.md).
  return (
    <PaneChrome pane={homePane} layout="page">
      {null}
    </PaneChrome>
  );
}
