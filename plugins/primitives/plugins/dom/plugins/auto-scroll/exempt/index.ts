import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "scroll-safety/no-adhoc-scroll-write",
    paths: [
      "web/scroll-owner.tsx",
      "web/scroll-to-bottom.ts",
      "web/scroll-child-into-view.ts",
      "web/scroll-chain-by.ts",
      "web/glide-scroll.ts",
      "web/use-edge-auto-scroll.ts",
      "web/restore-scroll-left.ts",
      "web/clone-with-scroll.ts",
      "web/browser-hold-release.tsx",
    ],
    kind: "sanctioned",
    reason:
      "The auto-scroll primitive's scroll funnels, file by file: the scroll owner (the one writer of an owned scroller's offset) and the navigations that announce themselves to it (scrollToBottom / scrollToTop, scrollChildIntoView, scrollChainBy, glideScroll, edge auto-scroll), the horizontal-only restoreScrollLeft, a clone's offsets (a stand-in no owner sees), and the document's own offset written back to end WebKit's fragment hold. Listed, not the whole web/ folder: a new file of this plugin writing scroll is a new writer beside the owner and must be named here.",
  },
  {
    rule: "scroll-safety/no-adhoc-overflow-anchor",
    paths: ["web/scroll-owner.tsx", "web/owner-anchored.tsx"],
    kind: "sanctioned",
    reason:
      "The scroll owner switches the browser's anchoring off while it holds a claim (and its end-room marker never anchors); OwnerAnchored is the one static opt-out, for a region whose rows the owner keeps by key.",
  },
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/use-edge-auto-scroll.ts", "web/use-sticky-scroll.ts"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — use-edge-auto-scroll.ts: useEdgeAutoScroll (unsupported syntax: Handle ??= operators in AssignmentExpression); use-sticky-scroll.ts: useStickyScroll (its hand-written memoization cannot be preserved).",
  },
] satisfies Exemptions;
