import type { ReactElement } from "react";
import type { CardFaceProps } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { tokiPonaKind } from "../../core";
import { TokiPonaFace } from "../../web/components/toki-pona-face";
// The renderer's picture for "loje laso", as the server stores it (its
// <style> removed): a fixture, so the exhibit needs no deck.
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
    </Stack>
  );
}
