import { useMemo, type ReactNode } from "react";
import { DataViewViews } from "@plugins/primitives/plugins/data-view/web";
import type { DataViewLockedView } from "@plugins/primitives/plugins/data-view/core";
import { useConfigResult } from "@plugins/config_v2/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { mailSortingConfig } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { Mailbox } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  bundleOfView,
  labelOfView,
  labelView,
  MAIL_BUILT_IN_VIEWS,
  MAIL_BUNDLE_VIEWS,
  MAIL_DELIVERIES_VIEW,
  MAIL_INBOX_VIEW,
  MAIL_INBOX_VIEW_SORTED,
  MAIL_PENDING_VIEW,
  MAIL_THREADS_SOURCE,
  MAIL_TRIPS_VIEW,
  MAIL_UPCOMING_VIEW,
} from "../../core";
import { useMailboxes, userLabels } from "../internal/mailboxes";
import { THREADS_VIEW } from "../internal/threads-view";
import { mailThreadsPane } from "../panes";
import { MailSources } from "../slots";

/** The built-ins as the DataView takes them (their sidebar counts stay here). */
const BUILT_IN_VIEWS: readonly DataViewLockedView[] = MAIL_BUILT_IN_VIEWS.map(
  ({ count: _count, ...view }) => view,
);

const withoutCount = ({
  count: _count,
  ...view
}: (typeof MAIL_BUILT_IN_VIEWS)[number]): DataViewLockedView => view;

/**
 * The same while Mail sorting is on: the Inbox folds into bundles,
 * Upcoming, Deliveries, Trips and Pending (every mail still in the sort queue)
 * join right after it, and each built-in bundle is a view of its own (the sidebar's Bundles).
 */
const BUILT_IN_VIEWS_SORTING: readonly DataViewLockedView[] = [
  withoutCount(MAIL_INBOX_VIEW_SORTED),
  withoutCount(MAIL_UPCOMING_VIEW),
  withoutCount(MAIL_DELIVERIES_VIEW),
  withoutCount(MAIL_TRIPS_VIEW),
  withoutCount(MAIL_PENDING_VIEW),
  ...BUILT_IN_VIEWS.slice(1),
  ...MAIL_BUNDLE_VIEWS.map(withoutCount),
];

/** The Mail sorting switch as the scope reads it: on, off, or not known yet. */
type SortingSwitch = boolean | "loading";

/**
 * The Mail surface's views, held above the whole app (`DataViewViews`): the
 * app sidebar lists them and the threads list (the index pane) shows the
 * active one — one model, its active view the index pane's
 * `;view.mail.threads`. The locked views are the built-ins (the sorting
 * set while Mail sorting is on) and one per user label.
 *
 * A view the URL names that waits on a read (a label view on the labels,
 * Upcoming and Pending on the sorting switch) holds the views not ready
 * until it lands, rather than resolve to the Inbox and rewrite the address.
 */
export function MailViewsScope({ children }: { children: ReactNode }) {
  const { state: mailboxes } = useMailboxes();
  // A failed read of the switch fails the app, as `useConfig` would.
  const sorting = foldResource(useConfigResult(mailSortingConfig), {
    loading: (): SortingSwitch => "loading",
    error: (err): SortingSwitch => {
      throw err;
    },
    ready: (c): SortingSwitch => c.enabled,
  });
  // The label views change only when a label does (name, nesting, colour) —
  // never with its counts, which move with every read mail.
  const labelsKey =
    mailboxes.kind === "ready" ? labelViewsKey(mailboxes.mailboxes) : null;
  const lockedViews = useMemo((): readonly DataViewLockedView[] => {
    const builtIns = sorting === true ? BUILT_IN_VIEWS_SORTING : BUILT_IN_VIEWS;
    if (labelsKey === null) return builtIns;
    const all = JSON.parse(labelsKey) as Mailbox[];
    return [
      ...builtIns,
      ...userLabels(all).map((label) => labelView(label, all)),
    ];
  }, [labelsKey, sorting]);
  const viewEdits = useMemo(
    () => ({ mode: "draft" as const, locked: lockedViews }),
    [lockedViews],
  );

  const viewParam = mailThreadsPane.useIndexViewParam(THREADS_VIEW);
  const named = viewParam.value;
  const namedId = named?.split("~")[0] ?? MAIL_INBOX_VIEW.id;
  const ready = !(
    (labelOfView(namedId) !== null && mailboxes.kind === "loading") ||
    ((namedId === MAIL_UPCOMING_VIEW.id ||
      namedId === MAIL_DELIVERIES_VIEW.id ||
      namedId === MAIL_TRIPS_VIEW.id ||
      namedId === MAIL_PENDING_VIEW.id ||
      bundleOfView(namedId) !== null) &&
      sorting === "loading")
  );

  return (
    <DataViewViews
      storageKey={THREADS_VIEW}
      viewParam={viewParam}
      sources={MailSources}
      defaultSource={MAIL_THREADS_SOURCE}
      defaultView={MAIL_INBOX_VIEW.id}
      // Mail opens on the Inbox, never on the last view picked here.
      rememberView={false}
      viewEdits={viewEdits}
      ready={ready}
    >
      {children}
    </DataViewViews>
  );
}

/** What defines the label views, as one comparable string (counts left out). */
function labelViewsKey(mailboxes: readonly Mailbox[]): string {
  return JSON.stringify(mailboxes.map((m) => ({ ...m, counts: null })));
}
