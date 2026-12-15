import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { activationKeyDown } from "../internal/link-gesture";

// A role="button" container (a DataView card) activates on Enter / Space
// pressed on itself — never on a key pressed in something inside it, even
// one portaled out of it (a tag picker's search field popped from the card).
function setup() {
  const activate = vi.fn();
  render(
    <div role="button" tabIndex={0} onKeyDown={activationKeyDown(activate)}>
      Card
      <input aria-label="inner" />
      {createPortal(<input aria-label="portaled" />, document.body)}
    </div>,
  );
  return { activate };
}

afterEach(cleanup);

describe("activationKeyDown", () => {
  it("activates on Enter and Space pressed on the container", () => {
    const { activate } = setup();
    const card = screen.getByRole("button");
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("ignores Enter and Space typed in a field inside it, portaled or not", () => {
    const { activate } = setup();
    for (const label of ["inner", "portaled"]) {
      const field = screen.getByLabelText(label);
      fireEvent.keyDown(field, { key: "Enter" });
      const space = fireEvent.keyDown(field, { key: " " });
      expect(space).toBe(true); // not preventDefault-ed: the space is typed
    }
    expect(activate).not.toHaveBeenCalled();
  });

  it("is absent without an activation", () => {
    expect(activationKeyDown(undefined)).toBeUndefined();
  });
});
