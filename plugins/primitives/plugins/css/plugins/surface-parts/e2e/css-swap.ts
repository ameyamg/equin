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
//     [--alias <new-class>=<old-class>] [--width 390 --height 800 --touch]
//
// `--alias` (repeatable) is for a class this build RENAMED in the DOM: the
// base's sheets do not know the new name, so every box wearing it would read
// as moved. With `--alias part-at-edge-pad=rail-bleed`, every selector of the
// base's sheets that names `.rail-bleed` also matches `.part-at-edge-pad`: the
// swap then compares the new class's declarations against what the base gave
// the old class on the same element.
//
// `--append <css>` (repeatable) adds rules to the BASE's app sheet: for a rule
// this build moved from an inline style into a class the base does not have
// (a sticky strip's pin offset), so the swap compares like with like.
//
// `--crawl /app,/app2` (with or without `--states`) opens popups itself: on
// each path, and on each screen its sidebar leads to (`--max-links`), every
// popup trigger (`[aria-haspopup]`, one per label, `--max-triggers`) is
// clicked (`--triggers` replaces that selector: popovers, `aria-haspopup=
// "dialog"`, are left out by default), and a right click is tried on the first list row, the first tree
// row and the first tab. Each popup that holds a `--hosts` element (a
// selector; default: any menu or listbox host) is compared open, then
// scrolled when it scrolls, then with each of its submenus open. The report
// says what each popup held (header, search field, separators, a scroller).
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
const crawl = arg("crawl", "")
  .split(",")
  .filter((p) => p !== "");
if ((statesFile === "" && crawl.length === 0) || base === "")
  throw new Error(
    "css-swap: --css-from and one of --states / --crawl are required",
  );
const hosts = arg(
  "hosts",
  '[data-slot="dropdown-menu-content"], [data-slot="select-content"]',
);
/** What the crawl clicks. The default leaves popovers (`dialog`) out: pass
 *  `--triggers '[aria-haspopup="dialog"]:not([disabled])'` to crawl them. */
const triggerSelector = arg(
  "triggers",
  '[aria-haspopup]:not([aria-haspopup="false"]):not([aria-haspopup="dialog"]):not([disabled]):not([aria-disabled="true"])',
);
const maxTriggers = numArg("max-triggers", 30);
const maxLinks = numArg("max-links", 12);
const appended = process.argv
  .flatMap((a, i, all) => (a === "--append" ? [all[i + 1] ?? ""] : []))
  .join("\n");
const basePath = arg("css-from-path", "/agents/tasks");
const out = arg("out", "");
/** A directory for `<name>.own.png` / `<name>.other.png`: the pair, by eye. */
const shots = arg("shots", "");
if (shots !== "") mkdirSync(shots, { recursive: true });
/** Wait after each swap: a swap restarts transitions, which must end. */
const settle = numArg("settle", 400);
const width = numArg("width", 1400);
const height = numArg("height", 900);
// A phone: with a narrow `--width`, popups draw as bottom sheets.
const touch = process.argv.includes("--touch");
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
const states =
  statesFile === ""
    ? []
    : z.array(stateSchema).parse(JSON.parse(readFileSync(statesFile, "utf8")));

interface Moved {
  element: string;
  /** x, y, width, height deltas (swapped − own). */
  delta: [number, number, number, number];
}
interface Report {
  /** A crawled popup: what its host held. */
  host?: string;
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
/** Crawled triggers whose popup is not one of `--hosts` (or did not open). */
const notHost: string[] = [];
let movedTotal = 0;

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
    touch,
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
  sheets.app = `${aliasedApp}\n${appended}`;
  sheets.plugins = sheets.plugins.map(([m, text]) => [m, aliased(text)]);
  console.log(
    `base sheets: app ${sheets.app.length} bytes, ${sheets.plugins.map(([m, t]) => `${m} ${t.length} bytes`).join(", ")}`,
  );

  /** Compare the page as it stands under its own sheets and the base's. */
  async function swapCompare(name: string, host?: string): Promise<void> {
    await measure(page, "own");
    const file = name.replace(/[^\w.-]+/g, "_").slice(0, 150);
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
    reports[name] = {
      host,
      elements: moved.elements,
      moved: moved.moved,
      movedCount: moved.count,
      noiseCount: noise.count,
    };
    movedTotal += moved.count;
    console.log(
      `${moved.count === 0 ? "same " : "MOVED"} ${name}${host === undefined ? "" : ` [${host}]`}: ${moved.elements} elements, ${moved.count} differ under the base sheets (${swapped} swapped), ${noise.count} differ with nothing changed`,
    );
    for (const m of moved.moved.slice(0, 6))
      console.log(`      ${m.element}: ${m.delta.join(" ")}`);
  }

  // ── The crawl: popups opened from every trigger of a screen. ──────────

  /** Playwright could not reach the element: it timed out, or the element
   *  sits outside the viewport (a row of a menu taller than the window). */
  const unreachable = (err: Error) =>
    err.name === "TimeoutError" ||
    err.message.includes("outside of the viewport");

  async function load(path: string): Promise<void> {
    await page.goto(pathUrl(path));
    await waitForScreenReady(page);
    await page.waitForTimeout(1200);
  }
  /** The open hosts, and what the last one holds. */
  async function openHost(): Promise<{ count: number; kind: string }> {
    return page.evaluate((sel) => {
      const open = [...document.querySelectorAll<HTMLElement>(sel)].filter(
        (el) => el.getClientRects().length > 0,
      );
      const el = open[open.length - 1];
      if (el === undefined) return { count: 0, kind: "" };
      const has = (q: string) => el.querySelector(q) !== null;
      const scroller = [el, ...el.querySelectorAll<HTMLElement>("*")].some(
        (box) => box.scrollHeight > box.clientHeight + 1,
      );
      return {
        count: open.length,
        kind: [
          el.dataset.slot ?? el.getAttribute("role") ?? "host",
          has(".sticky.border-b") ? "header" : "",
          has(".menu-field") ? "search" : "",
          has('[role="separator"], .my-menu-separator') ? "separator" : "",
          has('[data-slot="dropdown-menu-label"], [data-slot="select-label"]')
            ? "label"
            : "",
          has('[role="menuitemcheckbox"], [role="menuitemradio"]')
            ? "checks"
            : "",
          scroller ? "scrolls" : "",
          `${el.querySelectorAll('[role^="menuitem"], [role="option"]').length} rows`,
        ]
          .filter((k) => k !== "")
          .join(" "),
      };
    }, hosts);
  }
  async function closeAll(path: string): Promise<void> {
    await page.mouse.move(1, 1);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    if ((await openHost()).count > 0 || new URL(page.url()).pathname !== path)
      await load(path);
  }
  /** One open popup: at rest, scrolled, and with each submenu open. */
  async function popup(name: string): Promise<void> {
    const { kind } = await openHost();
    await swapCompare(name, kind);
    if (kind.includes("scrolls")) {
      await page.evaluate((sel) => {
        const open = [...document.querySelectorAll<HTMLElement>(sel)].filter(
          (el) => el.getClientRects().length > 0,
        );
        const el = open[open.length - 1];
        if (el === undefined) return;
        for (const box of [el, ...el.querySelectorAll<HTMLElement>("*")])
          if (box.scrollHeight > box.clientHeight + 1)
            box.scrollTop = Math.round(
              (box.scrollHeight - box.clientHeight) / 2,
            );
      }, hosts);
      await page.waitForTimeout(300);
      await swapCompare(`${name} (scrolled)`, kind);
    }
    const subs = page.locator('[data-slot="dropdown-menu-sub-trigger"]');
    const n = Math.min(await subs.count(), 4);
    for (let i = 0; i < n; i += 1) {
      const before = (await openHost()).count;
      try {
        await subs.nth(i).hover({ timeout: 1500 });
        await page.waitForTimeout(700);
      } catch (err) {
        if (!(err instanceof Error) || !unreachable(err)) throw err;
        continue;
      }
      const sub = await openHost();
      if (sub.count > before)
        await swapCompare(`${name} ⇒ submenu ${i + 1}`, sub.kind);
    }
  }
  const globalDone = new Set<string>();
  async function triggers(path: string, done: Set<string>): Promise<void> {
    for (let i = 0; i < maxTriggers; i += 1) {
      const next = await page.evaluate(
        ({ seen, triggerSelector }) => {
          for (const el of document.querySelectorAll(triggerSelector)) {
            if (el.getClientRects().length === 0) continue;
            const label = (
              el.getAttribute("aria-label") ??
              el.textContent ??
              ""
            )
              .trim()
              .slice(0, 40);
            const global =
              el.closest('[data-ui-owner*="global-action-bar"]') !== null;
            const key = `${global ? "global|" : ""}${el.tagName}|${el.getAttribute("aria-haspopup")}|${label.replace(/[\d.,:]+/g, "#")}`;
            if (seen.includes(key)) continue;
            for (const old of document.querySelectorAll("[data-swap-trigger]"))
              old.removeAttribute("data-swap-trigger");
            el.setAttribute("data-swap-trigger", "");
            const box = (el.closest("[inert]") ?? el).getBoundingClientRect();
            return {
              key,
              label,
              at: [box.left + box.width / 2, box.top + box.height / 2] as const,
            };
          }
          return null;
        },
        { seen: [...done, ...globalDone], triggerSelector },
      );
      if (next === null) return;
      (next.key.startsWith("global|") ? globalDone : done).add(next.key);
      const name = `${path} ⇒ ${next.label || next.key}`;
      try {
        const trigger = page.locator("[data-swap-trigger]").first();
        await page.mouse.move(next.at[0], next.at[1]);
        await page.waitForTimeout(400);
        try {
          await trigger.click({ timeout: 1500 });
        } catch (err) {
          if (!(err instanceof Error) || !unreachable(err)) throw err;
          await trigger.click({ timeout: 1500, force: true });
        }
        await page.waitForTimeout(500);
        if ((await openHost()).count > 0) await popup(name);
        else notHost.push(name);
      } catch (err) {
        if (!(err instanceof Error) || !unreachable(err)) throw err;
        notHost.push(`${name} (could not be clicked)`);
      }
      await closeAll(path);
    }
  }
  /** A right click on the first of each kind of thing that may carry a menu. */
  async function contextMenus(path: string): Promise<void> {
    for (const [what, sel] of [
      ["list row", "[data-row-key]"],
      ["tree row", '[role="treeitem"]'],
      ["tab", '[role="tab"]'],
      ["sidebar entry", '[data-slot="sidebar-menu-button"]'],
      ["card", '[data-slot="card"]'],
      ["list row of the main pane", "[data-pane-id] [data-row-key]"],
      ["desktop shelf entry", '[data-source*="shelf-entry"]'],
      ["desktop window title", '[data-source*="window-chrome"]'],
      ["desktop wallpaper", '[data-source*="desktop-context-menu"]'],
    ] as const) {
      const target = page.locator(sel).first();
      if ((await target.count()) === 0) continue;
      try {
        await target.click({ button: "right", timeout: 2000 });
      } catch (err) {
        if (!(err instanceof Error) || !unreachable(err)) throw err;
        continue;
      }
      await page.waitForTimeout(500);
      if ((await openHost()).count > 0)
        await popup(`${path} ⇒ right click on a ${what}`);
      else notHost.push(`${path} ⇒ right click on a ${what}`);
      await closeAll(path);
    }
  }
  for (const root of crawl) {
    try {
      await load(root);
      const app = `/${root.split("/")[1] ?? ""}`;
      const links: string[] = [];
      const entries = page.locator(
        '[data-slot="sidebar"] [data-slot="sidebar-menu-button"]:not([aria-haspopup])',
      );
      for (let i = 0; i < maxLinks && i < (await entries.count()); i += 1) {
        try {
          await entries.nth(i).click({ timeout: 2000 });
          await page.waitForTimeout(700);
        } catch (err) {
          if (!(err instanceof Error) || !unreachable(err)) throw err;
          continue;
        }
        const url = new URL(page.url());
        if (url.pathname === app || url.pathname.startsWith(`${app}/`))
          links.push(url.pathname);
      }
      const done = new Set<string>();
      for (const path of new Set([root, ...links])) {
        try {
          await load(path);
          await triggers(path, done);
          await contextMenus(path);
          // A detail pane: the first row of a list.
          const row = page.locator("[data-row-key]").first();
          if ((await row.count()) === 0) continue;
          try {
            await row.click({ timeout: 2500 });
          } catch (err) {
            if (!(err instanceof Error) || !unreachable(err)) throw err;
            continue;
          }
          await page.waitForTimeout(1500);
          const detail = new URL(page.url()).pathname;
          if (detail !== path) await triggers(detail, done);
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
        else if (step.startsWith("right:"))
          await page
            .locator(step.slice("right:".length))
            .first()
            .click({ button: "right" });
        else if (step.startsWith("hover:"))
          await page.locator(step.slice("hover:".length)).first().hover();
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
      await swapCompare(state.name);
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
if (notHost.length > 0)
  console.log(
    `no ${hosts} behind ${notHost.length} trigger(s):\n  ${notHost.join("\n  ")}`,
  );
if (failed.length > 0) console.log(`failed states: ${failed.join(", ")}`);
if (Object.keys(reports).length === 0) {
  // Nothing was compared: no state opened, no crawled popup held a host.
  console.log("nothing compared: no state and no popup was measured");
  process.exitCode = 1;
}
if (movedTotal > 0 || failed.length > 0) process.exitCode = 1;
