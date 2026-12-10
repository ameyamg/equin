/**
 * A surface's `actions` render only inside the controls context. An action
 * may read it (`useDataViewControls` — Image Studio's Grid / Feed toggle
 * writes the active view's type), so the shell's stand-in toolbar, drawn
 * while there is no instance yet (the view types' layout or the views config
 * still loading, the config failed), leaves `actions` out instead of
 * mounting them where the hook throws. Before: "useDataViewControls must be
 * used within a DataView toolbar" on any slow first load (the website's live
 * demo hit it every time).
 */

import { afterEach, describe, expect, it, vi } from "vitest";

const buildModel = vi.fn();
vi.mock("../internal/use-data-view-model", () => ({
  useDataViewModel: (...args: unknown[]) => buildModel(...args) as unknown,
}));

import { cleanup, render, screen } from "@testing-library/react";
import {
  PluginProvider,
  type Contribution,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import {
  SlotRender,
  type SlotLayoutEntry,
} from "@plugins/primitives/plugins/slot-render/web";
import {
  ResourceError,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { DataViewId } from "../../core";
import { DataView } from "../components/data-view";
import { useDataViewControls } from "../components/controls/controls-context";
import { DataViewSlots } from "../slots";

afterEach(() => {
  cleanup();
  buildModel.mockReset();
  order.current = null;
});

type Order = ResourceResult<readonly SlotLayoutEntry<Contribution>[]>;
const refetch = () => Promise.resolve();

/** The layout every slot answers with; `null` → its registration order. */
const order = { current: null as Order | null };

function plugin(): LoadedPlugin {
  return {
    id: "data-view-actions-context-test",
    description: "a DataView whose surface action reads the controls",
    contributions: [
      DataViewSlots.View({
        type: "list",
        title: "List",
        icon: symbol("list"),
        component: () => null,
      }),
      SlotRender.Order({
        useOrder: (_slot, items) =>
          order.current ?? {
            status: "ready",
            data: items.map((contribution) => ({
              kind: "item" as const,
              contribution,
            })),
            refetch,
          },
      }),
    ],
    slots: { ...DataViewSlots, ...SlotRender },
  } as unknown as LoadedPlugin;
}

/** A surface action that reads the controls, as a view toggle does. */
function ReadsControls() {
  useDataViewControls();
  return <button type="button">Toggle</button>;
}

function mount() {
  return render(
    <PluginProvider plugins={[plugin()]}>
      <DataView
        storageKey={"test-actions-context" as DataViewId}
        rows={[]}
        fields={[]}
        rowKey={(_r: unknown, i: number) => String(i)}
        title="Things"
        actions={<ReadsControls />}
      />
    </PluginProvider>,
  );
}

describe("a surface action that reads the controls", () => {
  it("is not mounted while the view types' layout loads", () => {
    order.current = { status: "loading", refetch };
    mount();
    expect(screen.getByText("Things")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Toggle" })).toBeNull();
  });

  it("is not mounted while the views config loads", () => {
    buildModel.mockReturnValue({ ready: false, failure: null });
    mount();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Toggle" })).toBeNull();
  });

  it("is not mounted beside a failed views config", () => {
    buildModel.mockReturnValue({
      ready: false,
      failure: {
        error: new ResourceError("loader-failed", "config read failed", null),
        refetch,
      },
    });
    mount();
    expect(screen.getByText(/config read failed/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Toggle" })).toBeNull();
  });
});
