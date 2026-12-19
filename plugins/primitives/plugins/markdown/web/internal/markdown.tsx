import { useMemo, type ComponentType, type ReactNode } from "react";
import { defineSlot, type Slot } from "@plugins/framework/plugins/web-sdk/core";
import {
  lazyComponent,
  useLazyReady,
} from "@plugins/primitives/plugins/lazy-component/web";

/**
 * The markdown enhancer pipeline. `stage` is a processing position, not a place
 * on screen: enhancers nest lowest stage outermost, so a lower stage's transform
 * is stacked first and sees the text before a higher one claims it (active-data
 * chips at 0 before file-links at 10). A pipeline, not painted rows — so it is
 * not a reorder layout, which a user could rearrange into a broken render.
 */
export const MarkdownEnhancerSlot: Slot<{
  id: string;
  /** Processing stage: lower runs first (outermost), higher sees what it left. */
  stage: number;
  Component: ComponentType<{ children: ReactNode }>;
}> = defineSlot();

// The heavy renderer (react-markdown + remark-gfm + the syntax-highlighter base
// map) is code-split into its own chunk so it never rides the eager plugin-boot
// wave. It loads once the page is idle after boot (`preload: "idle"`): markdown
// is the body of most surfaces (a transcript's replies, a page's text), and one
// drawn before its chunk lands opens without it and grows when it pops in.
// `fallback: null` for a render before then — markdown is inline, a spinner per
// paragraph would be jarring. A surface that must not open on part of its
// content holds its own loading state until `useMarkdownLoaded()`.
const MarkdownRenderer = lazyComponent<{
  children: string;
  inline?: boolean;
  untrusted?: boolean;
  breaks?: boolean;
  sourceOffset?: number;
  growing?: boolean;
}>(
  () =>
    import("./markdown-renderer").then((m) => ({
      default: m.MarkdownRenderer,
    })),
  { fallback: null, preload: "idle" },
);

/**
 * Whether `Markdown` renders at once — its renderer's chunk has loaded —
 * starting the load if it has not begun. A surface whose content is mostly
 * markdown shows its loading state until then, rather than a first paint with
 * every markdown body missing.
 */
export function useMarkdownLoaded(): boolean {
  return useLazyReady(MarkdownRenderer);
}

export function Markdown({
  children,
  className,
  inline,
  untrusted,
  breaks,
  sourceOffset,
  growing,
}: {
  children: string;
  className?: string;
  /**
   * Phrasing content only: paragraphs are unwrapped into their words, so the
   * text sits in a line beside other inline content (a table cell, a checklist
   * row) instead of opening a block with its own margins.
   */
  inline?: boolean;
  /**
   * A stranger's text (a mail attachment): it loads nothing it names — an
   * image renders as its alt text, whatever an enhancer would make of it.
   */
  untrusted?: boolean;
  /**
   * Text a person typed (a sent message, a description): every line break
   * they typed is kept, as it was in the box they typed it in. Markdown
   * otherwise joins a paragraph's lines.
   */
  breaks?: boolean;
  /**
   * Stamp every prose text run with the offset in the source it starts at
   * (`data-vstart`), this number added — for a surface that maps a DOM
   * selection back to its source (a description that opens its editor on the
   * selected span).
   */
  sourceOffset?: number;
  /**
   * Text still being written, only ever appended to (a reply streaming in):
   * each finished top-level block is parsed and drawn once, and only the
   * blocks still open to what comes next are parsed again — so a chunk costs
   * what it changed, not the whole text. Draws what the whole text draws.
   */
  growing?: boolean;
}) {
  const enhancers = MarkdownEnhancerSlot.useContributions();

  const sorted = useMemo(
    () => [...enhancers].sort((a, b) => a.stage - b.stage),
    [enhancers],
  );

  let content: ReactNode = (
    <MarkdownRenderer
      inline={inline}
      untrusted={untrusted}
      breaks={breaks}
      sourceOffset={sourceOffset}
      growing={growing}
    >
      {children}
    </MarkdownRenderer>
  );

  for (let i = sorted.length - 1; i >= 0; i--) {
    const { Component } = sorted[i]!;
    content = <Component>{content}</Component>;
  }

  return className ? (
    <div className={className}>{content}</div>
  ) : (
    <>{content}</>
  );
}
