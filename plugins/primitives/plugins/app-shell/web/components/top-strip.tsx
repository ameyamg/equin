import type { ComponentType, ReactNode } from "react";
import {
  SidebarTrigger,
  useSidebar,
  type SidebarToggleIcons,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { RenderSlot } from "@plugins/primitives/plugins/slot-render/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { AppShellBrand } from "./app-shell-brand";
import "./top-strip.css";

/**
 * One piece of the app's top strip: the app's own search (a `TopSearch`,
 * app-shell `top-search`), drawn centred over the content.
 */
export interface AppShellSearchItem {
  component: ComponentType;
}

/**
 * The strip itself (`AppShellLayout searchSlot`): the search centred on the
 * content, the sidebar toggle in the start gutter while the sidebar is not
 * shown as its full panel (closed, the icon rail, a phone's drawer) — while it
 * is, the toggle is in the sidebar's brand row ({@link SidebarBrandRow}).
 * With no sidebar, the brand's icon form leads instead. It reserves the
 * floating action bar's room on both sides, so the search stays centred.
 */
export function TopStrip({
  searchSlot,
  hasSidebar,
  hasBrand,
  sidebarToggleIcons,
}: {
  searchSlot: RenderSlot<AppShellSearchItem>;
  hasSidebar: boolean;
  hasBrand: boolean;
  sidebarToggleIcons: SidebarToggleIcons | undefined;
}): ReactNode {
  return (
    <div
      className="top-strip px-floating-bar-room anchor-floating-bar-band"
      data-part="app-shell.top-strip"
    >
      <div className="top-strip-row">
        <div className="top-strip-lead">
          {hasSidebar ? (
            <StripToggle icons={sidebarToggleIcons} />
          ) : (
            hasBrand && <AppShellBrand form="icon" />
          )}
        </div>
        <div className="top-strip-body">
          <searchSlot.Render>{(item) => <item.component />}</searchSlot.Render>
        </div>
      </div>
    </div>
  );
}

/** Whether the sidebar is drawn as its full panel, open (not the rail, not a
 *  phone's drawer): where its own brand row carries the toggle. */
function useSidebarPanelShown(): boolean {
  const { isMobile, form, open } = useSidebar();
  return !isMobile && form === "panel" && open;
}

function StripToggle({
  icons,
}: {
  icons: SidebarToggleIcons | undefined;
}): ReactNode {
  return useSidebarPanelShown() ? null : <SidebarTrigger icons={icons} />;
}

/**
 * The sidebar's brand row under a top strip: the brand, and the sidebar
 * toggle at the row's end while the full panel is shown (the strip has no
 * header row of a pane to carry it).
 */
export function SidebarBrandRow({
  brand,
  sidebarToggleIcons,
}: {
  brand: ReactNode;
  sidebarToggleIcons: SidebarToggleIcons | undefined;
}): ReactNode {
  // In the rail and on a phone the row is the brand alone, as without a strip
  // (the rail draws it as its one cell).
  if (!useSidebarPanelShown()) return brand;
  return (
    <Line className="gap-xs">
      <Fill>{brand}</Fill>
      <SidebarTrigger icons={sidebarToggleIcons} />
    </Line>
  );
}
