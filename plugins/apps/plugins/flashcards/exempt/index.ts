import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "css:no-hand-built-shape:hover-reveal",
    paths: ["plugins/generate/web/components/generate-more.css"],
    kind: "debt",
    task: "task-1797266008-wnnh0c",
    reason:
      "Hand-built hover reveal in CSS that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
