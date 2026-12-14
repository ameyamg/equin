import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    // The panes are `Part.Pane`s and the section cards `Part.Card`s: what is
    // listed is content inside them, which waits on the frozen content parts.
    paths: [
      "plugins/attempt-view/web/components/attempt-pane.tsx",
      "plugins/automations/web/components/prompt-section.tsx",
      "plugins/decisions/plugins/page-block/web/components/task-decisions-block.tsx",
      "plugins/decisions/web/components/submit-bar.tsx",
      "plugins/decisions/web/components/task-decisions-panel.tsx",
      "plugins/background-supervisors/plugins/pane/web/components/events-section.tsx",
      "plugins/background-supervisors/plugins/pane/web/components/role-detail.tsx",
      "plugins/background-supervisors/plugins/pane/web/components/setting-row.tsx",
      "plugins/task-description/web/components/description-view.tsx",
      "plugins/task-draft-form/web/components/chain-connector.tsx",
      "plugins/task-draft-form/web/components/task-draft-form.tsx",
      "plugins/task-events/web/components/task-events.tsx",
      "plugins/task-preprompt/web/components/preprompt-pill.tsx",
      "plugins/task-triage/web/components/triage-card.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content inside Tasks' panes and cards that still states its own insets (padding or margin classes, rail-*, <Inset>). The surfaces themselves are parts; the rest of the app is linted.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: [
      "plugins/background-supervisors/plugins/spend/web/components/spend.css",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "The spend breakdown's own stylesheet declares padding: content inside a pane, which the surfaces-only pilot left as written.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: ["plugins/attempt-view/web/components/attempt-pane.tsx"],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "Opens a region of its own at a distance that is not its surface's, which its children read (rows that follow, a state on a hand-padded edge, a table that bleeds). No surface part states that distance; a padding class in its place would double a follower placed inside. Goes when the box is a surface (a card, a pane layout) or the parts export a region placement.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: [
      "plugins/decisions/web/components/submit-bar.tsx",
      "plugins/decisions/web/components/task-decisions-panel.tsx",
    ],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "A strip in or beside a DataView that must stand on the list's gutter (a custom toolbar, a notice, a strip above the list): DataView hands feature code a raw band, and no surface part pays for it. Goes when DataView pays for its own slots, or when a part places a strip on the text edge without changing its block padding.",
  },
  {
    rule: "billing:no-undeclared-host",
    paths: ["machine/internal/repo-info.ts"],
    kind: "sanctioned",
    reason:
      "Builds the repository's github.com web address from the git remote, for links the user opens: never fetched.",
  },
  {
    rule: "css:no-hand-built-shape:grid",
    paths: [
      "plugins/background-supervisors/plugins/spend/web/components/spend.css",
    ],
    kind: "debt",
    task: "task-1797266004-jp6ny8",
    reason:
      "Hand-built grid in CSS that <Grid> (primitives/css/grid) draws; not yet moved onto it, or declared a local part naming what Grid lacks.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: ["plugins/attempt-view/web/components/attempt-pane.tsx"],
    kind: "debt",
    task: "task-1797266004-jp6ny8",
    reason:
      "Hand-built hover reveal (hidden at rest, shown on hover) that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
