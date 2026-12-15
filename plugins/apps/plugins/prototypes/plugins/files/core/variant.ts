import {
  isOptionName,
  isPickValue,
  pickedValue,
  type OptionPicks,
  type PrototypeOption,
} from "./options";
import type { StoredPicks } from "./picks";
import { isSceneName, type PrototypeScene } from "./scenes";

// A VARIANT — some option picks — named in text, in two spellings of one
// value:
//
// - **written** by an agent after a prototype id, the document URL's own query
//   (`proto-…?pane=floating&accent=#10b981`): what `prototype options` prints
//   and what an agent already knows, so a chip can point at one variant.
// - **addressed** by the canvas pane's `;variant=` URL key
//   (`proto/proto-…;variant=pane.floating~accent.%2310b981`): `.` and `~` are
//   left as they are by `encodeURIComponent` (`=` / `&` would be escaped), and
//   neither can occur in an option name or a pick value. Every pick spelled is
//   one that differs from the page's default (the writer resolves them first),
//   and an explicit "on the defaults" is `defaults` — a present key with no
//   pick, distinct from an absent key (the shared picks).

/** One `name=value` pair of the written query — a pick value, `#rrggbb` included. */
const QUERY_PAIR = "[a-z][a-z0-9-]*=(?:#[0-9a-fA-F]{6}|[a-z0-9][a-z0-9-]*)";

/**
 * The written variant after an id: `?name=value(&name=value)*`. Unanchored
 * and without flags, for a caller to compose its source into its own pattern
 * (the chip's).
 */
export const VARIANT_QUERY_PATTERN = new RegExp(
  `\\?${QUERY_PAIR}(?:&${QUERY_PAIR})*`,
);

/**
 * The picks a written variant names (`?pane=floating&accent=#10b981`), a hex
 * lowercased as stored; `v` (the document's cache-bust, never an option) is
 * left out. Grammar only — whether the prototype declares them is
 * the document's to judge (`resolvePicks`). Throws on text that is not one:
 * a caller hands it what {@link VARIANT_QUERY_PATTERN} matched.
 */
export function parseVariantQuery(query: string): StoredPicks {
  if (!new RegExp(`^${VARIANT_QUERY_PATTERN.source}$`).test(query)) {
    throw new Error(`not a written variant: ${JSON.stringify(query)}`);
  }
  const picks: Record<string, string> = {};
  for (const pair of query.slice(1).split("&")) {
    const eq = pair.indexOf("=");
    const name = pair.slice(0, eq);
    if (!isOptionName(name)) continue;
    const value = pair.slice(eq + 1);
    picks[name] = value.startsWith("#") ? value.toLowerCase() : value;
  }
  return picks;
}

/**
 * A written SCENE after an id (and after its variant, if any): `#<name>`, a
 * declared scene's `data-name` (`scenes.ts`). The lookahead keeps an
 * undeclared raw fragment (`proto-…#m=q6&reply=all`) from reading as a scene
 * named `m`: a scene name ends the token.
 */
const SCENE_SUFFIX = "#[a-z][a-z0-9-]*(?![=&/?#\\w-])";

/**
 * Everything a prototype chip may write after its id — a variant, a scene, or
 * both in that order (`?scheme=light#bcc-warning`), never empty. Unanchored
 * and without flags, composed into the chip's pattern (`idChipPattern`).
 */
export const PROTOTYPE_QUALIFIER_PATTERN = new RegExp(
  `(?:${VARIANT_QUERY_PATTERN.source}(?:${SCENE_SUFFIX})?|${SCENE_SUFFIX})`,
);

/** A written qualifier, read: the picks it names and the scene, if any. */
export interface PrototypeQualifier {
  picks: StoredPicks;
  scene: string | undefined;
}

/**
 * Read a qualifier {@link PROTOTYPE_QUALIFIER_PATTERN} matched (`""` → no
 * picks, no scene). Throws on text that is not one.
 */
export function parsePrototypeQualifier(written: string): PrototypeQualifier {
  if (written === "") return { picks: {}, scene: undefined };
  if (!new RegExp(`^${PROTOTYPE_QUALIFIER_PATTERN.source}$`).test(written)) {
    throw new Error(`not a prototype qualifier: ${JSON.stringify(written)}`);
  }
  // The scene is the LAST `#` followed by a name — a colour pick's `#rrggbb`
  // always follows a `=`.
  const scene = /#([a-z][a-z0-9-]*)$/.exec(written);
  const sceneAt =
    scene !== null && written[scene.index - 1] !== "=" ? scene.index : -1;
  const query = sceneAt < 0 ? written : written.slice(0, sceneAt);
  return {
    picks: query === "" ? {} : parseVariantQuery(query),
    scene: sceneAt < 0 ? undefined : scene![1],
  };
}

/**
 * Write a qualifier — the exact inverse of {@link parsePrototypeQualifier}:
 * `?name=value&…` for the picks (in their order), then `#scene`; `""` for no
 * picks and no scene. Throws on a pick (a hex is stored lowercase) or a scene
 * name the grammar cannot spell, so what it writes always parses back to
 * exactly what it was given.
 */
export function formatPrototypeQualifier({
  picks,
  scene,
}: PrototypeQualifier): string {
  const pairs = Object.entries(picks).map(([name, value]) => {
    if (!isOptionName(name) || !isPickValue(value)) {
      throw new Error(`not a pick: ${name}=${value}`);
    }
    return `${name}=${value}`;
  });
  if (scene !== undefined && !isSceneName(scene)) {
    throw new Error(`not a scene name: ${JSON.stringify(scene)}`);
  }
  return (
    (pairs.length === 0 ? "" : `?${pairs.join("&")}`) +
    (scene === undefined ? "" : `#${scene}`)
  );
}

/** A picked element's document, named as a prototype reference. */
export interface PrototypePickDocument {
  /** `proto-…?picks#scene` — the chip a reader opens. */
  document: string;
  /**
   * The document's live fragment (`#…`) when it is no declared scene's — the
   * prototype navigated itself somewhere no scene names. Kept apart so the
   * reference stays a chip.
   */
  fragment?: string;
}

/**
 * The reference for an element picked inside prototype `id`'s document, shown
 * under `picks` at its live `location.hash`. EVERY declared option is spelled
 * with the value it shows, defaults included: a reference leaving one out
 * would open on the reader's shared pick for it, not on what was picked in.
 * Then
 * the declared scene whose fragment IS that hash becomes `#<scene>`; any other
 * non-empty hash is carried as `fragment`. The live hash, never the frame's
 * asked-for scene: the prototype may have navigated itself since.
 */
export function prototypePickDocument({
  id,
  options,
  picks,
  scenes,
  location,
}: {
  id: string;
  /** The options the shown document declares. */
  options: readonly PrototypeOption[];
  /** Its picks (resolved or stored: either reads as the shown values). */
  picks: OptionPicks;
  scenes: readonly PrototypeScene[];
  location: { hash: string };
}): PrototypePickDocument {
  const { hash } = location;
  const shown: Record<string, string> = {};
  for (const o of options) shown[o.name] = pickedValue(o, picks);
  const scene =
    hash === "" ? undefined : scenes.find((s) => s.fragment === hash);
  const document = `${id}${formatPrototypeQualifier({ picks: shown, scene: scene?.name })}`;
  return hash === "" || scene !== undefined
    ? { document }
    : { document, fragment: hash };
}

/** The `;variant=` value of a frame on its default for every option. */
const ON_DEFAULTS = "defaults";

/**
 * The pane's `;variant=` value for `picks` — resolved picks, so only what
 * differs from the defaults is spelled; `defaults` when nothing does.
 */
export function variantParam(picks: OptionPicks): string {
  const pairs = Object.entries(picks).map(([name, value]) => {
    if (!isOptionName(name) || !isPickValue(value)) {
      throw new Error(`not a pick: ${name}=${value}`);
    }
    return `${name}.${value}`;
  });
  return pairs.length === 0 ? ON_DEFAULTS : pairs.join("~");
}

/**
 * The picks a `;variant=` value names. The address bar is untrusted input:
 * a pair that is not a pick (a stale link, a hand edit) is dropped, never
 * thrown on, and the page then shows that option's default — as for an
 * absent pair.
 */
export function picksOfVariantParam(param: string): StoredPicks {
  const picks: Record<string, string> = {};
  if (param === ON_DEFAULTS) return picks;
  for (const pair of param.split("~")) {
    const dot = pair.indexOf(".");
    if (dot < 0) continue;
    const name = pair.slice(0, dot);
    const value = pair.slice(dot + 1);
    if (isOptionName(name) && isPickValue(value)) picks[name] = value;
  }
  return picks;
}
