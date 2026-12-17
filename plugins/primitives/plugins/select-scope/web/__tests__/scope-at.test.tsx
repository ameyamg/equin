import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ContentScope, selectScopeProps } from "../index";
import { scopeAt, selectAllIn } from "../internal/select-scope";

// CTRL/CMD+A SELECTS IN THE INNERMOST SCOPE AROUND WHERE THE USER IS, AND A
// SCOPE HOLDS NO FOCUS.

afterEach(() => cleanup());

const key = (target: EventTarget) => {
  const e = new KeyboardEvent("keydown", { key: "a", ctrlKey: true });
  Object.defineProperty(e, "target", { value: target });
  return e;
};

describe("select scopes", () => {
  it("are marks, never focusable boxes", () => {
    const view = render(
      <>
        <ContentScope>text</ContentScope>
        <section {...selectScopeProps}>more</section>
      </>,
    );
    const scopes = view.container.querySelectorAll("[data-select-scope]");
    expect(scopes).toHaveLength(2);
    for (const scope of scopes)
      expect(scope.hasAttribute("tabindex")).toBe(false);
  });

  it("finds the innermost scope around the place, from the body after a click", () => {
    const view = render(
      <ContentScope>
        <div {...selectScopeProps} data-inner="">
          <p>pressed</p>
        </div>
      </ContentScope>,
    );
    const p = view.container.querySelector("p")!;
    const inner = view.container.querySelector("[data-inner]")!;
    // The focus on the body, the press on the paragraph's text.
    expect(scopeAt(key(document.body), p.firstChild)).toBe(inner);
    expect(scopeAt(key(document.body), document.body)).toBe(null);
    selectAllIn(inner);
    expect(window.getSelection()?.toString()).toBe("pressed");
  });

  it("leaves a text field its own select-all", () => {
    const view = render(
      <ContentScope>
        <input />
      </ContentScope>,
    );
    const input = view.container.querySelector("input")!;
    expect(scopeAt(key(input), input)).toBe(null);
  });
});
