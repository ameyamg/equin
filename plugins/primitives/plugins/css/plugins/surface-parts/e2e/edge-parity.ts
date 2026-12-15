// The edge protocol's parity probe (parts.css "THE EDGE PROTOCOL";
// research/2026-12-07-global-one-spacing-system-rail-deletion.md, task 1):
// at EVERY element of a list of screens, does the surface parts' protocol give
// the numbers the rail's formulas give at that same element?
//
//   --part-owed-start / -end       against  rail-follow's chain
//                                           (owed → rail → pane inset → chrome pad)
//   --part-out-edge-start / -end   against  what a bleeding table cancels
//                                           (rail − owed, data-table's formula)
//   --part-end                     against  --rail-edge
//
// The rail's formulas are evaluated by the browser, on the element itself:
// the probe registers four lengths and declares them on `*`, so no element is
// added and no layout is read. Data plays no part.
//
// A difference is reported at its ORIGIN: the topmost element that disagrees
// (its parent agrees), with how many elements below inherit it. Six kinds
// are known and listed apart:
//  - the step-out distance under a box that pads or resets without being a
//    region (a padding utility, `rail-follow`, `part-reset`, a
//    bar): the parts read 0 and the rail still carries its region's number —
//    the rail's second trap, which the protocol closes on purpose;
//  - a `Part.Full`'s own box: the rail changes on the Full, the parts on its
//    children;
//  - the end side under a Full: it hands unmigrated followers one floor;
//  - a part's bar: it paid, so the parts owe 0; the rail says nothing there;
//  - a follower's children: the follower paid, so they owe 0 on the parts
//    (the rail's first trap, closed since plan task 3's second part).
//  - what is owed under a padding utility: it moved its content in, so the
//    parts owe 0 inside it; the rail still hands its region's number down
//    (the plan's trap 1b, closed by decision 3).
// Anything else is a region that publishes in one system and not the other:
// a failure.
//
// The screens are a JSON file: an array of
//   { "name": "<label>", "path": "/app/route", "expand"?: ["Card title"],
//     "open"?: ["<selector>"] }
// (`surface-shots.ts`'s own, the fields this probe reads). `open` is clicked
// in order (`key:<combo>` is pressed), to probe an open popover, menu, dialog
// or control panel.
// Read-only.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/surface-parts/e2e/edge-parity.ts \
//     --states "$EQUIN_SCRATCH/states.json" [--out "$EQUIN_SCRATCH/parity.json"]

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
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs a list of screens with ids that exist on the deploy it opens.",
  },
} satisfies E2eScript;

const stateSchema = z.object({
  name: z.string(),
  path: z.string(),
  expand: z.array(z.string()).optional(),
  open: z.array(z.string()).optional(),
});

const statesFile = arg("states", "");
if (statesFile === "") throw new Error("edge-parity: --states is required");
const out = arg("out", "");
const width = numArg("width", 1400);
const height = numArg("height", 900);
const states = z
  .array(stateSchema)
  .parse(JSON.parse(readFileSync(statesFile, "utf8")));

/** One disagreement, at the topmost element that has it. */
interface Origin {
  /** Which read disagrees. */
  key: string;
  /** The element: tag, the classes that pad, publish or reset, data marks. */
  element: string;
  parts: string;
  rail: string;
  /** Elements that disagree on this key from here down, this one included. */
  reach: number;
  /** Whether it is the trap the protocol closes on purpose (see the header). */
  expected: boolean;
}

interface Report {
  elements: number;
  /** How many elements publish, by kind: what the screen actually covered. */
  publishers: Record<string, number>;
  /** Elements whose parts' value is not 0, per key: the probe saw real numbers. */
  nonZero: Record<string, number>;
  origins: Origin[];
}

async function probe(page: Page): Promise<Report> {
  return page.evaluate(() => {
    const OWED = (side: string) =>
      `var(--rail-owed-${side}, var(--rail-${side}, var(--pane-inset, var(--chrome-pad-x))))`;
    const PAID = (side: string) =>
      `calc(var(--rail-${side}, 0px) - var(--rail-owed-${side}, var(--rail-${side}, 0px)))`;
    const PROBES: [string, string, string][] = [
      ["--edge-parity-owed-start", OWED("start"), "--part-owed-start"],
      ["--edge-parity-owed-end", OWED("end"), "--part-owed-end"],
      ["--edge-parity-paid-start", PAID("start"), "--part-out-edge-start"],
      ["--edge-parity-paid-end", PAID("end"), "--part-out-edge-end"],
    ];
    // The parts' distances are inherited as the expressions their regions
    // wrote (syntax `*`, parts.css): each is read here resolved on the
    // element, as a reader there resolves it.
    const RESOLVED = (part: string) => `--edge-parity-resolved${part.slice(1)}`;
    const names = [
      ...PROBES.map(([name]) => name),
      ...PROBES.map(([, , part]) => RESOLVED(part)),
    ];
    for (const name of names) {
      try {
        CSS.registerProperty({
          name,
          syntax: "<length>",
          inherits: false,
          // A marker no formula produces: a formula that did not resolve.
          initialValue: "-99999px",
        });
      } catch (err) {
        // Registered by an earlier run on this page.
        if (!(err instanceof DOMException)) throw err;
      }
    }
    const style = document.createElement("style");
    style.textContent = `* { ${PROBES.map(([name, formula, part]) => `${name}: ${formula}; ${RESOLVED(part)}: var(${part});`).join(" ")} }`;
    document.head.append(style);

    const px = (v: string) => Math.round(parseFloat(v) * 100) / 100;
    const KEYS = [...PROBES.map((p) => p[2]), "--part-end"];
    const all = [...document.querySelectorAll("body, body *")];
    // Per element, per key: null when the two agree, else [parts, rail].
    const diff = new Map<Element, (null | [string, string])[]>();
    const nonZero: Record<string, number> = {};
    for (const el of all) {
      // A floating panel (`OverlayPanel`: every one is a part) publishes no rail and cuts off the one
      // around it: inside it there is no second system to agree with, unless
      // something inside publishes the rail again (a surface part's region).
      if (
        // …and the region openers that are parts since the plan's task 7
        // (`Column inset`, the inspector section card, the detail stack).
        el.closest(
          "[data-overlay-panel], .part-column, .part-inspector, .part-detail-stack, .part-bare, .part-sidebar",
        ) !== null &&
        getComputedStyle(el).getPropertyValue("--rail-start").trim() === ""
      ) {
        diff.set(
          el,
          KEYS.map(() => null),
        );
        continue;
      }
      const cs = getComputedStyle(el);
      const row: (null | [string, string])[] = [];
      for (const [name, , part] of PROBES) {
        const a = px(cs.getPropertyValue(RESOLVED(part)));
        const b = px(cs.getPropertyValue(name));
        if (a !== 0) nonZero[part] = (nonZero[part] ?? 0) + 1;
        row.push(Math.abs(a - b) < 0.01 ? null : [`${a}px`, `${b}px`]);
      }
      const end = cs.getPropertyValue("--part-end").trim();
      const edge = cs.getPropertyValue("--rail-edge").trim();
      row.push(end === edge ? null : [end || "(unset)", edge || "(unset)"]);
      diff.set(el, row);
    }

    // A box that pads or resets without being a region.
    const NO_REGION =
      /^(p[xlrse]?-(?!none)[\w-]+|rail-follow|part-(reset|bar|full|at-text|at-row-text)|cp-(form-box|band|field)|menu-field)$/;
    // A padding utility, by the side it pads (the room padders say
    // `inherit` for what is owed and never disagree).
    const PADS_START =
      /^(p[xls]?-(?!none)[\w-]+|cp-(form-box|card|row|rule|setting))$/;
    const PADS_END =
      /^(p[xre]?-(?!none)[\w-]+|cp-(form-box|card|row|rule|setting))$/;
    const REGION =
      /^(rail-(x-|owe-)?(none|2xs|xs|xsm|sm|smd|md|lg|xl|2xl|panel|document|pane|sidebar)|cp-panel|cp-group|part-region)$/;
    const describe = (el: Element) => {
      const classes = [...el.classList].filter((c) =>
        /^(p[xlrse]?-|rail-|part-|cp-|menu-field|dt-)/.test(c),
      );
      const marks = [...el.attributes]
        .filter((a) =>
          /^data-(theme-scope|overlay-panel|part|layout|surface)$/.test(a.name),
        )
        .map((a) => `[${a.name}${a.value ? `=${a.value.slice(0, 30)}` : ""}]`);
      return `${el.tagName.toLowerCase()}${classes.map((c) => `.${c}`).join("")}${marks.join("")}`;
    };

    const origins = new Map<string, Origin>();
    interface Origin {
      key: string;
      element: string;
      parts: string;
      rail: string;
      reach: number;
      expected: boolean;
    }
    for (const el of all) {
      const row = diff.get(el)!;
      row.forEach((d, i) => {
        if (d === null) return;
        const key = KEYS[i]!;
        // Find the origin: the topmost ancestor disagreeing on this key.
        let top: Element = el;
        while (
          top.parentElement !== null &&
          (diff.get(top.parentElement)?.[i] ?? null) !== null
        )
          top = top.parentElement;
        const topDiff = diff.get(top)![i]!;
        const classes = [...top.classList];
        const stepOut = key.startsWith("--part-out-edge");
        const parent = top.parentElement;
        const underFull = parent?.classList.contains("part-full") === true;
        const expected =
          // Trap 2: the step-out distance under a padder that is no region.
          (stepOut &&
            topDiff[0] === "0px" &&
            !classes.some((c) => REGION.test(c)) &&
            (classes.some((c) => NO_REGION.test(c)) || underFull)) ||
          // A control panel's row reads the distance on itself and its
          // children reset it (plan task 5): the origin is a child of the row.
          (stepOut &&
            topDiff[0] === "0px" &&
            !classes.some((c) => REGION.test(c)) &&
            parent !== null &&
            ["cp-row", "cp-rule", "cp-setting"].some((c) =>
              parent.classList.contains(c),
            )) ||
          // A strip's content box (`part-at-edge-text`: a panel's header, a
          // `Band`): the strip's child rule makes it a region on the strip's
          // own padding, in the protocol alone. The rail says nothing of it.
          (parent !== null &&
            parent.classList.contains("part-at-edge-text") &&
            key !== "--part-end") ||
          // A Full's own box: the rail changes on the Full, the parts on its
          // children (the Full itself steps out by its region's distance).
          (classes.includes("part-full") && key !== "--part-end") ||
          // A Full hands unmigrated followers ONE floor (`--pane-inset`, the
          // start side's): in a region with unequal sides the end differs.
          (underFull &&
            key === "--part-owed-end" &&
            parent !== null &&
            getComputedStyle(parent).getPropertyValue(
              "--part-owed-next-start",
            ) !==
              getComputedStyle(parent).getPropertyValue(
                "--part-owed-next-end",
              )) ||
          // A padder moved its content in: nothing is owed inside it on the
          // side it pads (the plan's decision 3), and the rail still hands
          // its region's number down (trap 1b).
          (key.startsWith("--part-owed") &&
            topDiff[0] === "0px" &&
            !classes.some((c) => REGION.test(c)) &&
            classes.some((c) =>
              (key.endsWith("-start") ? PADS_START : PADS_END).test(c),
            )) ||
          // A part's bar paid its inset: the parts owe 0 inside it, the rail
          // says nothing there and still reads the pane's floor.
          (key.startsWith("--part-owed") &&
            classes.includes("part-bar") &&
            topDiff[0] === "0px") ||
          // A follower paid for what is inside it: its children owe 0 on the
          // parts, and the rail still hands them its region's number (the
          // rail's first trap, closed by plan task 3's second part).
          (key.startsWith("--part-owed") &&
            topDiff[0] === "0px" &&
            !classes.some((c) => REGION.test(c)) &&
            parent !== null &&
            (parent.classList.contains("part-at-text") ||
              parent.classList.contains("rail-follow")));
        const id = `${key}|${describe(top)}|${topDiff[0]}|${topDiff[1]}`;
        const o = origins.get(id) ?? {
          key,
          element: describe(top),
          parts: topDiff[0],
          rail: topDiff[1],
          reach: 0,
          expected,
        };
        o.reach += 1;
        origins.set(id, o);
      });
    }
    style.remove();

    const count = (selector: string) =>
      document.querySelectorAll(selector).length;
    const railRegions = all.filter((el) =>
      [...el.classList].some((c) => REGION.test(c) && c.startsWith("rail-")),
    );
    return {
      elements: all.length,
      publishers: {
        "rail region class": railRegions.length,
        "rail region class on a scroller": railRegions.filter((el) =>
          /(auto|scroll)/.test(
            getComputedStyle(el).overflowX + getComputedStyle(el).overflowY,
          ),
        ).length,
        "part region": count(".part-region"),
        "Part.Full": count(".part-full"),
        "Part.State": count(".part-state"),
        "control panel": count(".cp-panel"),
        "control panel group": count(".cp-group[data-inline]"),
        "table grid": count(".dt-grid"),
        "pane root / floor": count(".part-owed-floor"),
        "theme scope": count("[data-theme-scope]"),
        "overlay panel": count("[data-overlay-panel]"),
        "rail follower": count(".rail-follow, .part-at-text"),
      },
      nonZero,
      origins: [...origins.values()].sort((a, b) => b.reach - a.reach),
    };
  });
}

const reports: Record<string, Report> = {};
const failed: string[] = [];
let unexpected = 0;

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
  });
  for (const state of states) {
    try {
      await page.goto(pathUrl(state.path));
      await waitForScreenReady(page);
      await page.waitForTimeout(1500);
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
        // `key:<combo>` presses a key (a palette's shortcut); else a click.
        if (step.startsWith("key:"))
          await page.keyboard.press(step.slice("key:".length));
        else await page.locator(step).first().click();
        await page.waitForTimeout(600);
      }
      const report = await probe(page);
      reports[state.name] = report;
      const bad = report.origins.filter((o) => !o.expected);
      const trap = report.origins.filter((o) => o.expected);
      unexpected += bad.length;
      console.log(
        `${bad.length === 0 ? "ok  " : "FAIL"} ${state.name}: ${report.elements} elements, ${bad.length} unexpected origin(s), ${trap.length} known origin(s) (${trap.reduce((n, o) => n + o.reach, 0)} elements under one)`,
      );
      for (const o of bad)
        console.log(
          `     ${o.key} at ${o.element}: parts ${o.parts}, rail ${o.rail} (${o.reach} elements)`,
        );
    } catch (err) {
      failed.push(state.name);
      console.log(
        `FAILED: ${state.name}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
      );
    }
  }
});

// What the run covered, over all screens.
const covered: Record<string, number> = {};
for (const report of Object.values(reports))
  for (const [kind, n] of Object.entries(report.publishers))
    covered[kind] = (covered[kind] ?? 0) + n;
console.log("publishers seen:", JSON.stringify(covered));
if (out !== "") {
  writeFileSync(out, JSON.stringify(reports, null, 1));
  console.log(`wrote ${out}`);
}
if (failed.length > 0) console.log(`failed states: ${failed.join(", ")}`);
if (unexpected > 0 || failed.length > 0) process.exitCode = 1;
