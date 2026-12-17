import type { ReactNode } from "react";
import {
  defineRoute,
  Pane,
  PaneChrome,
  resolveFrom,
  type ResolveResult,
} from "@plugins/primitives/plugins/pane/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { mailApp } from "@plugins/apps/plugins/mail/plugins/shell/core";
import { mailSortSample } from "../core";
import { SortingCheck } from "./components/sorting-check";
import { MessageCheck } from "./components/message-check";

// The sorting check's two panes (Mail v2 design §5): the sample with its
// numbers (`/mail/sorting-check`), and one sampled message open beside it —
// the sort to confirm or correct over the mail itself
// (`/mail/sorting-check/check/<message id>`).

const sortingCheckRoute = defineRoute({
  id: "mail-sorting-check",
  segment: "sorting-check",
});

const sortingCheckMessageRoute = defineRoute({
  id: "mail-sorting-check-message",
  segment: "check/:messageId",
  parent: sortingCheckRoute,
});

export const sortingCheckPane = Pane.define({
  title: "Sorting check",
  route: sortingCheckRoute,
  app: mailApp,
  component: SortingCheckPaneView,
});

function SortingCheckPaneView(): ReactNode {
  return (
    <PaneChrome pane={sortingCheckPane} layout="fill" ownScroll>
      <SortingCheck />
    </PaneChrome>
  );
}

function useResolveSampled({
  messageId,
}: {
  messageId: string;
}): ResolveResult {
  return resolveFrom(useLive(mailSortSample), (rows) =>
    rows.some((r) => r.id === messageId),
  );
}

function useSampledTitle({
  messageId,
}: {
  messageId: string;
}): string | undefined {
  const read = useLive(mailSortSample);
  // Loading or failed: the pane's own body says which; the title waits.
  if (read.status === "loading" || read.status === "error") return undefined;
  const row = read.data.find((r) => r.id === messageId);
  return row === undefined
    ? undefined
    : row.subject === ""
      ? "(no subject)"
      : row.subject;
}

export const sortingCheckMessagePane = Pane.define({
  route: sortingCheckMessageRoute,
  app: mailApp,
  useResolve: useResolveSampled,
  title: { useText: useSampledTitle, fallback: "Checking a message" },
  component: MessageCheckPaneView,
});

function MessageCheckPaneView(): ReactNode {
  const { messageId } = sortingCheckMessagePane.useParams();
  return (
    <PaneChrome pane={sortingCheckMessagePane} layout="fill">
      <MessageCheck messageId={messageId} />
    </PaneChrome>
  );
}
