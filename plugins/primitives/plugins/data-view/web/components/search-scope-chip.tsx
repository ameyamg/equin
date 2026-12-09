import type { ReactNode } from "react";
import { SegmentedControl } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { dataPart, type SearchScope } from "../../core";
import { useDataViewControls } from "./controls/controls-context";

/**
 * Where the search runs, as one segmented choice: the source's everywhere
 * ("All mail") or the active view ("In: Inbox") — `searchEverywhere` on the
 * live source, the scope per view and per tab (`SearchScope`). Reads the
 * controls context; draws nothing on a surface that offers no choice. When
 * to show it is the arrangement's call: the host hands it as
 * `ToolbarParts.searchScope` only while a query is typed.
 */
export function DataViewSearchScopeChip(props: {
  className?: string;
}): ReactNode {
  const { searchScope } = useDataViewControls();
  if (searchScope === null) return null;
  const options: readonly { id: SearchScope; label: string }[] = [
    { id: "everywhere", label: searchScope.everywhereLabel },
    { id: "view", label: `In: ${searchScope.viewName}` },
  ];
  return (
    <ControlSizeProvider size="sm">
      <span className="contents" {...dataPart("dv.search-scope")}>
        <SegmentedControl
          label="Search in"
          options={options}
          value={searchScope.scope}
          onChange={searchScope.setScope}
          {...(props.className === undefined
            ? {}
            : { className: props.className })}
        />
      </span>
    </ControlSizeProvider>
  );
}
