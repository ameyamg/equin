import { useMemo } from "react";
import type { Contribution } from "@plugins/framework/plugins/web-sdk/core";
import { isNodeData, useReorderedEntries } from "@plugins/reorder/web";
import {
  combineResources,
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { Apps, useCompiledApps } from "../slots";
import { useAppListing } from "./use-app-listing";
import { useFamilyMembersByHost, type ActiveApp } from "./app-families";

/**
 * Every app a launcher offers this user ({@link useAppListing}), in the order
 * the app rail shows them: the `Apps.App` slot's authored reorder layout
 * (`config/apps-core/app.jsonc`), apps the user hid left out. The one way to
 * list apps — the Home gallery, the launcher popover, the Desktop's launcher
 * and the menu-bar grid all read it, so no two of them can disagree.
 *
 * Never the raw registration order: that is a function of which plugins the
 * page happens to load and when (a scope's on-demand plugins land after the
 * page's own), so the same apps would list differently on two pages. Loading
 * until the layout and the listing are both known. An app family's members
 * are listed where the family's host app sits in that layout.
 */
export function useListedApps(): ResourceResult<ActiveApp[]> {
  const compiled = useCompiledApps();
  const membersByHost = useFamilyMembersByHost();
  const listing = useAppListing();
  // The contributions carry `_pluginId` + `id`, all the reorder key needs; they
  // lack `_slot`, so widen through `unknown`.
  const order = useReorderedEntries(
    Apps.App.id,
    compiled as unknown as Contribution[],
  );
  return useMemo(
    () =>
      mapResource(
        combineResources({ order, listing }),
        ({ order: { entries }, listing: isListed }) =>
          entries
            .filter((e) => !isNodeData(e))
            .map((e) => e as unknown as ActiveApp)
            // A family's members stand where its (unlisted) host sits.
            .flatMap((e) => [e, ...(membersByHost.get(e.id) ?? [])])
            .filter(isListed),
      ),
    [order, listing, membersByHost],
  );
}
