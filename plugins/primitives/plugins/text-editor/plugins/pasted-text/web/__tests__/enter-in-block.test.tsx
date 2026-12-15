import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { PluginProvider } from "@plugins/framework/plugins/web-sdk/core";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { TextEditor } from "@plugins/primitives/plugins/text-editor/web";
import "../internal/register";
import { wrapPastedText } from "../../core/pasted-text";

afterEach(cleanup);

// Enter in a pasted block's text does what it does in the editor's own text:
// the editor's submit rule decides, the textarea keeps only a newline.
async function renderBlock(submitMode: "enter" | "cmd-enter") {
  const onSubmit = vi.fn();
  const { container } = render(
    <PluginProvider plugins={[]}>
      <TextEditor
        keep={transient("test")}
        value={wrapPastedText("a\nb")}
        onChange={() => {}}
        onSubmit={onSubmit}
        submitMode={submitMode}
      />
    </PluginProvider>,
  );
  // The text is editable unfolded: open the block from its header.
  const header = await waitFor(() => {
    const el = container.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    expect(el).not.toBeNull();
    return el!;
  });
  fireEvent.click(header);
  const textarea = await waitFor(() => {
    const el = container.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Pasted text"]',
    );
    expect(el).not.toBeNull();
    return el!;
  });
  return { onSubmit, textarea };
}

describe("Enter inside a pasted block", () => {
  test("a bare Enter sends where Enter sends", async () => {
    const { onSubmit, textarea } = await renderBlock("enter");
    const sent = !fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(sent).toBe(true); // default prevented: no newline
  });

  test("Shift+Enter is a newline", async () => {
    const { onSubmit, textarea } = await renderBlock("enter");
    const kept = fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(onSubmit).not.toHaveBeenCalled();
    expect(kept).toBe(true);
  });

  test("a ⌘↵ composer: Enter is a newline, ⌘Enter sends", async () => {
    const { onSubmit, textarea } = await renderBlock("cmd-enter");
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(textarea, { key: "Enter", metaKey: true });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
