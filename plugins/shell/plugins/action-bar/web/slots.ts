import type { ComponentType } from "react";
import { defineSlot } from "@plugins/framework/plugins/web-sdk/core";
import type { Hook } from "@plugins/framework/plugins/hook-value/core";
import type { Activity } from "@plugins/primitives/plugins/css/plugins/activity-ring/web";
import { defineRenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import {
  defineChromeRegion,
  type ChromeAction,
} from "@plugins/primitives/plugins/action-presentation/plugins/chrome-region/web";

/**
 * An action-bar contribution: a chrome action (`defineChromeRegion`) — its
 * component, who it is for (`audience: "developer"` keeps it out of the bar,
 * or the gear popover, until Developer mode is on; the host gates it with
 * `ForAudience` and draws the developer mark), and where a phone puts it
 * (`phone`: omitted, a row of the ⋯'s More sheet; `"own-action"`, Wish;
 * `{ promoted }`, music while it plays; `"fan"`, its own ⋯ entry).
 */
export type ActionBarContribution = ChromeAction;

/** What the bar's leading mark is drawn with. */
export interface ActionBarLeadProps {
  /**
   * Background work the COLLAPSED floating bar folds onto its mark
   * (`ActionBar.Activity`, merged by the host) — empty while the bar is open
   * and in the docked strip, whose items show that work themselves.
   */
  activities: readonly Activity[];
  /**
   * `"button"` (default): the mark as the bar draws it — a control that opens
   * what it summarises. `"row"`: the same control as a labelled row, the
   * mark and what it says in words — heading a list of the bar's items (a
   * phone's More sheet). `"badge"`: only the mark, not interactive, `null`
   * while it has nothing to point out — what a phone draws at the corner of
   * its action button, where the bar is not drawn.
   */
  form?: "button" | "row" | "badge";
}

/**
 * The shared set of cross-app action buttons (Improve, Build, Screenshot, …),
 * plus the view options folded behind the bar's single gear button.
 *
 * Rendered by the global action bar (its docked tab-bar strip and its floating
 * overlay). Plugins contribute here instead of `Shell.Toolbar` so both mounts
 * stay in sync automatically.
 */
export const ActionBar = {
  // Size-owning: both surfaces (the docked tab-bar strip + the floating bar)
  // render this slot, so declaring `sm` here keeps every action button one
  // consistent height. `sm` is the DEFAULT: a host may pick another density for
  // the whole slot (`<ActionBar.Item.Render controlSize="md"/>` — the floating
  // capsule does). Contributions should omit `size` and inherit.
  // A chrome region: its phone home is the ⋯'s More sheet (and the ⋯ menu
  // for an item placed there), drawn by global-action-bar.
  Item: defineChromeRegion({
    controlSize: "sm",
  }),
  /**
   * How the app is shown rather than something to do in it — the surface mode,
   * browser fullscreen, layout editing. These are set once and left alone, so
   * they live in the bar's gear popover instead of each taking a toolbar button.
   *
   * The popover body is a `ControlPanel`, so each contribution renders ONE
   * control-panel row (`ControlPanel.Row` — a switch for an on/off option — or
   * `ControlPanel.Setting` for a value picked from a control).
   *
   * Most are developer tools (`audience: "developer"`): for a regular user the
   * popover holds only the Developer mode switch, which order config keeps first.
   */
  ViewOption: defineRenderSlot<ActionBarContribution>(),
  /**
   * The bar's always-visible mark — the health report's dot. Both hosts draw
   * it at the row's end (the docked strip after its items, the floating bar
   * at its edge-side end), at their own density, outside the row the floating
   * bar folds away: collapsed, the floating bar IS this mark (with the
   * collapsed bar's `activities` folded onto it). A contribution is the
   * thing a page mounts once per host, and the two hosts are mutually
   * exclusive, so it is mounted exactly once per page.
   *
   * Opened to companions: the mark ships wherever the bar does, as it did when
   * the bar imported it — without the bar naming who draws it.
   */
  Lead: defineRenderSlot<{ component: ComponentType<ActionBarLeadProps> }>({
    companions: true,
  }),
  /**
   * Background work the COLLAPSED bar should show while every item is hidden:
   * each contribution's hook answers what its work is doing right now (`null`
   * when nothing). The bar merges them into the ring around its health dot —
   * any `running` spins it, else any `failed` breaks it — and appends the
   * labels to the dot's tooltip — only while collapsed: open, the row's own
   * items show the work, and the dot is plain health again. A plain `defineSlot`: the bar owns the merge,
   * so there is no order for a user to curate.
   *
   * ```ts
   * ActionBar.Activity({ id: "build", useActivity: useBuildActivity })
   * ```
   */
  Activity: defineSlot<{
    id: string;
    useActivity: Hook<() => Activity | null>;
  }>({ docLabel: (c) => c.id }),
  /**
   * Compact chips shown beside the COLLAPSED bar's health dot — something the
   * user should act on even while the bar is closed (Reload). A contribution
   * renders `null` when it has nothing to say. Unmounted while the bar is open:
   * the expanded row shows the full items, which carry the same action.
   * Like `Item`, `sm` is the default and the host may pass its own density.
   *
   * A chrome region whose phone home is the ⋯ menu itself: a closed ⋯ is the
   * collapsed bar, so every glance is its own ⋯ entry while it renders (its
   * row form), whatever its `phone` says.
   */
  Glance: defineChromeRegion({
    controlSize: "sm",
  }),
};
