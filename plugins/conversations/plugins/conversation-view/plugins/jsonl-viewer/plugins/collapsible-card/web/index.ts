import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  CollapsibleCard,
  CardHeaderAction,
  TimelineLine,
  type CollapsibleCardProps,
} from "./components/collapsible-card";

export default {
  description:
    "Disclosure-card primitive: the whole header row is the toggle (no chevron; aria-expanded + an Expand/Collapse label carry the state), optional interactive sibling aside (never nested), and a collapsible body — a card with no body draws no toggle (a plain header line, no hover tint), never an Expand that opens nothing. One uniform chrome; semantic accents live in the label, the error flag, and the call-site className. Pure chrome — it depends on no domain component.",
  contributions: [],
} satisfies PluginDefinition;
