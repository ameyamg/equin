import {
  scanTokens,
  type InlineTokenNodeRef,
} from "@plugins/primitives/plugins/text-editor/plugins/token-extension/core";
import type { TokenFamily } from "@plugins/primitives/plugins/text-editor/plugins/token-extension/web";
import type { RemarkPlugins } from "./enhancement-context";

/**
 * Markdown CLAIMS every registered token family's tokens before it parses —
 * the read half of the one token registry the `TextEditor` reads too.
 *
 * Why before: a token is the editor's unit, but markdown has its own reading
 * of the same characters. `<ui-context …><hint>…</hint></ui-context>` is raw
 * HTML to it (split into one escaped node per tag, or swallowed whole as an
 * HTML block), a `_` in an id is emphasis, a pasted block with blank lines is
 * several paragraphs. Walking the rendered text afterwards can never put such
 * a token back together.
 *
 * How: every token is MASKED at equal length — replaced by an inert run of
 * private-use characters that no markdown construct reads, its newlines
 * included — so the parse sees one opaque word where the token was and every
 * node offset is still the source offset. One pass after the parse then puts
 * each run back: as a token element in prose, as its original characters
 * anywhere the source is verbatim (code, raw HTML, a link's address or text).
 *
 * A run is `MARK_START`, the claim's index in base-256 digits, then
 * `MARK_PAD` up to the token's length — so a run names its own claim and no
 * order of traversal has to be trusted. The same token written twice is ONE
 * claim (one run), so markdown that compares two spans of text (a reference
 * link's label and its definition) still finds them equal. A source already holding one of these
 * characters is not masked at all (nothing could tell its own characters from
 * a run): it renders as it always did, without token elements.
 */

const MARK_START = 0xe000;
const MARK_PAD = 0xe001;
const DIGIT_BASE = 0xe100;
const RUN_RE = /\uE000([\uE100-\uE1FF]+)\uE001*/g;
const RESERVED_RE = /[\uE000-\uE1FF]/;

/** The custom element a claimed token renders as (see `TokenElement`). */
export const TOKEN_ELEMENT = "equin-token";

/** One claimed token: the family that draws it and the characters it was. */
export interface TokenClaim {
  readonly familyId: string;
  readonly layout: "inline" | "block";
  readonly text: string;
}

export interface MaskedSource {
  /** The source with every claimed token masked, same length. */
  readonly masked: string;
  readonly claims: readonly TokenClaim[];
}

function runFor(index: number, length: number): string | null {
  const digits: number[] = [];
  let n = index;
  do {
    digits.unshift(n % 256);
    n = Math.floor(n / 256);
  } while (n > 0);
  if (1 + digits.length > length) return null;
  return (
    String.fromCharCode(MARK_START) +
    String.fromCharCode(...digits.map((d) => DIGIT_BASE + d)) +
    String.fromCharCode(MARK_PAD).repeat(length - 1 - digits.length)
  );
}

function indexOfRun(digits: string): number {
  let n = 0;
  for (const ch of digits) n = n * 256 + (ch.charCodeAt(0) - DIGIT_BASE);
  return n;
}

interface ScanFamily {
  readonly pattern: RegExp;
  readonly node: InlineTokenNodeRef;
  readonly spansLines: boolean;
  readonly family: TokenFamily;
}

/** Whether `source` holds a character the token masks are drawn with — a
 * text `maskTokens` leaves unmasked whole. */
export function holdsMaskChars(source: string): boolean {
  return RESERVED_RE.test(source);
}

/**
 * Mask every token of the drawable families (`read.kind === "token"`) in
 * `source`, with the editor's own scan. `null` when nothing is claimed.
 */
export function maskTokens(
  source: string,
  families: readonly TokenFamily[],
): MaskedSource | null {
  if (RESERVED_RE.test(source)) return null;
  const drawable: ScanFamily[] = [];
  for (const family of families) {
    if (family.read.kind !== "token") continue;
    drawable.push({
      pattern: family.extension.pattern,
      node: family.extension.node,
      spansLines: family.extension.spansLines,
      family,
    });
  }
  const matches = scanTokens(source, drawable);
  if (matches.length === 0) return null;
  const claims: TokenClaim[] = [];
  const indexOf = new Map<string, number>();
  let masked = "";
  let last = 0;
  for (const match of matches) {
    const { read, extension } = match.extension.family;
    if (read.kind !== "token") continue;
    const key = `${extension.id}\u0000${match.text}`;
    const index = indexOf.get(key) ?? claims.length;
    const run = runFor(index, match.end - match.start);
    if (run === null) continue; // Too short to name its claim: left as text.
    if (index === claims.length) {
      indexOf.set(key, index);
      claims.push({
        familyId: extension.id,
        layout: read.layout,
        text: match.text,
      });
    }
    masked += source.slice(last, match.start) + run;
    last = match.end;
  }
  if (claims.length === 0) return null;
  return { masked: masked + source.slice(last), claims };
}

/** `value` with every run put back as the characters it masked. */
function restore(value: string, claims: readonly TokenClaim[]): string {
  return value.replace(
    RUN_RE,
    (_run, digits: string) => claimAt(claims, digits).text,
  );
}

function claimAt(claims: readonly TokenClaim[], digits: string): TokenClaim {
  const claim = claims[indexOfRun(digits)];
  if (!claim)
    throw new Error(
      `token-claims: a masked run names claim ${indexOfRun(digits)}, but only ${claims.length} were made`,
    );
  return claim;
}

interface Point {
  offset?: number;
}
interface MdNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string | null;
  title?: string | null;
  lang?: string | null;
  meta?: string | null;
  children?: MdNode[];
  position?: { start: Point; end: Point };
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

const VERBATIM_PARENTS = new Set(["link", "linkReference"]);
const STRING_FIELDS = ["url", "alt", "title", "lang", "meta"] as const;

function tokenNode(claim: TokenClaim, from: Point | undefined): MdNode {
  return {
    type: "claimedToken",
    ...(from ? { position: { start: from, end: from } } : {}),
    data: {
      hName: TOKEN_ELEMENT,
      hProperties: {
        dataFamily: claim.familyId,
        dataLayout: claim.layout,
        dataToken: claim.text,
      },
    },
  };
}

/**
 * A prose text node cut into its text runs and its token elements. A piece
 * keeps the node's start as its position: a LOWER BOUND on where it sits in
 * the source, never an offset computed from the node's value (which has
 * already lost a quote's `> `, a list's indent, an entity's spelling).
 */
function splitText(node: MdNode, claims: readonly TokenClaim[]): MdNode[] {
  const value = node.value ?? "";
  const from = node.position?.start;
  const out: MdNode[] = [];
  let last = 0;
  const pushText = (to: number) => {
    if (to > last)
      out.push({
        type: "text",
        value: value.slice(last, to),
        ...(from ? { position: { start: from, end: from } } : {}),
      });
  };
  for (const m of value.matchAll(RUN_RE)) {
    pushText(m.index);
    out.push(tokenNode(claimAt(claims, m[1]!), from));
    last = m.index + m[0].length;
  }
  if (last === 0) return [node];
  pushText(value.length);
  return out;
}

/**
 * A GFM autolink literal (`https://x.com/`) runs to the next whitespace or
 * `<`, and a masked run is neither — so a token written right after a bare URL
 * would be read as part of its address. Such a link is cut back to where the
 * run starts; the rest is prose again. `null` when `link` is not that case.
 */
function cutAutolink(
  link: MdNode,
  claims: readonly TokenClaim[],
): MdNode[] | null {
  const only = link.children?.length === 1 ? link.children[0] : undefined;
  if (only?.type !== "text" || typeof link.url !== "string") return null;
  const text = only.value ?? "";
  if (!link.url.endsWith(text)) return null; // Not a literal autolink.
  const at = text.search(RUN_RE);
  if (at <= 0) return null;
  const rest = text.slice(at);
  const kept: MdNode = {
    ...link,
    url: link.url.slice(0, link.url.length - rest.length),
    children: [{ ...only, value: text.slice(0, at) }],
  };
  return [
    kept,
    ...splitText(
      { type: "text", value: rest, position: only.position },
      claims,
    ),
  ];
}

function isBlankInline(node: MdNode): boolean {
  return (
    node.type === "break" ||
    (node.type === "text" && (node.value ?? "").trim() === "")
  );
}

function isBlockToken(node: MdNode): boolean {
  return (
    node.type === "claimedToken" &&
    node.data?.hProperties?.dataLayout === "block"
  );
}

function holdsBlockToken(node: MdNode): boolean {
  return (
    node.children?.some((c) => isBlockToken(c) || holdsBlockToken(c)) ?? false
  );
}

type Piece = { inline: MdNode } | { block: MdNode };

/**
 * `node`'s phrasing content cut at every block token, however deep (inside
 * emphasis, a link): the inline runs between them keep their wrappers (an
 * `*a <block> b*` is `*a*`, the block, `*b*`).
 */
function cutAtBlocks(node: MdNode): Piece[] {
  const pieces: Piece[] = [];
  for (const child of node.children ?? []) {
    if (isBlockToken(child)) pieces.push({ block: child });
    else if (holdsBlockToken(child)) {
      for (const [run, block] of groupRuns(cutAtBlocks(child))) {
        if (run.length) pieces.push({ inline: { ...child, children: run } });
        if (block) pieces.push({ block });
      }
    } else pieces.push({ inline: child });
  }
  return pieces;
}

/** Pieces as [inline run, the block that ends it] pairs. */
function groupRuns(pieces: Piece[]): [MdNode[], MdNode | null][] {
  const out: [MdNode[], MdNode | null][] = [];
  let run: MdNode[] = [];
  for (const piece of pieces) {
    if ("block" in piece) {
      out.push([run, piece.block]);
      run = [];
    } else run.push(piece.inline);
  }
  out.push([run, null]);
  return out;
}

const PHRASING_CONTAINERS = new Set(["paragraph", "heading"]);

/**
 * A paragraph or heading holding a block-layout token is cut around it: the
 * token sits on lines of its own, a sibling of the prose before and after it,
 * never inside a `<p>`. (Phrasing with no block parent to cut — a table cell,
 * `<Markdown inline>` — keeps it where it is.)
 */
function liftBlocks(children: MdNode[]): MdNode[] {
  const out: MdNode[] = [];
  for (const child of children) {
    if (!PHRASING_CONTAINERS.has(child.type) || !holdsBlockToken(child)) {
      out.push(child);
      continue;
    }
    for (const [run, block] of groupRuns(cutAtBlocks(child))) {
      if (run.some((n) => !isBlankInline(n)))
        out.push({ ...child, children: run });
      if (block) out.push(block);
    }
  }
  return out;
}

function unmask(
  node: MdNode,
  claims: readonly TokenClaim[],
  verbatim: boolean,
): void {
  if (typeof node.value === "string" && node.value !== "") {
    // Only a prose text node becomes token elements; everywhere else (code,
    // raw HTML, a link's text) the source is verbatim.
    if (node.type !== "text" || verbatim)
      node.value = restore(node.value, claims);
  }
  for (const field of STRING_FIELDS) {
    const v = node[field];
    if (typeof v === "string") node[field] = restore(v, claims);
  }
  if (!node.children) return;
  const inner = verbatim || VERBATIM_PARENTS.has(node.type);
  const next: MdNode[] = [];
  for (const child of node.children) {
    const cut =
      child.type === "link" && !inner ? cutAutolink(child, claims) : null;
    if (cut) {
      const [link, ...rest] = cut;
      unmask(link!, claims, true);
      next.push(link!, ...rest);
      continue;
    }
    unmask(child, claims, inner);
    if (child.type === "text" && !inner) next.push(...splitText(child, claims));
    else next.push(child);
  }
  node.children = liftBlocks(next);
}

/**
 * The remark plugin that puts a masked source's runs back (see the module
 * header), and the parse's file text back to the source, so a later plugin
 * slicing the source by offset reads the real characters.
 */
export function remarkTokenClaims(
  source: string,
  claimed: MaskedSource,
): RemarkPlugins[number] {
  const plugin = () => (tree: MdNode, file: { value: unknown }) => {
    unmask(tree, claimed.claims, false);
    file.value = source;
  };
  return plugin as RemarkPlugins[number];
}

// The containers whose children are blocks: an `html` child of one is an
// HTML block (a run of lines starting with a tag), not inline HTML.
const FLOW_PARENTS = new Set(["root", "blockquote", "listItem"]);

/**
 * Soft line endings as line breaks: the text a person typed keeps its lines,
 * as it did in the box they typed it in. Code is left alone.
 *
 * An HTML block — lines starting with a tag after a blank line, like a
 * sketched `<DataView>\n  <Bundle>…` — is read as the paragraph of characters
 * it is drawn as (markdown draws raw HTML as its text), so its lines are kept
 * too. Inline HTML stays a node: an echo tag (`<go>`) is paired from it later.
 */
export function remarkBreaks(): RemarkPlugins[number] {
  const split = (node: MdNode): void => {
    if (!node.children) return;
    const next: MdNode[] = [];
    for (const raw of node.children) {
      const child: MdNode =
        raw.type === "html" && FLOW_PARENTS.has(node.type)
          ? {
              type: "paragraph",
              position: raw.position,
              children: [
                { type: "text", value: raw.value, position: raw.position },
              ],
            }
          : raw;
      if (child.type === "text" && child.value?.includes("\n")) {
        child.value.split("\n").forEach((line, i) => {
          if (i > 0) next.push({ type: "break" });
          // The source offset of a later line is found by the offsets pass
          // (a line's value has lost its prefix); the node's start bounds it.
          if (line) next.push({ ...child, value: line });
        });
      } else {
        split(child);
        next.push(child);
      }
    }
    node.children = next;
  };
  const plugin = () => (tree: MdNode) => split(tree);
  return plugin as RemarkPlugins[number];
}

/**
 * Every prose text run and token carries the offset in the source it starts
 * at (`data-vstart`), `base` added — for a surface that maps a DOM selection
 * back to the source it was rendered from.
 *
 * Found, never computed: each run's characters are looked up in the source,
 * in document order, from the later of the previous run's end and the node's
 * own start (a lower bound) — so a line after a quote's `> ` or a list's
 * indent lands where it really is. A run whose characters are not in the
 * source as written (an entity, an escape) carries no offset, and the
 * selection mapping falls back to no selection rather than a wrong one.
 */
export function remarkSourceOffsets(
  base: number,
  source: string,
): RemarkPlugins[number] {
  let cursor = 0;
  const locate = (node: MdNode, text: string): number | null => {
    const from = Math.max(cursor, node.position?.start.offset ?? 0);
    const at = source.indexOf(text, from);
    if (at === -1) return null;
    cursor = at + text.length;
    return at;
  };
  const stamp = (node: MdNode): void => {
    for (const child of node.children ?? []) {
      if (child.type === "text") {
        const at = locate(child, child.value ?? "");
        if (at !== null)
          child.data = {
            ...child.data,
            hName: "span",
            hProperties: { dataVstart: base + at },
          };
      } else if (child.type === "claimedToken") {
        const props = child.data?.hProperties;
        const at = props ? locate(child, String(props.dataToken)) : null;
        if (props && at !== null) props.dataVstart = base + at;
      } else if (child.type !== "code" && child.type !== "inlineCode") {
        stamp(child);
      }
    }
  };
  const plugin = () => (tree: MdNode) => {
    cursor = 0;
    stamp(tree);
  };
  return plugin as RemarkPlugins[number];
}
