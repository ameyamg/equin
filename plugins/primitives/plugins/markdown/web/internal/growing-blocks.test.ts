import { describe, expect, test } from "bun:test";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { splitGrowing, type GrowingSplit } from "./growing-blocks";

const parser = unified().use(remarkParse).use(remarkGfm);

/** A tree without positions: what a block renders to, wherever it sits. */
function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(shape);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => k !== "position")
      .map(([k, v]) => [k, shape(v)]),
  );
}

function blocksOf(split: GrowingSplit): string[] {
  if (split.kind === "whole") return [split.text];
  return [...split.finished.map((b) => b.text), split.open.text];
}

/**
 * Stream `text` in steps of `step` characters, splitting each prefix from the
 * previous split, and check every split against the prefix parsed whole:
 * the blocks drawn one by one are what the whole draws.
 */
function streamAndCheck(text: string, step: number): GrowingSplit {
  let previous: GrowingSplit | null = null;
  for (let n = 0; n <= text.length; n += step) {
    const prefix = text.slice(0, Math.min(n, text.length));
    const split = splitGrowing(prefix, previous);
    // A finished block is never taken back as the text grows.
    if (previous?.kind === "blocks" && split.kind === "blocks")
      for (const [i, b] of previous.finished.entries())
        expect(split.finished[i]).toBe(b);
    // The blocks are the text, in order.
    expect(blocksOf(split).join("")).toBe(prefix);
    // Each block drawn alone is what the whole text draws there.
    if (split.kind === "blocks") {
      const alone = blocksOf(split).flatMap(
        (b) => shape(parser.parse(b).children) as unknown[],
      );
      expect(alone).toEqual(shape(parser.parse(prefix).children) as unknown[]);
    }
    previous = split;
    if (n >= text.length) break;
  }
  return previous!;
}

const REPLY = `## Findings

The loader reads \`conversations.partial-message\` from memory — see task-1795649511-8qfow7.

- a tight list
- with a second item
  continued lazily

1. an ordered list

2. that is loose
3. and goes on

\`\`\`ts
const x = 1;

const y = 2;
\`\`\`

| a | b |
|---|---|
| 1 | 2 |

Heading by underline
====================

> a quote
> over two lines

    indented code

after it, ~~struck~~ and **bold** text.

- outer
  - inner

    inner paragraph
- next

  continued after a blank line

> - a list in a quote
>
> 2. no

10. starts at ten
11. goes on

Term
---

***

Last words with a footnote-like [^x] and a [link][nowhere].
`;

describe("splitGrowing", () => {
  test("a reply streamed a character at a time splits as the whole does", () => {
    const last = streamAndCheck(REPLY, 1);
    expect(last.kind).toBe("blocks");
    if (last.kind === "blocks")
      expect(last.finished.length).toBeGreaterThan(12);
  });

  test("streamed in chunks, as pushes arrive", () => {
    for (const step of [2, 3, 7, 36, 113]) streamAndCheck(REPLY, step);
  });

  test("an indented block keeps its indentation", () => {
    const indented = [
      "para",
      "",
      "  ```",
      "  code",
      "  ```",
      "",
      "  - a",
      "",
      "        code under the item",
      "",
      "   1. one",
      "",
      "    after the list",
      "",
      "   > quoted",
      "",
      "end",
      "",
    ].join("\n");
    for (const step of [1, 5]) {
      const last = streamAndCheck(indented, step);
      expect(last.kind).toBe("blocks");
      if (last.kind === "blocks")
        expect(last.finished.map((b) => b.text)).toContain(
          "  ```\n  code\n  ```\n\n",
        );
    }
  });

  test("a fence still open holds every line written after it", () => {
    const split = splitGrowing("para\n\n```ts\nconst a = 1;\n\nconst b", null);
    expect(split.kind).toBe("blocks");
    if (split.kind === "blocks")
      expect(split.open.text).toBe("para\n\n```ts\nconst a = 1;\n\nconst b");
  });

  test("a definition renders the text whole, while it grows", () => {
    const text = "See [the docs][d].\n\n[d]: https://example.com\n\nMore";
    const split = streamAndCheck(text, 1);
    expect(split.kind).toBe("whole");
  });

  test("a footnote definition renders the text whole", () => {
    expect(splitGrowing("Note[^1].\n\n[^1]: the note\n", null).kind).toBe(
      "whole",
    );
  });

  test("a text that changed, not grew, is split afresh", () => {
    const first = splitGrowing("# One\n\nTwo\n\nThree", null);
    const changed = splitGrowing("# Uno\n\nTwo\n\nThree and more", first);
    expect(shape(changed)).toEqual(
      shape(splitGrowing("# Uno\n\nTwo\n\nThree and more", null)),
    );
  });

  test("finished blocks keep their identity as the text grows", () => {
    const a = splitGrowing("one\n\ntwo\n\nthree\n\nfo", null);
    const b = splitGrowing("one\n\ntwo\n\nthree\n\nfour\n\nfi", a);
    if (a.kind !== "blocks" || b.kind !== "blocks") throw new Error("whole");
    expect(b.finished[0]).toBe(a.finished[0]!);
    expect(b.finished[1]).toBe(a.finished[1]!);
  });
});
