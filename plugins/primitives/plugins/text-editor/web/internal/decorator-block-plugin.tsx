import { useEffect } from "react";
import {
  $getSelection,
  $isDecoratorNode,
  $isElementNode,
  $isRangeSelection,
  $createParagraphNode,
  COMMAND_PRIORITY_NORMAL,
  KEY_ENTER_COMMAND,
  LineBreakNode,
  type LexicalNode,
} from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";

// Enforces the invariant: an *inline* decorator node (e.g. a pasted image, a
// chip) never borders a LineBreakNode within a paragraph — on either side. A
// line break next to one becomes a paragraph boundary.
//
// Why: there is no caret position the browser draws correctly between an
// inline contenteditable=false decorator and a line break.
//   - Break BEFORE the decorator: Chromium exposes no DOM text position in
//     front of it, so the caret (and any subsequent typing) collapses back onto
//     the end of the previous line.
//   - Break AFTER the decorator: WebKit (Safari, and every WKWebView — the Mac
//     app windows) paints the caret between the decorator and the <br> at the
//     START of the line, before the decorator, while the editor's selection
//     (and the next keystroke) is after it. Lexical's own WebKit fix — an <img>
//     placeholder after a decorator that ends its paragraph — covers only the
//     paragraph's end, so a decorator that ends its paragraph is drawn right.
// When the decorator instead starts and ends a block, both positions exist.
//
// This costs nothing on save: the markdown model already round-trips every
// newline as a separate paragraph, so a line break beside a decorator and a
// paragraph break beside a decorator serialize identically.
//
// Two hooks enforce the invariant across every path:
//   1. Enter key in front of a decorator — split into a new paragraph instead
//      of inserting a line break, with explicit caret placement. (A transform
//      alone cannot fix this: the default handler commits a caret at an
//      unanchorable element point first, and a transform must not reach into
//      selection.)
//   2. A node transform — heals the structure for every other path (Enter
//      after a decorator, paste, drop, programmatic insertion). A caret
//      anchored INSIDE a moved node (a text point) follows it for free, but one
//      anchored on the old paragraph by child offset — exactly where
//      `$insertNodes` leaves it after inserting a decorator, and where a line
//      break typed after one leaves it — does not, so the transform carries
//      those points across.
//
// Lives in the editor core so every inline decorator — present and future —
// benefits, rather than each node plugin reimplementing it.
export function DecoratorBlockPlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    // NORMAL priority: below the HIGH-priority submit handler (Cmd/Ctrl+Enter
    // still submits) and above the EDITOR-priority default line-break handler
    // (we pre-empt it only for the decorator-adjacent case).
    const unregisterEnter = editor.registerCommand<KeyboardEvent | null>(
      KEY_ENTER_COMMAND,
      splitParagraphBeforeAdjacentDecorator,
      COMMAND_PRIORITY_NORMAL,
    );
    const unregisterTransform = editor.registerNodeTransform(
      LineBreakNode,
      splitLineBreakBesideDecorator,
    );
    return () => {
      unregisterEnter();
      unregisterTransform();
    };
  }, [editor]);

  return null;
}

function $isInlineDecorator(node: LexicalNode | null): boolean {
  return $isDecoratorNode(node) && node.isInline();
}

// Enter with the caret directly in front of an inline decorator: split into a
// fresh paragraph (moving the decorator to a new block) instead of inserting a
// line break. insertParagraph() lands the caret at the start of the new block,
// in front of the decorator.
function splitParagraphBeforeAdjacentDecorator(
  event: KeyboardEvent | null,
): boolean {
  // Leave submit chords (Cmd/Ctrl+Enter) to the submit handler.
  if (event && (event.metaKey || event.ctrlKey)) return false;
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const anchor = selection.anchor;
  const node = anchor.getNode();
  let after;
  if (anchor.type === "text") {
    // Only when the caret sits at the very end of the text node, i.e. directly
    // in front of the following sibling.
    if (anchor.offset !== node.getTextContentSize()) return false;
    after = node.getNextSibling();
  } else if ($isElementNode(node)) {
    after = node.getChildAtIndex(anchor.offset);
  } else {
    return false;
  }
  if (!$isInlineDecorator(after)) return false;
  event?.preventDefault();
  selection.insertParagraph();
  return true;
}

// Structural healer: when a line break borders an inline decorator (on either
// side), drop the line break and move everything after it on that line into a
// new paragraph, so the decorator starts or ends a block.
export function splitLineBreakBesideDecorator(lineBreak: LineBreakNode): void {
  if (
    !$isInlineDecorator(lineBreak.getNextSibling()) &&
    !$isInlineDecorator(lineBreak.getPreviousSibling())
  ) {
    return;
  }
  $splitParagraphAtLineBreak(lineBreak);
}

/**
 * Turn a line break into a paragraph boundary: the break goes, and everything
 * after it in its paragraph moves into a new paragraph right after. The
 * markdown is unchanged (a paragraph boundary serializes as the same newline),
 * but the lines after it now have an element of their own — what a plugin
 * decorating whole lines (`useNodeClasses`) needs.
 *
 * A selection point on the paragraph by child offset names a position among
 * its children, so each is set again explicitly after the moves:
 *   - past the line break → among the moved nodes, so it moves with them. Left
 *     alone, Lexical clamps it to the end of the now-shorter paragraph: pasting
 *     an image on a fresh line put the caret (and the next keystroke) back at
 *     the end of the line above.
 *   - up to the line break → it stays where it was. Left alone, removing the
 *     break moves a point sitting right before it onto the next node — the
 *     start of the following line — so a break after a chip took the caret
 *     away from the chip.
 */
export function $splitParagraphAtLineBreak(lineBreak: LineBreakNode): void {
  const parent = lineBreak.getParentOrThrow();
  const breakIndex = lineBreak.getIndexWithinParent();
  const newParagraph = $createParagraphNode();
  const selection = $getSelection();
  // Offsets taken BEFORE the moves: `remove()` itself shifts `parent`'s later
  // element offsets, and moves a point that sat right before the break.
  const points = (
    $isRangeSelection(selection) ? [selection.anchor, selection.focus] : []
  )
    .filter(
      (point) => point.type === "element" && point.key === parent.getKey(),
    )
    .map((point) =>
      point.offset > breakIndex
        ? {
            point,
            key: newParagraph.getKey(),
            offset: point.offset - breakIndex - 1,
          }
        : { point, key: parent.getKey(), offset: point.offset },
    );
  const moved: LexicalNode[] = [];
  for (let n = lineBreak.getNextSibling(); n !== null; n = n.getNextSibling())
    moved.push(n);
  lineBreak.remove();
  for (const n of moved) newParagraph.append(n);
  parent.insertAfter(newParagraph);
  for (const { point, key, offset } of points) {
    point.set(key, offset, "element");
  }
}
