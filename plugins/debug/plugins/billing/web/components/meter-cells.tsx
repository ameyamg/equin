import type { ReactElement } from "react";
import { formatMoney } from "@plugins/integrations/plugins/billing/core";
import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import { Meter } from "@plugins/primitives/plugins/css/plugins/meter/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { StatusDot } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { WithTooltip } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  formatDay,
  meterTone,
  num,
  SOURCE_HINT,
  SOURCE_LABEL,
  type BillingItem,
} from "../internal/present";

/**
 * A meter's reading on its row: the number that matters and, where the
 * reading has an edge, the bar filling towards it.
 */
export function MeterCell({ item }: { item: BillingItem }): ReactElement {
  if (item.state.kind === "never-entered")
    return (
      <Text variant="caption" tone="muted">
        Not entered yet
      </Text>
    );
  if (item.state.kind === "not-held")
    return (
      <Text variant="caption" tone="faint">
        You don't have this
      </Text>
    );
  const r = item.state.reading;
  const tone = meterTone(item.status);
  switch (r.kind) {
    case "quota": {
      if (r.limit === 0)
        return (
          <Text variant="count">
            {num(r.used)} <Text tone="muted">{r.unit} · switched off</Text>
          </Text>
        );
      const share = r.used / r.limit;
      return (
        <Stack gap="2xs">
          <Stack direction="row" gap="sm" justify="between">
            <Text variant="count">
              {num(r.used)}{" "}
              <Text tone="muted">
                / {num(r.limit)} {r.unit}
              </Text>
            </Text>
            <Text variant="count" tone="muted">
              {Math.round(share * 100)}%
            </Text>
          </Stack>
          <Meter
            value={share}
            tone={tone}
            label={`${num(r.used)} of ${num(r.limit)} ${r.unit}`}
          />
        </Stack>
      );
    }
    case "plan":
      return (
        <Stack gap="2xs">
          <Text variant="count">
            {formatMoney(r.price)} <Text tone="muted">/ {r.per}</Text>
          </Text>
          {r.extra !== null && (
            <Meter
              value={r.extra.used / r.extra.limit}
              tone={tone}
              label={`${num(r.extra.used)} of ${num(r.extra.limit)} ${r.extra.unit}`}
            />
          )}
        </Stack>
      );
    case "balance":
      return (
        <Stack gap="2xs">
          <Stack direction="row" gap="sm" justify="between">
            <Text variant="count">
              {formatMoney(r.left)} <Text tone="muted">left</Text>
            </Text>
            <Text variant="count" tone="muted">
              of {formatMoney(r.total)}
            </Text>
          </Stack>
          <Meter
            value={r.total.micros > 0 ? r.left.micros / r.total.micros : 0}
            tone={item.status === "ok" ? "success" : tone}
            label={`${formatMoney(r.left)} left of ${formatMoney(r.total)}`}
          />
        </Stack>
      );
    case "spend":
      return (
        <Stack gap="2xs">
          <Stack direction="row" gap="sm" justify="between">
            <Text variant="count">{formatMoney(r.amount)}</Text>
            {r.budget !== null && (
              <Text variant="count" tone="muted">
                of {formatMoney(r.budget)}
              </Text>
            )}
          </Stack>
          {r.budget !== null && r.budget.micros > 0 && (
            <Meter
              value={r.amount.micros / r.budget.micros}
              tone={tone}
              label={`${formatMoney(r.amount)} of ${formatMoney(r.budget)}`}
            />
          )}
        </Stack>
      );
    default:
      return r satisfies never;
  }
}

/** When the reading next changes by itself (resets, renews, expires). */
export function WhenCell({
  item,
  now,
  dates,
}: {
  item: BillingItem;
  now: Date;
  dates: DateFormatter;
}): ReactElement | null {
  if (item.state.kind !== "reading") return null;
  const r = item.state.reading;
  if (r.kind === "spend")
    return (
      <Text variant="caption" tone="muted">
        This period so far
      </Text>
    );
  const at =
    r.kind === "quota"
      ? r.resetsAt
      : r.kind === "plan"
        ? r.renewsAt
        : r.expiresAt;
  const verb =
    r.kind === "quota" ? "Resets" : r.kind === "plan" ? "Renews" : "Expires";
  if (at === null)
    return (
      <Text variant="caption" tone="muted">
        {r.kind === "balance"
          ? "No expiry"
          : r.kind === "quota"
            ? "Never resets"
            : "No renewal date"}
      </Text>
    );
  return (
    <Text variant="caption" tone="muted">
      {verb} <Text tone="strong">{formatDay(dates, at, now)}</Text>
    </Text>
  );
}

/** How the value is known: a dot and its words, the reason on hover. */
export function SourceTag({ item }: { item: BillingItem }): ReactElement {
  const source = item.row.meter.source;
  return (
    <WithTooltip content={SOURCE_HINT[source]}>
      <Stack direction="row" gap="xs" align="center">
        <StatusDot
          {...(source === "manual"
            ? { tone: "neutral", hollow: true }
            : { tone: "live" })}
        />
        <Text variant="caption" tone="muted">
          {SOURCE_LABEL[source]}
        </Text>
      </Stack>
    </WithTooltip>
  );
}
