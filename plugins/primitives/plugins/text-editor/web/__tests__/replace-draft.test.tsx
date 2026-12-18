import { describe, it, expect, afterEach } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createRef, type RefObject } from "react";
import { PluginProvider } from "@plugins/framework/plugins/web-sdk/core";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { TextEditor } from "../components/text-editor-impl";

afterEach(cleanup);

/**
 * The replace handle (a rewound message handed back): the whole draft becomes
 * the given text, reaches onChange, and the editor takes the focus — the
 * control that asked for it (the rewound row's button) is about to go.
 */
type Handle = RefObject<((text: string) => void) | null>;
function Host({
  onChange,
  replaceRef,
}: {
  onChange: (md: string) => void;
  replaceRef: Handle;
}) {
  return (
    <>
      <button type="button">elsewhere</button>
      <TextEditor
        keep={transient("test")}
        value="an older draft"
        onChange={onChange}
        replaceRef={replaceRef}
      />
    </>
  );
}

describe("replacing the draft", () => {
  it("swaps the whole text, reaches onChange and focuses the editor", async () => {
    const seen: string[] = [];
    const replaceRef: Handle = createRef();
    const { getByRole, container } = render(
      <PluginProvider plugins={[]}>
        <Host onChange={(md) => seen.push(md)} replaceRef={replaceRef} />
      </PluginProvider>,
    );
    getByRole("button", { name: "elsewhere" }).focus();
    await waitFor(() =>
      expect(container.querySelector("[contenteditable]")).not.toBeNull(),
    );
    act(() => replaceRef.current?.("line one\nline two"));
    await waitFor(() => expect(seen.at(-1)).toBe("line one\nline two"));
    const editable = container.querySelector("[contenteditable]")!;
    await waitFor(() =>
      expect(editable.contains(document.activeElement)).toBe(true),
    );
  });
});
