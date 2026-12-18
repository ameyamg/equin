import { useState, type ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { matchResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import {
  Button,
  ButtonGroup,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { ThreadReader } from "@plugins/apps/plugins/mail/plugins/reader/web";
import {
  MAIL_BUNDLES,
  type MailBundleId,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  mailSortSample,
  reviewSortSample,
  type SortReviewRow,
} from "../../core";
import { sortingCheckMessagePane } from "../panes";

const BUNDLE_LABELS = new Map(MAIL_BUNDLES.map((b) => [b.id, b.label]));

/**
 * One sampled message: its sort (as drawn) set out as the answer to give —
 * the bundle, whether it needs the user, whether its fact is exactly right
 * — pre-filled with the sorter's, so a right sort is one click; the mail
 * itself is read below. Confirming opens the next unchecked message.
 */
export function MessageCheck({ messageId }: { messageId: string }): ReactNode {
  const sample = useLive(mailSortSample);
  return matchResource(sample, {
    loading: () => <Loading variant="rows" count={6} />,
    error: (e) => {
      throw e;
    },
    ready: (rows) => {
      // The pane's resolve guard answered absence before this renders.
      const row = rows.find((r) => r.id === messageId);
      // Keyed: another message starts from its own sort.
      return row === undefined ? null : (
        <CheckForm key={row.id} row={row} rows={rows} />
      );
    },
  });
}

function Choice<T extends string | boolean>({
  value,
  options,
  onChange,
  wrap = false,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  /** Separate buttons that wrap (a long list in a narrow column), not one joined group. */
  wrap?: boolean;
}): ReactNode {
  const Group = wrap ? WrapGroup : ButtonGroup;
  return (
    <Group>
      {options.map((o) => (
        <Button
          key={String(o.value)}
          variant="outline"
          pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </Button>
      ))}
    </Group>
  );
}

function WrapGroup({ children }: { children: ReactNode }): ReactNode {
  return <Cluster gap="xs">{children}</Cluster>;
}

const YES_NO = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
] as const;

function CheckForm({
  row,
  rows,
}: {
  row: SortReviewRow;
  rows: readonly SortReviewRow[];
}): ReactNode {
  const [bundle, setBundle] = useState<MailBundleId>(
    (row.bundle ?? row.sortBundle) as MailBundleId,
  );
  const [needs, setNeeds] = useState<boolean>(row.needs ?? row.sortNeeds);
  const hasFact = row.factText !== null;
  const [factOk, setFactOk] = useState<boolean>(row.factOk ?? true);
  const review = useEndpointMutation(reviewSortSample);
  const openPane = useOpenPane();
  const sortLine = `${BUNDLE_LABELS.get(row.sortBundle as MailBundleId) ?? row.sortBundle}${row.sortNeeds ? ", needs you" : ""} — by ${row.sortBy}${row.sortRule === null ? "" : ` (${row.sortRule})`}`;
  const corrected =
    bundle !== row.sortBundle ||
    needs !== row.sortNeeds ||
    (hasFact && !factOk);
  const confirm = async () => {
    await review.mutateAsync({
      body: { id: row.id, bundle, needs, factOk: hasFact ? factOk : null },
    });
    // The next unchecked one below this, else from the top.
    const at = rows.findIndex((r) => r.id === row.id);
    const next =
      rows.slice(at + 1).find((r) => r.reviewedAt === null) ??
      rows.find((r) => r.reviewedAt === null && r.id !== row.id);
    if (next)
      openPane(
        sortingCheckMessagePane,
        { messageId: next.id },
        { mode: "swap" },
      );
  };
  return (
    <>
      <Stack gap="none">
        <Inset x="xl" y="md">
          <Stack gap="md">
            <Text tone="faint">
              Sorted as {sortLine}
              {row.reviewedAt !== null ? " · checked" : ""}
            </Text>
            <Stack gap="xs">
              <Text variant="label">Bundle</Text>
              <Choice
                wrap
                value={bundle}
                options={MAIL_BUNDLES.map((b) => ({
                  value: b.id,
                  label: b.label,
                }))}
                onChange={setBundle}
              />
            </Stack>
            <Cluster gap="lg">
              <Stack gap="xs">
                <Text variant="label">Needs you</Text>
                <Choice value={needs} options={YES_NO} onChange={setNeeds} />
              </Stack>
              {hasFact && (
                <Stack gap="xs">
                  <Text variant="label">Fact exactly right</Text>
                  <Choice
                    value={factOk}
                    options={YES_NO}
                    onChange={setFactOk}
                  />
                </Stack>
              )}
            </Cluster>
            {hasFact && <Text className="tabular-nums">{row.factText}</Text>}
            <Cluster gap="sm">
              <Button onClick={confirm}>
                {corrected ? "Save correction" : "Right"}
              </Button>
            </Cluster>
          </Stack>
        </Inset>
        <ThreadReader threadId={row.threadId} />
      </Stack>
    </>
  );
}
