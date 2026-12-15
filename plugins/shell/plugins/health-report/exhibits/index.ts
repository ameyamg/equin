import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the cause line formats its times with the user's date
// settings (config), which only the live app provides.
export default [
  appExhibit({
    id: "health-report/cause",
    label: "Health report: failures folded under a cause (offline)",
    home: "chrome",
    widths: [480],
    load: () => import("./internal/cause"),
  }),
];
