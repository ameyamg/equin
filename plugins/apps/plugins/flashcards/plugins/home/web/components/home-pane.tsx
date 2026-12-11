import type { ReactElement } from "react";
import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { flashcardsApp } from "@plugins/apps/plugins/flashcards/plugins/shell/core";
import { DeckList } from "./deck-list";

/**
 * The Flashcards app's index pane — what bare `/flashcards` shows: the
 * decks. Its standard pane header, titled with the app's name and carrying
 * the app launcher (the app's mark) at its leading edge, is the prototype's
 * brand row. A page (`layout="page"`), its column and insets the Flashcards
 * theme's.
 */
export const homePane = Pane.define({
  title: flashcardsApp.name,
  route: defineRoute({ id: "flashcards-home", segment: "" }),
  app: flashcardsApp,
  appIndex: true,
  component: HomePane,
});

function HomePane(): ReactElement {
  return (
    <PaneChrome pane={homePane} layout="page">
      <DeckList />
    </PaneChrome>
  );
}
