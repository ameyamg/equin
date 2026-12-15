import {
  isolatedExhibit,
  type Exhibit,
} from "@plugins/plugin-meta/plugins/exhibits/core";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import type { CSSProperties, ReactNode } from "react";
import { Part } from "../../web";
import { at, DIMS, EndProbe, Probe } from "./kit";

// The edge protocol's parity proof (parts.css "THE EDGE PROTOCOL";
// research/2026-12-07-global-one-spacing-system-rail-deletion.md, task 1):
// in every kind of region a box can sit in, the surface parts' variables and
// the rail's formulas give the same numbers, on each side.
//
// Each region holds four METERS, two per question, one reading the rail and
// one reading the parts:
//
//   owed   what a follower pays      rail: the follower chain the rail's
//                                          `rail-follow` paid until the
//                                          plan's task 3 (owed → rail → the
//                                          pane's edge → the chrome pad)
//                                    parts: padding of `--part-owed-*`
//   edge   what a bleeding table     rail: `rail-start − owed` (data-table's
//          cancels                         own formula)
//                                    parts: margin of `--part-out-edge-*`
//
// A meter holds a zero-size probe at each end of its content box; parity is
// the rail's probe and the parts' probe standing on one x, at both ends. So
// the proof is a distance between two boxes and does not depend on how a
// region produces its place. Where a number is known it is asserted too, so
// two meters that are both dead do not pass.

const KEEP = transient("an exhibit's scroller");

const RAIL_OWED: CSSProperties = {
  paddingInline:
    "var(--rail-owed-start, var(--rail-start, var(--pane-inset, var(--chrome-pad-x)))) var(--rail-owed-end, var(--rail-end, var(--pane-inset, var(--chrome-pad-x))))",
};
const PARTS_OWED: CSSProperties = {
  paddingInline: "var(--part-owed-start) var(--part-owed-end)",
};
const RAIL_EDGE: CSSProperties = {
  marginInline:
    "calc(-1 * (var(--rail-start, 0px) - var(--rail-owed-start, var(--rail-start, 0px)))) calc(-1 * (var(--rail-end, 0px) - var(--rail-owed-end, var(--rail-end, 0px))))",
};
const PARTS_EDGE: CSSProperties = {
  marginInline:
    "calc(-1 * var(--part-out-edge-start)) calc(-1 * var(--part-out-edge-end))",
};

function Meter({
  id,
  className,
  style,
}: {
  id: string;
  className?: string;
  style: CSSProperties;
}) {
  return (
    <div className={className} style={style}>
      <Probe id={`${id}-start`} />
      <EndProbe id={`${id}-end`} />
    </div>
  );
}

/** The four meters, and a loose probe on the region's content edge. */
function Meters({ id }: { id: string }) {
  return (
    <>
      <Probe id={`${id}-loose`} />
      <Meter id={`${id}-rail-owed`} style={RAIL_OWED} />
      <Meter id={`${id}-parts-owed`} style={PARTS_OWED} />
      {/* The follower itself (the `text` placement): it reads the parts. */}
      <Meter id={`${id}-follow`} className="part-at-text" style={{}} />
      <Meter id={`${id}-rail-edge`} style={RAIL_EDGE} />
      <Meter id={`${id}-parts-edge`} style={PARTS_EDGE} />
    </>
  );
}

/** A follower pays what the parts say is owed, at both ends. */
function follows(id: string) {
  return [
    at(`${id}-follow-start`, 0, `${id}-parts-owed-start`),
    at(`${id}-follow-end`, 0, `${id}-parts-owed-end`),
  ];
}

/** The parts' meters stand where the rail's do, at both ends. */
function parity(id: string) {
  return [
    at(`${id}-parts-owed-start`, 0, `${id}-rail-owed-start`),
    at(`${id}-parts-owed-end`, 0, `${id}-rail-owed-end`),
    ...follows(id),
    at(`${id}-parts-edge-start`, 0, `${id}-rail-edge-start`),
    at(`${id}-parts-edge-end`, 0, `${id}-rail-edge-end`),
  ];
}

/** A region that PAID: a follower adds nothing, a table reaches the edge. */
function paid(id: string, edge = "origin") {
  return [
    ...parity(id),
    at(`${id}-rail-owed-start`, 0, `${id}-loose`),
    at(`${id}-rail-edge-start`, 0, edge),
  ];
}

/** A region that OWES `px`: a follower pays it, a table cancels nothing. */
function owing(id: string, px?: number) {
  return [
    ...parity(id),
    at(`${id}-rail-edge-start`, 0, `${id}-loose`),
    ...(px === undefined
      ? []
      : [at(`${id}-rail-owed-start`, px, `${id}-loose`)]),
  ];
}

// Literal class names: Tailwind emits what its scanner sees.
const PAYING = [
  ["rail-none", "rail-none"],
  ["rail-2xs", "rail-2xs"],
  ["rail-xs", "rail-xs"],
  ["rail-xsm", "rail-xsm"],
  ["rail-sm", "rail-sm"],
  ["rail-smd", "rail-smd"],
  ["rail-md", "rail-md"],
  ["rail-lg", "rail-lg"],
  ["rail-xl", "rail-xl"],
  ["rail-2xl", "rail-2xl"],
  ["rail-panel", "rail-panel"],
  ["rail-document", "rail-document"],
  ["rail-x-none", "rail-x-none"],
  ["rail-x-2xs", "rail-x-2xs"],
  ["rail-x-xs", "rail-x-xs"],
  ["rail-x-xsm", "rail-x-xsm"],
  ["rail-x-sm", "rail-x-sm"],
  ["rail-x-smd", "rail-x-smd"],
  ["rail-x-md", "rail-x-md"],
  ["rail-x-lg", "rail-x-lg"],
  ["rail-x-xl", "rail-x-xl"],
  ["rail-x-2xl", "rail-x-2xl"],
  ["rail-x-pane", "rail-x-pane"],
  // A row host: its text rail differs from its rail, its edges do not.
  ["rail-rows", "rail-xs rail-rows"],
] as const;

const OWING = [
  ["rail-owe-none", "rail-owe-none"],
  ["rail-owe-2xs", "rail-owe-2xs"],
  ["rail-owe-xs", "rail-owe-xs"],
  ["rail-owe-xsm", "rail-owe-xsm"],
  ["rail-owe-sm", "rail-owe-sm"],
  ["rail-owe-smd", "rail-owe-smd"],
  ["rail-owe-md", "rail-owe-md"],
  ["rail-owe-lg", "rail-owe-lg"],
  ["rail-owe-xl", "rail-owe-xl"],
  ["rail-owe-2xl", "rail-owe-2xl"],
  ["rail-owe-sidebar", "rail-owe-sidebar"],
  // An owing region on a box that also resets (what the sidebar's content
  // was while the sidebar's region was a rail class; it is `part-sidebar`
  // now, which publishes no rail and so has no rail side to compare).
  ["sidebar-content", "rail-owe-sidebar part-reset"],
] as const;

/** One region kind per line of the stage, each as wide as the stage. */
function Kind({ children }: { children: ReactNode }) {
  return <div className="min-h-2">{children}</div>;
}

const railRegions = isolatedExhibit({
  id: "surface-parts/protocol-parity-rail",
  label: "Edge protocol parity: every rail region class",
  widths: [360, 640],
  render: () => (
    <div>
      <Probe id="origin" />
      {PAYING.map(([id, className]) => (
        <Kind key={id}>
          <div className={className}>
            <Meters id={id} />
          </div>
        </Kind>
      ))}
      {OWING.map(([id, className]) => (
        <Kind key={id}>
          <div className={className}>
            <Meters id={id} />
          </div>
        </Kind>
      ))}
      {/* A band's content box (the strip placement), inside a row host. */}
      <Kind>
        <div className="rail-md rail-rows">
          <div className="part-at-edge-text">
            <div>
              <Meters id="band-region" />
            </div>
          </div>
        </div>
      </Kind>
      {/* A rail class on a scroller (Files' folder pane): the scroller's own
          reset must lose to the region. On both axes too. */}
      <Kind>
        <Scroll className="rail-x-sm" keep={KEEP}>
          <Meters id="scroller" />
        </Scroll>
      </Kind>
      <Kind>
        <Scroll axis="both" className="rail-x-lg" keep={KEEP}>
          <Meters id="scroller-both" />
        </Scroll>
      </Kind>
      {/* A region inside a region: nesting is shadowing. */}
      <Kind>
        <div className="rail-lg">
          <div className="rail-x-sm">
            <Meters id="nested" />
          </div>
        </div>
      </Kind>
      {/* A follower band inside an owing region: nothing changes below it
          (a follower does not clear the debt, in either system). */}
      <Kind>
        <div className="rail-owe-lg">
          <div className="part-at-text">
            <div className="rail-x-sm">
              <Meters id="region-in-follower" />
            </div>
          </div>
        </div>
      </Kind>
    </div>
  ),
  geometry: {
    dims: DIMS,
    invariants: [
      ...PAYING.flatMap(([id]) => paid(id)),
      at("rail-lg-loose", 16),
      at("rail-x-lg-loose", 16),
      ...OWING.flatMap(([id]) => owing(id)),
      ...owing("rail-owe-lg", 16),
      at("rail-owe-lg-loose", 0),
      // A band's content box: the strip placement speaks the protocol alone
      // (the rail says nothing of it). Nothing is owed in it, and the
      // region's edge is the strip's own padding away.
      ...follows("band-region"),
      at("band-region-parts-owed-start", 0, "band-region-loose"),
      at("band-region-parts-edge-start", 0, "origin"),
      ...paid("scroller"),
      ...paid("scroller-both"),
      ...parity("nested"),
      at("nested-rail-owed-start", 0, "nested-loose"),
      // The inner region's edge, 16 in: a table cancels the inner rail only.
      at("nested-rail-edge-start", 16),
      ...parity("region-in-follower"),
    ],
  },
});

const surfaces = isolatedExhibit({
  id: "surface-parts/protocol-parity-surfaces",
  label:
    "Edge protocol parity: part bodies, Full, the control panel, a bare pane, no surface",
  widths: [360, 640],
  render: () => (
    <div>
      <Probe id="origin" />
      {/* Outside every surface: the chrome pad, from the theme-scope root. */}
      <Kind>
        <Meters id="no-surface" />
      </Kind>
      {/* A bare pane body: what a pane root publishes. */}
      <Kind>
        <div className="[--pane-inset:var(--document-pad-x)] part-owed-floor">
          <Meters id="bare-pane" />
          {/* A pane inside a region that paid owes nothing. */}
          <div className="rail-lg">
            <div className="[--pane-inset:var(--document-pad-x)] part-owed-floor">
              <Meters id="pane-in-paid" />
            </div>
          </div>
          <div className="h-[60px]">
            <Part.Pane layout="flow">
              <Meters id="pane-flow" />
              <Part.Full>
                <Meters id="pane-flow-full" />
              </Part.Full>
            </Part.Pane>
          </div>
          <div className="h-[60px]">
            <Part.Pane layout="page">
              <Meters id="pane-page" />
            </Part.Pane>
          </div>
          <div className="h-[60px]">
            <Part.Pane layout="fill">
              <div>
                <Meters id="pane-fill" />
                <Part.Full>
                  <Meters id="pane-fill-full" />
                </Part.Full>
              </div>
            </Part.Pane>
          </div>
          <div className="h-[60px]">
            <Part.Pane
              layout="flow"
              toolbar={
                // A bar lays its content out on a line: one block, a whole
                // line wide, holds the meters.
                <div className="w-full">
                  <Meters id="pane-bar" />
                </div>
              }
            >
              <Probe id="pane-bar-body" />
            </Part.Pane>
          </div>
        </div>
      </Kind>
      <Kind>
        <Part.Panel header="Panel">
          <Meters id="panel-flow" />
        </Part.Panel>
      </Kind>
      <Kind>
        <Part.Panel header="Panel" layout="fill">
          <div>
            <Meters id="panel-fill" />
          </div>
        </Part.Panel>
      </Kind>
      <Kind>
        <Part.Card title="Card">
          <Meters id="card-flow" />
          <Part.Full>
            <Meters id="card-flow-full" />
          </Part.Full>
        </Part.Card>
      </Kind>
      <Kind>
        <Part.Card title="Card" layout="fill">
          <div>
            <Meters id="card-fill" />
          </div>
        </Part.Card>
      </Kind>
      {/* The control panel: each side its own distance; an inline group moves
          the start side alone. */}
      <Kind>
        <Probe id="cp" />
        <div data-geo="cp-box" className="cp-panel">
          <Meters id="cp-panel" />
          <div className="cp-group" data-inline="">
            <Meters id="cp-group" />
          </div>
        </div>
      </Kind>
      {/* A one-sided padder in a region that paid: the parts' distance is
          reset on the side padded, and still the region's on the other. */}
      <Kind>
        <div className="rail-lg" data-geo="one-sided">
          <div className="pl-md">
            <Probe id="one-sided-padder" />
            <Meter id="one-sided-parts-edge" style={PARTS_EDGE} />
          </div>
        </div>
      </Kind>
    </div>
  ),
  geometry: {
    dims: DIMS,
    invariants: [
      ...owing("no-surface"),
      ...owing("bare-pane", 16),
      ...parity("pane-in-paid"),
      at("pane-in-paid-rail-owed-start", 0, "pane-in-paid-loose"),
      ...paid("pane-flow"),
      at("pane-flow-loose", 16),
      ...owing("pane-flow-full", 16),
      at("pane-flow-full-loose", 0),
      ...paid("pane-page"),
      ...owing("pane-fill", 16),
      ...owing("pane-fill-full", 16),
      // A bar paid its inset: in the parts' terms nothing is owed inside it.
      // The rail says nothing in a bar, so the rail's chain gives the pane's
      // floor there (the one kind where the two differ, on purpose: a State
      // in a bar must not be inset twice). A follower reads the parts since
      // the plan's task 3: in a bar it pays nothing.
      at("pane-bar-parts-owed-start", 0, "pane-bar-loose"),
      at("pane-bar-rail-owed-start", 16, "pane-bar-loose"),
      ...follows("pane-bar"),
      at("pane-bar-parts-edge-start", 0, "pane-bar-rail-edge-start"),
      at("pane-bar-parts-edge-end", 0, "pane-bar-rail-edge-end"),
      ...parity("panel-flow"),
      at("panel-flow-rail-owed-start", 0, "panel-flow-loose"),
      ...owing("panel-fill"),
      ...parity("card-flow"),
      at("card-flow-rail-owed-start", 0, "card-flow-loose"),
      ...parity("card-flow-full"),
      at("card-flow-full-rail-edge-start", 0, "card-flow-full-loose"),
      ...owing("card-fill"),
      // The panel's box edge on both sides, from two different distances.
      ...parity("cp-panel"),
      at("cp-panel-rail-owed-start", 0, "cp-panel-loose"),
      at("cp-panel-rail-edge-start", 0, "cp"),
      { kind: "pinnedRight", slot: "cp-box" },
      ...parity("cp-group"),
      at("cp-group-rail-owed-start", 0, "cp-group-loose"),
      // The group's rail is counted from the panel's content edge.
      at("cp-group-rail-edge-start", 0, "cp-panel-loose"),
      // One-sided: the start stays on the padder, the end reaches the region.
      at("one-sided-parts-edge-start", 0, "one-sided-padder"),
    ],
  },
});

export const protocolParityExhibits: Exhibit[] = [railRegions, surfaces];
