import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Reports } from "@plugins/reports/web";
import { WriteHotKindView } from "./components/write-hot-kind-view";

export default {
  description:
    "Pushed-fold-write-hot report renderer: a one-line Debug → Reports summary (the side table, the pushed sets folding it).",
  contributions: [
    Reports.KindView({
      match: "pushed-fold-write-hot",
      component: WriteHotKindView,
    }),
  ],
} satisfies PluginDefinition;
