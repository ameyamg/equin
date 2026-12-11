// Does a stylesheet change move anything? Measured on ONE page, so the data,
// the DOM and the fonts are the same on both sides: on each screen of this
// checkout's build, every element's box is read, the page's stylesheets are
// replaced by another deploy's (`--css-from`: main), every box is read
// again, and the stylesheets are put back and read a third time. A box that
// differs between the first and second read moved because of the stylesheet;
// one that differs between the first and third is noise (an animation, a live
// value): it is counted apart and never reported as moved.
//
// Two captures of two deploys (`surface-shots.ts` + `surface-diff.ts`) compare
// two databases as well; this compares the CSS alone. It sees nothing a
// script or a class name changed: the DOM is this build's on both sides.
//
// What is swapped: the app stylesheet (the `<link>` to `/assets/style-*.css`)
// and every plugin stylesheet (`<style>` with no id) that the base deploy has
// under the same first selector — matched by `--match`, a substring of the
// sheet's text (default `.part-surface`, surface-parts' `parts.css`); repeat
// the flag for more sheets.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/surface-parts/e2e/css-swap.ts \
//     --states "$EQUIN_SCRATCH/states.json" --css-from http://equin.localhost:<port> \
//     [--css-from-path /agents/tasks] [--match .part-surface] [--out report.json] [--shots <dir>] [--settle 400]
//     [--alias <new-class>=<old-class>]
//
// `--alias` (repeatable) is for a class this build RENAMED in the DOM: the
// base's sheets do not know the new name, so every box wearing it would read
// as moved. With `--alias part-at-edge-pad=rail-bleed`, every selector of the
// base's sheets that names `.rail-bleed` also matches `.part-at-edge-pad`: the
// swap then compares the new class's declarations against what the base gave
// the old class on the same element.
//
// A state is `surface-shots.ts`'s: `path`, `expand`, `open`, and `force` (one
// live read put into its loading or failed state before the measure).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Page } from "playwright";
import { z } from "zod";
import {
  arg,
  numArg,
  pathUrl,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import { forceLiveRead } from "@plugins/network/plugins/live/plugins/live-state/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs a list of screens and a second deploy to take stylesheets from.",
  },
} satisfies E2eScript;

const stateSchema = z.object({
  name: z.string(),
  path: z.string(),
  expand: z.array(z.string()).optional(),
  open: z.array(z.string()).optional(),
  /** One live read of the loaded screen put into its loading or failed state
   *  (`surface-shots.ts`'s `force`, without `armed`): a skeleton, an error. */
  force: z
    .object({
      key: z.string(),
      params: z.record(z.string(), z.string()).optional(),
      to: z.enum(["loading", "error"]),
    })
    .optional(),
});

const statesFile = arg("states", "");
const base = arg("css-from", "").replace(/\/$/, "");
if (statesFile === "" || base === "")
  throw new Error("css-swap: --states and --css-from are required");
const basePath = arg("css-from-path", "/agents/tasks");
const out = arg("out", "");
/** A directory for `<name>.own.png` / `<name>.other.png`: the pair, by eye. */
const shots = arg("shots", "");
if (shots !== "") mkdirSync(shots, { recursive: true });
/** Wait after each swap: a swap restarts transitions, which must end. */
const settle = numArg("settle", 400);
const width = numArg("width", 1400);
const height = numArg("height", 900);
const matches = process.argv
  .flatMap((a, i, all) => (a === "--match" ? [all[i + 1] ?? ""] : []))
  .filter((m) => m !== "");
// `.part-surface`: the parts' own sheet. Not `.part-at-edge`, which other
// plugin sheets name too (scroll's rule for a band on the edge placement).
if (matches.length === 0) matches.push(".part-surface");
const aliases = process.argv
  .flatMap((a, i, all) => (a === "--alias" ? [all[i + 1] ?? ""] : []))
  .map((pair) => {
    const [to, from] = pair.split("=");
    if (!to || !from || !/^[\w-]+$/.test(to) || !/^[\w-]+$/.test(from))
      throw new Error(
        `css-swap: --alias takes <new-class>=<old-class>, got "${pair}"`,
      );
    return { to, from };
  });
/** The base's sheet with every `.old` selector also matching `.new`. */
function aliased(css: string): string {
  let out = css;
  for (const { to, from } of aliases) {
    const found = out.split(new RegExp(`\\.${from}(?![\\w-])`)).length - 1;
    out = out.replace(
      new RegExp(`\\.${from}(?![\\w-])`, "g"),
      `:is(.${from},.${to})`,
    );
    if (found > 0)
      console.log(`alias: .${to} = .${from} in ${found} selector(s)`);
  }
  return out;
}
const states = z
  .array(stateSchema)
  .parse(JSON.parse(readFileSync(statesFile, "utf8")));

interface Moved {
  element: string;
  /** x, y, width, height deltas (swapped − own). */
  delta: [number, number, number, number];
}
interface Report {
  elements: number;
  moved: Moved[];
  movedCount: number;
  noiseCount: number;
}

/** Read every box, keyed by the element itself (kept on `window`). */
async function measure(page: Page, slot: string): Promise<void> {
  await page.evaluate(async (slot) => {
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    const boxes = new Map<Element, [number, number, number, number]>();
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      boxes.set(el, [r.x, r.y, r.width, r.height]);
    }
    const w = window as unknown as Record<string, unknown>;
    w[`__cssSwap_${slot}`] = boxes;
  }, slot);
}

async function compare(
  page: Page,
  a: string,
  b: string,
  /** Skip an element whose box in this slot differs from `a`'s: noise. */
  steady: string | null,
): Promise<{ count: number; elements: number; moved: Moved[] }> {
  return page.evaluate(
    ([a, b, steady]) => {
      const w = window as unknown as Record<
        string,
        Map<Element, [number, number, number, number]>
      >;
      const before = w[`__cssSwap_${a}`]!;
      const after = w[`__cssSwap_${b}`]!;
      const control = steady === null ? null : w[`__cssSwap_${steady}`]!;
      const same = (
        x: [number, number, number, number],
        y: [number, number, number, number],
      ) => x.every((v, i) => Math.abs(y[i]! - v) < 0.02);
      const moved: Moved[] = [];
      let count = 0;
      // A box under a running animation (a spinner) is never steady.
      const animated = document
        .getAnimations()
        .flatMap((anim) =>
          anim.effect instanceof KeyframeEffect && anim.effect.target !== null
            ? [anim.effect.target]
            : [],
        );
      for (const [el, box] of before) {
        if (
          control !== null &&
          animated.some((target) => target === el || target.contains(el))
        )
          continue;
        const other = after.get(el);
        if (other === undefined) continue;
        const again = control?.get(el);
        if (again !== undefined && !same(box, again)) continue;
        const delta = box.map(
          (v, i) => Math.round((other[i]! - v) * 100) / 100,
        ) as [number, number, number, number];
        if (delta.every((d) => Math.abs(d) < 0.02)) continue;
        count += 1;
        if (moved.length < 12)
          moved.push({
            element: `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 6).join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`,
            delta,
          });
      }
      return { count, elements: before.size, moved };
    },
    [a, b, steady] as const,
  );
}

/** Replace the sheets by `sheets`' text, or (`null`) put this build's back. */
async function swap(
  page: Page,
  sheets: { app: string; plugins: [string, string][] } | null,
): Promise<number> {
  return page.evaluate((sheets) => {
    const w = window as unknown as {
      __cssSwapUndo?: (() => void)[];
    };
    if (sheets === null) {
      for (const undo of w.__cssSwapUndo ?? []) undo();
      w.__cssSwapUndo = [];
      return 0;
    }
    const undo: (() => void)[] = [];
    let swapped = 0;
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="stylesheet"][href*="/assets/style-"]',
    );
    if (link === null) throw new Error("css-swap: no app stylesheet link");
    const style = document.createElement("style");
    style.textContent = sheets.app;
    link.after(style);
    link.disabled = true;
    swapped += 1;
    undo.push(() => {
      link.disabled = false;
      style.remove();
    });
    for (const [match, text] of sheets.plugins) {
      const own = [...document.querySelectorAll("style:not([id])")].find(
        (s) => s !== style && (s.textContent ?? "").includes(match),
      );
      if (own === undefined) {
        // A screen that never loaded the plugin has no sheet to swap; one
        // that draws its classes and has no such sheet was not compared.
        if (match.startsWith(".") && document.querySelector(match) !== null)
          throw new Error(
            `css-swap: the page draws ${match} but holds no stylesheet matching it`,
          );
        if (document.querySelector('[class*="part-"]') !== null)
          throw new Error(
            `css-swap: the page draws surface parts but holds no stylesheet matching ${match}`,
          );
        continue;
      }
      const kept = own.textContent;
      own.textContent = text;
      swapped += 1;
      undo.push(() => {
        own.textContent = kept;
      });
    }
    w.__cssSwapUndo = undo;
    return swapped;
  }, sheets);
}

const reports: Record<string, Report> = {};
const failed: string[] = [];
let movedTotal = 0;

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
  });

  // The base deploy's sheets, read once.
  await page.goto(`${base}${basePath}`);
  await waitForScreenReady(page);
  await page.waitForTimeout(1500);
  const sheets = await page.evaluate(async (matches) => {
    const link = document.querySelector<HTMLLinkElement>(
      'link[rel="stylesheet"][href*="/assets/style-"]',
    );
    if (link === null) throw new Error("css-swap: base has no app stylesheet");
    const app = await (await fetch(link.href)).text();
    const plugins: [string, string][] = [];
    for (const match of matches) {
      const sheet = [...document.querySelectorAll("style:not([id])")].find(
        (s) => (s.textContent ?? "").includes(match),
      );
      if (sheet === undefined)
        throw new Error(`css-swap: base has no stylesheet matching ${match}`);
      plugins.push([match, sheet.textContent ?? ""]);
    }
    return { app, plugins };
  }, matches);
  const aliasedApp = aliased(sheets.app);
  if (
    aliases.length > 0 &&
    aliasedApp === sheets.app &&
    sheets.plugins.every(([, text]) => aliased(text) === text)
  )
    throw new Error("css-swap: no --alias class is named in the base's sheets");
  sheets.app = aliasedApp;
  sheets.plugins = sheets.plugins.map(([m, text]) => [m, aliased(text)]);
  console.log(
    `base sheets: app ${sheets.app.length} bytes, ${sheets.plugins.map(([m, t]) => `${m} ${t.length} bytes`).join(", ")}`,
  );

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
        if (step.startsWith("key:"))
          await page.keyboard.press(step.slice("key:".length));
        else await page.locator(step).first().click();
        await page.waitForTimeout(600);
      }
      if (state.force !== undefined) {
        await forceLiveRead(page, {
          key: state.force.key,
          params: state.force.params,
          to: state.force.to,
        });
        await page.waitForTimeout(500);
      }
      await measure(page, "own");
      const file = state.name.replace(/[^\w.-]+/g, "_");
      if (shots !== "")
        await page.screenshot({ path: `${shots}/${file}.own.png` });
      const swapped = await swap(page, sheets);
      await page.waitForTimeout(settle);
      await measure(page, "base");
      if (shots !== "")
        await page.screenshot({ path: `${shots}/${file}.other.png` });
      await swap(page, null);
      await page.waitForTimeout(settle);
      await measure(page, "again");
      const moved = await compare(page, "own", "base", "again");
      const noise = await compare(page, "own", "again", null);
      reports[state.name] = {
        elements: moved.elements,
        moved: moved.moved,
        movedCount: moved.count,
        noiseCount: noise.count,
      };
      movedTotal += moved.count;
      console.log(
        `${moved.count === 0 ? "same " : "MOVED"} ${state.name}: ${moved.elements} elements, ${moved.count} differ under the base sheets (${swapped} swapped), ${noise.count} differ with nothing changed`,
      );
      for (const m of moved.moved.slice(0, 6))
        console.log(`      ${m.element}: ${m.delta.join(" ")}`);
    } catch (err) {
      failed.push(state.name);
      console.log(
        `FAILED: ${state.name}: ${String(err instanceof Error ? err.message : err).split("\n")[0]}`,
      );
    }
  }
});

if (out !== "") {
  writeFileSync(out, JSON.stringify(reports, null, 1));
  console.log(`wrote ${out}`);
}
if (failed.length > 0) console.log(`failed states: ${failed.join(", ")}`);
if (movedTotal > 0 || failed.length > 0) process.exitCode = 1;
