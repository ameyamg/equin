import type { ReactElement } from "react";
import type {
  CardJson,
  DeckField,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { TextListFace } from "@plugins/apps/plugins/flashcards/plugins/field-types/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { TOKI_PONA_DECK } from "../../core";
import {
  SitelenPonaFace,
  SitelenSitelenFace,
  TokiPonaTextFace,
} from "../../web/components/toki-pona-face";
// The renderer's pictures, as the server stores them (themeableSvg):
// fixtures, so the exhibit needs no deck.
import janLisaSvg from "./jan-lisa-question.svg?raw";
import lojeLasoSvg from "./loje-laso.svg?raw";

const SIZES = ["card", "answer", "chip"] as const;

/** Each face field's renderer, by type (the exhibit draws them without the dispatch). */
const FACE_OF = {
  "text-list": TextListFace,
  "toki-pona-text": TokiPonaTextFace,
  "sitelen-pona": SitelenPonaFace,
  "sitelen-sitelen": SitelenSitelenFace,
} as const;

function Face({
  field,
  payload,
  derived,
  size,
}: {
  field: DeckField;
  payload: CardJson;
  derived: CardJson;
  size: (typeof SIZES)[number];
}): ReactElement {
  const C = FACE_OF[field.type as keyof typeof FACE_OF];
  return (
    <C
      type={field.type}
      field={field}
      value={field.source === undefined ? payload[field.id] : derived[field.id]}
      source={field.source === undefined ? undefined : payload[field.source]}
      size={size}
    />
  );
}

const faces = TOKI_PONA_DECK.fields.filter((f) => f.role === "face");

export default function Exhibit(): ReactElement {
  return (
    <Stack gap="lg">
      {SIZES.map((size) => (
        <Stack key={size} gap="sm">
          <Text tone="muted">{size}</Text>
          {faces.map((field) => (
            <Face
              key={field.id}
              field={field}
              payload={{
                word: "loje laso",
                english: ["purple", "reddish blue"],
              }}
              derived={{ "sitelen-sitelen": lojeLasoSvg }}
              size={size}
            />
          ))}
        </Stack>
      ))}
      <Stack gap="sm">
        <Text tone="muted">a proper name, a comma and a question</Text>
        {faces.map((field) => (
          <Face
            key={field.id}
            field={field}
            payload={{
              word: "jan Lisa o, sina pona ala pona?",
              english: ["Lisa, are you okay?"],
            }}
            derived={{ "sitelen-sitelen": janLisaSvg }}
            size="card"
          />
        ))}
      </Stack>
    </Stack>
  );
}
