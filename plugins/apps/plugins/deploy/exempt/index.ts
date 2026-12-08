import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/analytics/plugins/dashboard/web/components/ranked-panel.tsx",
      "plugins/analytics/plugins/sessions/web/components/replay-player.tsx",
      "plugins/analytics/plugins/sessions/web/components/session-lane.tsx",
      "plugins/analytics/plugins/sessions/web/components/session-timeline.tsx",
      "plugins/analytics/plugins/sessions/web/components/sessions-section.tsx",
      "plugins/analytics/plugins/sessions/web/components/sessions-toolbar.tsx",
      "plugins/box-link/plugins/site-row/exhibits/internal/site-row-exhibit.tsx",
      "plugins/box-link/plugins/site-row/web/components/site-row.tsx",
      "plugins/deploy-history/web/components/activity-page.tsx",
      "plugins/deployments/web/components/site-banner.tsx",
      "plugins/deployments/web/components/site-card.tsx",
      "plugins/deployments/web/components/site-overview.tsx",
      "plugins/deployments/web/components/site-page.tsx",
      "plugins/deployments/web/components/sites-index.tsx",
      "plugins/health/web/components/verify-connection.tsx",
      "plugins/remote-deploy/web/components/site-parts.tsx",
      "plugins/servers/web/components/delete-server-dialog.tsx",
      "plugins/servers/web/components/server-create-form.tsx",
      "plugins/servers/web/components/server-header.tsx",
      "plugins/site-feeds/plugins/editor/web/components/feeds-page.tsx",
      "plugins/site-messages/plugins/mail-flow/exhibits/internal/email-row-exhibit.tsx",
      "plugins/ssh-setup/web/components/generate-key-step.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Every pane is on the pane part but the add-server form (inset document). The sites index, a site's page, a server's page, Feeds and Activity are on its page layout; their files still state their page header's own inset (Inset y=lg, t=xs b=lg, t=xs b=sm): content inside the pane. The other files state insets inside a pane or a card (the replay player's bars and step list, session rows, banners, dialogs, the add-server form's buttons, key setup) or on an exhibit stage. The servers list and the replay pane are on the pane part; the rest of the app is linted.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: ["plugins/deployments/web/components/site-card.tsx"],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "Opens a region of its own at a distance that is not its surface's, which its children read (rows that follow, a state on a hand-padded edge, a table that bleeds). No surface part states that distance; a padding class in its place would double a follower placed inside. Goes when the box is a surface (a card, a pane layout) or the parts export a region placement.",
  },
] satisfies Exemptions;
