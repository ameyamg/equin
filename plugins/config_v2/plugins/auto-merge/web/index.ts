import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import {
  ConfigDetailSlots,
  ConfigNavSlots,
} from "@plugins/config_v2/plugins/settings/web";
import { Notifications } from "@plugins/shell/plugins/notifications/web";
import { AutoMergeBanner } from "./components/auto-merge-banner";
import { autoMergeUndoAction } from "./components/auto-merge-action";
import {
  AutoMergeNavNotice,
  AutoMergedNavField,
  AutoMergeReviewedNavField,
} from "./components/auto-merge-nav";

export default {
  description:
    "Config updates merged automatically, in the app: above a merged config in Settings → Config, a line for users (updated with the new defaults, your changes kept, the fields the update removed, Undo, Dismiss) and for developers the review — a JSON-aware three-way merge, Yours | Merged | The update's, each highlighted against the common origin (an optional column; rows aligned by node and list-row key, every object and list folding, word and line diffs in changed text, Expand all), a conflict as its value's own rows under a head with a pick under each column (Use mine / Use both / Use the update's), a dropped value with its reason, Undo merge and Looks good; the config nav's Auto-merged field (the merges in force nobody reviewed yet: the to-do its authored view lists) and Reviewed field (the merges in force reviewed: the history, its own view), and, for developers, a notice counting the same to-do; and the Undo of the update notification announcing them (config-auto-merge).",
  contributions: [
    ConfigDetailSlots.Banner({ id: "auto-merge", component: AutoMergeBanner }),
    Notifications.Action(autoMergeUndoAction),
    ConfigNavSlots.Field({
      id: "autoMerged",
      label: "Auto-merged, not reviewed",
      component: AutoMergedNavField,
    }),
    ConfigNavSlots.Field({
      id: "autoMergeReviewed",
      label: "Auto-merged, reviewed",
      component: AutoMergeReviewedNavField,
    }),
    ConfigNavSlots.Notice({ id: "auto-merged", component: AutoMergeNavNotice }),
  ],
} satisfies PluginDefinition;
