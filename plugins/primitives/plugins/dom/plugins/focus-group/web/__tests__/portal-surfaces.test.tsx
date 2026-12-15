import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { FocusGroup, useFocusStop } from "../internal/focus-group";
import {
  BottomSheet,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetContent,
  SheetTitle,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/**
 * Every ui-kit surface drawn through a base-ui portal is a focus scope: a
 * list inside never joins the arrow-key walk of the page it was opened from.
 * React context crosses the portal, so without the scope Home in a sheet's
 * list focused the first item of the page behind it. Each surface is opened
 * from INSIDE a page group, as a gallery card's menu is.
 */

afterEach(cleanup);
beforeAll(() => {
  // jsdom draws no boxes: a reveal has nothing to scroll.
  Element.prototype.scrollIntoView = () => {};
});

function Stop({ id }: { id: string }) {
  const stop = useFocusStop(id);
  return (
    <div {...stop} data-testid={id}>
      {id}
    </div>
  );
}

function Rows() {
  return (
    <FocusGroup>
      <Stop id="row-1" />
      <Stop id="row-2" />
    </FocusGroup>
  );
}

const SURFACES: Record<string, () => ReactNode> = {
  popover: () => (
    <Popover open onOpenChange={() => {}}>
      <PopoverTrigger>open</PopoverTrigger>
      <PopoverContent>
        <Rows />
      </PopoverContent>
    </Popover>
  ),
  "dropdown menu": () => (
    <DropdownMenu open onOpenChange={() => {}}>
      <DropdownMenuTrigger>open</DropdownMenuTrigger>
      <DropdownMenuContent>
        <Rows />
      </DropdownMenuContent>
    </DropdownMenu>
  ),
  dialog: () => (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent>
        <DialogTitle>Dialog</DialogTitle>
        <Rows />
      </DialogContent>
    </Dialog>
  ),
  sheet: () => (
    <Sheet open onOpenChange={() => {}}>
      <SheetContent>
        <SheetTitle>Sheet</SheetTitle>
        <Rows />
      </SheetContent>
    </Sheet>
  ),
  "bottom sheet": () => (
    <BottomSheet title="Panel" open onOpenChange={() => {}} modal={false}>
      <Rows />
    </BottomSheet>
  ),
};

describe("a ui-kit portal is a focus scope", () => {
  for (const [name, Surface] of Object.entries(SURFACES)) {
    it(`keeps a list in a ${name} out of the page's walk`, async () => {
      const { findByTestId, getByTestId } = render(
        <FocusGroup>
          <Stop id="card-1" />
          <div>
            <Stop id="card-2" />
            <Surface />
          </div>
        </FocusGroup>,
      );
      const row2 = await findByTestId("row-2");
      await act(async () => {});
      // Two tab stops: the page's and the surface's.
      const tabStops = Array.from(
        document.querySelectorAll<HTMLElement>("[data-focus-key]"),
      )
        .filter((e) => e.tabIndex === 0)
        .map((e) => e.dataset.focusKey);
      expect(tabStops.sort()).toEqual(["card-1", "row-1"]);
      act(() => row2.focus());
      fireEvent.keyDown(row2, { key: "Home" });
      expect(document.activeElement).toBe(getByTestId("row-1"));
    });
  }
});
