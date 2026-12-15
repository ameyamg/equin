import type { ReactNode } from "react";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { MAIL_BUNDLES } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import {
  CHECK_TARGETS,
  checkNumbers,
  meets,
  share,
  type CheckTargetId,
  type Ratio,
  type SortReviewRow,
} from "../../core";

const BUNDLE_LABELS = new Map(MAIL_BUNDLES.map((b) => [b.id, b.label]));

function pct(r: Ratio): string {
  const s = share(r);
  return s === null ? "—" : `${Math.round(s * 1000) / 10}% (${r.n}/${r.of})`;
}

function Measure({
  label,
  ratio,
  target,
}: {
  label: string;
  ratio: Ratio;
  target: CheckTargetId;
}): ReactNode {
  const met = meets(ratio, target);
  return (
    <Stack gap="none">
      <Text>{label}</Text>
      <Text
        tone={met === null ? "faint" : met ? "primary" : "destructive"}
        className="tabular-nums"
      >
        {pct(ratio)} · target ≥ {CHECK_TARGETS[target] * 100}%
        {met === null ? " (not measured yet)" : met ? " · meets" : " · misses"}
      </Text>
    </Stack>
  );
}

/**
 * The checked messages' numbers against the targets (design §5): what the
 * Inbox's bundles wait on. Per bundle and per decider (the model; past
 * sorts drawn before 2026-12-15 may say rule or memo).
 */
export function CheckNumbersPanel({
  rows,
}: {
  rows: readonly SortReviewRow[];
}): ReactNode {
  const n = checkNumbers(
    rows.flatMap((r) =>
      r.bundle === null || r.needs === null
        ? []
        : [
            {
              sortBundle: r.sortBundle,
              sortNeeds: r.sortNeeds,
              sortBy: r.sortBy,
              hasFact: r.factText !== null,
              bundle: r.bundle,
              needs: r.needs,
              factOk: r.factOk,
            },
          ],
    ),
  );
  if (n.checked === 0) return null;
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Text variant="label">Targets ({n.checked} checked)</Text>
        <Measure
          label="Needs you, not hidden (≤ 5% hidden)"
          ratio={n.needsRecall}
          target="needsRecall"
        />
        <Measure
          label="Shown as needing you, and does"
          ratio={n.needsPrecision}
          target="needsPrecision"
        />
        <Measure
          label="Bundle right"
          ratio={n.bundleAccuracy}
          target="bundleAccuracy"
        />
        <Measure
          label="Fact exactly right (date, amount, code)"
          ratio={n.factExact}
          target="factExact"
        />
      </Stack>
      <Stack gap="xs">
        <Text variant="label">Per bundle — precision / recall</Text>
        {n.perBundle.map((b) => (
          <Cluster key={b.bundle} gap="sm">
            <Text>{BUNDLE_LABELS.get(b.bundle)}</Text>
            <Text className="tabular-nums">
              {pct(b.precision)} / {pct(b.recall)}
            </Text>
          </Cluster>
        ))}
      </Stack>
      <Stack gap="xs">
        <Text variant="label">
          Per decider — bundle right / needs you not hidden / wrongly needs you
          / fact right
        </Text>
        {n.perBy.map((b) => (
          <Cluster key={b.by} gap="sm">
            <Text>{b.by}</Text>
            <Text className="tabular-nums">
              {pct(b.bundleAccuracy)} / {pct(b.needsRecall)} / {b.needsWrong} /{" "}
              {pct(b.factExact)}
            </Text>
          </Cluster>
        ))}
      </Stack>
    </Stack>
  );
}
