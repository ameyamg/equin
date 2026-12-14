import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "page-hosts-on-demand",
    paths: ["web/index.ts"],
    kind: "sanctioned",
    reason:
      "Absent from the standalone website's page: it holds build only on demand, inside the live demo, whose deployment description is the demo host's — so there is no served site build for the update policy (UpdatePolicyRoot) to compare this page against. A public site page never carried the Build tray or its Reload either; an old site page whose files are gone is the boot-failure screen's (web-core index.html reloads it when the served import map changed).",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "exhibits/internal/update-pill.tsx",
      "plugins/build-logs/web/components/build-log-section.tsx",
      "plugins/deployment/web/internal/deployment-chain.tsx",
      "web/components/build-popover-content.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content that still states its own insets (padding classes, rail-*): the deployment chain and the controls strip above the build history, the toolbar popover, a log section, an exhibit stage. Both Build panes are on the pane part; the rest of the app is linted.",
  },
  {
    rule: "e2e-harness/no-request-interception",
    paths: ["e2e/stale-tab-reload.ts"],
    kind: "sanctioned",
    reason:
      "Breaks one plugin's chunk on purpose: the subject is how a stale tab handles a plugin that really fails to load (the Reload offer), which no forced read can stage.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: [
      "plugins/deployment/web/internal/deployment-chain.tsx",
      "web/components/build-popover-content.tsx",
    ],
    kind: "debt",
    task: "task-1797255882-t7oywu",
    reason:
      "The build popover stands on the panel part; its controls strip and the deployment chain are also drawn in the Builds pane, where they pay the pane's edge by hand (the rail's follow class, which reads the part's owed distance: 0 in the popover). Goes with the last feature uses of the rail.",
  },
] satisfies Exemptions;
