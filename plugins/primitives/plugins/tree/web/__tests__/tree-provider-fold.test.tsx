import { describe, it, expect, afterEach, vi } from "vitest";
import { useState, type ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Rank } from "@plugins/primitives/plugins/rank/core";
import { RankReorderDndContext } from "@plugins/primitives/plugins/rank-reorder/web";
import { useJoinedRef } from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import type { ExpandChange, TreeNode } from "../../core";
import { useTreeModel } from "../internal/use-tree-model";
import { TreeProvider, useTreeRow } from "../internal/use-tree-row";
import { TreeDisclosureToggle } from "../internal/tree-disclosure-toggle";
import type { TreeItem } from "../internal/types";

/**
 * A plain tree is drawn by `TreeProvider` itself, through row-fold: each line
 * in a fold box, a toggle folding the rows it hides (kept drawn, inert, until
 * the fold ends). A row drawn outside a fold — a renderer declaring
 * `renderer="external"` that forgot it — throws on mount. The toggle reports
 * `aria-expanded` itself.
 */

afterEach(cleanup);

const [r1, r2] = Rank.nBetween(null, null, 2);
const initial: TreeItem[] = [
  { id: "p", parentId: null, rank: r1!, expanded: true },
  { id: "p1", parentId: "p", rank: r1!, expanded: false },
  { id: "q", parentId: null, rank: r2!, expanded: false },
];

function Line({ node }: { node: TreeNode<TreeItem> }): ReactNode {
  const controls = useTreeRow(node);
  const ref = useJoinedRef<HTMLElement>(controls.childRef, controls.stop.ref);
  return (
    <div ref={ref} data-testid={`row-${node.id}`}>
      {node.id}
      {controls.hasChildren && (
        <TreeDisclosureToggle
          isOpen={controls.isOpen}
          onToggle={controls.toggleExpanded}
        />
      )}
    </div>
  );
}

function useModel() {
  const [rows, setRows] = useState(initial);
  return useTreeModel({
    rows,
    onSelect: () => {},
    setExpanded: (changes: readonly ExpandChange[]) =>
      setRows((prev) =>
        prev.map((r) => {
          const c = changes.find((x) => x.id === r.id);
          return c ? { ...r, expanded: c.expanded } : r;
        }),
      ),
    selectionFollowsFocus: false,
  });
}

function DrawnTree(): ReactNode {
  const model = useModel();
  return (
    <RankReorderDndContext onDragEnd={model.onDragEnd}>
      {() => (
        <TreeProvider
          model={model}
          line={(line) =>
            line.kind === "node" ? <Line node={line.node} /> : null
          }
        />
      )}
    </RankReorderDndContext>
  );
}

function ExternalWithoutFold(): ReactNode {
  const model = useModel();
  return (
    <RankReorderDndContext onDragEnd={model.onDragEnd}>
      {() => (
        <TreeProvider model={model} renderer="external">
          {model.flat.map((line) =>
            line.kind === "node" ? (
              <Line key={line.node.id} node={line.node} />
            ) : null,
          )}
        </TreeProvider>
      )}
    </RankReorderDndContext>
  );
}

describe("TreeProvider line", () => {
  it("draws every line in a fold box, under one fold host", () => {
    render(<DrawnTree />);
    for (const id of ["p", "p1", "q"]) {
      const box = screen.getByTestId(`row-${id}`).closest("[data-row-fold]");
      expect(box?.getAttribute("data-row-fold")).toBe(id);
      expect(box?.closest("[data-row-fold-host]")).not.toBeNull();
    }
  });

  it("folds a toggle's rows away: drawn, inert, until the fold ends", () => {
    render(<DrawnTree />);
    const toggle = screen.getByRole("button", { name: "Collapse" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    const child = screen.getByTestId("row-p1").closest("[data-row-fold]");
    expect(child?.hasAttribute("inert")).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "Expand" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("a row that unmounts leaves the walk: reopening its parent draws it again", () => {
    // Under reduced motion nothing folds: a collapse unmounts the rows at
    // once. Each row's focus stop must unregister as it goes, or the rows
    // coming back collide with their own stale stops and the tree throws.
    const matchMedia = vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("prefers-reduced-motion"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    render(<DrawnTree />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse" }));
    expect(screen.queryByTestId("row-p1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand" }));
    expect(screen.getAllByTestId("row-p1")).toHaveLength(1);
    matchMedia.mockRestore();
  });
});

describe("useTreeRow outside a fold", () => {
  it("throws on mount under renderer=external with no fold", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    let thrown: unknown = null;
    try {
      render(<ExternalWithoutFold />);
    } catch (e) {
      thrown = e;
    }
    // React 19's act reports every error of the commit together.
    const errors = thrown instanceof AggregateError ? thrown.errors : [thrown];
    expect(errors.map((e: unknown) => String((e as Error).message))).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/drawn outside a row of a fold/),
      ]),
    );
    error.mockRestore();
  });
});
