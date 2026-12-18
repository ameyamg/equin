import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { Reports } from "@plugins/reports/web";
import { RingCutController } from "./components/ring-cut-controller";
import { RingCutKindView } from "./components/ring-cut-kind-view";

export default {
  description:
    "Ring-cut detector: a Core.Root controller that reads every ring the page paints from its computed style and layout (so a var() spread, a ring held in a custom property, an arbitrary property or a shadow built in script are all seen) — after each state change that can draw one (an attribute or subtree mutation, focus, hover, drag enter), in idle time — and files a deduped ring-cut report when a clipping ancestor or the window cuts it on a side where its element is whole, or something opaque in the same scroller paints over it; plus the Debug → Reports summary view. The page half of ui-kit's outside-ring guards.",
  contributions: [
    Core.Root({ component: RingCutController, scope: "page" }),
    Reports.KindView({ match: "ring-cut", component: RingCutKindView }),
  ],
} satisfies PluginDefinition;
