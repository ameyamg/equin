import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/components/source-nav-count.tsx"],
    kind: "sanctioned",
    reason:
      "SourceNavCount calls a nav entry's count source, a hook carried as a value: an entry is declared as data, so the hook is all it can hand over. No flaw: the leaf holds only the call; what it draws is LiveNavCount, compiled.",
  },
] satisfies Exemptions;
