import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";

/**
 * Markdown that is being written — a reply streaming in, only ever appended
 * to — split into its top-level blocks, so a renderer re-parses only the
 * block still being written, never the blocks above it.
 *
 * Why it is sound: in CommonMark (and GFM) appending text changes only the
 * end of a document. The block being written can change kind as it grows
 * (`2` becomes `2. item`), and so join the block before it (a loose list
 * takes the new item in) — but the block before THAT is followed by a block
 * whose characters are complete, which nothing appended can turn into a
 * continuation of it. So every block but the last two is final: those two
 * stay open (`open`) and are parsed again. The one exception is
 * document-wide: a link reference definition or a GFM footnote definition
 * gives meaning to text anywhere in the document, so a text holding one is
 * rendered whole (`whole`), as a plain `<Markdown>` would.
 *
 * And it is cheap: the split parses only from where the previous split's
 * open blocks started, so each call costs the last two blocks, not the text. Each finished block keeps its exact characters
 * (the blank lines after it included), so rendering it alone draws what it
 * draws in the whole text: every top-level block's rendering depends on its
 * own characters only, the definitions aside.
 */

/** One top-level block: where it starts in the text, and its characters. */
export interface GrowingBlock {
  readonly start: number;
  readonly text: string;
}

export type GrowingSplit =
  | {
      readonly kind: "blocks";
      /** The finished blocks, in order. */
      readonly finished: readonly GrowingBlock[];
      /**
       * The last two blocks (or fewer), still open to what is written next,
       * as one: from the end of the finished ones to the end of the text.
       */
      readonly open: GrowingBlock;
      /** `text.slice(0, open.start)`: the finished blocks' characters. */
      readonly settledText: string;
    }
  | {
      /** The text holds a definition: render it whole, never in blocks. */
      readonly kind: "whole";
      readonly text: string;
    };

const parser = unified().use(remarkParse).use(remarkGfm);

/** A definition gives meaning to text outside its own block. */
const DOCUMENT_WIDE = new Set(["definition", "footnoteDefinition"]);

interface TreeNode {
  readonly type: string;
  readonly children?: readonly TreeNode[];
}

function holdsDefinition(node: TreeNode): boolean {
  if (DOCUMENT_WIDE.has(node.type)) return true;
  return node.children !== undefined && node.children.some(holdsDefinition);
}

/**
 * Split `text` into its blocks, continuing from `previous` — the split of an
 * earlier text — when `text` still starts with what `previous` had finished
 * (the text grew); otherwise from the start. A split is a function of `text`
 * alone: `previous` only spares re-parsing the finished blocks.
 */
export function splitGrowing(
  text: string,
  previous: GrowingSplit | null,
): GrowingSplit {
  if (previous?.kind === "whole" && text.startsWith(previous.text))
    return { kind: "whole", text };
  const base =
    previous?.kind === "blocks" && text.startsWith(previous.settledText)
      ? previous
      : null;
  const from = base?.open.start ?? 0;
  const tree = parser.parse(text.slice(from));
  // Every finished block was once the parsed tail, so a definition anywhere
  // in the text is seen here the first time it is written — and from then
  // on the text stays whole (the first branch) for as long as it grows.
  if (holdsDefinition(tree)) return { kind: "whole", text };
  const finished = [...(base?.finished ?? [])];
  let start = from;
  const nodes = tree.children;
  // Every block but the last two is final: a block ends where the next
  // starts — at the start of its line, so an indented block keeps its
  // indentation (a fence's or a list's content is measured from it).
  for (let i = 1; i < nodes.length - 1; i++) {
    const at = nodes[i]!.position?.start;
    if (at?.offset === undefined)
      throw new Error("remark-parse left a top-level block without a position");
    const end = from + at.offset - (at.column - 1);
    finished.push({ start, text: text.slice(start, end) });
    start = end;
  }
  return {
    kind: "blocks",
    finished,
    open: { start, text: text.slice(start) },
    settledText: text.slice(0, start),
  };
}
