import { useState, type ReactElement, type ReactNode } from "react";
import {
  addCustomItem,
  CURRENCIES,
  METER_KINDS,
  money,
  PLAN_CYCLES,
  setManualEntry,
  type Currency,
  type MeterKind,
  type PlanCycle,
  type QuotaReading,
  type Reading,
} from "@plugins/integrations/plugins/billing/core";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { canParseUrl } from "@plugins/packages/plugins/floor-compat/core";
import { KIND_LABEL } from "../internal/present";

const KEEP = transient(
  "a value being typed into the billing page's entry dialog; nothing is saved until it is sent",
);

/** What the form holds while typed: every kind's inputs as text. */
interface Draft {
  currency: Currency;
  per: PlanCycle;
  /** plan price / balance left / spend amount */
  amount: string;
  /** balance total / spend budget */
  total: string;
  used: string;
  limit: string;
  unit: string;
  /** renews / expires / resets, `YYYY-MM-DD` */
  date: string;
  /** A plan's usage limit (Claude Max's weekly limit): blank limit = none. */
  extraUsed: string;
  extraLimit: string;
  extraUnit: string;
  extraDate: string;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** An instant as the `YYYY-MM-DD` of the user's own day — the zone `instantOf` reads it back in. */
function isoDay(iso: string | null): string {
  if (iso === null) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
const units = (micros: number): string => String(micros / 1_000_000);

function draftOf(reading: Reading | null): Draft {
  const d: Draft = {
    currency: "EUR",
    per: "month",
    amount: "",
    total: "",
    used: "",
    limit: "",
    unit: "",
    date: "",
    extraUsed: "",
    extraLimit: "",
    extraUnit: "",
    extraDate: "",
  };
  if (reading === null) return d;
  switch (reading.kind) {
    case "plan":
      return {
        ...d,
        currency: reading.price.currency,
        per: reading.per,
        amount: units(reading.price.micros),
        date: isoDay(reading.renewsAt),
        ...(reading.extra === null
          ? {}
          : {
              extraUsed: String(reading.extra.used),
              extraLimit: String(reading.extra.limit),
              extraUnit: reading.extra.unit,
              extraDate: isoDay(reading.extra.resetsAt),
            }),
      };
    case "balance":
      return {
        ...d,
        currency: reading.left.currency,
        amount: units(reading.left.micros),
        total: reading.total === null ? "" : units(reading.total.micros),
        date: isoDay(reading.expiresAt),
      };
    case "spend":
      return {
        ...d,
        currency: reading.amount.currency,
        amount: units(reading.amount.micros),
        total: reading.budget === null ? "" : units(reading.budget.micros),
      };
    case "quota":
      return {
        ...d,
        used: String(reading.used),
        limit: String(reading.limit),
        unit: reading.unit,
        date: isoDay(reading.resetsAt),
      };
    default:
      return reading satisfies never;
  }
}

/** A typed number, or why it is not one. */
function amountOf(text: string, what: string): number {
  const n = Number(text.trim());
  if (text.trim() === "" || !Number.isFinite(n) || n < 0)
    throw new DraftError(`${what} must be a number, 0 or more`);
  return n;
}

class DraftError extends Error {}

/**
 * A typed `YYYY-MM-DD` as that day's midnight in the user's zone (the page
 * shows it in the same zone). Every date typed is the NEXT renewal, reset or
 * expiry: one already passed would lapse the value as it is saved.
 */
function instantOf(day: string): string | null {
  if (day === "") return null;
  const at = new Date(`${day}T00:00:00`);
  if (at.getTime() <= Date.now())
    throw new DraftError(
      "Dates are the next renewal, reset or expiry: pick one ahead",
    );
  return at.toISOString();
}

/** The draft as a reading of `kind`, or a DraftError naming the field. */
function readingOf(kind: MeterKind, d: Draft): Reading {
  switch (kind) {
    case "plan":
      return {
        kind,
        price: money(amountOf(d.amount, "The price"), d.currency),
        per: d.per,
        renewsAt: instantOf(d.date),
        extra:
          d.extraLimit.trim() === ""
            ? null
            : quotaOf(d.extraUsed, d.extraLimit, d.extraUnit, d.extraDate),
      };
    case "balance": {
      const left = amountOf(d.amount, "What is left");
      // No total: a balance topped up at will, with no edge to measure against.
      const total =
        d.total.trim() === "" ? null : amountOf(d.total, "The total");
      if (total !== null && left > total)
        throw new DraftError("What is left cannot be more than the total");
      return {
        kind,
        left: money(left, d.currency),
        total: total === null ? null : money(total, d.currency),
        expiresAt: instantOf(d.date),
      };
    }
    case "spend":
      return {
        kind,
        amount: money(amountOf(d.amount, "The amount"), d.currency),
        budget:
          d.total.trim() === ""
            ? null
            : money(amountOf(d.total, "The budget"), d.currency),
      };
    case "quota":
      return quotaOf(d.used, d.limit, d.unit, d.date);
    default:
      return kind satisfies never;
  }
}

/** A typed quota (a quota meter, or a plan's usage limit). */
function quotaOf(
  usedText: string,
  limitText: string,
  unitText: string,
  date: string,
): QuotaReading {
  const used = amountOf(usedText, "Used");
  const limit = amountOf(limitText, "The limit");
  if (!Number.isInteger(used) || !Number.isInteger(limit) || limit === 0)
    throw new DraftError(
      "Used and the limit are whole numbers, the limit above 0",
    );
  if (unitText.trim() === "") throw new DraftError("Say what is counted");
  return {
    kind: "quota",
    used,
    limit,
    unit: unitText.trim(),
    resetsAt: instantOf(date),
    forecastAtReset: null,
  };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Stack gap="2xs">
      <Text variant="label" tone="muted">
        {label}
      </Text>
      {children}
    </Stack>
  );
}

function TextInput({
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "date" | "url";
  placeholder?: string;
}) {
  return (
    <Input
      keep={KEEP}
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  label: (v: T) => string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {label(o)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The inputs a reading of `kind` takes. */
function ReadingInputs({
  kind,
  draft,
  set,
}: {
  kind: MeterKind;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
}): ReactElement {
  const currency = (
    <Field label="Currency">
      <Choice
        value={draft.currency}
        options={CURRENCIES}
        onChange={(currency) => set({ currency })}
        label={(c) => c}
      />
    </Field>
  );
  switch (kind) {
    case "plan":
      return (
        <>
          <Field label="Price">
            <TextInput
              value={draft.amount}
              onChange={(amount) => set({ amount })}
              placeholder="21.99"
            />
          </Field>
          {currency}
          <Field label="Billed every">
            <Choice
              value={draft.per}
              options={PLAN_CYCLES}
              onChange={(per) => set({ per })}
              label={(p) => p}
            />
          </Field>
          <Field label="Renews on (optional)">
            <TextInput
              type="date"
              value={draft.date}
              onChange={(date) => set({ date })}
            />
          </Field>
          <Text variant="caption" tone="muted">
            A usage limit the plan carries (a weekly limit), optional:
          </Text>
          <Field label="Limit used">
            <TextInput
              value={draft.extraUsed}
              onChange={(extraUsed) => set({ extraUsed })}
            />
          </Field>
          <Field label="Of a limit of">
            <TextInput
              value={draft.extraLimit}
              onChange={(extraLimit) => set({ extraLimit })}
              placeholder="100"
            />
          </Field>
          <Field label="Counted in">
            <TextInput
              value={draft.extraUnit}
              onChange={(extraUnit) => set({ extraUnit })}
              placeholder="% of the weekly limit"
            />
          </Field>
          <Field label="Limit resets on">
            <TextInput
              type="date"
              value={draft.extraDate}
              onChange={(extraDate) => set({ extraDate })}
            />
          </Field>
        </>
      );
    case "balance":
      return (
        <>
          <Field label="Left, as the provider's console shows it">
            <TextInput
              value={draft.amount}
              onChange={(amount) => set({ amount })}
              placeholder="9.11"
            />
          </Field>
          <Field label="Of a total of (optional)">
            <TextInput
              value={draft.total}
              onChange={(total) => set({ total })}
              placeholder="9.11"
            />
          </Field>
          {currency}
          <Field label="Expires on (optional)">
            <TextInput
              type="date"
              value={draft.date}
              onChange={(date) => set({ date })}
            />
          </Field>
        </>
      );
    case "spend":
      return (
        <>
          <Field label="Spent this period">
            <TextInput
              value={draft.amount}
              onChange={(amount) => set({ amount })}
              placeholder="0.42"
            />
          </Field>
          <Field label="Budget (optional)">
            <TextInput
              value={draft.total}
              onChange={(total) => set({ total })}
            />
          </Field>
          {currency}
        </>
      );
    case "quota":
      return (
        <>
          <Field label="Used">
            <TextInput value={draft.used} onChange={(used) => set({ used })} />
          </Field>
          <Field label="Limit">
            <TextInput
              value={draft.limit}
              onChange={(limit) => set({ limit })}
            />
          </Field>
          <Field label="Counted in">
            <TextInput
              value={draft.unit}
              onChange={(unit) => set({ unit })}
              placeholder="minutes"
            />
          </Field>
          <Field label="Resets on (optional)">
            <TextInput
              type="date"
              value={draft.date}
              onChange={(date) => set({ date })}
            />
          </Field>
        </>
      );
    default:
      return kind satisfies never;
  }
}

/** The dialog's frame: title, words, the form, Cancel / Save, and the draft's error. */
function EntryFrame({
  title,
  description,
  onClose,
  onSave,
  onNotHeld,
  children,
}: {
  title: string;
  description: string;
  onClose: () => void;
  /** Throws a DraftError for a draft that is not a value yet. */
  onSave: () => Promise<void>;
  /** Record that the user holds none of it (a declared meter they have no plan for). */
  onNotHeld?: () => Promise<void>;
  children: ReactNode;
}): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      await onSave();
      onClose();
    } catch (err) {
      if (err instanceof DraftError) setError(err.message);
      else throw err;
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="sm">
        <Stack gap="md">
          <Stack gap="xs">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </Stack>
          <Stack gap="sm">{children}</Stack>
          {error !== null && (
            <Text variant="caption" tone="destructive">
              {error}
            </Text>
          )}
          <Stack direction="row" align="center" gap="sm">
            {onNotHeld !== undefined && (
              <Button
                variant="ghost"
                onClick={async () => {
                  await onNotHeld();
                  onClose();
                }}
              >
                I don't have this
              </Button>
            )}
            <Fill />
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save}>Save</Button>
          </Stack>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Type a manual meter's new value (Update balance / Edit plan): the form of
 * its kind, prefilled with what it reads now.
 */
export function EntryDialog({
  meter,
  label,
  kind,
  current,
  canBeNotHeld,
  onClose,
}: {
  meter: string;
  label: string;
  kind: MeterKind;
  current: Reading | null;
  /** A declared meter the user may not have; a custom item is deleted instead. */
  canBeNotHeld: boolean;
  onClose: () => void;
}): ReactElement {
  const fetchEndpoint = useFetchEndpoint();
  const [draft, setDraft] = useState(() => draftOf(current));
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <EntryFrame
      title={label}
      description="Type what the provider's own billing page shows. It is the value from now on. Don't have it? Say so, and it stops asking."
      onClose={onClose}
      onSave={async () => {
        const value = readingOf(kind, draft);
        await fetchEndpoint(setManualEntry, {}, { body: { meter, value } });
      }}
      {...(canBeNotHeld
        ? {
            onNotHeld: async () => {
              await fetchEndpoint(
                setManualEntry,
                {},
                { body: { meter, value: { kind: "not-held" } } },
              );
            },
          }
        : {})}
    >
      <ReadingInputs kind={kind} draft={draft} set={set} />
    </EntryFrame>
  );
}

/** Add a plan, credit, spend or quota no plugin knows about. */
export function AddCustomItemButton(): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Add custom item
      </Button>
      {open && <AddCustomItemDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function AddCustomItemDialog({ onClose }: { onClose: () => void }) {
  const fetchEndpoint = useFetchEndpoint();
  const [kind, setKind] = useState<MeterKind>("plan");
  const [label, setLabel] = useState("");
  const [provider, setProvider] = useState("");
  const [consoleUrl, setConsoleUrl] = useState("");
  const [draft, setDraft] = useState(() => draftOf(null));
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <EntryFrame
      title="Add custom item"
      description="A subscription, credit, spend or quota equin does not know about. You keep its value up to date here."
      onClose={onClose}
      onSave={async () => {
        if (label.trim() === "") throw new DraftError("Give it a name");
        if (provider.trim() === "") throw new DraftError("Say who bills it");
        const url = consoleUrl.trim();
        if (url !== "" && (!canParseUrl(url) || !/^https?:\/\//i.test(url)))
          throw new DraftError("The billing page must be a full http(s) URL");
        const reading = readingOf(kind, draft);
        await fetchEndpoint(
          addCustomItem,
          {},
          {
            body: {
              label: label.trim(),
              provider: provider.trim(),
              kind,
              consoleUrl: url === "" ? null : url,
              reading,
            },
          },
        );
      }}
    >
      <Field label="Name">
        <TextInput
          value={label}
          onChange={setLabel}
          placeholder="Hetzner VPS"
        />
      </Field>
      <Field label="Billed by">
        <TextInput
          value={provider}
          onChange={setProvider}
          placeholder="Hetzner"
        />
      </Field>
      <Field label="Kind">
        <Choice
          value={kind}
          options={METER_KINDS}
          onChange={setKind}
          label={(k) => KIND_LABEL[k]}
        />
      </Field>
      <ReadingInputs kind={kind} draft={draft} set={set} />
      <Field label="Billing page (optional)">
        <TextInput
          type="url"
          value={consoleUrl}
          onChange={setConsoleUrl}
          placeholder="https://…"
        />
      </Field>
    </EntryFrame>
  );
}
