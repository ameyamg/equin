import { useState } from "react";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { SidebarStrip } from "@plugins/primitives/plugins/app-shell/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { PageIcon } from "@plugins/page/plugins/editor/web";
import { isEmoji } from "@plugins/ui/plugins/icons/plugins/emoji/core";
import { QuickFindDialog } from "@plugins/search/plugins/quick-find/web";
import { pageDetailPane } from "@plugins/apps/plugins/pages/plugins/page-tree/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { sidebarRowPadXVar } from "@plugins/ui/plugins/tokens/plugins/sidebar-metrics/web";

const searchIcon = symbol("search");

/**
 * The mockup's 10px inline inset, spelled as a sum of density-ramp steps so it
 * scales with the density preset — set as the `nav` row's own inset, which the
 * icon rail drops (the glyph centred), where a `paddingLeft` would stay.
 */
const FIELD_STYLE = sidebarRowPadXVar.style(
  "calc(var(--space-sm) + var(--space-2xs))",
);

/**
 * Sidebar "Search" trigger: a filled, field-shaped button (32px, hairline
 * border, the search glyph then "Search" in muted label text) that opens the reusable
 * QuickFindDialog scoped to the "pages" source. A result is a link to the page
 * in the page-detail pane (⌘/middle-click: a new browser tab). It reads as a search field but is a button: the
 * typing happens in the dialog.
 */
export function PagesSearch() {
  const [open, setOpen] = useState(false);
  const openPane = useOpenPane();

  return (
    <>
      {/* No room under it: the section heads below open with their own. */}
      <SidebarStrip lead="group">
        {/* A field's placeholder: the label rung (13px), a step below the
            tree rows under it; its glyph the field's (icon-auto), not the
            nav rows' sidebar size. */}
        <Row
          size="nav"
          bordered
          icon={
            <Icon
              icon={searchIcon}
              className="icon-auto rail:size-sidebar-icon"
            />
          }
          onClick={() => setOpen(true)}
          style={FIELD_STYLE}
          // In the icon rail (a `nav` row, a rail cell): the search glyph
          // alone, no field box; a click still opens the dialog.
          className="h-8 gap-sm rounded-lg bg-muted text-label font-normal text-muted-foreground hover:border-popover-border hover:text-muted-foreground rail:border-transparent rail:bg-transparent"
        >
          Search
        </Row>
      </SidebarStrip>
      <QuickFindDialog
        open={open}
        onOpenChange={setOpen}
        sources={["pages"]}
        placeholder="Search pages…"
        resultActivation={(r) =>
          openPane.to(pageDetailPane, { pageId: r.entityId }, { mode: "push" })
        }
        renderIcon={(r) => {
          // Search metadata is untyped JSON; the reindexer writes the page's
          // emoji icon under `icon`.
          const icon: unknown = r.metadata?.icon;
          return (
            <PageIcon
              icon={typeof icon === "string" && isEmoji(icon) ? icon : null}
              className="size-4"
            />
          );
        }}
      />
    </>
  );
}
