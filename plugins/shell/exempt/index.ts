import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/global-action-bar/web/components/global-action-bar.tsx",
      "plugins/health-report/web/components/health-row.tsx",
      "plugins/notifications/plugins/native/web/components/native-notifications.tsx",
      "plugins/notifications/web/components/bell-button.tsx",
      "plugins/notifications/web/components/notification-view.tsx",
      "plugins/notifications/web/components/notifications-panel.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content that still states its own insets: the global action bar, a health row, the bell popover's panel and rows, the native-notifications prompt. The Notifications pane is on the pane part (layout fill, rollout batch 5). The rest of the plugin is linted.",
  },
] satisfies Exemptions;
