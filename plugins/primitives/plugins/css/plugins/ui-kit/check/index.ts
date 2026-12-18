import { defineFoldCheck } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import {
  isInAnyCategory,
  NON_APP_FILE_CATEGORIES,
} from "@plugins/framework/plugins/tooling/plugins/exempt/core";
import {
  OUTSIDE_RING_RULE,
  ringPrimitivesText,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import {
  outsideRingCssFold,
  type OutsideRingSite,
} from "./no-outside-ring-css.scan";
import { outsideRingDisableFold } from "./no-outside-ring-disable.scan";

/**
 * The outside-ring guards' two checks, beside the `ui-kit/no-outside-ring`
 * lint (which reads script); all read one classifier, `core/outside-ring.ts`.
 *
 * An outside ring — a zero-blur spread `box-shadow` (`0 0 0 2px <colour>`), an
 * outline at an offset that is not negative, an `@apply` of an outside
 * Tailwind ring — is painted past the border, so a clipping ancestor (a
 * scroller, a card with `overflow: hidden`, a sheet) or an opaque sibling cuts
 * it, and it only shows once the element lands flush against that edge: the
 * tips card's focus ring, the player dial's needle ring
 * (task-1796415288-bnt37m), the Queue's drop ring.
 *
 * No vouch. Each shape of ring has a primitive that draws it inside its box,
 * owns the room it paints in, or is a named role whose being cut is the shape
 * (`RING_PRIMITIVES`). A comment claiming nothing clips a ring was a claim
 * about every layout the element would ever land in; the Queue's drop ring
 * was cut behind one, and every vouch was moved onto a primitive
 * (research/2026-12-17-global-outside-ring-vouch-classification.md).
 *
 * No flaw: CSS itself has outside rings and Tailwind's ring / outline / shadow
 * utilities cannot be taken out of the class language, so these guards keep
 * the raw spellings out beside the primitives. Neither check is exemptable,
 * and the lint is `closed`.
 */

function describe(s: OutsideRingSite): string {
  return `${s.path}:${s.line} — ${s.text}`;
}

/** No plugin stylesheet draws a ring outside its box. */
const cssCheck = defineFoldCheck<null, OutsideRingSite[], null>({
  id: "ui-kit:no-outside-ring-css",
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
      message: `${sites.length} outside ring(s) in a stylesheet:\n    ${sites.map(describe).join("\n    ")}`,
      hint:
        "A zero-blur spread box-shadow and an outline at an offset ≥ 0 paint past the border, so a scroller or any " +
        "clipping ancestor cuts them. " +
        ringPrimitivesText(),
    };
  },
});

/**
 * No ESLint directive or inline rule config names `ui-kit/no-outside-ring`
 * (`outsideRingDirectives`). ESLint lets a directive
 * silence the rule that would report on it, so the lint cannot refuse its own
 * disable; this check does, outside ESLint, where no comment reaches.
 * Compensates for: ESLint has no per-rule "admits no inline disable" (the
 * lint framework's `closed` refuses `exempt/index.ts` entries only).
 * In the lint's own scope: app code, not tests or e2e drivers.
 */
const disableCheck = defineFoldCheck<null, OutsideRingSite[], null>({
  id: "ui-kit:no-outside-ring-disable",
  inputKeyed: true,
  description: `No eslint directive or inline rule config names ${OUTSIDE_RING_RULE}: an outside ring has no vouch`,
  context: () => null,
  files: (repo) =>
    repo
      .under("plugins")
      .filter(
        (p) =>
          /\.(ts|tsx)$/.test(p) &&
          !p.endsWith(".d.ts") &&
          !isInAnyCategory(p, NON_APP_FILE_CATEGORIES),
      ),
  facts: () => null,
  fold: outsideRingDisableFold,
  verdict(sites) {
    if (sites.length === 0) return { ok: true };
    return {
      ok: false,
      message: `${sites.length} eslint comment(s) that switch ${OUTSIDE_RING_RULE} off (naming it, or a blanket disable naming no rule):\n    ${sites.map(describe).join("\n    ")}`,
      hint:
        `A blanket disable silences every rule, this one included: name the rule it is for. ` +
        `An outside ring is never vouched for: delete a comment naming ${OUTSIDE_RING_RULE} and draw the ring through its primitive. ` +
        ringPrimitivesText(),
    };
  },
});

export default [cssCheck, disableCheck];
