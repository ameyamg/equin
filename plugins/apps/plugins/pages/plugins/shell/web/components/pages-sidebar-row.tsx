import type { IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { SidebarStrip } from "@plugins/primitives/plugins/app-shell/web";
import { sidebarRowPadXVar } from "@plugins/ui/plugins/tokens/plugins/sidebar-metrics/web";

/**
 * How loud a sidebar action row reads: `muted` for a quiet create affordance
 * ("New page"), `default` for a destination in the body colour ("Trash").
 */
export type PagesSidebarRowTone = "muted" | "default";

const TONE_CLASS: Record<PagesSidebarRowTone, string> = {
  // Quiet under the pointer too (a `nav` row brightens on hover).
  muted: "text-muted-foreground hover:text-muted-foreground",
  default: "text-foreground",
};

/**
 * A `nav` row keeps the body row's inline padding here (`p-row`'s), so the
 * footer's glyphs stay where they were before the rows became `nav` rows.
 */
const ROW_PAD_STYLE = sidebarRowPadXVar.style("var(--pad-row-x)");

/**
 * A Pages sidebar action row ("New page", "Trash"): the sidebar's row height
 * (`sidebarRowHeight`), a sidebar-sized icon, and its tone's text colour, on
 * the sidebar's rail — so the footer's rows line up with the page tree's rows
 * above them. The one rendering of such a row, so the footer's entries cannot
 * drift apart.
 *
 * A `nav` row, so in the app shell's icon rail it draws its glyph alone,
 * centred, its label kept as the accessible name; a click still acts. Its
 * full form keeps the body row's text, gap and padding.
 */
export function PagesSidebarRow({
  icon,
  label,
  onClick,
  disabled,
  tone,
}: {
  icon: IconRef;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone: PagesSidebarRowTone;
}) {
  return (
    // `lead="item"`: the mockup's 2px between the sidebar's stacked items.
    <SidebarStrip lead="item">
      <Row
        icon={<Icon icon={icon} className="size-sidebar-icon" />}
        size="nav"
        disabled={disabled}
        onClick={onClick}
        style={ROW_PAD_STYLE}
        className={`gap-sm text-body ${TONE_CLASS[tone]}`}
      >
        {label}
      </Row>
    </SidebarStrip>
  );
}
