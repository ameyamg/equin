import {
  appExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";

// `OverlayPanel` had a region fixture here (`ui-kit/overlay-panel-region`),
// gated by the layout harness's RAIL oracle: every child of the kit lands on
// the rail the panel publishes. Every floating panel is a part now and
// publishes no rail, so that oracle has nothing to read on it and the fixture
// is gone. A panel's edges are measured on real, opened panels instead
// (surface-parts' `css-swap.ts` and `edge-parity.ts`); a region fixture comes
// back when the harness's oracle reads the edge protocol (the rail deletion
// plan's task 10 replaces the rail oracle and its kit).
export const uiKitExhibits: Exhibit[] = [
  // Every kind of dropdown menu, held open — the real-app half of the Menu
  // prototype's side-by-side. An app exhibit: its icons are drawn from the
  // app's sprite sheet and its menus portal into the running page.
  appExhibit({
    id: "ui-kit/menu-sheet",
    label: "Dropdown menus",
    widths: [820, 1280],
    load: () => import("./menu-sheet"),
  }),
];
