import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type {
  FieldDef,
  TableCellProps,
} from "@plugins/primitives/plugins/data-view/web";
import { DateCell } from "../components/date-cell";

// jsdom's clock is pinned (test-layout): the value is a fixed instant well
// before it, so the relative form never reads "now".
const AT = new Date("2025-10-04T12:00:00Z");

function renderCell(display?: string) {
  const field: FieldDef<unknown> = {
    id: "addedAt",
    label: "Saved",
    type: "date",
    ...(display === undefined ? {} : { display }),
  };
  const props: TableCellProps = { value: AT.getTime(), field };
  return render(<DateCell {...props} />);
}

afterEach(cleanup);

describe("DateCell", () => {
  it("draws a relative time by default", () => {
    const { container } = renderCell();
    expect(container.textContent).toMatch(/ago$/);
  });

  it("draws the month and year for display month-year", () => {
    const { container } = renderCell("month-year");
    expect(container.textContent).toBe("Oct 2025");
  });

  it("draws the date with its month name for display date", () => {
    const { container } = renderCell("date");
    expect(container.textContent).toMatch(/^Oct 4/);
  });

  it("draws nothing for an empty value whatever the display", () => {
    const field: FieldDef<unknown> = {
      id: "addedAt",
      label: "Saved",
      type: "date",
      display: "month-year",
    };
    const { container } = render(<DateCell value={null} field={field} />);
    expect(container.textContent).toBe("");
  });
});
