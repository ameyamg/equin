import type { ReactNode } from "react";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import type { TableCellProps } from "@plugins/primitives/plugins/data-view/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import type { DateOptions } from "@plugins/fields/plugins/date/plugins/format/core";

/**
 * The named display forms the date cell draws besides its default (a
 * relative "Nd ago", kept current as time passes) — what a field picks with
 * `display` (data-view `FieldDef.display`; `FieldPresentation.Register`,
 * `fieldOverrides`), each the date formatter's options it writes with:
 *
 * - `month-year` — the month and year: "Oct 2025" (a library's saved date).
 * - `date` — the day with its month name, in the user's date order: "Oct 4"
 *   ("Oct 4, 2025" outside this year).
 */
const DATE_FORMS = {
  "month-year": { day: false, year: "always" },
  date: {},
} as const satisfies Record<string, DateOptions>;

type DateForm = keyof typeof DATE_FORMS;

/** The names the cell declares (`DataViewSlots.Cell({ displays })`). */
export const DATE_CELL_DISPLAYS = Object.keys(DATE_FORMS) as DateForm[];

/** Read-only date cell, in the form its field asks for. */
export function DateCell(props: TableCellProps): ReactNode {
  const { value, field } = props;
  const date =
    value instanceof Date
      ? value
      : value == null || value === ""
        ? null
        : new Date(value as string);
  if (!date || Number.isNaN(date.getTime())) return null;
  if (field.display === undefined) return <RelativeTime date={date} />;
  // data-view refuses a display this cell does not declare before drawing it.
  return <WrittenDate date={date} form={field.display as DateForm} />;
}

function WrittenDate({
  date,
  form,
}: {
  date: Date;
  form: DateForm;
}): ReactNode {
  const fmt = useDateFormatter();
  return <span>{fmt.date(date, DATE_FORMS[form])}</span>;
}
