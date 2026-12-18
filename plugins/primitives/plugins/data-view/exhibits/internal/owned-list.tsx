import { useState, type ReactNode } from "react";
import { fillClasses } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { DataView, type FieldDef } from "../../web";
import {
  defineDataView,
  type DataViewId,
  type DataViewLockedView,
} from "../../core";

/**
 * A DataView in a scroller the scroll owner owns, as Mail's Inbox and All
 * Conversations draw theirs (data-view plan task 8): the body's own
 * anchoring stands down there and the owner keeps the reader's row by its
 * key. Fixture rows, no writes. Drives `dom/auto-scroll/e2e/anchor-invariant.ts`
 * (`dv-*` cases):
 *
 *  - `list`: 600 mail-like rows in twelve day sections (windowed), the
 *    list view. A press on a row marks it Done — it leaves its section, as
 *    Mail's Done does; a press on a section's header collapses it.
 *  - `list-unowned`: the same list in a scroller nobody owns (the body's
 *    own `KeepAnchorAcross` and the fold clock's hold): the before.
 *  - `table`: the same rows as a table (a windowed table body: its region
 *    is an empty marker, its rows the grid's siblings).
 *
 * Each column is `[data-stage="<name>"]`; its scroller is the `<Scroll>`
 * inside it.
 */
export default function OwnedListExhibit(): ReactNode {
  return (
    <Stack direction="row" gap="md" className="h-dvh p-md">
      <Column stage="list" title="List, owned">
        <Mailbox storageKey={LIST} type="list" />
      </Column>
      <Column stage="list-unowned" title="List, not owned" own={false}>
        <Mailbox storageKey={LIST_UNOWNED} type="list" />
      </Column>
      <Column stage="table" title="Table, owned">
        <Mailbox storageKey={TABLE} type="table" />
      </Column>
    </Stack>
  );
}

function Column({
  stage,
  title,
  own = true,
  children,
}: {
  stage: string;
  title: string;
  own?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <Stack
      gap="sm"
      className={cn(
        fillClasses("x"),
        "min-h-0 rounded-md border border-border",
      )}
      data-stage={stage}
    >
      <Text variant="label" className="px-md pt-sm font-semibold">
        {title}
      </Text>
      {/* Owned by the scroll owner (opt-in while it rolls out, plan task 4). */}
      <Scroll
        fill
        own={own}
        unowned={own ? undefined : { why: "test-control" }}
      >
        {children}
      </Scroll>
    </Stack>
  );
}

interface Mail {
  id: string;
  from: string;
  subject: string;
  day: string;
  n: number;
}

const DAYS = 12;
const PER_DAY = 50;
const SENDERS = ["Ana Ruiz", "GitHub", "Leo Park", "Bank", "The Browser"];

const MAIL: readonly Mail[] = Array.from({ length: DAYS * PER_DAY }, (_, i) => {
  const d = Math.floor(i / PER_DAY);
  return {
    id: `m${i + 1}`,
    from: SENDERS[i % SENDERS.length]!,
    // Every third subject wraps onto a second line in a narrow column: rows
    // of two heights, so most differ from the one the window measured first.
    subject:
      i % 3 === 0
        ? `Mail ${i + 1}: a longer subject that says a little more about what it is`
        : `Mail ${i + 1}`,
    day: `d${String(d + 1).padStart(2, "0")}`,
    n: i + 1,
  };
});

const DAY_OPTIONS = Array.from({ length: DAYS }, (_, d) => ({
  value: `d${String(d + 1).padStart(2, "0")}`,
  label: `Day ${d + 1}`,
}));

const FIELDS: FieldDef<Mail>[] = [
  {
    id: "from",
    label: "From",
    type: "text",
    value: (m) => m.from,
    primary: true,
  },
  { id: "subject", label: "Subject", type: "text", value: (m) => m.subject },
  {
    id: "day",
    label: "Day",
    type: "enum",
    value: (m) => m.day,
    options: DAY_OPTIONS,
    groupable: true,
  },
  { id: "n", label: "#", type: "number", value: (m) => m.n },
];

const LIST = defineDataView("primitives.data-view.exhibit.owned-list");
const LIST_UNOWNED = defineDataView(
  "primitives.data-view.exhibit.owned-list-unowned",
);
const TABLE = defineDataView("primitives.data-view.exhibit.owned-table");

function lockedView(type: "list" | "table"): readonly DataViewLockedView[] {
  return [
    {
      id: "inbox",
      name: "Inbox",
      icon: symbol("inbox"),
      view: {
        type,
        groupBy: { fieldId: "day", groupingId: "value" },
        sort: [{ fieldId: "n", direction: "asc" }],
        properties: [
          { id: "from" },
          { id: "subject" },
          { id: "day", hidden: true },
          { id: "n" },
        ],
      },
    },
  ];
}

const LOCKED = { list: lockedView("list"), table: lockedView("table") };

function Mailbox({
  storageKey,
  type,
}: {
  storageKey: DataViewId;
  type: "list" | "table";
}): ReactNode {
  const [rows, setRows] = useState<readonly Mail[]>(MAIL);
  return (
    <DataView<Mail>
      rows={rows}
      fields={FIELDS}
      rowKey={(m) => m.id}
      storageKey={storageKey}
      views={[type]}
      defaultView={type}
      viewEdits={{ mode: "draft", home: "inbox", locked: LOCKED[type] }}
      place={{ subject: "line2" }}
      // A press on a row is its Done: it leaves the list.
      onRowActivate={(m) => setRows((r) => r.filter((x) => x.id !== m.id))}
      emptyState="No mail."
    />
  );
}
