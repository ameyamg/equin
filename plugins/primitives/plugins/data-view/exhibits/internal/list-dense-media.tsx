import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { DataView, denseMediaRowExampleScope, type FieldDef } from "../../web";
import { defineDataView } from "../../core";

/**
 * A mock's dense media row (the Jukebox mock's song row): a wide thumbnail,
 * the title over its artist, a tags column and a date column — in the
 * mock's thumbnail, padding and gaps (`denseMediaRowExampleTheme`). The same
 * rows twice: the list's default two-line row, whose trailing fields stack
 * into one column and make the row taller than its thumbnail, then
 * `stackedTrailing: "slots"`, whose row stays the thumbnail's height
 * (40.5 + 2 × 5 = 50.5px). `e2e/list-dense-media.ts` measures the second.
 */

interface Song {
  id: string;
  title: string;
  artist: string;
  tags: string[];
  savedAt: Date;
}

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);

const SONGS: Song[] = [
  {
    id: "s1",
    title: "Metro Boulot Disco",
    artist: "Helmut",
    tags: ["Electro"],
    savedAt: new Date(NOW - 3 * DAY),
  },
  {
    id: "s2",
    title: "Y'a un rat dans le grenier",
    artist: "Henri Dès",
    tags: ["Enfants", "Francais"],
    savedAt: new Date(NOW - 40 * DAY),
  },
  {
    id: "s3",
    title: "Le festin d'Ésope, Op. 39 No. 12",
    artist: "Alkan",
    tags: ["Classique"],
    savedAt: new Date(NOW - 400 * DAY),
  },
  {
    id: "s4",
    title: "Main theme",
    artist: "Joe Hisaishi",
    tags: ["Films", "JV"],
    savedAt: new Date(NOW - 800 * DAY),
  },
  {
    id: "s5",
    title: "Pixel Lullaby",
    artist: "Chipzel",
    tags: ["Chiptune"],
    savedAt: new Date(NOW - 1100 * DAY),
  },
];

const FIELDS: FieldDef<Song>[] = [
  {
    id: "title",
    label: "Title",
    type: "text",
    value: (s) => s.title,
    primary: true,
  },
  { id: "artist", label: "Artist", type: "text", value: (s) => s.artist },
  { id: "tags", label: "Tags", type: "tags", values: (s) => s.tags },
  { id: "savedAt", label: "Saved", type: "date", value: (s) => s.savedAt },
];

/** The artist under the title, the tags trailing, the date at the edge. */
const PLACE = { artist: "line2", tags: "trail", savedAt: "edge" } as const;

const COLUMN = defineDataView("primitives.data-view.exhibit.dense-column");
const SLOTS = defineDataView("primitives.data-view.exhibit.dense-slots");

/** Every song's cover is the same glyph: the exhibit draws no network image. */
const songCover = () => ({ kind: "icon" as const, icon: symbol("music-note") });

export default function ListDenseMediaExhibit(): ReactNode {
  return (
    <Theme name={denseMediaRowExampleScope} surface="canvas">
      <Stack gap="lg">
        <Stack gap="xs" data-exhibit-list="column">
          <Text variant="caption" className="text-muted-foreground">
            Default (stackedTrailing "column"): the trailing fields stack
          </Text>
          <DataView<Song>
            rows={SONGS}
            fields={FIELDS}
            rowKey={(s) => s.id}
            storageKey={COLUMN}
            views={["list"]}
            defaultView="list"
            cover={songCover}
            place={PLACE}
            emptyState="No songs."
          />
        </Stack>
        <Stack gap="xs" data-exhibit-list="slots">
          <Text variant="caption" className="text-muted-foreground">
            stackedTrailing "slots": the row keeps its thumbnail's height
          </Text>
          <DataView<Song>
            rows={SONGS}
            fields={FIELDS}
            rowKey={(s) => s.id}
            storageKey={SLOTS}
            views={["list"]}
            defaultView="list"
            cover={songCover}
            place={PLACE}
            viewOptions={{ list: { stackedTrailing: "slots" } }}
            emptyState="No songs."
          />
        </Stack>
      </Stack>
    </Theme>
  );
}
