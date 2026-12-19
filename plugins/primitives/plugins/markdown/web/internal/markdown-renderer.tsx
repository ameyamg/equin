import { memo, useContext, useMemo, useRef, type ReactNode } from "react";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import ReactMarkdownLib from "react-markdown";
import remarkGfm from "remark-gfm";
// Its types declare the processor data the micromark extensions ride on.
import type {} from "remark-parse";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import {
  MarkdownEnhancementContext,
  type RemarkPlugins,
} from "./enhancement-context";
import {
  buildBaseComponents,
  inlineParagraph,
  stripNodeProp,
} from "./base-components";
import { remarkLiteralPaths } from "./literal-paths";
import { useTokenFamilies } from "@plugins/primitives/plugins/text-editor/plugins/token-extension/web";
import {
  holdsMaskChars,
  maskTokens,
  remarkBreaks,
  remarkSourceOffsets,
  remarkTokenClaims,
  TOKEN_ELEMENT,
} from "./token-claims";
import { TokenElement } from "./token-element";
import { splitGrowing, type GrowingSplit } from "./growing-blocks";

const BASE_REMARK_PLUGINS = [remarkGfm, remarkLiteralPaths];

// The heavy renderer: react-markdown + remark-gfm + the base component map
// (which pulls in the syntax highlighter). Lives in its own module so
// `markdown.tsx` can load it through a `lazyComponent()` dynamic import,
// keeping react-markdown (~151KB) off the eager plugin-boot wave — it loads
// once, on the first markdown render of the session.
// An inline render unwraps paragraphs: their words stay, the <p> goes. It is
// replaced by a fragment rather than dropped (react-markdown's
// `disallowedElements`), because `p` is where the enhancers' transforms run on
// a paragraph's words — dropping it would skip every chip (ids, file links).

// An inline render parses inline syntax only: text that merely starts like a
// block (`1. …`, `- …`, `# …`, `> …`) stays the words it is, rather than
// becoming a list, heading or quote that breaks the line it sits in. Turned off
// at the tokenizer (micromark's `disable.null`, by construct name), so the
// characters are kept verbatim.
type RemarkProcessor = ThisParameterType<
  Extract<RemarkPlugins[number], (...args: never[]) => unknown>
>;
const BLOCK_CONSTRUCTS = [
  "blockQuote",
  "codeFenced",
  "codeIndented",
  "definition",
  "headingAtx",
  "htmlFlow",
  "list",
  "setextUnderline",
  "thematicBreak",
  "table",
  "gfmFootnoteDefinition",
];
function remarkInlineOnly(this: RemarkProcessor) {
  const data = this.data();
  (data.micromarkExtensions ??= []).push({
    disable: { null: BLOCK_CONSTRUCTS },
  });
}

/**
 * An image of a stranger's markdown, unloaded: its alt text (or its address)
 * in its place. Loading it would tell its sender the text was read, and from
 * where — and an address on this machine would be a request from the app.
 */
function UntrustedImg({ src, alt }: { src?: string | Blob; alt?: string }) {
  return (
    <Text
      as="span"
      variant="caption"
      tone="muted"
      title={typeof src === "string" ? src : undefined}
    >
      [{alt || "Image"}]
    </Text>
  );
}

interface RendererProps {
  children: string;
  inline?: boolean;
  untrusted?: boolean;
  breaks?: boolean;
  sourceOffset?: number;
}

export function MarkdownRenderer({
  growing,
  ...props
}: RendererProps & { growing?: boolean }) {
  return growing && !props.inline ? (
    <GrowingMarkdown {...props} />
  ) : (
    <BlockRenderer {...props} />
  );
}

/**
 * Markdown still being written (`growing`: only ever appended to): each
 * finished top-level block is rendered once, by its own memoized renderer,
 * and only the blocks still open to what comes next are parsed again — so a
 * chunk costs what it changed, not the whole text (`growing-blocks.ts`).
 */
function GrowingMarkdown({ children, sourceOffset, ...props }: RendererProps) {
  // Split what the parse will read: every token masked as one opaque run (a
  // pasted block's blank lines included), so no block boundary cuts a token
  // in two. Same length as `children`, so its offsets are the source's.
  const families = useTokenFamilies();
  const masked = props.untrusted
    ? children
    : (maskTokens(children, families)?.masked ?? children);
  // The previous split, so this one parses only from its open blocks. A
  // memo, not state: the split is the same whatever split came before.
  const previous = useRef<GrowingSplit | null>(null);
  // eslint-disable-next-line react-hooks/refs -- a memo of the split: read and written in render, its blocks a function of `children` alone
  const split = splitGrowing(masked, previous.current);
  // eslint-disable-next-line react-hooks/refs -- see above
  previous.current = split;
  // A text holding the masks' own characters is drawn with no token at all
  // (`maskTokens`), so it is drawn whole: per block, its other blocks would
  // still draw theirs.
  if (split.kind === "whole" || holdsMaskChars(children))
    return (
      <BlockRenderer {...props} sourceOffset={sourceOffset}>
        {children}
      </BlockRenderer>
    );
  const blocks = [...split.finished, split.open];
  return (
    <>
      {blocks.map((block, i) => (
        <BlockRenderer
          key={block.start}
          {...props}
          sourceOffset={
            sourceOffset === undefined ? undefined : sourceOffset + block.start
          }
        >
          {children.slice(block.start, blocks[i + 1]?.start)}
        </BlockRenderer>
      ))}
    </>
  );
}

const BlockRenderer = memo(function BlockRenderer({
  children,
  inline,
  untrusted,
  breaks,
  sourceOffset,
}: RendererProps) {
  const enhancement = useContext(MarkdownEnhancementContext);
  const { components: overrides, remarkPlugins: extraRemarkPlugins } =
    enhancement;

  // Keep the live context value in a ref so the stable accessors below read the
  // latest transforms / inline-code handlers at call time without forcing any
  // component identity to change.
  const ref = useLatestRef(enhancement);

  // Base map built ONCE: every base tag — including `code` — gets a permanent
  // identity, so react-markdown never remounts them on a re-render. The
  // accessors read the stable `ref.current`, so live data is reflected in place
  // while the map is still built exactly once.
  const { base, inlineP } = useMemo(() => {
    /* eslint-disable react-hooks/refs -- the accessors run at react-markdown render time (not this hook's render); reading the latest transforms / inline-code handlers off the stable ref is what keeps the base map built ONCE while still reflecting live data */
    const transform = (c: ReactNode) =>
      ref.current.transforms.reduce((acc, fn) => fn(acc), c);
    return {
      base: stripNodeProp(
        buildBaseComponents(transform, () => ref.current.inlineCodeHandlers),
      ),
      inlineP: inlineParagraph(transform),
    };
    /* eslint-enable react-hooks/refs */
  }, []);

  // Overrides re-wrap only when the override map actually changes; `code` lives
  // only in `base`, so its identity is constant forever.
  const strippedOverrides = useMemo(
    () => stripNodeProp(overrides),
    [overrides],
  );

  const components = useMemo(
    () => ({
      ...base,
      ...(inline ? { p: inlineP } : {}),
      ...strippedOverrides,
      // The registered token families' tokens, claimed before the parse.
      [TOKEN_ELEMENT]: TokenElement,
      // A stranger's text loads nothing it names — last, so no enhancer's
      // `img` can bring a load back.
      ...(untrusted ? { img: UntrustedImg } : {}),
    }),
    [base, inline, inlineP, strippedOverrides, untrusted],
  );

  // Every token of the families the editor reads, claimed BEFORE the parse
  // (see `token-claims.ts`) — so a token reads here exactly as it does in the
  // editor. Re-derived when a family registers late. A stranger's text claims
  // nothing: a token's read form may load what it names.
  const families = useTokenFamilies();
  const claimed = useMemo(
    () => (untrusted ? null : maskTokens(children, families)),
    [children, untrusted, families],
  );

  const remarkPlugins = useMemo(
    () => [
      ...BASE_REMARK_PLUGINS,
      ...(inline ? [remarkInlineOnly] : []),
      ...(claimed ? [remarkTokenClaims(children, claimed)] : []),
      ...(breaks ? [remarkBreaks()] : []),
      ...(sourceOffset === undefined
        ? []
        : [remarkSourceOffsets(sourceOffset, children)]),
      ...extraRemarkPlugins,
    ],
    [extraRemarkPlugins, inline, claimed, children, breaks, sourceOffset],
  );

  // Memoize the rendered tree on its stable inputs. react-markdown's `Markdown`
  // is not itself memoized, so without this a parent re-render (e.g. the idle
  // conversation-view churning ~5/s off a no-op live-state push) re-creates this
  // element, re-runs the full markdown parse + every `transform`, and reconciles
  // the whole subtree — producing childList DOM churn on `<p>`/`<a>` and every
  // other tag even when nothing changed. Pinning the element to a stable
  // reference makes React skip the subtree entirely on such re-renders (true
  // no-op). The only inputs that change the output are the source string
  // (`children`), the merged component map (`components`, which already
  // collapses the base map + overrides) and the remark plugin list; transforms / inline-code handlers are
  // read off `ref.current` and only ever change alongside `overrides` (→
  // `components`) or a new `children`, so those two deps invalidate the memo
  // exactly when the output would differ. Live inline widgets (active-data
  // chips) inside the frozen tree still update themselves via their own
  // subscriptions; they don't depend on this component re-rendering.
  return useMemo(
    () => (
      <ReactMarkdownLib remarkPlugins={remarkPlugins} components={components}>
        {claimed?.masked ?? children}
      </ReactMarkdownLib>
    ),
    [children, claimed, components, remarkPlugins],
  );
});
