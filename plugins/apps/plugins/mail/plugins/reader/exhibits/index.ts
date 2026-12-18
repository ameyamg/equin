import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";
import { mailApp } from "@plugins/apps/plugins/mail/plugins/shell/core";

// An app exhibit: the reader's messages read the account status, avatars and
// the date format from the running app. The thread itself is static (no
// account, no mailbox); opening and folding are the reader's own state.
export default [
  appExhibit({
    id: "mail/thread",
    label: "Mail thread: five text messages, the first folded and long",
    home: mailApp,
    widths: [640, 1100],
    load: () => import("./internal/thread"),
  }),
  appExhibit({
    id: "mail/thread-html",
    label: "Mail thread: one HTML message several screens tall (a framed body)",
    home: mailApp,
    widths: [640, 1100],
    load: () => import("./internal/html-thread"),
  }),
  appExhibit({
    id: "mail/thread-quoted",
    label:
      "Mail thread: a short HTML reply whose quoted history folds behind …",
    home: mailApp,
    widths: [640, 1100],
    load: () => import("./internal/quoted-thread"),
  }),
  appExhibit({
    id: "mail/thread-quoted-long",
    label:
      "Mail thread: an HTML reply with folded quoted history under long messages (the pane scrolls)",
    home: mailApp,
    widths: [640, 1100],
    load: () => import("./internal/quoted-thread-long"),
  }),
  appExhibit({
    id: "mail/thread-quoted-text",
    label:
      "Mail thread: a short plain-text reply whose > quoted history folds behind …",
    home: mailApp,
    widths: [640, 1100],
    load: () => import("./internal/quoted-text-thread"),
  }),
];
