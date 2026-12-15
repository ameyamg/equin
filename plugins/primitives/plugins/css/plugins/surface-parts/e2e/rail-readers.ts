// Where would a primitive land somewhere else if it read the surface parts'
// edge protocol instead of the rail? (research/2026-12-07-global-one-spacing-
// system-rail-deletion.md, task 2.) `edge-parity.ts` compares the two systems'
// VARIABLES at every element; this probe looks at the READERS: every element
// that reads the rail today (a follower, a bleed, a band, a control panel
// row, a table's bleed, a pane message, loose text on the text rail), with
// the number the rail gives it and the number the protocol would give the
// placement the plan replaces it with, on the same element of the same page.
// A reader whose two numbers differ is a box that moves when its plan task
// lands.
//
// Per reader it also says what the plan's closures would change even where
// the two numbers agree: a follower inside a follower (the trap-1 child
// rule), a follower under a padder in an unpaid body (decision 3), a sticky
// band in a paid region (decision 4: its mask widens), a follower that
// resolves through the chrome pad, a bleed in a body that paid nothing.
//
// Per overlay host (popover, menu, listbox, dialog) it reads the host's rail
// and text rail and what a panel part's skin would give, and lists the loose
// blocks of a row host with the edge each stands on.
//
// Screens: `--states <file>` (surface-shots.ts's format: `open`, `force`,
// `expand`) and / or `--crawl /app,/app2`: each path is probed at rest, then
// every entry of its sidebar (`--max-links`, each clicked once), then after a click on the first
// row of a list (a detail pane), and on each of those every popup trigger
// (`[aria-haspopup]`, one per label, `--max-triggers`) is clicked, probed and
// closed, and a row's context menu is opened. Only popup triggers and rows
// are clicked. A sidebar entry that is an action, not a navigation, would be
// clicked too: none is on the apps crawled so far.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/surface-parts/e2e/rail-readers.ts \
//     --crawl /agents,/settings [--states states.json] --out "$EQUIN_SCRATCH/readers.json"
//   … --summarize a.json,b.json     (no browser: prints the tables of several runs)

import { readFileSync, writeFileSync } from "node:fs";
import type { Page } from "playwright";
import { z } from "zod";
import {
  arg,
  numArg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import {
  armLiveRead,
  forceLiveRead,
} from "@plugins/network/plugins/live/plugins/live-state/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs the apps to crawl, or a list of screens with ids that exist on the deploy it opens.",
  },
} satisfies E2eScript;

const stateSchema = z.object({
  name: z.string(),
  path: z.string(),
  expand: z.array(z.string()).optional(),
  open: z.array(z.string()).optional(),
  force: z
    .object({
      key: z.string(),
      params: z.record(z.string(), z.string()).optional(),
      to: z.enum(["loading", "error"]),
      armed: z.literal(true).optional(),
    })
    .optional(),
});
type State = z.infer<typeof stateSchema>;

/** One element that reads the rail. */
interface Reader {
  /** What it is: follow, bleed, band, text-indent, pane-message, cp, table-bleed, table-inline, scroll-pin, table-end. */
  kind: string;
  /** The plan task that moves it onto the protocol. */
  task: string;
  /** Which primitive (or "feature") wrote it, as far as the DOM says. */
  primitive: string;
  element: string;
  /** The surface it stands in: pane, sidebar, overlay:<kind>, control-panel, none. */
  surface: string;
  /** Start and end, px: what the rail gives; what the protocol would. */
  rail: [number, number];
  proto: [number, number];
  /** Why they differ ("" when they agree). */
  cause: string;
  /** What a closure of the plan changes here, e.g. `nested-follower:16`. */
  flags: string[];
}

/** One overlay host on screen. */
interface Host {
  kind: string;
  element: string;
  onPart: boolean;
  rows: boolean;
  controlPanel: boolean;
  /** Its rail and text rail today (start side, px). */
  rail: number;
  text: number;
  /** A panel part's text edge: the popover skin's, the menu skin's. */
  partPopover: number;
  partMenu: number;
  /** Loose blocks (text outside every row and strip), by the edge they stand on. */
  loose: { on: string; text: string }[];
}

interface Report {
  elements: number;
  readers: Reader[];
  hosts: Host[];
  /** Rail region classes on screen, by class signature. */
  regions: Record<string, number>;
  facts: Record<string, number>;
}

async function probe(page: Page): Promise<Report> {
  return page.evaluate(() => {
    const OWED = (s: string) =>
      `var(--rail-owed-${s}, var(--rail-${s}, var(--pane-inset, var(--chrome-pad-x))))`;
    const PROBES: [string, string][] = [];
    for (const s of ["start", "end"]) {
      PROBES.push(
        [`--rr-owed-${s}`, OWED(s)],
        [
          `--rr-paid-${s}`,
          `calc(var(--rail-${s}, 0px) - var(--rail-owed-${s}, var(--rail-${s}, 0px)))`,
        ],
        [`--rr-rail-${s}`, `var(--rail-${s}, 0px)`],
        // `menu-field` outside a control panel: no rail reads as its own
        // margin (so it takes none), which is not what a rail of 0 does.
        [`--rr-field-${s}`, `var(--rail-${s}, var(--space-sm, 0px))`],
        [
          `--rr-band-${s}`,
          `var(--rail-text-${s}, var(--rail-${s}, var(--pane-inset, var(--chrome-pad-x))))`,
        ],
        [
          `--rr-indent-${s}`,
          `max(0px, calc(var(--rail-text-${s}, var(--rail-${s}, 0px)) - var(--rail-${s}, 0px)))`,
        ],
        [`--rr-text-${s}`, `var(--rail-text-${s}, var(--rail-${s}, 0px))`],
        // The parts' distances are inherited as the expressions their
        // regions wrote (syntax `*`, parts.css): read resolved here, as a
        // reader on this element resolves them.
        [`--rr-resolved-part-owed-${s}`, `var(--part-owed-${s})`],
        [`--rr-resolved-part-out-edge-${s}`, `var(--part-out-edge-${s})`],
      );
    }
    PROBES.push(
      // A marker where the follower chain reaches the chrome pad.
      [
        "--rr-floor",
        "var(--rail-owed-start, var(--rail-start, var(--pane-inset, -77777px)))",
      ],
      ["--rr-part-popover", "var(--part-popover-pad, var(--popover-pad, 0px))"],
      ["--rr-part-menu-fill", "var(--panel-pad, var(--space-xs, 0px))"],
      ["--rr-row-pad", "var(--pad-row-x, 0px)"],
    );
    for (const [name] of PROBES) {
      try {
        CSS.registerProperty({
          name,
          syntax: "<length>",
          inherits: false,
          initialValue: "-99999px",
        });
      } catch (err) {
        // Registered by an earlier probe of this page.
        if (!(err instanceof DOMException)) throw err;
      }
    }
    document.getElementById("rr-probe-style")?.remove();
    const style = document.createElement("style");
    style.id = "rr-probe-style";
    style.textContent = `* { ${PROBES.map(([n, f]) => `${n}: ${f};`).join(" ")} }`;
    document.head.append(style);

    const px = (v: string) => Math.round(parseFloat(v) * 100) / 100;
    const read = (el: Element, name: string) =>
      px(
        getComputedStyle(el).getPropertyValue(
          name.startsWith("--part-") ? `--rr-resolved${name.slice(1)}` : name,
        ),
      );
    const pair = (el: Element, name: string): [number, number] => [
      read(el, `${name}-start`),
      read(el, `${name}-end`),
    ];
    const same = (a: [number, number], b: [number, number]) =>
      Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05;

    const PADDER =
      /^(p[xlrse]?-(?!none)[\w.-]+|rail-(follow|bleed|band|text-indent)|cp-(row|rule|setting|form-box|band|field)|menu-field)$/;
    const PAD_UTILITY = /^p[xlrse]?-(?!none)[\w.-]+$/;
    const REGION =
      /^(rail-(x-|owe-)?(none|2xs|xs|xsm|sm|smd|md|lg|xl|2xl|panel|document|pane|sidebar)|cp-panel|cp-group|part-region|part-owed-floor)$/;
    const RAIL_REGION =
      /^rail-(x-|owe-)?(none|2xs|xs|xsm|sm|smd|md|lg|xl|2xl|panel|document|pane|sidebar)$/;
    const has = (el: Element, re: RegExp) =>
      [...el.classList].some((c) => re.test(c));
    const drawn = (el: Element) => el.getClientRects().length > 0;

    const describe = (el: Element) => {
      const classes = [...el.classList].filter((c) =>
        /^(p[xytblrse]?-|rail-|part-|cp-|menu-field|dt-|loading-|sticky$)/.test(
          c,
        ),
      );
      const marks = [...el.attributes]
        .filter((a) =>
          /^(data-(part|slot|testid|skin|layout|overlay-panel|list-captions)|role)$/.test(
            a.name,
          ),
        )
        .map((a) => `[${a.name}${a.value ? `=${a.value.slice(0, 28)}` : ""}]`);
      return `${el.tagName.toLowerCase()}${classes.map((c) => `.${c}`).join("")}${marks.join("")}`;
    };

    const HOSTS =
      '[data-overlay-panel], [data-slot="dialog-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [role="dialog"], [role="menu"], [role="listbox"]';
    const surfaceOf = (el: Element) => {
      if (el.closest(".cp-panel") !== null) return "control-panel";
      const host = el.closest(HOSTS);
      if (host !== null) {
        const slot =
          host.getAttribute("data-slot") ?? host.getAttribute("role") ?? "";
        const top = host.closest('[data-slot="dialog-content"]') ?? host;
        return `overlay:${(top.getAttribute("data-slot") ?? slot ?? "panel").replace("-content", "") || "popover"}`;
      }
      if (el.closest('[data-slot="sidebar"]') !== null) return "sidebar";
      if (el.closest(".part-card") !== null) return "card";
      if (el.closest(".part-pane, [data-pane-root], .part-owed-floor") !== null)
        return "pane";
      return "none";
    };

    /** The topmost ancestor (from `from` up) where rail and parts disagree on `key`. */
    const origin = (
      from: Element | null,
      rail: string,
      part: string,
    ): Element | null => {
      let top: Element | null = null;
      for (let el = from; el !== null; el = el.parentElement) {
        if (same(pair(el, rail), pair(el, part))) break;
        top = el;
      }
      return top;
    };
    const causeOf = (o: Element | null, owed: boolean): string => {
      if (o === null) return "";
      const parent = o.parentElement;
      if (o.classList.contains("part-bar")) return "inside a part's bar";
      if (o.classList.contains("part-full")) return "a Full's own box";
      if (parent?.classList.contains("part-full") === true)
        return owed ? "the end side under a Full" : "under a Full";
      if (has(o, /^(rail-follow|part-at-text)$/))
        return "under a follower band";
      if (has(o, /^rail-(bleed|band)$/)) return "under a bleed or a band";
      if (has(o, PAD_UTILITY))
        return `under a padder (${[...o.classList].filter((c) => PAD_UTILITY.test(c)).join(" ")})`;
      if (has(o, PADDER)) return `under ${describe(o)}`;
      if (o.classList.contains("part-reset"))
        return "under a scroller or a row layout (part-reset)";
      return `under ${describe(o)}`;
    };

    const readers: Reader[] = [];
    interface Reader {
      kind: string;
      task: string;
      primitive: string;
      element: string;
      surface: string;
      rail: [number, number];
      proto: [number, number];
      cause: string;
      flags: string[];
    }
    const push = (
      el: Element,
      r: Omit<Reader, "element" | "surface" | "flags"> & { flags?: string[] },
    ) => {
      const flags = r.flags ?? [];
      if (!drawn(el)) flags.push("not-drawn");
      readers.push({
        ...r,
        flags,
        element: describe(el),
        surface: surfaceOf(el),
      });
    };

    const followerPrimitive = (el: Element) => {
      if (el.classList.contains("loading-delayed")) return "Loading";
      if (el.closest('[data-slot="sidebar-menu"]') === el)
        return "sidebar menu";
      if (el.closest(".dt-grid, [role=table], [role=treegrid]") !== null)
        return "DataTable";
      if (el.getAttribute("data-part")?.startsWith("dv.") === true)
        return "DataView";
      if (
        el.closest("[data-part^='dv.']") !== null ||
        el.querySelector("[data-part^='dv.']") !== null ||
        el.hasAttribute("data-list-captions") ||
        el.getAttribute("data-testid") === "not-known-rows-tail"
      )
        return "DataView";
      return "band (DataView body or feature code)";
    };

    /** What the closures would change at a follower. */
    const followerFlags = (el: Element, pay: [number, number]) => {
      const flags: string[] = [];
      if (read(el, "--rr-floor") === -77777) flags.push("chrome-pad-arm");
      // Decision 4: a pinned band in a region that paid. It pays nothing
      // itself there, so this is asked before the "pays nothing" return.
      let sticky = getComputedStyle(el).position === "sticky";
      let up = el.parentElement;
      for (let i = 0; i < 3 && up !== null && !sticky; i += 1) {
        sticky = getComputedStyle(up).position === "sticky";
        up = up.parentElement;
      }
      const paidHere = pair(el, "--rr-paid");
      if (sticky && (paidHere[0] > 0 || paidHere[1] > 0))
        flags.push(`sticky-in-paid:${paidHere[0]}`);
      if (pay[0] <= 0 && pay[1] <= 0) return flags;
      const mine = pair(el, "--part-owed");
      let hops = 0;
      for (let a = el.parentElement; a !== null; a = a.parentElement) {
        hops += 1;
        if (!same(pair(a, "--part-owed"), mine)) break;
        // The box that publishes what is owed here (a table's grid, a pane's
        // body) is the region itself, not a padder inside it.
        if (
          a.parentElement === null ||
          !same(pair(a.parentElement, "--part-owed"), mine)
        )
          break;
        const cs = getComputedStyle(a);
        const padL = px(cs.paddingLeft);
        const padR = px(cs.paddingRight);
        if (has(a, /^(rail-follow|part-at-text)$/) && (padL > 0 || padR > 0)) {
          flags.push(`nested-follower:${padL}`);
          break;
        }
        if (has(a, REGION)) break;
        if (padL > 0 || padR > 0) {
          const util = [...a.classList].filter((c) => PAD_UTILITY.test(c));
          flags.push(
            util.length > 0
              ? `under-padder:${padL}(${util.join(" ")})`
              : `under-raw-padding:${padL}`,
          );
          break;
        }
      }
      return flags;
    };

    const all = [...document.querySelectorAll("body *")];
    const MENU_RAIL_READER = "rail reader inside a menu part";
    /** A box that steps out to the region's edge: a band, a bleed. */
    const isRailStrip = (cl: DOMTokenList) =>
      cl.contains("rail-bleed") ||
      cl.contains("rail-band") ||
      cl.contains("part-at-edge-pad");
    let railReadersInMenu = 0;
    for (const el of all) {
      // A menu body (`part-menu`, the menu part) publishes no rail: what
      // stands in it finds its edge through the protocol alone, so there is
      // no rail number to compare with. A box that still reads the rail
      // there (a band, a bleed) lands on its fallback: counted, and the run
      // fails (`MENU_RAIL_READER`).
      // The same for every floating panel (`OverlayPanel`: each is a part,
      // dialogs and sheets included), except under something inside it that
      // publishes the rail again (a surface part's region).
      const inMenu =
        // …and the region openers that are parts since the plan's task 7
        // (`Column inset`, the inspector section card, the detail stack).
        el.closest(
          "[data-overlay-panel], .part-column, .part-inspector, .part-detail-stack, .part-bare, .part-sidebar",
        ) !== null &&
        getComputedStyle(el).getPropertyValue("--rail-start").trim() === "";
      const parent = el.parentElement ?? el;
      const cl = el.classList;
      if (inMenu) {
        // `rail-bleed` is `part-at-edge-pad` under its old name: it reads
        // the protocol, not the rail.
        if (
          !cl.contains("part-at-edge-pad") &&
          !cl.contains("rail-bleed") &&
          isRailStrip(cl)
        )
          railReadersInMenu += 1;
        continue;
      }
      if (cl.contains("rail-follow") || cl.contains("part-at-text")) {
        const rail = pair(el, "--rr-owed");
        const proto = pair(el, "--part-owed");
        const primitive = followerPrimitive(el);
        push(el, {
          kind: "follow",
          task:
            primitive === "band (DataView body or feature code)" ? "3/9" : "3",
          primitive,
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(el, "--rr-owed", "--part-owed"), true),
          flags: followerFlags(el, rail),
        });
      }
      // `part-at-edge-pad` reads the protocol already (plan task 4): it is
      // kept here so that a site where the rail's number was another one (a
      // site that moved when its reader switched) is still listed.
      if (isRailStrip(cl)) {
        const isBand = cl.contains("rail-band");
        const rail = pair(el, "--rr-rail");
        // What the box reads on itself. `part-at-edge-pad` says `inherit`
        // (its parent's distance); the legacy `rail-bleed` given the same
        // declarations would too.
        const proto = pair(parent, "--part-out-edge");
        const owed = pair(parent, "--part-owed");
        const paid = pair(parent, "--rr-paid");
        let cause = "";
        if (!same(rail, proto)) {
          cause = same(paid, proto)
            ? "an owing region: the rail cancels what nobody applied"
            : causeOf(origin(parent, "--rr-paid", "--part-out-edge"), false);
        }
        const flags: string[] = [];
        if (rail[0] === 0 && rail[1] === 0 && (owed[0] > 0 || owed[1] > 0))
          flags.push(`unpaid-body:${owed[0]}`);
        const band = parent.closest(".rail-follow, .part-at-text");
        if (band !== null && !same(rail, proto))
          flags.push(
            `in-follower-band:${px(getComputedStyle(band).paddingLeft)}`,
          );
        const sep =
          cl.contains("my-menu-separator") ||
          el.getAttribute("role") === "separator";
        const strip =
          cl.contains("my-overlay-header") || cl.contains("my-overlay-footer");
        push(el, {
          kind: isBand ? "band-margin" : "bleed",
          task: strip ? "6" : isBand ? "7" : "4",
          primitive: sep
            ? "separator"
            : strip
              ? "overlay strip"
              : isBand
                ? "Band / sheet strip"
                : cl.contains("part-at-edge-pad")
                  ? "strip (part-at-edge-pad)"
                  : "strip (rail-bleed)",
          rail,
          proto,
          cause,
          flags,
        });
        if (isBand) {
          // The band's padding: the text rail today; out + owed on the protocol.
          const pad = pair(el, "--rr-band");
          const after: [number, number] = [
            proto[0] + owed[0],
            proto[1] + owed[1],
          ];
          const rowPad = read(el, "--rr-row-pad");
          push(el, {
            kind: "band-padding",
            task: strip ? "6" : "7",
            primitive: strip ? "overlay strip" : "Band / sheet strip",
            rail: pad,
            proto: after,
            cause: same(pad, after)
              ? ""
              : Math.abs(pad[0] - after[0] - rowPad) < 0.05
                ? "a row host's text rail (one row pad)"
                : cause || "the text rail",
          });
        }
      }
      if (cl.contains("rail-text-indent")) {
        const rail = pair(el, "--rr-indent");
        push(el, {
          kind: "text-indent",
          task: "7 (after 6)",
          primitive: cl.contains("loading-delayed")
            ? "Loading (text)"
            : "Placeholder",
          rail,
          proto: [0, 0],
          cause: same(rail, [0, 0]) ? "" : "a row host's text rail",
        });
      }
      if (cl.contains("rail-x-pane")) {
        const rail = pair(el, "--rr-rail");
        const proto = pair(parent, "--part-owed");
        push(el, {
          kind: "pane-message",
          task: "7",
          primitive: "PaneMessage",
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(parent, "--rr-owed", "--part-owed"), true) ||
              "it pays the pane inset whatever its region paid",
        });
      }
      const cp = [...cl].find((c) =>
        /^(cp-(row|rule|setting|band)|menu-field)$/.test(c),
      );
      if (cp !== undefined) {
        // Outside a control panel the rail's formula read the START rail
        // for both sides of a search field's room.
        const rail: [number, number] =
          cp === "menu-field" && el.closest(".cp-panel") === null
            ? [read(el, "--rr-field-start"), read(el, "--rr-field-start")]
            : pair(el, "--rr-rail");
        // Each reads the distance on its own box (a row says `inherit`
        // there and its children reset it).
        const proto = pair(el, "--part-out-edge");
        push(el, {
          kind: "cp",
          task: "5",
          primitive: cp,
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(parent, "--rr-paid", "--part-out-edge"), false) ||
              "an owing region",
        });
      }
      const inline = el.getAttribute("style") ?? "";
      if (inline.includes("--dt-bleed-start")) {
        const rail = pair(el, "--rr-paid");
        const proto = pair(el, "--part-out-edge");
        push(el, {
          kind: "table-bleed",
          task: "3",
          primitive: "DataTable",
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(el, "--rr-paid", "--part-out-edge"), false),
        });
      } else if (
        inline.includes("var(--rail-owed-") &&
        !/--rail-owed-start:\s*var\(--rail-start\)/.test(inline)
      ) {
        const rail = pair(el, "--rr-owed");
        const proto = pair(el, "--part-owed");
        push(el, {
          kind: "table-inline",
          task: "3",
          primitive: "DataTable / DataView (inline rail read)",
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(el, "--rr-owed", "--part-owed"), true),
          flags: followerFlags(el, rail).filter((f) => !f.startsWith("sticky")),
        });
      }
      if (cl.contains("dt-grid")) {
        const cs = getComputedStyle(el);
        const edge = cs.getPropertyValue("--rail-edge").trim() || "(unset)";
        const end = cs.getPropertyValue("--part-end").trim() || "(unset)";
        if (edge !== end)
          push(el, {
            kind: "table-end",
            task: "3",
            primitive: "DataTable",
            rail: [0, 0],
            proto: [0, 0],
            cause: `--rail-edge ${edge}, --part-end ${end}`,
          });
      }
      if (cl.contains("scroll-edge-fade")) {
        // Its two fade strips (pseudo-elements, so they read this element's
        // values) step out by the rail to span the scroller's own padding.
        const rail = pair(el, "--rr-rail");
        const proto = pair(el, "--part-out-edge");
        push(el, {
          kind: "edge-fade",
          task: "3",
          primitive: "scroll-edge-fade",
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(el, "--rr-rail", "--part-out-edge"), false),
        });
      }
      if (
        parent.hasAttribute("data-scroll-x-path") &&
        !el.hasAttribute("data-scroll-x-path") &&
        !el.hasAttribute("data-scrolls-x")
      ) {
        const rail = pair(el, "--rr-paid");
        const proto = pair(el, "--part-out-edge");
        push(el, {
          kind: "scroll-pin",
          task: "3",
          primitive: "Scroll (sideways path)",
          rail,
          proto,
          cause: same(rail, proto)
            ? ""
            : causeOf(origin(el, "--rr-paid", "--part-out-edge"), false),
        });
      }
    }

    // Overlay hosts.
    const hosts: Host[] = [];
    interface Host {
      kind: string;
      element: string;
      onPart: boolean;
      rows: boolean;
      controlPanel: boolean;
      rail: number;
      text: number;
      partPopover: number;
      partMenu: number;
      loose: { on: string; text: string }[];
    }
    const hostEls = [...document.querySelectorAll(HOSTS)].filter(
      (el) => drawn(el) && el.parentElement?.closest(HOSTS) == null,
    );
    const ROWS =
      '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [class~="px-row"], [class~="p-row"]';
    const STRIPS =
      ".part-at-edge-text, .rail-bleed, .part-at-edge-pad, [role=separator], .my-menu-separator";
    for (const outer of hostEls) {
      // The box that pads: the host itself, or the overlay panel in it.
      const el =
        outer.matches("[data-overlay-panel]") ||
        outer.querySelector("[data-overlay-panel]") === null
          ? outer
          : outer.querySelector("[data-overlay-panel]")!;
      const rows = el.classList.contains("rail-rows");
      const rail = read(el, "--rr-rail-start");
      const text = read(el, "--rr-text-start");
      const fill = read(el, "--rr-part-menu-fill");
      const rowPad = read(el, "--rr-row-pad");
      const loose: { on: string; text: string }[] = [];
      if (rows || outer.querySelector(ROWS) !== null) {
        const box = el.getBoundingClientRect();
        const left = box.left + px(getComputedStyle(el).borderLeftWidth);
        const blocks = new Map<Element, number>();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
          if ((n.textContent ?? "").trim() === "") continue;
          const holder = n.parentElement;
          if (holder === null || !drawn(holder)) continue;
          if (holder.closest(ROWS) !== null || holder.closest(STRIPS) !== null)
            continue;
          let block: Element = holder;
          while (
            block.parentElement !== null &&
            block.parentElement !== el &&
            block.parentElement.querySelector(ROWS) === null
          )
            block = block.parentElement;
          range.selectNodeContents(n);
          const r = range.getBoundingClientRect();
          if (r.width === 0) continue;
          blocks.set(block, Math.min(blocks.get(block) ?? Infinity, r.left));
        }
        for (const [block, x] of blocks) {
          const off = Math.round((x - left) * 10) / 10;
          loose.push({
            on:
              Math.abs(off - rail) < 1
                ? "fill"
                : Math.abs(off - text) < 1
                  ? "text"
                  : `${off}px`,
            text: (block.textContent ?? "").trim().slice(0, 40),
          });
        }
      }
      hosts.push({
        kind: (
          outer.getAttribute("data-slot") ??
          outer.getAttribute("role") ??
          "popover"
        ).replace("-content", ""),
        element: describe(el),
        onPart: outer.querySelector(".part-panel") !== null,
        rows,
        controlPanel: outer.querySelector(".cp-panel") !== null,
        rail,
        text,
        partPopover: read(el, "--rr-part-popover"),
        partMenu: Math.round((fill + rowPad) * 100) / 100,
        loose,
      });
    }

    // Rail region classes, by signature.
    const regions: Record<string, number> = {};
    let onScroller = 0;
    for (const el of all) {
      if (!has(el, RAIL_REGION) || !drawn(el)) continue;
      const sig = [...el.classList]
        .filter((c) => /^rail-/.test(c))
        .sort()
        .join(" ");
      const slot = el.hasAttribute("data-overlay-panel")
        ? " [overlay]"
        : el.getAttribute("data-slot")
          ? ` [${el.getAttribute("data-slot")}]`
          : "";
      regions[sig + slot] = (regions[sig + slot] ?? 0) + 1;
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowX + cs.overflowY)) onScroller += 1;
    }
    const fullInRail = [...document.querySelectorAll(".part-full")].filter(
      (el) => {
        const region = el.parentElement?.closest(
          `.part-region, [class*="rail-"]`,
        );
        return (
          region != null &&
          !region.classList.contains("part-region") &&
          has(region, RAIL_REGION)
        );
      },
    ).length;
    const scopeInPaid = [
      ...document.querySelectorAll("[data-theme-scope]"),
    ].filter((el) => {
      const p = el.parentElement;
      if (p === null) return false;
      const paid = pair(p, "--rr-paid");
      return paid[0] > 0 || paid[1] > 0;
    }).length;
    style.remove();
    return {
      elements: all.length,
      readers,
      hosts,
      regions,
      facts: {
        "rail region class on a scroller": onScroller,
        "Part.Full inside a rail region": fullInRail,
        "theme scope inside a paid region": scopeInPaid,
        [MENU_RAIL_READER]: railReadersInMenu,
        "edge-fade scroller":
          document.querySelectorAll(".scroll-edge-fade").length,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// The summary: sites, grouped by plan task and app.

type Reports = Record<string, Report>;

const appOf = (state: string) =>
  state.replace(/^\//, "").split(/[/ ]/)[0] || "home";
const delta = (r: Reader) =>
  `${fmt(r.proto[0] - r.rail[0])}/${fmt(r.proto[1] - r.rail[1])}`;
const fmt = (n: number) => `${n > 0 ? "+" : ""}${Math.round(n * 10) / 10}`;

function summarize(reports: Reports): string {
  const lines: string[] = [];
  const states = Object.keys(reports);
  lines.push(`states: ${states.length}`);
  // Readers: totals per task, then every site that moves or carries a flag.
  const total = new Map<string, { n: number; moves: number }>();
  const sites = new Map<
    string,
    { n: number; states: Set<string>; apps: Set<string> }
  >();
  for (const [state, report] of Object.entries(reports)) {
    for (const r of report.readers) {
      if (r.flags.includes("not-drawn")) continue;
      const moves = r.cause !== "";
      const t = total.get(`${r.task} ${r.kind}`) ?? { n: 0, moves: 0 };
      t.n += 1;
      if (moves) t.moves += 1;
      total.set(`${r.task} ${r.kind}`, t);
      const flags = r.flags.filter((f) => f !== "not-drawn");
      if (!moves && flags.length === 0) continue;
      const id = [
        `task ${r.task}`,
        r.kind,
        r.primitive,
        r.surface,
        moves
          ? `rail ${r.rail.join("/")} → ${r.proto.join("/")} (${delta(r)}px): ${r.cause}`
          : "agree",
        flags.join(" "),
        r.element,
      ].join(" | ");
      const s = sites.get(id) ?? { n: 0, states: new Set(), apps: new Set() };
      s.n += 1;
      s.states.add(state);
      s.apps.add(appOf(state));
      sites.set(id, s);
    }
  }
  lines.push(
    "",
    "readers seen (task kind: drawn, of which the two numbers differ):",
  );
  for (const [k, t] of [...total].sort())
    lines.push(`  ${k}: ${t.n}, ${t.moves} differ`);
  lines.push(
    "",
    "sites that differ or carry a flag (occurrences, states, apps):",
  );
  for (const [id, s] of [...sites].sort())
    lines.push(
      `  ${id} | ×${s.n} in ${s.states.size} state(s) | ${[...s.apps].sort().join(",")}`,
    );
  // Hosts.
  const hosts = new Map<string, { n: number; states: Set<string> }>();
  for (const [state, report] of Object.entries(reports)) {
    for (const h of report.hosts) {
      const skin = h.onPart
        ? "on a part"
        : h.controlPanel
          ? "control panel (a complete surface: fill)"
          : h.kind === "dialog"
            ? `dialog: no skin yet (rail ${h.rail})`
            : h.rows
              ? `menu skin ${h.partMenu}: text ${fmt(h.partMenu - h.text)}, loose on fill ${fmt(h.partMenu - h.rail)}`
              : `popover skin ${h.partPopover}: ${fmt(h.partPopover - h.rail)}`;
      const looseFill = h.loose.filter((l) => l.on === "fill").length;
      const looseText = h.loose.filter((l) => l.on === "text").length;
      const id = `${h.kind} | ${h.element} | rail ${h.rail} text ${h.text}${h.rows ? " rows" : ""} | ${skin} | loose: ${looseFill} on fill, ${looseText} on text, ${h.loose.length - looseFill - looseText} elsewhere | ${state.split(" ⇒ ")[1] ?? "(at rest)"}`;
      const s = hosts.get(id) ?? { n: 0, states: new Set() };
      s.n += 1;
      s.states.add(appOf(state));
      hosts.set(id, s);
    }
  }
  lines.push(
    "",
    "overlay hosts (kind | box | today | on a panel part | loose blocks | trigger):",
  );
  for (const [id, s] of [...hosts].sort())
    lines.push(`  ${id} | ×${s.n} | ${[...s.states].sort().join(",")}`);
  // Regions and facts.
  const regions = new Map<string, { n: number; apps: Set<string> }>();
  const facts = new Map<string, number>();
  for (const [state, report] of Object.entries(reports)) {
    for (const [sig, n] of Object.entries(report.regions)) {
      const s = regions.get(sig) ?? { n: 0, apps: new Set() };
      s.n += n;
      s.apps.add(appOf(state));
      regions.set(sig, s);
    }
    for (const [k, n] of Object.entries(report.facts))
      facts.set(k, (facts.get(k) ?? 0) + n);
  }
  lines.push("", "rail region classes drawn (signature: occurrences, apps):");
  for (const [sig, s] of [...regions].sort())
    lines.push(`  ${sig}: ${s.n} | ${[...s.apps].sort().join(",")}`);
  lines.push("", "facts (summed over states):");
  for (const [k, n] of facts) lines.push(`  ${k}: ${n}`);
  return lines.join("\n");
}

const summarizeFiles = arg("summarize", "");
if (summarizeFiles !== "") {
  const merged: Reports = {};
  for (const file of summarizeFiles.split(","))
    Object.assign(merged, JSON.parse(readFileSync(file, "utf8")) as Reports);
  console.log(summarize(merged));
  process.exit(0);
}

// ---------------------------------------------------------------------------
// The run.

const statesFile = arg("states", "");
const crawl = arg("crawl", "")
  .split(",")
  .filter((p) => p !== "");
if (statesFile === "" && crawl.length === 0)
  throw new Error("rail-readers: --states or --crawl is required");
const out = arg("out", "");
const width = numArg("width", 1400);
const height = numArg("height", 900);
const maxTriggers = numArg("max-triggers", 30);
const maxLinks = numArg("max-links", 12);
const states: State[] =
  statesFile === ""
    ? []
    : z.array(stateSchema).parse(JSON.parse(readFileSync(statesFile, "utf8")));

const reports: Reports = {};
const failed: string[] = [];
const notOpened: string[] = [];

/** Global action bar triggers already opened in this run. */
const globalDone = new Set<string>();

const HOSTS_SELECTOR =
  '[data-overlay-panel], [data-slot="dialog-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"], [role="dialog"], [role="menu"], [role="listbox"]';

async function openHosts(page: Page): Promise<number> {
  return page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].filter(
        (el) => el.getClientRects().length > 0,
      ).length,
    HOSTS_SELECTOR,
  );
}

async function load(page: Page, path: string): Promise<void> {
  await page.goto(pathUrl(path));
  await waitForScreenReady(page);
  await page.waitForTimeout(1200);
}

function record(name: string, report: Report): void {
  reports[name] = report;
  const moves = report.readers.filter(
    (r) => r.cause !== "" && !r.flags.includes("not-drawn"),
  ).length;
  console.log(
    `${name}: ${report.elements} elements, ${report.readers.length} readers (${moves} differ), ${report.hosts.length} host(s)`,
  );
}

/** Click every popup trigger of the page once per label; probe what opens. */
async function triggers(
  page: Page,
  name: string,
  path: string,
  done: Set<string>,
  cap: number,
): Promise<void> {
  for (let i = 0; i < cap; i += 1) {
    const next = await page.evaluate(
      (seen) => {
        for (const el of document.querySelectorAll(
          '[aria-haspopup]:not([aria-haspopup="false"]):not([disabled]):not([aria-disabled="true"])',
        )) {
          if (el.getClientRects().length === 0) continue;
          const label = (el.getAttribute("aria-label") ?? el.textContent ?? "")
            .trim()
            .slice(0, 40);
          // The global action bar is the same on every screen: opened once a run.
          const global =
            el.closest('[data-ui-owner*="global-action-bar"]') !== null;
          const key = `${global ? "global|" : ""}${el.tagName}|${el.getAttribute("aria-haspopup")}|${label.replace(/[\d.,:]+/g, "#")}`;
          if (seen.includes(key)) continue;
          for (const old of document.querySelectorAll("[data-rr-trigger]"))
            old.removeAttribute("data-rr-trigger");
          el.setAttribute("data-rr-trigger", "");
          // Where to hover first: a collapsed bar (inert until hovered) or the
          // trigger's own place (a control shown on hover).
          const box = (el.closest("[inert]") ?? el).getBoundingClientRect();
          return {
            key,
            label,
            at: [box.left + box.width / 2, box.top + box.height / 2] as const,
          };
        }
        return null;
      },
      [...done, ...globalDone],
    );
    if (next === null) return;
    (next.key.startsWith("global|") ? globalDone : done).add(next.key);
    const state = `${name} ⇒ ${next.label || next.key}`;
    let opened = false;
    try {
      const before = await openHosts(page);
      const trigger = page.locator("[data-rr-trigger]").first();
      await page.mouse.move(next.at[0], next.at[1]);
      await page.waitForTimeout(600);
      try {
        await trigger.click({ timeout: 1500 });
      } catch (err) {
        // A trigger shown on hover only is "not visible" to an ordinary click.
        if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
        await trigger.click({ timeout: 1500, force: true });
      }
      await page.waitForTimeout(500);
      if ((await openHosts(page)) <= before) {
        // A popup that opens on hover.
        await trigger.hover({ timeout: 1500, force: true });
        await page.waitForTimeout(700);
      }
      opened = (await openHosts(page)) > before;
      if (!opened)
        notOpened.push(`${state} (no popup after a click and a hover)`);
    } catch (err) {
      // A trigger that cannot be clicked or hovered is "not opened"; anything
      // else (a probe that throws) fails the run.
      if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
      notOpened.push(
        `${state} (${String(err instanceof Error ? err.message : err)
          .split("\n")[0]
          ?.slice(0, 80)})`,
      );
    }
    if (opened) {
      record(state, await probe(page));
      await page.mouse.move(1, 1);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    // A popup that stays, or a click that navigated: start the screen over.
    if ((await openHosts(page)) > 0 || !page.url().endsWith(path))
      await load(page, path);
  }
}

async function contextMenu(page: Page, name: string): Promise<void> {
  const row = page.locator("[data-row-key]").first();
  if ((await row.count()) === 0) return;
  try {
    const before = await openHosts(page);
    await row.click({ button: "right", timeout: 2500 });
    await page.waitForTimeout(500);
    if ((await openHosts(page)) > before)
      record(`${name} ⇒ row context menu`, await probe(page));
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
    notOpened.push(
      `${name} ⇒ row context menu (${String(
        err instanceof Error ? err.message : err,
      )
        .split("\n")[0]
        ?.slice(0, 80)})`,
    );
  }
}

async function screen(page: Page, path: string): Promise<void> {
  await load(page, path);
  record(path, await probe(page));
  const done = new Set<string>();
  await triggers(page, path, path, done, maxTriggers);
  await contextMenu(page, path);
  // A detail pane: the first row of a list.
  const row = page.locator("[data-row-key]").first();
  if ((await row.count()) === 0) return;
  try {
    await row.click({ timeout: 2500 });
    await page.waitForTimeout(1500);
    const detail = new URL(page.url()).pathname;
    if (detail === path) return;
    const name = `${path} row→ ${detail}`;
    record(name, await probe(page));
    await triggers(page, name, detail, done, Math.ceil(maxTriggers / 2));
  } catch (err) {
    if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
    notOpened.push(
      `${path} first row (${String(err instanceof Error ? err.message : err)
        .split("\n")[0]
        ?.slice(0, 80)})`,
    );
  }
}

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
  });
  for (const root of crawl) {
    try {
      await load(page, root);
      const app = `/${root.split("/")[1] ?? ""}`;
      // The sidebar's entries are buttons: each is clicked once (a
      // navigation) and the path it leads to is kept.
      const links: string[] = [];
      const entries = page.locator(
        '[data-slot="sidebar"] [data-slot="sidebar-menu-button"]:not([aria-haspopup])',
      );
      for (let i = 0; i < maxLinks && i < (await entries.count()); i += 1) {
        try {
          await entries.nth(i).click({ timeout: 2000 });
          await page.waitForTimeout(700);
        } catch (err) {
          if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
          continue;
        }
        const url = new URL(page.url());
        if (url.pathname === app || url.pathname.startsWith(`${app}/`))
          links.push(url.pathname);
      }
      for (const path of new Set([root, ...links])) {
        try {
          await screen(page, path);
        } catch (err) {
          failed.push(path);
          console.log(
            `FAILED: ${path}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
          );
        }
      }
    } catch (err) {
      failed.push(root);
      console.log(
        `FAILED: ${root}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
      );
    }
  }
  for (const state of states) {
    const force = state.force;
    const arm =
      force?.armed === true
        ? await armLiveRead(page, [
            { key: force.key, params: force.params, to: force.to },
          ])
        : null;
    try {
      await page.goto(pathUrl(state.path));
      if (arm !== null) await page.waitForTimeout(8000);
      else {
        await waitForScreenReady(page);
        await page.waitForTimeout(1200);
      }
      for (const title of state.expand ?? []) {
        const trigger = page
          .locator('[aria-expanded="false"]')
          .filter({ hasText: title })
          .first();
        if ((await trigger.count()) > 0) {
          await trigger.click();
          await page.waitForTimeout(700);
        }
      }
      for (const step of state.open ?? []) {
        if (step.startsWith("key:"))
          await page.keyboard.press(step.slice("key:".length));
        else await page.locator(step).first().click();
        await page.waitForTimeout(600);
      }
      if (force !== undefined && force.armed !== true) {
        await forceLiveRead(page, {
          key: force.key,
          params: force.params,
          to: force.to,
        });
        await page.waitForTimeout(500);
      }
      record(state.name, await probe(page));
    } catch (err) {
      failed.push(state.name);
      console.log(
        `FAILED: ${state.name}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
      );
    } finally {
      await arm?.dispose();
    }
  }
});

console.log("");
console.log(summarize(reports));
if (notOpened.length > 0) {
  console.log("", `not opened (${notOpened.length}):`);
  for (const line of notOpened) console.log(`  ${line}`);
}
if (out !== "") {
  writeFileSync(out, JSON.stringify(reports, null, 1));
  writeFileSync(
    out.replace(/\.json$/, "") + ".not-opened.txt",
    notOpened.join("\n"),
  );
  console.log(`wrote ${out}`);
}
if (failed.length > 0) {
  console.log(`failed states: ${failed.join(", ")}`);
  process.exitCode = 1;
}
// A band or a bleed inside a menu part reads a rail nothing publishes there.
const inMenu = Object.entries(reports).filter(
  ([, report]) => (report.facts["rail reader inside a menu part"] ?? 0) > 0,
);
if (inMenu.length > 0) {
  console.log(
    `rail readers inside a menu part (they land on their fallback): ${inMenu.map(([state]) => state).join(", ")}`,
  );
  process.exitCode = 1;
}
