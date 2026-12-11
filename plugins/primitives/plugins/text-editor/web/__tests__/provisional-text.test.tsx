import { describe, it, expect, afterEach } from "vitest";
import { useEffect } from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import {
  $getRoot,
  $isElementNode,
  UNDO_COMMAND,
  type LexicalEditor,
} from "lexical";
import { PluginProvider } from "@plugins/framework/plugins/web-sdk/core";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { TextEditor } from "../components/text-editor-impl";
import { useProvisionalText } from "../internal/provisional-text";
import { $isProvisionalTextNode } from "../internal/provisional-text-node";

afterEach(cleanup);

interface Handle {
  show: (text: string) => void;
  settle: (text: string) => void;
  editor: LexicalEditor;
}

function Capture({ onReady }: { onReady: (handle: Handle) => void }) {
  const [editor] = useLexicalComposerContext();
  const { show, settle } = useProvisionalText();
  useEffect(
    () => onReady({ show, settle, editor }),
    [onReady, show, settle, editor],
  );
  return null;
}

function setup(value = "") {
  let handle: Handle | null = null;
  const onReady = (h: Handle) => {
    handle = h;
  };
  const seen: string[] = [];
  render(
    <PluginProvider plugins={[]}>
      <TextEditor
        keep={transient("test")}
        value={value}
        onChange={(md) => seen.push(md)}
        bottomSlot={<Capture onReady={onReady} />}
      />
    </PluginProvider>,
  );
  const h = () => {
    if (!handle) throw new Error("editor not mounted");
    return handle;
  };
  // The provisional runs in the document, joined: "" when there is none.
  const provisional = () =>
    h()
      .editor.getEditorState()
      .read(() =>
        $getRoot()
          .getChildren()
          .flatMap((p) => ($isElementNode(p) ? p.getChildren() : []))
          .filter($isProvisionalTextNode)
          .map((n) => n.getTextContent())
          .join(","),
      );
  return { h, seen, provisional };
}

describe("provisional text", () => {
  it("is drawn but never part of the value", async () => {
    const { h, seen, provisional } = setup("Hi ");
    await act(async () => h().show("hel"));
    await act(async () => h().show("hello"));
    expect(provisional()).toBe("hello");
    expect(document.body.textContent).toContain("hello");
    expect(seen).toEqual([]);
  });

  it("settles into the text where it was drawn", async () => {
    const { h, seen, provisional } = setup("Hi ");
    await act(async () => h().show("hello"));
    await act(async () => h().settle("Hello."));
    expect(provisional()).toBe("");
    await waitFor(() => expect(seen.at(-1)).toBe("Hi Hello."));
  });

  it("is removed by show('')", async () => {
    const { h, seen, provisional } = setup("Hi");
    await act(async () => h().show("wor"));
    await act(async () => h().show(""));
    expect(provisional()).toBe("");
    expect(document.body.textContent).not.toContain("wor");
    expect(seen).toEqual([]);
  });

  it("does not come back on undo", async () => {
    const { h, seen, provisional } = setup("Hi ");
    await act(async () => h().show("hello"));
    await act(async () => h().settle("Hello."));
    await waitFor(() => expect(seen.at(-1)).toBe("Hi Hello."));
    await act(async () => {
      h().editor.dispatchCommand(UNDO_COMMAND, undefined);
    });
    await waitFor(() => expect(provisional()).toBe(""));
  });
});
