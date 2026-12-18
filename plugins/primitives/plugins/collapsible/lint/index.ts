import noAdhocDisclosureTrigger from "./no-adhoc-disclosure-trigger";
import noUnanimatedDisclosure from "./no-unanimated-disclosure";
import noFoldPair from "./no-fold-pair";
import type { LintContribution } from "@plugins/framework/plugins/tooling/plugins/lint/core";

/**
 * Lint barrel for the collapsible primitive. The root `eslint.config.ts`
 * auto-discovers this default export and registers each rule repo-wide as
 * `error`.
 *
 * `no-unanimated-disclosure` rejects disclosure content gated by a bare
 * conditional on the hooks' own state (`open` from `useCollapsible` /
 * `useCollapsibleContext`, `expanded.has` from `useExpandAll`), which mounts
 * and unmounts with no fold motion — the content belongs in `FoldMotion` /
 * `CollapsibleContent`. It is the pre-landing signal for the common spelling;
 * every other spelling is the collapsible's run-time fold check's. A genuine
 * exception is declared by the owning plugin in its `exempt/index.ts`.
 *
 * `no-adhoc-disclosure-trigger` rejects a raw `aria-expanded` (attribute,
 * object key, `setAttribute` / `toggleAttribute`, the reflected
 * `ariaExpanded`) and a native `<details>`: a disclosure trigger
 * comes only from the primitive that folds its content (`useCollapsible`'s
 * trigger bags, `useRowFold().disclosure(key)`). A popup (`aria-haspopup`,
 * `role="combobox"`) passes. The owners self-exempt per file, `sanctioned`.
 *
 * `no-fold-pair` rejects two folds side by side on different open states:
 * a swap of two contents, which on two clocks dips below both ends — it is
 * ONE `FoldSwap` (or a `PinnedFold` with `closed`).
 */
export default {
  name: "collapsible",
  rules: {
    "no-adhoc-disclosure-trigger": noAdhocDisclosureTrigger,
    "no-unanimated-disclosure": noUnanimatedDisclosure,
    "no-fold-pair": noFoldPair,
  },
} satisfies LintContribution;
