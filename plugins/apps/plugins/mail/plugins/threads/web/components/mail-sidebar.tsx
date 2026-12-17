import { useCallback, useMemo } from "react";
import { TagPickerPanel } from "@plugins/tag-tree/plugins/picker/web";
import {
  DataViewViewList,
  useDataViewViews,
  type ReadyViewModel,
} from "@plugins/primitives/plugins/data-view/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { fillClasses } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  DropdownMenuItem,
  SidebarRailCell,
  SidebarRailRule,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { useCollapsible } from "@plugins/primitives/plugins/collapsible/web";
import {
  ResourceError,
  ResourceErrorInline,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type {
  Mailbox,
  MailboxId,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  bundleOfView,
  labelOfView,
  labelViewId,
  MAIL_BUILT_IN_VIEWS,
  MAIL_TUCKED_VIEWS,
  MAIL_PENDING_VIEW,
  MAIL_UPCOMING_VIEW,
  MAIL_DELIVERIES_VIEW,
  MAIL_TRIPS_VIEW,
} from "../../core";
import { useUpcomingCount } from "../internal/upcoming-count";
import { useDeliveriesCount } from "../internal/deliveries-count";
import { useTripsCount } from "../internal/trips-count";
import { usePendingCount } from "../internal/pending-count";
import { useMailboxes, type MailboxesState } from "../internal/mailboxes";
import { THREADS_VIEW } from "../internal/threads-view";
import { useMailLabelSource } from "../internal/label-source";
import { ComposeButton } from "@plugins/apps/plugins/mail/plugins/compose/web";
import { mailAccountStatus } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { avatarColor } from "@plugins/apps/plugins/mail/plugins/avatars/core";
import { useConfig } from "@plugins/config_v2/web";
import { mailSortingConfig } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { LabelBundleToggle } from "./bundle-row";

const copyIcon = symbol("content-copy");
const expandIcon = symbol("expand-more");
const collapseIcon = symbol("expand-less");

/**
 * Mail's app sidebar (the app shell's, beside the columns — `MailShell.Sidebar`):
 * Compose, ONE list of views — the built-ins (Inbox,
 * Sent, Drafts, Done), the user's own views, then Spam and Trash (folded
 * under More until asked for — always last, whatever the order) and
 * "+ New view", all drag-reorderable — then the label tree, each label a
 * view, and the account at its foot. Reads and drives the Mail surface's
 * views as `MailViewsScope` holds them, so the sidebar IS the list's view
 * switcher.
 */
export function MailSidebar() {
  const viewModel = useDataViewViews(THREADS_VIEW);
  if (!viewModel.ready) {
    return viewModel.failure === null ? (
      <Loading variant="rows" count={8} />
    ) : (
      <ResourceErrorInline
        variant="block"
        subject="your views"
        error={viewModel.failure.error}
        refetch={viewModel.failure.refetch}
      />
    );
  }
  return <ReadySidebar viewModel={viewModel} />;
}

function ReadySidebar({ viewModel }: { viewModel: ReadyViewModel }) {
  const { state: mailboxes } = useMailboxes();
  const activeViewId = viewModel.activeId;
  const { drafts, setRenamingId, instances } = viewModel;
  // More shows Spam and Trash in their places: one trigger over one region
  // per tucked row (`parts`, keyed by view id). The active view is drawn
  // whatever More says, so it is no part of it.
  const tuckedIds = useMemo(
    () =>
      instances
        .map((r) => r.instance.id)
        .filter((id) => MAIL_TUCKED_VIEWS.has(id) && id !== activeViewId),
    [instances, activeViewId],
  );
  const more = useCollapsible({ parts: tuckedIds });

  const upcoming = useUpcomingCount();
  const deliveries = useDeliveriesCount();
  const trips = useTripsCount();
  const pending = usePendingCount();
  const countFor = useCallback(
    (id: string): number | undefined => {
      if (id === MAIL_UPCOMING_VIEW.id) return upcoming;
      if (id === MAIL_DELIVERIES_VIEW.id) return deliveries;
      if (id === MAIL_TRIPS_VIEW.id) return trips;
      if (id === MAIL_PENDING_VIEW.id) return pending;
      if (mailboxes.kind !== "ready") return undefined;
      const view = MAIL_BUILT_IN_VIEWS.find((v) => v.id === id);
      if (view?.count == null) return undefined;
      const counts = mailboxes.byId.get(view.count.mailbox)?.counts;
      if (counts == null) return undefined;
      const n = view.count.of === "unread" ? counts.unread : counts.threads;
      return n === 0 ? undefined : n;
    },
    [mailboxes, upcoming, deliveries, trips, pending],
  );
  // The label views are the label tree; the bundle views their own section.
  const include = useCallback(
    (v: { id: string }) =>
      labelOfView(v.id) === null && bundleOfView(v.id) === null,
    [],
  );
  const includeBundles = useCallback(
    (v: { id: string }) => bundleOfView(v.id) !== null,
    [],
  );
  const hasBundles = instances.some(
    (r) => bundleOfView(r.instance.id) !== null,
  );
  // Spam and Trash: listed last, folded under More until asked for.
  const { partProps } = more;
  const tucked = useMemo(
    () => ({
      has: (v: { id: string }) => MAIL_TUCKED_VIEWS.has(v.id),
      fold: partProps,
    }),
    [partProps],
  );
  if (drafts === null) {
    throw new Error(
      "MailSidebar: the Mail surface drafts its view edits (viewEdits), so built-in views have working copies",
    );
  }
  // "+ New view": the active view's filter as a view of the user's own,
  // named for renaming.
  const newView = () => {
    const id = drafts.saveAsNew(activeViewId, { name: "New view" });
    setRenamingId(id);
  };

  return (
    // The rest of the sidebar's column under the shell's brand (its one
    // header row — the active view shows as the highlighted row, its edits
    // as the row's dot): the views scroll, Compose and the account stay.
    <Stack gap="none" className={`${fillClasses("y")} text-sidebar-foreground`}>
      {/* In the sidebar's icon rail (the prototype's 800px) Compose is its
          pen, the rows their glyphs, the headings hairlines and the account
          its avatar — each a rail cell, placed by the rail — and the shell
          peeks the full sidebar on hover. */}
      <Inset l="smd" r="smd" y="smd" className={rigidClass()}>
        <ComposeButton className="w-full" />
      </Inset>
      <Scroll fill own className="pr-smd pb-lg">
        <Stack gap="none">
          <DataViewViewList
            surface={THREADS_VIEW}
            newLabel="New view"
            onNew={newView}
            include={include}
            tucked={tucked}
            countFor={countFor}
          />
          <Row
            size="nav"
            // The rail lists places to go; More is the full sidebar's.
            rail="none"
            className="rounded-nav-row"
            icon={<Icon icon={more.open ? collapseIcon : expandIcon} />}
            {...more.triggerControlProps}
          >
            <Text variant="label" tone="faint">
              {more.open ? "Less" : "More"}
            </Text>
          </Row>
          {hasBundles ? (
            <>
              {/* The Bundles: each built-in bundle as a view of the Inbox's
                  mail in it — Other too, to review what fits none. */}
              <SectionHeading>Bundles</SectionHeading>
              <DataViewViewList
                surface={THREADS_VIEW}
                include={includeBundles}
                countFor={noCount}
              />
            </>
          ) : null}
          <SectionHeading>Labels</SectionHeading>
          <Labels mailboxes={mailboxes} viewModel={viewModel} />
        </Stack>
      </Scroll>
      <AccountFooter />
    </Stack>
  );
}

/**
 * A bundle row carries no count: a bundle's size is no mailbox's count, and
 * the sidebar sits outside the DataView, so it has no rows to count (a
 * count of the loaded window only would be wrong as soon as it grows).
 */
function noCount(): undefined {
  return undefined;
}

/** A sidebar section's heading (Bundles, Labels); in the icon rail, a hairline. */
function SectionHeading({ children }: { children: string }) {
  return (
    <>
      <Line className="px-sidebar-row pt-lg pb-xs">
        <Text as="h2" variant="caption" tone="faint" className="font-medium">
          {children}
        </Text>
      </Line>
      <SidebarRailRule />
    </>
  );
}

/** The sidebar's foot (the prototype's): the account mail is read and sent as — its initial and address. */
function AccountFooter() {
  const status = useLive(mailAccountStatus);
  // Loading or failed: the list says why; the foot waits.
  if (status.status === "loading" || status.status === "error") return null;
  if (status.data.kind === "none") return null;
  const address = status.data.address;
  return (
    // In the icon rail, the avatar alone, in a rail cell.
    <Line
      className={`h-12 gap-smd px-sidebar-row pr-smd ${rigidClass()}`}
      title={address}
    >
      <SidebarRailCell>
        <Center
          axis="both"
          aria-hidden
          className={`size-6 rounded-full ${rigidClass()}`}
          style={{ background: avatarColor(address) }}
        >
          <Text variant="caption" className="font-label-strong text-white">
            {address.slice(0, 1).toUpperCase()}
          </Text>
        </Center>
      </SidebarRailCell>
      <Text variant="caption" tone="faint" className="truncate">
        {address}
      </Text>
    </Line>
  );
}

/**
 * The labels part: the tree once read, loading rows until then, and a failed
 * read in place — but a refusal (not connected, offline) says nothing here:
 * the list says it, with its fix.
 */
function Labels({
  mailboxes,
  viewModel,
}: {
  mailboxes: MailboxesState;
  viewModel: ReadyViewModel;
}) {
  switch (mailboxes.kind) {
    case "loading":
      return <Loading variant="rows" count={4} />;
    case "failed":
      return mailboxes.error instanceof ResourceError &&
        mailboxes.error.kind === "refused" ? null : (
        <ResourceErrorInline
          variant="block"
          subject="your labels"
          error={mailboxes.error}
          refetch={mailboxes.refetch}
        />
      );
    case "ready":
      return (
        <LabelTree
          mailboxes={mailboxes.mailboxes}
          state={mailboxes}
          viewModel={viewModel}
        />
      );
  }
}

/**
 * The user's labels as their `/` tree, each a view: the shared tag picker's
 * tree (`TagPickerPanel` over `useMailLabelSource`) — a click opens the
 * label's view (highlighted while open), ＋ adds a sub-label, double-click
 * renames, drag nests, ⋯ renames, recolours (the provider's palette), moves
 * out, deletes or duplicates the view, and "New label" at the foot. Each
 * label's own unread count beside it — a folded one's, the total under it
 * (the prototype's). Every label wears a full dot of its colour.
 */
function LabelTree({
  mailboxes,
  state,
  viewModel,
}: {
  mailboxes: readonly Mailbox[];
  state: MailboxesState;
  viewModel: ReadyViewModel;
}) {
  const activeViewId = viewModel.activeId;
  const { enabled: sorting } = useConfig(mailSortingConfig);
  const source = useMailLabelSource();
  const active = labelOfView(activeViewId);
  const selected = useMemo(() => (active === null ? [] : [active]), [active]);
  const unread = useMemo(
    () =>
      new Map(
        mailboxes.flatMap((m) =>
          m.counts !== null && m.counts.unread > 0
            ? [[m.id as string, m.counts.unread] as const]
            : [],
        ),
      ),
    [mailboxes],
  );
  switch (source.read.status) {
    case "loading":
      return <Loading variant="rows" count={4} />;
    case "error":
      return <Text tone="destructive">{source.read.error.message}</Text>;
    case "ready":
      break;
  }
  return (
    <TagPickerPanel
      tags={source.read.data.tags}
      writes={source.writes}
      abilities={source.read.data.abilities}
      noun="label"
      search={false}
      indicator="none"
      autoFocus={false}
      pickCreated={false}
      counts={unread}
      countsOf="own"
      marks="flat"
      fadeEmpty={false}
      selected={selected}
      rowMenuExtra={(tag) => (
        <>
          {sorting ? (
            <LabelBundleToggle label={tag.id} mailboxes={state} />
          ) : null}
          <DropdownMenuItem
            onClick={() =>
              viewModel.actions.duplicateView(labelViewId(tag.id as MailboxId))
            }
          >
            <Icon icon={copyIcon} className="size-4" />
            Duplicate view
          </DropdownMenuItem>
        </>
      )}
      onPick={(id) => {
        if (id !== null) viewModel.setActiveView(labelViewId(id as MailboxId));
      }}
    />
  );
}
