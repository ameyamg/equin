import { useState } from "react";
import type { LexicalEditor } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Clip } from "@plugins/primitives/plugins/css/plugins/clip/web";
import { Placed } from "@plugins/primitives/plugins/css/plugins/coords/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { useResizeObserver } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { $removeGoRegion } from "../internal/go-regions";
import { useBoxLines, type BoxLines } from "../internal/go-boxes";
import { GoCap, GoRailCap, removeIcon } from "./go-cap";

/** Width of a draft box's rail — the `pr-[34px]` its lines keep free. */
const RAIL_WIDTH = 28;

const lineElements = (editor: LexicalEditor, lines: BoxLines) =>
  lines
    .map((key) => editor.getElementByKey(key))
    .filter((el): el is HTMLElement => el !== null);

/**
 * The ✕ a `<go>` region wears in the draft, drawn by its close marker; it drops
 * the whole suggestion. One line closes like the reply's `[text | ▶]`, as a
 * cap; a multi-line region's box (drawn by its lines, `GoRegionPlugin`) has
 * the ✕ as its rail, running down the whole box with the ✕ in its middle.
 */
export function GoDraftRemove({ closeKey }: { closeKey: string }) {
  const [editor] = useLexicalComposerContext();
  const lines = useBoxLines(editor, closeKey);
  const remove = () => editor.update(() => $removeGoRegion(closeKey));
  if (!lines) {
    return (
      <GoCap
        icon={removeIcon}
        label="Remove the suggestion"
        onAction={remove}
      />
    );
  }
  return <BoxRail editor={editor} lines={lines} onRemove={remove} />;
}

/**
 * The rail, placed against the box's LAST line (so it scrolls and moves with
 * the words, like the lines' own paint) and reaching up to the box's first
 * line. How far up is the distance between two lines of the same editor —
 * a layout fact that no scroll changes — re-read whenever a line of the box
 * resizes (a rewrap, an edit), before paint.
 */
function BoxRail({
  editor,
  lines,
  onRemove,
}: {
  editor: LexicalEditor;
  lines: BoxLines;
  onRemove: () => void;
}) {
  const [reach, setReach] = useState(0);
  useResizeObserver(
    () => lineElements(editor, lines),
    () => {
      const els = lineElements(editor, lines);
      const first = els[0];
      const last = els.at(-1);
      if (!first || !last) return;
      // Sibling paragraphs share their offsetParent, so the difference is
      // their distance in the editor's own layout, untransformed.
      const next = last.offsetTop - first.offsetTop;
      return () => setReach(next);
    },
    { deps: [lines], beforePaint: true },
  );
  return (
    <Placed
      as="span"
      x={{ end: 0, size: RAIL_WIDTH }}
      y={{ start: -reach, end: 0 }}
    >
      <Clip
        as="span"
        className="block size-full rounded-r-md border-l border-foreground/10"
      >
        <Stack as="span" gap="none" className="size-full">
          <GoRailCap
            icon={removeIcon}
            label="Remove the suggestion"
            onAction={onRemove}
          />
        </Stack>
      </Clip>
    </Placed>
  );
}
