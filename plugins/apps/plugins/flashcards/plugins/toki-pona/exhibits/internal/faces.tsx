import type { ReactElement } from "react";
import type { CardFaceProps } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { tokiPonaKind } from "../../core";
import { TokiPonaFace } from "../../web/components/toki-pona-face";
// The renderer's pictures, as the server stores them (themeableSvg):
// fixtures, so the exhibit needs no deck.
import janLisaSvg from "./jan-lisa-question.svg?raw";
import lojeLasoSvg from "./loje-laso.svg?raw";

const SIZES: CardFaceProps["size"][] = ["card", "answer", "chip"];

export default function Exhibit(): ReactElement {
  return (
    <Stack gap="lg">
      {SIZES.map((size) => (
        <Stack key={size} gap="sm">
          <Text tone="muted">{size}</Text>
          {tokiPonaKind.faces.map((face) => (
            <TokiPonaFace
              key={face.id}
              kind={tokiPonaKind.id}
              face={face.id}
              payload={{
                toki: "loje laso",
                meanings: ["purple", "reddish blue"],
              }}
              derived={{ sitelenSitelenSvg: lojeLasoSvg }}
              size={size}
            />
          ))}
        </Stack>
      ))}
      <Stack gap="sm">
        <Text tone="muted">a proper name, a comma and a question</Text>
        {tokiPonaKind.faces.map((face) => (
          <TokiPonaFace
            key={face.id}
            kind={tokiPonaKind.id}
            face={face.id}
            payload={{
              toki: "jan Lisa o, sina pona ala pona?",
              meanings: ["Lisa, are you okay?"],
            }}
            derived={{ sitelenSitelenSvg: janLisaSvg }}
            size="card"
          />
        ))}
      </Stack>
    </Stack>
  );
}
