import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { FlashcardsServer } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  sitelenPonaType,
  sitelenSitelenType,
  TOKI_PONA_DECK,
  tokiPonaTextType,
} from "../core";

export default {
  description:
    'The Toki Pona field types, server half (every host): toki-pona-text, sitelen-pona and sitelen-sitelen declared to FlashcardsServer.FieldType, so a Toki Pona deck\'s cards and faces are checked anywhere (the picture itself is made by the machine/ half), and the toki-pona template (`create: { template: "toki-pona" }`).',
  contributions: [
    FlashcardsServer.FieldType({ type: tokiPonaTextType }),
    FlashcardsServer.FieldType({ type: sitelenPonaType }),
    FlashcardsServer.FieldType({ type: sitelenSitelenType }),
    FlashcardsServer.Template({
      template: { id: "toki-pona", label: "Toki Pona", fields: TOKI_PONA_DECK },
    }),
  ],
} satisfies ServerPluginDefinition;
