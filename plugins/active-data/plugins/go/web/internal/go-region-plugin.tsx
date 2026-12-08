import { useCallback, useEffect } from "react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { RootNode, TextNode, type EditorState } from "lexical";
import {
  useNodeClasses,
  type NodeClasses,
} from "@plugins/primitives/plugins/text-editor/web";
import {
  $boxLines,
  $liftOffOpenLine,
  $repairOrphans,
  $scan,
  $splitBlockEdges,
} from "./go-regions";
import { GO_INLINE_BOX, GO_TINT } from "../components/go-cap";
import { setBoxes, type BoxLines } from "./go-boxes";

// Painted onto the editor's own elements — classes only, never nodes — so the
// draft's text, and therefore what is sent, is untouched. The same look the
// reply draws a Go in; the words keep their colour.
// An inline region wears the reply's inline Go box (`GO_INLINE_BOX`) on each of
// its nodes — a chip splits the words into several — and only the first opens
// it (left hairline, rounded corner), so they read as ONE box up to the ✕ cap.
const INLINE_CLASSES = GO_INLINE_BOX.split(" ");
const INLINE_OPEN_CLASSES = [
  ...INLINE_CLASSES,
  "border-l",
  "rounded-l-inline-code",
];

// A block region is a box drawn BY its lines (paragraphs): each wears the tint,
// insets its words 6px on the left, and keeps the rail's width free on the
// right. The rail itself is the ✕ (`GoDraftRemove`), placed
// on the last line and reaching up to the first, so it runs down the whole box
// and its ✕ sits in the box's middle. Being the lines' own paint (and the ✕
// placed against one of them), it scrolls, rewraps and moves with the words by
// construction.
// The box stays inside the editable's content box: the editable is a scroller
// whose padding is a theme token (`--pad-composer-text`, 0 in some themes), so
// a line bleeding into that padding overflowed it — a horizontal scroll, the
// left edge clipped.
const BOX_LINE = [GO_TINT, "relative", "pl-1.5", "pr-[34px]"];
const BOX_FIRST = ["rounded-t-md", "pt-0.5"];
const BOX_LAST = ["rounded-b-md", "pb-0.5"];

function $classes(): {
  classes: Map<string, string[]>;
  boxes: Map<string, BoxLines>;
} {
  const classes = new Map<string, string[]>();
  const boxes = new Map<string, BoxLines>();
  for (const region of $scan().regions) {
    if (!region.block) {
      for (const [i, key] of region.inner.entries())
        classes.set(key, i === 0 ? INLINE_OPEN_CLASSES : INLINE_CLASSES);
      continue;
    }
    const lines = $boxLines(region);
    if (lines.length === 0) continue;
    boxes.set(region.close, lines);
    for (const [i, key] of lines.entries()) {
      const last = i === lines.length - 1;
      classes.set(key, [
        ...BOX_LINE,
        ...(last ? BOX_LAST : []),
        ...(i === 0 ? BOX_FIRST : []),
      ]);
    }
  }
  return { classes, boxes };
}

/**
 * Paints each `<go>` region of a draft — the text between its two marker
 * tokens — in the suggestion highlight: a one-line region tinted in the line,
 * a multi-line one as a box drawn by its lines. A marker whose partner was
 * deleted goes with it (`$repairOrphans`), so a region never leaves an
 * invisible half behind, and text typed on a box's open-marker line goes above
 * the box (`$liftOffOpenLine`).
 */
export function GoRegionPlugin() {
  const [editor] = useLexicalComposerContext();

  // Text never lands on a block region's (invisible) open-marker line.
  useEffect(
    () => editor.registerNodeTransform(TextNode, $liftOffOpenLine),
    [editor],
  );

  // A marker whose partner is gone is settled in the same update (one undo
  // step), and a box's edges are made paragraph edges; the root transform runs
  // last, after every other transform.
  useEffect(
    () =>
      editor.registerNodeTransform(RootNode, () => {
        $repairOrphans();
        $splitBlockEdges();
      }),
    [editor],
  );

  const classesOf = useCallback(
    (state: EditorState): NodeClasses => {
      const { classes, boxes } = state.read($classes);
      setBoxes(editor, boxes);
      return classes;
    },
    [editor],
  );
  useNodeClasses(editor, classesOf);

  return null;
}
