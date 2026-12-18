import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { declareRenderMode } from "@plugins/primitives/plugins/dom/plugins/render-mode/core/testing";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FoldMotion,
} from "../internal/collapsible";
import { FoldSwap } from "../internal/fold-swap";

// vitest runs each file in its own module registry, so this declaration — once
// per process, by design — reaches no other suite.
declareRenderMode("static");

// A static render (HTML for robots, never hydrated) has no click to open a
// fold, so a closed fold's content is written into the markup, hidden.
describe("a closed collapsible in a static render", () => {
  it("keeps its content in the markup, hidden", () => {
    const html = renderToStaticMarkup(
      <Collapsible>
        <CollapsibleTrigger>Details</CollapsibleTrigger>
        <CollapsibleContent>The folded-away text</CollapsibleContent>
      </Collapsible>,
    );
    expect(html).toContain("The folded-away text");
    const box = new DOMParser()
      .parseFromString(html, "text/html")
      .querySelector('[data-slot="collapsible-content"]');
    expect(box?.hasAttribute("hidden")).toBe(true);
    expect(box?.getAttribute("data-state")).toBe("closed");
  });

  it("FoldMotion too, and an open fold is not hidden", () => {
    const closed = renderToStaticMarkup(
      <FoldMotion open={false}>closed text</FoldMotion>,
    );
    expect(closed).toContain("closed text");
    expect(closed).toContain("hidden");
    const open = renderToStaticMarkup(
      <FoldMotion open={true}>open text</FoldMotion>,
    );
    expect(open).toContain("open text");
    expect(open).not.toContain("hidden");
  });

  it("a swap writes its shown side, and its hidden open side hidden", () => {
    const closed = renderToStaticMarkup(
      <FoldSwap open={false} closed="the summary">
        the full text
      </FoldSwap>,
    );
    expect(closed).toContain("the summary");
    const full = new DOMParser()
      .parseFromString(closed, "text/html")
      .querySelector('[data-swap-side="open"]');
    expect(full?.textContent).toBe("the full text");
    expect(full?.hasAttribute("hidden")).toBe(true);
    const open = renderToStaticMarkup(
      <FoldSwap open={true} closed="the summary">
        the full text
      </FoldSwap>,
    );
    expect(open).toContain("the full text");
    expect(open).not.toContain("the summary");
    expect(open).not.toContain("hidden");
  });

  it("a state swap leaves the state the flow is not in out, as live", () => {
    const composing = renderToStaticMarkup(
      <FoldSwap open={false} kind="state" closed="The form">
        Message sent
      </FoldSwap>,
    );
    expect(composing).toContain("The form");
    expect(composing).not.toContain("Message sent");
    const sent = renderToStaticMarkup(
      <FoldSwap open={true} kind="state" closed="The form">
        Message sent
      </FoldSwap>,
    );
    expect(sent).toContain("Message sent");
    expect(sent).not.toContain("The form");
  });
});
