import {
  formatLineageNode,
  formatLineagePath,
  type LineageNode,
} from "../../core";
import { collectLineage } from "./collect-lineage";

/**
 * Where a generic primitive's element is written, as a stable name for a
 * report's fingerprint: the innermost UI-context node above `el` —
 * `apps-core.tab-bar@apps.tab-bar` for the app tab strip — and the full
 * lineage path beside it.
 *
 * A primitive has no name of its own (an adaptive bar's `label` defaults to
 * "More"; a windowed list has none), and the DOM already holds the answer.
 * Not `nearestSource` (the build-stamped `<file>:<line>`): above a
 * primitive's root that is the picker's own marker or another primitive —
 * the same constant for every instance.
 *
 * `region` is the innermost region (a pane, a window) in the same stable
 * spelling: what tells apart two hosts of one generic contribution (every
 * DataView list is `primitives.data-view.list@primitives.data-view.view`).
 *
 * `originPath` is never for a fingerprint: it embeds per-instance region ids
 * (two conversation panes would split one finding in two).
 *
 * On a fault path only: the walk climbs ancestors and portal chains.
 */
export function lineageOrigin(el: Element): {
  origin?: string;
  originPath?: string;
  region?: string;
} {
  const nodes = collectLineage(el);
  const innermost = nodes[nodes.length - 1];
  const path = formatLineagePath(nodes);
  let region: LineageNode | undefined;
  for (const n of nodes) if (n.kind === "region") region = n;
  return {
    origin: innermost === undefined ? undefined : stableNode(innermost),
    originPath: path === "" ? undefined : path,
    region: region === undefined ? undefined : stableNode(region),
  };
}

/**
 * A node in the parts that are the same on every mount: a contribution is
 * already an id-free name (`plugin@slot`); a region's spelling carries the
 * per-instance pane/tab id, so it is reduced to `plugin#kind` — the pane
 * `apps.places.places-map#pane`, whichever tab shows it.
 */
function stableNode(n: LineageNode): string {
  return n.kind === "contribution"
    ? formatLineageNode(n)
    : `${n.pluginId ?? ""}#${n.regionKind}`;
}
