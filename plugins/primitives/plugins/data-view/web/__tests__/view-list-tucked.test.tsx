import { symbol } from "@plugins/ui/plugins/icons/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useCollapsible } from "@plugins/primitives/plugins/collapsible/web";
import { DataViewViewList } from "../components/view-list";
import {
  DataViewControlsProvider,
  type DataViewControlsContextValue,
} from "../components/controls/controls-context";

/**
 * Tucked views (a sidebar's "More": Mail's Spam and Trash) are listed after
 * every other view, whatever the config order — only "+ New view" follows —
 * and are folded while the disclosure is shut, unless active.
 */

const viewIcon = symbol("view-list");

function inst(id: string) {
  return {
    instance: { id, name: id, icon: viewIcon, pickedIcon: null, type: "list" },
    viewType: { type: "list", title: "List", icon: viewIcon },
  };
}

function controls(
  ids: string[],
  activeViewId: string,
  reorderView = vi.fn(),
): DataViewControlsContextValue {
  return {
    storageKey: "view-list-tucked-test",
    activeViewId,
    rows: null,
    fields: [],
    filter: { resolveOperatorSet: () => undefined },
    viewModel: {
      instances: ids.map(inst),
      stateFor: () => ({ filter: null }),
      setActiveView: () => {},
      actions: { sources: [], reorderView },
      homeViewId: null,
      dirtyFor: () => false,
      renamingId: null,
      setRenamingId: () => {},
    },
  } as unknown as DataViewControlsContextValue;
}

const TUCKED = new Set(["spam", "trash"]);

/** The surface's "More": one part per listed tucked view but the active one. */
function Harness(opts: { ids: string[]; active: string; open: boolean }) {
  const more = useCollapsible({
    open: opts.open,
    parts: opts.ids.filter((id) => TUCKED.has(id) && id !== opts.active),
  });
  return (
    <DataViewViewList
      newLabel="New view"
      onNew={() => {}}
      countFor={() => undefined}
      tucked={{ has: (v) => TUCKED.has(v.id), fold: more.partProps }}
    />
  );
}

function list(opts: { ids: string[]; active: string; open: boolean }) {
  const value = controls(opts.ids, opts.active);
  render(
    <DataViewControlsProvider {...value}>
      <Harness {...opts} />
    </DataViewControlsProvider>,
  );
}

const listedIds = () =>
  [...document.querySelectorAll<HTMLElement>("[data-view-id]")].map(
    (e) => e.dataset.viewId,
  );

afterEach(cleanup);

describe("DataViewViewList — tucked views", () => {
  it("lists tucked views after every other view, in their own order", () => {
    list({
      ids: ["inbox", "spam", "sent", "trash", "attachments"],
      active: "inbox",
      open: true,
    });
    expect(listedIds()).toEqual([
      "inbox",
      "sent",
      "attachments",
      "spam",
      "trash",
    ]);
    const rows = document.body.textContent ?? "";
    expect(rows.indexOf("trash")).toBeLessThan(rows.indexOf("New view"));
  });

  it("keeps the active tucked view last too", () => {
    list({ ids: ["inbox", "trash", "mine"], active: "trash", open: false });
    expect(listedIds()).toEqual(["inbox", "mine", "trash"]);
  });

  it("folds a tucked view away while shut, but never the active one", () => {
    list({
      ids: ["inbox", "spam", "trash"],
      active: "trash",
      open: false,
    });
    // Closed content is unmounted: spam's row is not drawn, trash's is.
    expect(listedIds()).toEqual(["inbox", "trash"]);
  });
});
