// What a menu or a listbox DOES, written down as facts: arrow keys, Home / End,
// type-ahead, Enter, Escape, Tab, where focus goes back to, a press inside
// that is not a row, submenus by keyboard and by pointer, the wheel and the
// keyboard in a menu that scrolls, a search field keeping the focus while its
// list scrolls.
//
// It asserts nothing by itself: it writes one record per menu it could open.
// Run it on two deploys and compare the two files — a change of a menu host
// (its padding, its scroller, its strips) must leave every record the same.
//
// On each path: every menu and listbox trigger (`[aria-haspopup="menu"]`,
// `[aria-haspopup="listbox"]`, one per label, `--max` per path), and a right
// click on the first list row, tree row or tab. Enter is pressed only on the row that is
// already chosen (a checked radio row, a listbox's selected option), so the
// run changes nothing.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/ui-kit/e2e/menu-behaviour.ts \
//     --paths /agents/tasks,/pages --out "$EQUIN_SCRATCH/menus.json" [--max 8] [--width 1400] [--height 900] [--no-enter] [--url <deploy>]
import { writeFileSync } from "node:fs";
import type { Page } from "playwright";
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
    why: "Needs the list of screens whose menus to drive, and is read as a pair of two deploys.",
  },
} satisfies E2eScript;

const paths = arg("paths", "/agents/tasks")
  .split(",")
  .map((p) => p.trim())
  .filter((p) => p !== "");
const out = arg("out", "");
const max = numArg("max", 8);
// A short window makes an ordinary menu scroll: `--height 320`.
// Enter on the chosen row re-applies it: a write. Main refuses an agent's
// writes and says so in a toast that then covers the next menu, so a pair
// read against main in a short window passes `--no-enter`.
const noEnter = process.argv.includes("--no-enter");
const width = numArg("width", 1400);
const height = numArg("height", 900);

const HOST =
  '[data-slot="dropdown-menu-content"], [data-slot="dropdown-menu-sub-content"], [data-slot="select-content"]';
const ROW = '[role^="menuitem"], [role="option"]';

interface Snapshot {
  open: number;
  rows: string[];
  lit: string | null;
  active: string;
  scrollTop: number;
  scrollMax: number;
  hasSub: boolean;
  hasInput: boolean;
  chosen: string | null;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(
    ({ host, row }) => {
      const text = (el: Element | null) =>
        el === null
          ? null
          : (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
      const hosts = [...document.querySelectorAll<HTMLElement>(host)].filter(
        (el) => el.getClientRects().length > 0,
      );
      const el = hosts[hosts.length - 1];
      const active = document.activeElement;
      const describe = (a: Element | null) =>
        a === null
          ? "none"
          : `${a.tagName.toLowerCase()}${a.getAttribute("role") === null ? "" : `[${a.getAttribute("role")}]`}${
              a.getAttribute("aria-haspopup") === null ? "" : "(trigger)"
            } ${text(a) ?? ""}`.trim();
      if (el === undefined)
        return {
          open: 0,
          rows: [],
          lit: null,
          active: describe(active),
          scrollTop: 0,
          scrollMax: 0,
          hasSub: false,
          hasInput: false,
          chosen: null,
        };
      // The box that scrolls: the host, else the first box under it that
      // scrolls its overflow (a listbox laid over its trigger). A row's own
      // cluster can be a pixel taller than its box without scrolling.
      const scrolls = (box: HTMLElement) =>
        box.scrollHeight > box.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(box).overflowY);
      const scroller =
        [el, ...el.querySelectorAll<HTMLElement>("*")].find(scrolls) ?? el;
      return {
        open: hosts.length,
        rows: [...el.querySelectorAll(row)]
          .filter(
            (r) =>
              r.getAttribute("aria-disabled") !== "true" &&
              !r.hasAttribute("data-disabled"),
          )
          .map((r) => text(r) ?? ""),
        lit: text(el.querySelector("[data-highlighted]")),
        active: describe(active),
        scrollTop: Math.round(scroller.scrollTop),
        scrollMax: Math.round(scroller.scrollHeight - scroller.clientHeight),
        hasSub:
          el.querySelector('[data-slot="dropdown-menu-sub-trigger"]') !== null,
        hasInput: el.querySelector("input") !== null,
        chosen: text(
          el.querySelector(
            '[role="menuitemradio"][aria-checked="true"], [role="option"][aria-selected="true"], [role="option"][data-selected]',
          ),
        ),
      };
    },
    { host: HOST, row: ROW },
  );
}

async function key(page: Page, k: string): Promise<Snapshot> {
  await page.keyboard.press(k);
  await page.waitForTimeout(180);
  return snapshot(page);
}

async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    if ((await snapshot(page)).open === 0) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  }
}

type Facts = Record<string, string | number | boolean | null>;

/** Drive the menu `open()` opens; every fact is words or a number. */
async function drive(
  page: Page,
  open: () => Promise<boolean>,
): Promise<Facts | null> {
  if (!(await open())) return null;
  const facts: Facts = {};
  const start = await snapshot(page);
  if (start.open === 0) return null;
  facts.rows = start.rows.length;
  facts.focusOnOpen = start.active;
  facts.scrolls = start.scrollMax > 0;
  facts.searchField = start.hasInput;

  // Arrow keys, End, Home.
  const down1 = await key(page, "ArrowDown");
  const down2 = await key(page, "ArrowDown");
  facts.arrowDown = `${down1.lit} → ${down2.lit}`;
  facts.arrowUp = (await key(page, "ArrowUp")).lit;
  const end = await key(page, "End");
  facts.end = end.lit;
  facts.endIsLastRow = end.lit === start.rows[start.rows.length - 1];
  facts.endScrolledToBottom = end.scrollTop >= end.scrollMax - 1;
  const home = await key(page, "Home");
  facts.home = home.lit;
  facts.homeIsFirstRow = home.lit === start.rows[0];
  facts.homeScrolledToTop = home.scrollTop <= 1;

  // Type-ahead: the first letter of the last row (not in a search field,
  // where a letter is text).
  if (!start.hasInput) {
    const target = start.rows[start.rows.length - 1] ?? "";
    const letter = target.trim().charAt(0).toLowerCase();
    if (/[a-z]/.test(letter)) {
      const typed = await key(page, letter);
      facts.typeAhead = `${letter} → ${typed.lit}`;
      await page.waitForTimeout(600);
    }
  }

  // The wheel, over the menu.
  if (start.scrollMax > 0) {
    const box = await page.locator(HOST).last().boundingBox();
    if (box !== null) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, -4000);
      await page.waitForTimeout(200);
      const top = await snapshot(page);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(250);
      const wheeled = await snapshot(page);
      facts.wheelScrolls = wheeled.scrollTop > top.scrollTop;
      facts.focusAfterWheel = wheeled.active.split(" ")[0] ?? "";
      facts.openAfterWheel = wheeled.open > 0;
    }
  }

  // A press inside that is not on a row: a separator or a label, else the
  // panel's own padding.
  const dead = page
    .locator(HOST)
    .last()
    .locator(
      '[role="separator"], [data-slot="dropdown-menu-label"], [data-slot="select-label"]',
    )
    .first();
  if ((await dead.count()) > 0) {
    await dead.click({ force: true, timeout: 1500 });
    facts.pressInside = "separator or label";
  } else {
    const box = await page.locator(HOST).last().boundingBox();
    if (box !== null) {
      const x = box.x + box.width / 2;
      const y = box.y + 2;
      facts.pressLandsOn = await page.evaluate(
        ([px, py]) => {
          const hit = document.elementFromPoint(px ?? 0, py ?? 0);
          return hit === null
            ? "nothing"
            : `${hit.tagName.toLowerCase()}[${hit.getAttribute("data-slot") ?? hit.getAttribute("role") ?? ""}]`;
        },
        [x, y],
      );
      await page.mouse.click(x, y);
      facts.pressInside = "top padding";
    }
  }
  await page.waitForTimeout(250);
  facts.openAfterPressInside = (await snapshot(page)).open > 0;
  if (!facts.openAfterPressInside && !(await open())) return facts;

  // Submenus: by keyboard, then by pointer.
  if (start.hasSub) {
    await key(page, "Home");
    let at = await snapshot(page);
    for (let i = 0; i < start.rows.length + 1; i += 1) {
      const onSub = await page.evaluate(
        () =>
          document
            .querySelector("[data-highlighted]")
            ?.matches('[data-slot="dropdown-menu-sub-trigger"]') ?? false,
      );
      if (onSub) break;
      at = await key(page, "ArrowDown");
    }
    const before = at.open;
    const right = await key(page, "ArrowRight");
    facts.subOpensOnArrowRight = right.open > before;
    facts.subFirstRowLit = right.lit;
    const left = await key(page, "ArrowLeft");
    facts.subClosesOnArrowLeft = left.open === before;
    facts.litAfterArrowLeft = left.lit;
    try {
      await page
        .locator('[data-slot="dropdown-menu-sub-trigger"]')
        .first()
        .hover({ timeout: 2500 });
    } catch (err) {
      // Scrolled out of a short window: the pointer half is not read.
      if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
      facts.subTriggerOutOfReach = true;
    }
    await page.waitForTimeout(700);
    const hovered = await snapshot(page);
    facts.subOpensOnHover = hovered.open > before;
    const sub = page.locator('[data-slot="dropdown-menu-sub-content"]').last();
    if ((await sub.count()) > 0) {
      const sb = await sub.boundingBox();
      if (sb !== null) {
        await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2, {
          steps: 8,
        });
        await page.waitForTimeout(400);
        facts.subStaysOpenUnderPointer = (await snapshot(page)).open > before;
      }
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
    if ((await snapshot(page)).open === 0 && !(await open())) return facts;
  }

  // Tab.
  await key(page, "Tab");
  // A closing menu stays drawn while its exit runs.
  await page.waitForTimeout(450);
  const tab = await snapshot(page);
  facts.openAfterTab = tab.open > 0;
  facts.focusAfterTab = tab.active;
  await closeAll(page);

  // Escape, and where the focus goes back to.
  if (!(await open())) return facts;
  const esc = await key(page, "Escape");
  await page.waitForTimeout(250);
  const closed = await snapshot(page);
  facts.closedByEscape = esc.open === 0 || closed.open === 0;
  facts.focusAfterEscape = closed.active;

  // Enter, on the row already chosen only.
  if (!(await open())) return facts;
  const again = await snapshot(page);
  if (again.chosen !== null && !noEnter) {
    let lit = again.lit;
    for (let i = 0; i < again.rows.length + 1 && lit !== again.chosen; i += 1)
      lit = (await key(page, "ArrowDown")).lit;
    if (lit === again.chosen) {
      const entered = await key(page, "Enter");
      await page.waitForTimeout(300);
      const after = await snapshot(page);
      facts.enterOn = again.chosen;
      facts.closedByEnter = entered.open === 0 || after.open === 0;
      facts.focusAfterEnter = after.active;
    }
  }
  await closeAll(page);
  return facts;
}

const records: Record<string, Facts> = {};
const unopened: string[] = [];

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
  });
  for (const path of paths) {
    const load = async () => {
      await page.goto(pathUrl(path));
      await waitForScreenReady(page);
      await page.waitForTimeout(1200);
    };
    await load();
    const labels: string[] = await page.evaluate(() => {
      const seen = new Set<string>();
      for (const el of document.querySelectorAll(
        '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled])',
      )) {
        if (el.getClientRects().length === 0) continue;
        const label = (el.getAttribute("aria-label") ?? el.textContent ?? "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 50);
        if (label !== "") seen.add(label);
      }
      return [...seen];
    });
    for (const label of labels.slice(0, max)) {
      const name = `${path} · ${label}`;
      const open = async (): Promise<boolean> => {
        const index = await page.evaluate((wanted) => {
          const all = [
            ...document.querySelectorAll(
              '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled])',
            ),
          ];
          return all.findIndex(
            (el) =>
              el.getClientRects().length > 0 &&
              (el.getAttribute("aria-label") ?? el.textContent ?? "")
                .replace(/\s+/g, " ")
                .trim()
                .slice(0, 50) === wanted,
          );
        }, label);
        if (index < 0) return false;
        try {
          await page
            .locator(
              '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled])',
            )
            .nth(index)
            .click({ timeout: 2000 });
        } catch (err) {
          if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
          return false;
        }
        await page.waitForTimeout(450);
        return (await snapshot(page)).open > 0;
      };
      const facts = await drive(page, open);
      if (facts === null) unopened.push(name);
      else records[name] = facts;
      await closeAll(page);
      if (new URL(page.url()).pathname !== new URL(pathUrl(path)).pathname)
        await load();
    }
    // A right click on the first list row.
    const row = page
      .locator('[data-row-key], [role="treeitem"], [role="tab"]')
      .first();
    if ((await row.count()) > 0) {
      const name = `${path} · right click on the first row or tab`;
      const facts = await drive(page, async () => {
        try {
          await row.click({ button: "right", timeout: 2000 });
        } catch (err) {
          if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
          return false;
        }
        await page.waitForTimeout(450);
        return (await snapshot(page)).open > 0;
      });
      if (facts === null) unopened.push(name);
      else records[name] = facts;
      await closeAll(page);
    }
  }
});

if (Object.keys(records).length === 0) {
  // Two runs that opened nothing would compare as equal.
  console.log("no menu was opened: nothing to compare");
  process.exitCode = 1;
}
const result = { records, unopened };
if (out !== "") writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
