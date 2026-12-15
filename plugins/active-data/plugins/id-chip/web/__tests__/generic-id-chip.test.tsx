import { afterEach, describe, expect, it } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderInApp as render } from "@plugins/network/plugins/live/plugins/live-state/web/testing";
import { defineIdKind } from "@plugins/ids/core";
import type { IdReferentState } from "@plugins/ids/web";
import {
  Pane,
  defineRoute,
  paneTarget,
} from "@plugins/primitives/plugins/pane/web";
import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  createRowReadGate,
  RowReadScope,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { genericIdChip } from "../components/generic-id-chip";

// One chip for every kind: a family changes how a found referent looks
// (leading / label / trailing), never how the chip opens; while loading it is
// the inert busy chip, and a missing referent is the text as written.

const kind = defineIdKind({ prefix: "gch", label: "Gch" });
const app = defineApp({
  id: "gch-app",
  name: "Gch",
  basePath: "/gch",
  icon: symbol("science"),
});
const gchPane = Pane.define({
  route: defineRoute({ id: "gch-item", segment: "gch/:gchId" }),
  app,
  useResolve: false,
  component: () => null,
});

let state: IdReferentState = { status: "loading" };
const Chip = genericIdChip({
  kind,
  useReferent: () => state,
  usePane: (id) => paneTarget(gchPane, { gchId: id }),
});
const ID = kind.mint();

afterEach(cleanup);

describe("generic id chip", () => {
  it("is an inert busy chip holding the id while loading", () => {
    state = { status: "loading" };
    render(<Chip content={ID} attrs={{}} />);
    const chip = screen.getByRole("button");
    expect(chip.getAttribute("aria-busy")).toBe("true");
    expect(chip.textContent).toContain(ID);
  });

  it("is not busy while its row is off screen (its read is held, not loading)", () => {
    state = { status: "loading" };
    // A gate not measured yet holds every row, like a row off screen.
    const gate = createRowReadGate();
    render(
      <RowReadScope gate={gate} rowKey="r1">
        <Chip content={ID} attrs={{}} />
      </RowReadScope>,
    );
    const chip = screen.getByRole("button");
    expect(chip.getAttribute("aria-busy")).toBeNull();
    expect(chip.textContent).toContain(ID);
  });

  it("is busy again once its row is on screen", () => {
    state = { status: "loading" };
    const gate = createRowReadGate();
    gate.set(new Set(["r1"]));
    render(
      <RowReadScope gate={gate} rowKey="r1">
        <Chip content={ID} attrs={{}} />
      </RowReadScope>,
    );
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
  });

  it("is the id as written, never busy, when its read failed", () => {
    state = { status: "failed", error: new Error("boom") };
    const { container } = render(<Chip content={ID} attrs={{}} />);
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(container.textContent).toBe(ID);
  });

  it("is the id as written when missing", () => {
    state = { status: "missing" };
    const { container } = render(<Chip content={ID} attrs={{}} />);
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toBe(ID);
  });

  it("draws the referent's look on the one chip", () => {
    state = {
      status: "found",
      title: "Plain title",
      leading: <i data-testid="lead" />,
      label: <b>Rich label</b>,
      trailing: <span>3</span>,
    };
    render(<Chip content={ID} attrs={{}} />);
    const chip = screen.getByRole("button");
    expect(screen.getByTestId("lead")).toBeTruthy();
    expect(chip.textContent).toContain("Rich label");
    expect(chip.textContent).toContain("3");
    expect(chip.textContent).not.toContain("Plain title");
    expect(chip.getAttribute("aria-busy")).toBeNull();
  });
});
