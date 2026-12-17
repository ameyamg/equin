import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { mailThreadPane, mailThreadsPane } from "./panes";
import {
  MailBundle,
  MailReaderNotes,
  MailSources,
  ThreadItemActions,
} from "./slots";
import { MailSidebar } from "./components/mail-sidebar";
import { MailViewsScope } from "./components/mail-views-scope";
import { MailShell } from "@plugins/apps/plugins/mail/plugins/shell/web";
import { ThreadsSource, threadsSource } from "./components/mail-screen";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { RowTriage } from "./components/thread-triage";

export { mailThreadPane } from "./panes";
export {
  MailBundle,
  MailReaderNotes,
  MailSources,
  ThreadItemActions,
  mailFoldKind,
  type MailBundleParts,
  type MailBundleProps,
  type MailFoldKind,
  type MailHostProps,
  type MailReaderNoteContribution,
  type MailReaderNoteProps,
} from "./slots";
export {
  bundleThreadsRead,
  threadSelection,
  useThreadMembers,
  type ThreadRowParts,
} from "./components/thread-members";
export { mailThreadsStepper } from "./internal/stepper";

export default {
  description:
    "Mail's index pane (/mail): one DataView over the live mail.threads window — rows are threads, newest first, grouped by received day, searched by the provider's own search (the query column) — whose views (one view list over the Mail surface's sources, MailSources: the threads, the default for every view naming none, and any other list of the same mail a plugin contributes — Upcoming, shown under the Inbox while Mail sorting is on) are the built-ins (Inbox, Sent, Drafts, Done, Spam, Trash: locked, copy-only, code-defined, the Inbox filter in one place for the boot preload), one per user label (a parent's includes its sub-labels) and the user's own saved views. The mail sidebar is the app shell's sidebar beside the columns (MailShell.Sidebar), reading the views MailViewsScope (a MailShell.Provider) holds above the app (DataViewViews): Compose, one drag-reorderable list of views (Spam and Trash folded under More), + New view, and the label tree. The toolbar is the search box with Filter and Display inside it, and the view's rules as chips while it is the user's own or edited. A refused window renders by its code: not connected draws the provider's connect surface. Triage: each row's hover actions (Lock, Label, ⋯ — Pin, Delete —, and Done — Restore in the trash, Not spam in spam, Move to Inbox elsewhere), checkbox selection with a bottom selection bar (Done, Label, Mark as read, Delete / Restore), the reader's bar (the same, its ⋯ menu also holding Mark as unread), a thread marked read when opened, undo toasts, and the keys j / k (next / previous thread), e (the primary action), # (delete) and / (search) — every op drawn at once on every view through the live row overlay and written through the cache. Labels: the shared tag picker over the account's labels (useMailLabelSource — create, nest, rename, recolour in the provider's palette, delete; no manual order or icons, which the provider has not) as the row, reader and selection bar's Label popover and as the sidebar's label tree, and the mailboxes field's options a tag forest (roles fixed) so the standard tags editor edits a thread's labels. One thread row everywhere: useThreadMembers (the row, avatar, Files cell, hover triage and reader link the thread list draws its own rows with), threadSelection (the bottom selection bar) and mailThreadsStepper (j / k) are what another list spreads into data-view list's members to draw the threads under its own rows (a parcel's, a trip's: bundleThreadsRead — a bundle's threads by parcel / trip, never spam or trash). The Inbox's bundles draw by kind through MailBundle (a dispatch slot keyed by mailFoldKind: Row, Leading, Body above the threads, Actions before the bundle's own), the bundle row when no kind contributes (a label, a built-in bundle); an open bundle's threads are always real rows of the list.",
  contributions: [
    Pane.Register({ pane: mailThreadsPane }),
    Pane.Register({ pane: mailThreadPane }),
    ThreadItemActions({ id: "triage", component: RowTriage }),
    MailShell.Provider({ id: "views", component: MailViewsScope }),
    MailShell.Sidebar({
      id: "views",
      title: "Mailboxes",
      icon: symbol("inbox"),
      component: MailSidebar,
      rail: "cells",
      // In the icon rail: the rows are nav Rows and the tag picker, the
      // rest says how it reads there with `rail:` (the prototype's 800px).
    }),
    MailSources({
      source: threadsSource,
      title: "Mail",
      icon: symbol("mail"),
      views: ["list", "table"],
      component: ThreadsSource,
    }),
  ],
  slots: {
    mail: mailThreadsPane,
    "mail-thread": mailThreadPane,
    "thread-actions": ThreadItemActions,
    sources: MailSources,
    bundle: MailBundle,
    "reader-notes": MailReaderNotes,
  },
} satisfies PluginDefinition;
