/**
 * The "heard to here" mark is drawn as its chip by `<Markdown>` itself — the
 * read surface an agent's reply goes through — not left as the raw private-use
 * character it is in the text.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import {
  InlineChip,
  inlineChip,
} from "@plugins/primitives/plugins/text-editor/plugins/inline-chip/web";
import { loadLazyComponents } from "@plugins/primitives/plugins/lazy-component/web/testing";
import { CutMarkChip } from "../components/cut-mark-chip";
import { CUT_MARK, CUT_MARK_RE, insertCutMark } from "../internal/cut-mark";

beforeAll(loadLazyComponents);
afterEach(cleanup);

const cutMarkPlugin = {
  id: "cut-mark-test",
  description: "the read-aloud-cut chip, as assistant-text declares it",
  contributions: [
    InlineChip.Tag(
      inlineChip({
        id: "read-aloud-cut-test",
        pattern: CUT_MARK_RE,
        surfaces: ["transcript"],
        modelText: "self-describing",
        component: CutMarkChip,
      }),
    ),
  ],
} as unknown as LoadedPlugin;

describe("the cut mark in a reply", () => {
  it("renders as 'heard to here', the raw mark gone", async () => {
    const text = insertCutMark(
      "Sure, I looked at the build. It failed on the **type check**.",
      "Sure, I looked at the build.",
    );
    const { container } = render(
      <PluginProvider plugins={[cutMarkPlugin]}>
        <Markdown>{text}</Markdown>
      </PluginProvider>,
    );
    expect(await screen.findByText("heard to here")).toBeTruthy();
    expect(container.textContent).not.toContain(CUT_MARK);
    expect(container.textContent).toContain("It failed on the type check.");
  });
});
