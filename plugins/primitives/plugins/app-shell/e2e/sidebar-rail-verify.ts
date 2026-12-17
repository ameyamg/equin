// The app sidebar's icon rail (app-shell CLAUDE.md, "The icon rail"), on any
// app with a sidebar (default Mail):
//   A. 1400px — the full panel, no rail.
//   B. 700px — a rail one glyph wide; the content starts right after it.
//   G. at rest no glyph is off the rail's axis (ui-kit's useIconRail
//      filed no rail-cell-fault report), and every sidebar row is the same
//      element as in the full panel, in the same order (one tree: the rail is
//      never a second copy).
//   C. hovered — the full sidebar peeks OVER the content; the content does not move.
//   D. a menu opened from the peeked rail holds it open after the pointer leaves;
//      closing the menu and leaving lets it rest again (on an app whose rows
//      have a "… actions" menu).
//   F. the toggle pins the peek open; a press outside closes it.
//   H. a row the full sidebar is scrolled to stays at the same height in the
//      rail and back in the full sidebar (useAnchorAcrossResize): the forms lay
//      out what is above it differently, so a kept pixel offset showed another
//      part of the list.
//   E. a phone keeps the drawer (no desktop container; the toggle opens a sheet).
// Screenshots land in --out (default /tmp/sidebar-rail).
//
// Usage: ./equin run plugins/primitives/plugins/app-shell/e2e/sidebar-rail-verify.ts [--path /mail]
// (Mail's step D needs a connected account; /files, /agents, /pages and /deploy
// run without one.)
import { mkdirSync } from "node:fs";
import type { Page } from "playwright";
import {
  arg,
  pathUrl,
  report,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["accounts"],
    why: "Mail's sidebar needs a connected mail account to draw its views.",
  },
} satisfies E2eScript;

const path = arg("path", "/mail");
const out = arg("out", "/tmp/sidebar-rail");
mkdirSync(out, { recursive: true });
const r = report("sidebar icon rail");

interface Geometry {
  rail: string | null;
  container: number;
  insetLeft: number;
}

async function geometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const visible = (el: Element) => el.getBoundingClientRect().width > 0;
    const root = [...document.querySelectorAll('[data-slot="sidebar"]')].find(
      visible,
    );
    const container = root?.querySelector('[data-slot="sidebar-container"]');
    const inset = [
      ...document.querySelectorAll('[data-slot="sidebar-inset"]'),
    ].find(visible);
    return {
      rail: root?.getAttribute("data-rail") ?? null,
      container: Math.round(container?.getBoundingClientRect().width ?? -1),
      insetLeft: Math.round(inset?.getBoundingClientRect().left ?? -1),
    };
  });
}

/** Every sidebar row's key, in document order (DataView rows carry one). */
async function rowKeys(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-slot="sidebar-container"] [data-row-key]',
      ),
    ].map((el) => el.getAttribute("data-row-key") ?? ""),
  );
}

/**
 * Scrolls the sidebar's scrolling list down and answers the first row seen
 * below its top: its key and its height there. `null`: no list here
 * scrolls (too few rows).
 */
async function scrollToARow(
  page: Page,
): Promise<{ key: string; offset: number } | null> {
  const scrolled = await page.evaluate(() => {
    const container = document.querySelector('[data-slot="sidebar-container"]');
    const scroller = [...(container?.querySelectorAll("*") ?? [])].find(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el.scrollHeight > el.clientHeight + 200 &&
        /auto|scroll/.test(getComputedStyle(el).overflowY),
    );
    if (scroller === undefined) return null;
    scroller.setAttribute("data-rail-verify-scroller", "");
    const r = scroller.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (scrolled === null) return null;
  // The reader's wheel, not a scripted offset: an owned scroller (auto-scroll)
  // takes only reader input and navigations, and undoes any other write.
  await page.mouse.move(scrolled.x, scrolled.y);
  await page.mouse.wheel(0, 400);
  // The scroll event lands (and the anchor is taken) before the next frame.
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const scroller = document.querySelector("[data-rail-verify-scroller]");
    if (scroller === null) return null;
    // The first row the reader sees from the top down (a point under a
    // pinned box, the sticky header, is covered): the row the sidebar keeps.
    const view = scroller.getBoundingClientRect();
    const pinned = (el: Element) => {
      for (let b: Element | null = el; b && b !== scroller; b = b.parentElement)
        if (/sticky|fixed/.test(getComputedStyle(b).position)) return true;
      return false;
    };
    for (let dy = 1; dy < view.height; dy += 8) {
      const hit = document.elementFromPoint(
        view.left + view.width / 2,
        view.top + dy,
      );
      if (hit === null || !scroller.contains(hit) || pinned(hit)) continue;
      // The sidebar anchors on rail cells; the row is the one holding it.
      const cell = hit.closest("[data-rail-cell]");
      if (cell === null || cell.getBoundingClientRect().height === 0) continue;
      const row = cell.closest("[data-row-key]");
      if (row === null) return null;
      return {
        key: row.getAttribute("data-row-key") ?? "",
        offset: Math.round(row.getBoundingClientRect().top - view.top),
      };
    }
    return null;
  });
}

/** Where the row `key` is below the scroller's top now (`null`: not drawn). */
async function rowOffset(page: Page, key: string): Promise<number | null> {
  return page.evaluate((key) => {
    const scroller = document.querySelector("[data-rail-verify-scroller]");
    if (scroller === null) return null;
    const row = [...scroller.querySelectorAll("[data-row-key]")].find(
      (el) =>
        el.getAttribute("data-row-key") === key &&
        el.getBoundingClientRect().height > 0,
    );
    if (row === undefined) return null;
    return Math.round(
      row.getBoundingClientRect().top - scroller.getBoundingClientRect().top,
    );
  }, key);
}

/** The rail guard's reports (ui-kit `useIconRail`, reports/rail-cell-fault). */
const RAIL_FAULT = "rail-cell-fault";

async function containerBox(page: Page) {
  const box = await page
    .locator('[data-slot="sidebar-container"]')
    .first()
    .boundingBox();
  if (box === null) throw new Error("no sidebar container on screen");
  return box;
}

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: 1400, height: 900 },
  });
  const faults: string[] = [];
  page.on("request", (req) => {
    const body = req.postData();
    if (req.method() === "POST" && body?.includes(RAIL_FAULT))
      faults.push(body);
  });
  await page.goto(pathUrl(path), { waitUntil: "domcontentloaded" });
  await page.locator('[data-slot="sidebar-container"]').first().waitFor();
  await page.waitForTimeout(2500);

  // ---- A: wide ------------------------------------------------------------
  const wide = await geometry(page);
  r.ok("A: no rail at 1400px", wide.rail === null, JSON.stringify(wide));
  r.ok("A: full panel", wide.container > 150, JSON.stringify(wide));
  await snap(page, out, "1400");
  const wideKeys = await rowKeys(page);

  // ---- B: narrow ----------------------------------------------------------
  await page.mouse.move(1000, 450);
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(1200);
  const rest = await geometry(page);
  r.eq("B: rail at rest at 700px", rest.rail, "rest");
  r.ok("B: one glyph wide", rest.container <= 72, JSON.stringify(rest));
  r.ok(
    "B: content starts after the rail",
    rest.insetLeft > 0 && rest.insetLeft <= 72,
    JSON.stringify(rest),
  );
  await snap(page, out, "700-rest");

  // ---- G: one tree, adapted -----------------------------------------------
  r.eq("G: no glyph off the rail's axis", faults, []);
  // A windowed list draws as many rows as fit: the rail's hairline headings
  // leave room for more. The rows both forms draw are the same, in order.
  const railKeys = await rowKeys(page);
  const drawnByBoth = Math.min(railKeys.length, wideKeys.length);
  r.ok(
    "G: the rail draws rows where the full sidebar does",
    wideKeys.length === 0 || drawnByBoth > 0,
    JSON.stringify(railKeys),
  );
  r.eq(
    "G: the rail draws the same rows, in order",
    railKeys.slice(0, drawnByBoth),
    wideKeys.slice(0, drawnByBoth),
  );

  // ---- C: hovered ---------------------------------------------------------
  const box = await containerBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + 300);
  await page.waitForTimeout(800);
  const peek = await geometry(page);
  r.eq("C: peeks on hover", peek.rail, "peek");
  r.ok(
    "C: full width while peeking",
    peek.container > 150,
    JSON.stringify(peek),
  );
  r.eq("C: the content did not move", peek.insetLeft, rest.insetLeft);
  await snap(page, out, "700-hover");

  // ---- D: a menu opened from it holds it ----------------------------------
  const trigger = page
    .locator('[data-slot="sidebar-container"] button[aria-label$=" actions"]')
    .first();
  if ((await trigger.count()) === 0) {
    console.log("D: skipped — no row with an actions menu on this app");
    await page.mouse.move(680, 880);
    await page.waitForTimeout(1200);
  } else {
    await trigger.hover({ force: true });
    await trigger.click({ force: true });
    await page.getByRole("menu").first().waitFor({ timeout: 5000 });
    await page.mouse.move(680, 880);
    await page.waitForTimeout(1000);
    const held = await geometry(page);
    r.eq(
      "D: open menu keeps the peek after the pointer leaves",
      held.rail,
      "peek",
    );
    r.ok(
      "D: the menu is still open",
      await page.getByRole("menu").first().isVisible(),
    );
    await snap(page, out, "700-menu");
    // Closed the pointer way (a press outside): Escape would switch the page to
    // keyboard modality, and focus returning to the trigger then rightly holds
    // the peek for a keyboard user.
    await page.mouse.click(680, 880);
    await page.waitForTimeout(1200);
    const after = await geometry(page);
    r.eq("D: rests again once the menu closed", after.rail, "rest");
  }

  // ---- F: the toggle pins it; a press outside closes it --------------------
  await page.getByRole("button", { name: "Toggle Sidebar" }).first().click();
  await page.mouse.move(680, 880);
  await page.waitForTimeout(800);
  r.eq("F: the toggle pins the peek", (await geometry(page)).rail, "peek");
  await page.mouse.click(680, 880);
  await page.waitForTimeout(800);
  r.eq("F: a press outside closes it", (await geometry(page)).rail, "rest");

  // ---- H: a scrolled list keeps its row across the forms -----------------
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(1200);
  const anchored = await scrollToARow(page);
  if (anchored === null) console.log("H: skipped — no sidebar list scrolls");
  else {
    await snap(page, out, "1400-scrolled");
    await page.setViewportSize({ width: 700, height: 900 });
    await page.waitForTimeout(1200);
    r.eq(
      `H: ${anchored.key} stays at ${anchored.offset}px in the rail`,
      await rowOffset(page, anchored.key),
      anchored.offset,
    );
    await snap(page, out, "700-scrolled");
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.waitForTimeout(1200);
    r.eq(
      `H: ${anchored.key} is back at ${anchored.offset}px in the full sidebar`,
      await rowOffset(page, anchored.key),
      anchored.offset,
    );
  }
});

// ---- E: phone -------------------------------------------------------------
await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: 390, height: 844 },
    touch: true,
  });
  await page.goto(pathUrl(path), { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Toggle Sidebar" }).first().waitFor();
  await page.waitForTimeout(2000);
  r.eq(
    "E: no desktop sidebar on a phone",
    await page.locator('[data-slot="sidebar-container"]').count(),
    0,
  );
  await page.getByRole("button", { name: "Toggle Sidebar" }).first().tap();
  await page.waitForTimeout(800);
  r.ok(
    "E: the toggle opens the drawer",
    await page.locator('[data-mobile="true"]').first().isVisible(),
  );
  await snap(page, out, "phone-drawer");
});

await r.finish();
