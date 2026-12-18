import type { ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  BlockEditor,
  blockContentScope,
} from "@plugins/page/plugins/editor/web";
import type { SerializedBlock } from "@plugins/page/plugins/editor/core";
import { UndoRedoProvider } from "@plugins/primitives/plugins/undo-redo/web";
import {
  FindBar,
  FindRoot,
  FindScope,
} from "@plugins/search/plugins/find-in-surface/web";

const line = (text: string): SerializedBlock => ({
  type: "text",
  data: { text: [{ text }] },
  expanded: true,
  children: [],
});

const toggle = (
  text: string,
  expanded: boolean,
  children: SerializedBlock[],
): SerializedBlock => ({
  type: "toggle",
  data: { text: [{ text }] },
  expanded,
  children,
});

const heading = (text: string): SerializedBlock => ({
  type: "heading-2",
  data: { text: [{ text }] },
  expanded: true,
  children: [],
});

const PROSE =
  "what the reader was doing when the page moved under them, written long enough to wrap onto a second line at the exhibit's width";

/**
 * `sections` sections of a heading, eight lines and a toggle (open in even
 * sections, closed in odd ones) holding six lines: twelve are about 140
 * blocks, several screens tall. Section 11 holds the one line Ctrl+F looks
 * for (`needle-line`). Deterministic, so a reload draws the same page.
 */
export function longPage(sections: number): SerializedBlock[] {
  const out: SerializedBlock[] = [];
  for (let s = 0; s < sections; s++) {
    out.push(heading(`Section ${s + 1}`));
    for (let i = 0; i < 8; i++)
      out.push(line(`Section ${s + 1}, line ${i + 1}: ${PROSE}.`));
    out.push(
      toggle(
        `Toggle ${s + 1}`,
        s % 2 === 0,
        Array.from({ length: 6 }, (_, i) =>
          line(`Toggle ${s + 1}, folded line ${i + 1}: ${PROSE}.`),
        ),
      ),
    );
    if (s === 10) out.push(line("The needle-line Ctrl+F looks for."));
  }
  out.push(line("The last line of the page."));
  return out;
}

const CONTENT = longPage(12);

/**
 * The Pages page pane's scroll shape, without a server: a block editor in
 * memory, under the pane's find scope, in a scroller the scroll owner owns
 * (the page pane is `PaneChrome ownScroll`). Drives
 * `apps/pages/page-tree/e2e/owned-editor-scroll.ts` and the editor cases of
 * `dom/auto-scroll/e2e/anchor-invariant.ts`.
 *
 * The scroller is `[data-page-scroller]`; the find bar floats over it.
 */
export default function LongPageExhibit(): ReactNode {
  return <LongPage own content={CONTENT} />;
}

/** The page, its scroller owned or not (the cost exhibits compare both). */
export function LongPage({
  own,
  content,
}: {
  own: boolean;
  content: SerializedBlock[];
}): ReactNode {
  return (
    <UndoRedoProvider>
      <blockContentScope.Provider>
        <FindScope>
          <div className="relative h-dvh">
            <Scroll
              own={own}
              unowned={own ? undefined : { why: "test-control" }}
              className="h-full"
              data-page-scroller=""
            >
              <FindRoot>
                <BlockEditor persist={false} initialContent={content} />
              </FindRoot>
            </Scroll>
            <FindBar label="Find in page" />
          </div>
        </FindScope>
      </blockContentScope.Provider>
    </UndoRedoProvider>
  );
}
