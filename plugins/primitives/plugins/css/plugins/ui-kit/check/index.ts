import { defineFoldCheck } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import {
  outsideRingCssFold,
  type OutsideRingSite,
} from "./no-outside-ring-css.scan";

/**
 * No plugin stylesheet draws a ring outside its element's box: a zero-blur
 * spread `box-shadow` (`0 0 0 2px <colour>`), an outline at an offset that is
 * not negative, or an `@apply` of an outside Tailwind ring. The stylesheet
 * half of `ui-kit/no-outside-ring` (which reads script), over the same
 * classifier (`core/outside-ring.ts`).
 *
 * Such a ring is painted past the border, so a clipping ancestor (a scroller,
 * a card with `overflow: hidden`, a sheet) or an opaque sibling cuts it, and
 * it only shows once the element lands flush against that edge: the tips
 * card's focus ring, the player dial's needle ring (task-1796415288-bnt37m),
 * the Prototypes gallery's hover ring.
 *
 * No flaw: CSS itself has outside rings, so the stylesheet cannot be made
 * unable to write one; this guard keeps them out beside the inside forms
 * (an `inset` shadow, a negative `outline-offset`, `state-ring`; focus
 * needs nothing — app.css's base ring). A syntax read cannot tell a cut ring from one nothing clips
 * (a floating panel, a glow on a free-standing control; a cut-out is the
 * `cutout-*` class instead), so the stylesheet vouches for each of those where it is drawn:
 * `/* outside-ring: <why nothing clips it> *\/` directly above the
 * declaration (`no-outside-ring-css.scan.ts`). Per declaration, never per
 * file: a ring added later to the same stylesheet is judged on its own
 * (task-1796422979-g0husp). No `exempt/index.ts` entry can name this check.
 */

const CHECK_ID = "ui-kit:no-outside-ring-css";

function describe(s: OutsideRingSite): string {
  return `${s.path}:${s.line} — ${s.text}`;
}

const check = defineFoldCheck<null, OutsideRingSite[], null>({
  id: CHECK_ID,
  // INPUT-KEYED: the verdict is a function of the listed files' bytes (each
  // folded file's blob is recorded through the recording file set) and of
  // the listing under plugins/ — both replayed on the next run.
  inputKeyed: true,
  description:
    "No plugin stylesheet draws a ring outside its box (a ring box-shadow, an outline at a non-negative offset, an @apply of an outside ring) — a scroller or any clipping ancestor cuts it",
  context: () => null,
  files: (repo) => repo.under("plugins").filter((p) => p.endsWith(".css")),
  facts: () => null,
  fold: outsideRingCssFold,
  verdict(sites) {
    if (sites.length === 0) return { ok: true };
    return {
      ok: false,
      message: `${sites.length} unvouched outside ring(s) or stale marker(s) in a stylesheet:\n    ${sites.map(describe).join("\n    ")}`,
      hint:
        "A zero-blur spread box-shadow and an outline at an offset ≥ 0 paint past the border, so a scroller or any " +
        "clipping ancestor cuts them. Draw the ring inside: `box-shadow: inset 0 0 0 Npx <colour>`, or " +
        "`outline: Npx solid <colour>; outline-offset: -Npx` (or `state-ring` in markup — `<Ring>` from css/ring for a box around other content, drawn over it; `<Halo>` from css/halo for a glow around something with no inside — a dot, a knob, a line, a round button — its colour then an `outline-color` on the class passed as its ringClassName; a focus ring needs nothing — every focused element gets the base ring). " +
        "A badge cut out of what it overhangs is ui-kit's `cutout-*` class on the badge (a ring in the surface's ground), never a hand-written shadow. " +
        "When nothing can clip it (a floating panel, a glow on a free-standing control), " +
        "say so in a CSS comment directly above the declaration that draws it, its text `outside-ring: <why nothing clips it>` — it vouches " +
        "for that one declaration, never the file. A marker with no outside ring under it is stale: delete it.",
    };
  },
});

export default check;
