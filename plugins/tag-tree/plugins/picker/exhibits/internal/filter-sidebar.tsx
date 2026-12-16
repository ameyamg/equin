import { useState } from "react";
import type { TagRow } from "@plugins/tag-tree/plugins/engine/core";
import { Column } from "@plugins/primitives/plugins/css/plugins/column/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { TagPickerPanel } from "../../web/components/tag-picker-panel";
import { FIXTURE_TAGS, NO_WRITES } from "./fixtures";

const at = new Date(0);

/** Enough roots under the mockup's tree that the sidebar's tree scrolls. */
const TAGS: readonly TagRow[] = [
  ...FIXTURE_TAGS,
  ...Array.from({ length: 30 }, (_, i) => ({
    id: `extra-${i}`,
    name: `extra ${i + 1}`,
    parentId: null,
    rank: `b${String(i).padStart(2, "0")}`,
    color: null,
    childColors: null,
    icon: null,
    createdAt: at,
    updatedAt: at,
  })),
];

/**
 * Places' tag sidebar, in shape (places-map `tag-sidebar.tsx`): a `Column`
 * whose header grows a line per picked tag (the tag filter box) over the tag
 * tree as a filter, its body scroller owned. A pick pushes the scroller down
 * the screen, and the row the reader clicked must stay where it is
 * (auto-scroll `e2e/anchor-invariant.ts`, case `tag-sidebar-pick`).
 */
export default function TagFilterSidebarExhibit() {
  const [picked, setPicked] = useState<readonly string[]>([]);
  return (
    <div className="h-[480px]" data-exhibit-sidebar="">
      <Column
        className="h-full"
        inset
        own
        header={
          <Stack gap="xs">
            <Text variant="heading">Tags</Text>
            {picked.map((id) => (
              <Text key={id} data-picked={id}>
                {TAGS.find((t) => t.id === id)?.name ?? id}
              </Text>
            ))}
          </Stack>
        }
        body={
          <TagPickerPanel
            tags={TAGS}
            writes={NO_WRITES}
            indicator="checkbox"
            selected={picked}
            defaultExpanded="roots"
            autoFocus={false}
            pickCreated={false}
            onPick={(id) => {
              if (id === null) return;
              setPicked((p) =>
                p.includes(id) ? p.filter((x) => x !== id) : [...p, id],
              );
            }}
          />
        }
      />
    </div>
  );
}
