import { describe, expect, test } from "vitest";
import {
  renderMarkdownNow,
  tokenElementsIn,
} from "@plugins/primitives/plugins/markdown/web/testing";
// The REAL chip: evaluating the barrel declares it.
import "../index";
import { formatSpokenTurn, VOICE_NOTE_TEMPLATE } from "../../core";

// The reported bug: a spoken turn's `<voice-mode>` token, whose note holds
// blank lines and a list, showed in the user's bubble as raw text — chips
// were matched line by line. Declared `spansLines`, it reads as one chip.
describe("a spoken turn reads as its words and a Spoken chip", () => {
  test("the multi-line note is one chip, never its text", () => {
    const source = formatSpokenTurn("Why did the build fail?", {
      text: VOICE_NOTE_TEMPLATE,
      language: "en",
    });
    const { container } = renderMarkdownNow(source);
    const chips = tokenElementsIn(container, "inline-chip-transcript-lines");
    expect(chips).toHaveLength(1);
    expect(container.textContent).toContain("Why did the build fail?");
    expect(container.textContent).toContain("Spoken");
    expect(container.textContent).not.toContain("<voice-mode");
    expect(container.textContent).not.toContain("Short sentences");
    expect(container.querySelector("li")).toBeNull();
  });
});
