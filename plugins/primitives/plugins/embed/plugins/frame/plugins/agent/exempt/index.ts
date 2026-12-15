import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "scroll-safety/no-adhoc-scroll-write",
    paths: ["core/frame-agent.ts"],
    kind: "sanctioned",
    reason:
      "The frame agent runs inside a content document on another origin — serialized into it, importing nothing — and restores that document's own scroll offsets when the canvas reloads a prototype (what auto-scroll's document-scroll carry did while the frame was same-origin). It cannot reach the scroll-owning primitive from there.",
  },
  {
    rule: "dom-access-safety/no-root-style-write",
    paths: ["core/frame-agent.ts"],
    kind: "sanctioned",
    reason:
      "The frame agent sets the prototype's own option vars and screen height on the root of the prototype's document (a small cross-origin frame, not the app's page) — that root is the documented place a prototype's CSS reads its `var(--<option>)` from.",
  },
  {
    rule: "css-var-safety/no-raw-css-var-write",
    paths: ["core/frame-agent.ts"],
    kind: "sanctioned",
    reason:
      "The frame agent is serialized into the content document and imports nothing, so it cannot reach defineScriptVar; and setVars writes vars the caller names (a prototype's own options), which no declaration can know. Every write lands on the prototype document's root, where its whole document reads them inherited — subtree is the only right reach there anyway.",
  },
  {
    rule: "pane/no-raw-location-path",
    paths: ["core/frame-agent.ts"],
    kind: "sanctioned",
    reason:
      "No flaw: the frame agent reports its own content document's location (pathname, search, hash) to the parent when an element is picked in it, as data naming that document — never as a route or history URL. It runs serialized inside the content document and imports nothing, so pane's currentRoutePath (the app's own route reader) is neither reachable nor meaningful there.",
  },
] satisfies Exemptions;
