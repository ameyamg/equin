import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Loading } from "../../web";

/** One loading state of each list-shaped variant, as a sidebar list draws it. */
function LoadingStates() {
  return (
    <>
      <Loading label="Loading views…" />
      <Loading variant="spinner" label="Checking 3 rows (Release)…" />
      <Loading variant="rows" count={3} label="Loading labels…" />
      <Loading variant="cards" count={2} />
    </>
  );
}

/**
 * A box drawn as an app sidebar's inner box (`data-nav-rail`, the `nav-rail`
 * container every `rail:` style queries): 48px is the icon rail at rest,
 * wider is the full sidebar. The full box is a region `xs` from its
 * edge with no text indent, said through the edge protocol
 * (`part-menu part-listbox`, the snug popover body's classes).
 */
function SidebarBox(props: { width: "rail" | "full" }) {
  return (
    <div
      data-nav-rail=""
      className={
        props.width === "rail"
          ? "@container/nav-rail w-12 rounded-md border bg-sidebar"
          : "@container/nav-rail w-60 part-menu part-listbox rounded-md border bg-sidebar"
      }
    >
      <LoadingStates />
    </div>
  );
}

export const loadingExhibits: Exhibit[] = [
  // A loading state in an app sidebar's icon rail is one rail cell — the
  // spinner — never its words or skeleton bars past the rail.
  isolatedExhibit({
    id: "loading/in-icon-rail",
    label: "Loading states in a sidebar's icon rail and in full",
    widths: [360],
    render: () => (
      <Stack direction="row" gap="lg" align="start">
        <SidebarBox width="rail" />
        <SidebarBox width="full" />
      </Stack>
    ),
  }),
];
