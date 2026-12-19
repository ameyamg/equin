import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the rows format their times with the user's date settings
// and draw the asking conversation's chip, which only the live app provides.
// Grants live on main only, so this is where the rows are seen on a worktree.
export default [
  appExhibit({
    id: "privileged-access/health-rows",
    label:
      "Health report: privileged windows (requests waiting, a window open)",
    home: "chrome",
    widths: [400],
    load: () => import("./internal/health-rows"),
  }),
];
