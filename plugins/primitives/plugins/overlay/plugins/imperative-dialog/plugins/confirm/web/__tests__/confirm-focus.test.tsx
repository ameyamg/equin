import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { RenderOrigin } from "@plugins/primitives/plugins/scope/plugins/render-origin/web";
import {
  useConfirmDialog,
  type ConfirmDialog,
} from "../internal/confirm-dialog";

/**
 * Where the focus is once a confirmed action has moved it OUT of the dialog.
 *
 * A confirmed action often sends the user somewhere: Rewind to here hands the
 * message back to the prompt editor and focuses it, while the dialog is still
 * open (its `onConfirm` runs before the close). The dialog must not take that
 * focus back when it closes — to its trigger, which may be gone (the rewound
 * row's button), or to the page — or Ctrl+A then selects the whole page.
 *
 * base-ui gives that by default: a modal dialog leaves the page focusable
 * (aria-hidden, not inert), and its return focus skips an element focused
 * outside the popup after it opened (floating-ui #2607) — as long as the
 * dialog's `finalFocus` stays the default. Pinned here so an upgrade or a
 * `finalFocus` added to the imperative host cannot drop it unseen; the real
 * engine is checked by `conversations/…/rewind/e2e/rewind.ts`.
 */

afterEach(cleanup);

let confirm: ConfirmDialog | null = null;
/** Hands the opener out, as the open-dialog test does. */
function Opener({ into }: { into: (c: ConfirmDialog) => void }) {
  into(useConfirmDialog());
  return null;
}

/** A field outside the dialog, and a trigger that may go away once used (the rewound row). */
function Page({
  onTrigger,
  triggerLeaves,
}: {
  onTrigger: () => void;
  triggerLeaves: boolean;
}) {
  const [triggerShown, setTriggerShown] = useState(true);
  return (
    <RenderOrigin>
      <Opener into={(c) => (confirm = c)} />
      <textarea aria-label="Prompt" />
      {triggerShown && (
        <button
          type="button"
          onClick={() => {
            onTrigger();
            if (triggerLeaves) setTriggerShown(false);
          }}
        >
          Rewind to here
        </button>
      )}
    </RenderOrigin>
  );
}

describe("confirm dialog focus", () => {
  const sync = () => {};
  const async = () => new Promise<void>((r) => setTimeout(r, 10));
  it.each([
    ["sync", true, sync],
    ["async", true, async],
    // The trigger still there is the case a return focus would steal from.
    ["sync", false, sync],
    ["async", false, async],
  ] as const)(
    "keeps the focus where a %s confirmed action moved it, after closing (trigger leaves: %s)",
    async (_kind, triggerLeaves, settle) => {
      let settled: Promise<boolean> | null = null;
      render(
        <Page
          triggerLeaves={triggerLeaves}
          onTrigger={() => {
            settled = confirm!({
              title: "Rewind to this message?",
              confirmLabel: "Rewind",
              onConfirm: () => {
                screen.getByLabelText("Prompt").focus();
                return settle();
              },
            });
          }}
        />,
      );
      const trigger = screen.getByRole("button", { name: "Rewind to here" });
      trigger.focus();
      act(() => trigger.click());
      const rewind = await screen.findByRole("button", { name: "Rewind" });
      rewind.focus();
      await act(async () => {
        rewind.click();
        expect(await settled!).toBe(true);
      });
      // Let base-ui's return focus (a microtask after the unmount) run.
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(screen.getByLabelText("Prompt"));
    },
  );
});
