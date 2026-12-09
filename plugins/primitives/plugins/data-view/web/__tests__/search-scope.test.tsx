/**
 * Where a search runs (`SearchScope`): the per-tab, per-view scope beside the
 * query — `everywhere` by default, back to it when the query is cleared — and
 * the scope control drawn from the controls context.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { useState } from "react";
import type { SearchScope } from "../../core";
import { useViewEphemeral } from "../internal/use-view-ephemeral";
import {
  DataViewControlsProvider,
  type DataViewControlsContextValue,
} from "../components/controls/controls-context";
import { DataViewSearchScopeChip } from "../components/search-scope-chip";

afterEach(cleanup);

describe("useViewEphemeral — search scope", () => {
  it("is everywhere by default, per view, and clearing the query resets it", () => {
    const { result } = renderHook(() => useViewEphemeral("test.search-scope"));
    expect(result.current.searchScopeFor("inbox")).toBe("everywhere");
    act(() => result.current.setQuery("inbox", "hello"));
    act(() => result.current.setSearchScope("inbox", "view"));
    expect(result.current.searchScopeFor("inbox")).toBe("view");
    expect(result.current.searchScopeFor("sent")).toBe("everywhere");
    // Typing on keeps it.
    act(() => result.current.setQuery("inbox", "hello w"));
    expect(result.current.searchScopeFor("inbox")).toBe("view");
    // Clearing the query puts it back.
    act(() => result.current.setQuery("inbox", ""));
    expect(result.current.searchScopeFor("inbox")).toBe("everywhere");
  });
});

function Chip(props: { offered: boolean }) {
  const [scope, setScope] = useState<SearchScope>("everywhere");
  const value = {
    promotedSettings: [],
    searchScope: props.offered
      ? { scope, setScope, everywhereLabel: "All mail", viewName: "Inbox" }
      : null,
  } as unknown as DataViewControlsContextValue;
  return (
    <DataViewControlsProvider {...value}>
      <DataViewSearchScopeChip />
      <output data-testid="scope">{scope}</output>
    </DataViewControlsProvider>
  );
}

describe("DataViewSearchScopeChip", () => {
  it("toggles between the source's everywhere and the active view", () => {
    render(<Chip offered />);
    expect(screen.getByTestId("scope").textContent).toBe("everywhere");
    fireEvent.click(screen.getByText("In: Inbox"));
    expect(screen.getByTestId("scope").textContent).toBe("view");
    fireEvent.click(screen.getByText("All mail"));
    expect(screen.getByTestId("scope").textContent).toBe("everywhere");
  });

  it("draws nothing where the surface offers no choice", () => {
    render(<Chip offered={false} />);
    expect(screen.queryByText("All mail")).toBeNull();
  });
});
