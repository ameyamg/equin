import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Placeholder } from "../../web";

/** Never runs: an exhibit writes nothing (the action is only drawn). */
const retry = { label: "Retry", run: () => undefined };

/** The three error forms a sidebar list can show. */
function ErrorStates() {
  return (
    <>
      <Placeholder tone="error">
        Couldn&apos;t load: the server is down.
      </Placeholder>
      <Placeholder tone="error" action={retry}>
        Some rows could not refresh — timeout
      </Placeholder>
      <Placeholder tone="error" action={retry} actionAt="stacked">
        Couldn&apos;t load more.
      </Placeholder>
    </>
  );
}

/**
 * A box drawn as an app sidebar's inner box (`data-nav-rail`, the `nav-rail`
 * container every `rail:` style queries), at the given width: 48px is the icon
 * rail at rest, wider is the full sidebar. The full box is a region `xs` from its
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
      <ErrorStates />
    </div>
  );
}

/** Two stand-in rows: a row host's content, `Row` pills (`p-row`). */
function Rows() {
  return (
    <>
      {/* eslint-disable-next-line data-view/no-adhoc-row-list -- an exhibit's stand-in rows, not domain records */}
      {["Alpha", "Bravo"].map((label) => (
        <Row key={label}>{label}</Row>
      ))}
    </>
  );
}

// A Placeholder declares no inline inset: its text lands on the edge of the
// region it sits in — the region's edge in a plain region, the rows' text edge
// in a row host — level with the content around it.
export const placeholderExhibits: Exhibit[] = [
  isolatedExhibit({
    id: "placeholder/hosts",
    label: "Placeholder in a region, a row host and a padded box",
    widths: [320],
    render: () => (
      <Stack gap="lg">
        <Stack gap="none" className="part-inset-md rounded-md border">
          <Text variant="label">Region (part-inset-md)</Text>
          <Placeholder>No items yet.</Placeholder>
          <Text variant="body">Content on the region&apos;s edge</Text>
        </Stack>
        {/* A row host (the menu part): the placeholder on the rows' text. */}
        <Stack gap="none" className="part-menu rounded-md border">
          <Rows />
          <Placeholder>No more results.</Placeholder>
        </Stack>
        <Stack gap="none" className="p-md rounded-md border">
          <Text variant="label">Padded box (p-md)</Text>
          <Placeholder tone="error">Couldn&apos;t load the list.</Placeholder>
        </Stack>
      </Stack>
    ),
  }),
  // An error in an app sidebar's icon rail is one rail cell — the error mark,
  // its action the mark itself — never its words past the rail.
  isolatedExhibit({
    id: "placeholder/error-in-icon-rail",
    label: "Error states in a sidebar's icon rail and in full",
    widths: [360],
    render: () => (
      <Stack direction="row" gap="lg">
        <SidebarBox width="rail" />
        <SidebarBox width="full" />
      </Stack>
    ),
  }),
];
