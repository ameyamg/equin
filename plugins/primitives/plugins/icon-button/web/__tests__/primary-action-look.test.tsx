import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { MenuItemForm } from "@plugins/primitives/plugins/action-presentation/plugins/action-form/web";
import {
  DropdownMenu,
  DropdownMenuContent,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "../components/icon-button";
import { PrimaryActionLook } from "../components/primary-action-look";

afterEach(cleanup);

const play = symbol("play-arrow");

describe("PrimaryActionLook — the slot owns the round button", () => {
  it("draws a plain IconButton as the round, filled, raised lg button", () => {
    render(
      <PrimaryActionLook>
        <IconButton icon={play} label="Play" />
      </PrimaryActionLook>,
    );
    const cls = screen.getByRole("button", { name: "Play" }).className;
    expect(cls).toContain("rounded-full");
    expect(cls).toContain("shadow-cover");
    expect(cls).toContain("bg-primary");
    expect(cls).toContain("control-icon-lg");
  });

  it("overrides a variant the action asked for", () => {
    render(
      <PrimaryActionLook>
        <IconButton icon={play} label="Play" variant="ghost" />
      </PrimaryActionLook>,
    );
    const cls = screen.getByRole("button", { name: "Play" }).className;
    expect(cls).toContain("bg-primary");
    expect(cls).not.toContain("hover:bg-hover-fill");
  });

  it("leaves an IconButton outside it a ghost", () => {
    render(<IconButton icon={play} label="Play" />);
    const cls = screen.getByRole("button", { name: "Play" }).className;
    expect(cls).not.toContain("rounded-full");
    expect(cls).not.toContain("bg-primary");
  });

  it("keeps a destructive menu item destructive", () => {
    render(
      <PrimaryActionLook>
        <DropdownMenu open>
          <DropdownMenuContent>
            <MenuItemForm>
              <IconButton icon={play} label="Delete" variant="destructive" />
            </MenuItemForm>
          </DropdownMenuContent>
        </DropdownMenu>
      </PrimaryActionLook>,
    );
    const item = screen.getByRole("menuitem", { name: "Delete" });
    expect(item.getAttribute("data-variant")).toBe("destructive");
  });
});
