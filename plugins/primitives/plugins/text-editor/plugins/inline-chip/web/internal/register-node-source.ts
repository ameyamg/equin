import {
  registerTokenFamilySource,
  type TokenFamily,
} from "@plugins/primitives/plugins/text-editor/plugins/token-extension/web";
import { inlineChipExtension } from "./inline-extension";
import { subscribeInlineChips } from "./inline-registry";
import { renderInlineChip } from "./render-inline-chip";

// Side-effect: teach every `TextEditor` and every read surface (`<Markdown>`)
// about the inline chips, so a token renders as the same chip while composing
// as it does once sent.
//
// A SOURCE, not a family: the chip set is itself a registry that fills in as
// the plugin tiers load, so what is registered here is the lookup, called
// afresh every time a host asks, and the chip registry's change signal.
//
// `"transcript"` is the surface of text addressed to an agent. The page
// editor asks for `"document"` (through active-data's bridge) and gets a
// different union.
//
// Two families: the chips whose token is one line, and those whose token spans
// lines (scanned over the whole text). Both feed the one chip node.
const cached = new Map<boolean, { source: string; family: TokenFamily }>();

function chipFamily(spansLines: boolean): TokenFamily | null {
  const extension = inlineChipExtension("transcript", spansLines);
  if (!extension) return null;
  // Stable while the union is: a host derives per family by identity.
  const hit = cached.get(spansLines);
  if (hit?.source === extension.pattern.source) return hit.family;
  const family: TokenFamily = {
    extension,
    read: {
      kind: "token",
      layout: "inline",
      render: (_match, token) => renderInlineChip(token),
    },
  };
  cached.set(spansLines, { source: extension.pattern.source, family });
  return family;
}

registerTokenFamilySource(
  () =>
    [chipFamily(false), chipFamily(true)].filter(
      (f): f is TokenFamily => f !== null,
    ),
  subscribeInlineChips,
);
