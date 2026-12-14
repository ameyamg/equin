// What a popover DOES, written down as facts: where focus lands on open, Tab,
// a press on its own padding and on plain content (it must stay open), typing
// in a field inside it, the wheel and the keyboard where it scrolls, a popup
// opened from inside it (a menu, a listbox, a second popover) and what Escape
// then closes, Escape, and where focus goes back to. `menu-behaviour.ts` is
// the same for menus and listboxes.
//
// It asserts nothing by itself: it writes one record per popover it could
// open. Run it on two deploys and compare the two files: a change of a
// popover host (its inset, its scroller, its strips) must leave every record
// the same.
//
// On each path: every popover trigger (`[aria-haspopup="dialog"]`, one per
// label, `--max` per path), so `PopoverContent` hosts opened by a click. Not
// driven: caret surfaces, hover popovers, floating actions (no trigger of
// that kind). What is typed is typed into the first SEARCH or FILTER field
// only (a field that holds a value may autosave) and never submitted (no
// Enter), then cleared, so the run writes nothing.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/ui-kit/e2e/popover-behaviour.ts \
//     --paths /agents/tasks,/pages --out "$EQUIN_SCRATCH/popovers.json" [--max 12] [--width 1400] [--height 900] [--url <deploy>]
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
    why: "Needs the list of screens whose popovers to drive, and is read as a pair of two deploys.",
  },
} satisfies E2eScript;

const paths = arg("paths", "/agents/tasks")
  .split(",")
  .map((p) => p.trim())
  .filter((p) => p !== "");
const out = arg("out", "");
const max = numArg("max", 12);
// A short window makes an ordinary popover scroll: `--height 320`.
const width = numArg("width", 1400);
const height = numArg("height", 900);

const TRIGGER = '[aria-haspopup="dialog"]:not([disabled])';
const HOST = '[data-slot="popover-content"]';
// Only a field that filters what the popover shows: typing in one saves
// nothing. A field that holds a value (a name, a setting) may autosave, so it
// is never typed in.
const FIELD =
  'input[type="search"]:not([disabled]), input[role="combobox"]:not([disabled]), input[role="searchbox"]:not([disabled]), input[placeholder*="earch" i]:not([disabled]), input[placeholder*="ilter" i]:not([disabled]), input[placeholder*="ind" i]:not([disabled])';
const ANY_POPUP =
  '[data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"]';

interface Snapshot {
  /** Open popovers. */
  open: number;
  /** Open popups of any kind (popover, menu, listbox). */
  popups: number;
  /** The focused element, in words, and whether it is inside a popover. */
  active: string;
  activeInside: boolean;
  /** The topmost popover's scroller: itself, or a part's body inside it. */
  scrollTop: number;
  scrollMax: number;
  hasField: boolean;
  hasNested: boolean;
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(
    ({ host, anyPopup, field }) => {
      const visible = (el: Element) =>
        el.getClientRects().length > 0 && !el.hasAttribute("data-closed");
      const hosts = [...document.querySelectorAll<HTMLElement>(host)].filter(
        visible,
      );
      const top = hosts[hosts.length - 1] ?? null;
      const words = (el: Element | null) => {
        if (el === null || el === document.body) return "body";
        const label = (
          el.getAttribute("aria-label") ??
          el.getAttribute("placeholder") ??
          el.textContent ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 30);
        const slot = el.getAttribute("data-slot");
        return `${el.tagName.toLowerCase()}${slot === null ? "" : `[${slot}]`} ${label}`.trim();
      };
      // The scroller: the popup itself, else the first scrolling box in it.
      let scroller: HTMLElement | null = null;
      if (top !== null) {
        const boxes = [top, ...top.querySelectorAll<HTMLElement>("*")];
        scroller =
          boxes.find(
            (el) =>
              el.scrollHeight > el.clientHeight + 1 &&
              /auto|scroll/.test(getComputedStyle(el).overflowY),
          ) ?? null;
      }
      const active = document.activeElement;
      return {
        open: hosts.length,
        popups: [...document.querySelectorAll(anyPopup)].filter(visible).length,
        active: words(active),
        activeInside: active !== null && active.closest(host) !== null,
        scrollTop: scroller?.scrollTop ?? 0,
        scrollMax:
          scroller === null ? 0 : scroller.scrollHeight - scroller.clientHeight,
        hasField: top?.querySelector(field) != null,
        hasNested:
          top?.querySelector(
            '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled]), [aria-haspopup="dialog"]:not([disabled])',
          ) != null,
      };
    },
    { host: HOST, anyPopup: ANY_POPUP, field: FIELD },
  );
}

async function key(page: Page, k: string): Promise<Snapshot> {
  await page.keyboard.press(k);
  await page.waitForTimeout(200);
  return snapshot(page);
}

async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    if ((await snapshot(page)).popups === 0) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(250);
  }
}

type Facts = Record<string, string | number | boolean | null>;

/** The topmost open popover's box, and a point on its own padding (2px in
 *  from its top-left corner) and on plain content (text that is no control). */
async function points(page: Page): Promise<{
  padding: { x: number; y: number };
  content: { x: number; y: number } | null;
} | null> {
  return page.evaluate((host) => {
    const hosts = [...document.querySelectorAll<HTMLElement>(host)].filter(
      (el) => el.getClientRects().length > 0 && !el.hasAttribute("data-closed"),
    );
    const top = hosts[hosts.length - 1];
    if (top === undefined) return null;
    const box = top.getBoundingClientRect();
    // Plain text: a text node whose element is no control and sits in none.
    const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    let content: { x: number; y: number } | null = null;
    for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
      const el = n.parentElement;
      if (el === null || (n.textContent ?? "").trim() === "") continue;
      if (
        el.closest(
          'button, a, input, textarea, select, label, [role="button"], [role="option"], [role^="menuitem"], [role="treeitem"], [role="tab"], [role="switch"], [role="checkbox"], [role="slider"], [contenteditable="true"], [data-row-key], [tabindex="0"]',
        ) !== null
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      if (r.top < box.top || r.bottom > box.bottom) continue;
      content = { x: r.left + 2, y: r.top + r.height / 2 };
      break;
    }
    return { padding: { x: box.left + 2, y: box.top + 2 }, content };
  }, HOST);
}

/** Drive the popover `open()` opens; every fact is words or a number. */
async function drive(
  page: Page,
  open: () => Promise<boolean>,
): Promise<Facts | null> {
  if (!(await open())) return null;
  const facts: Facts = {};
  const start = await snapshot(page);
  if (start.open === 0) return null;
  facts.focusOnOpen = start.active;
  facts.focusInsideOnOpen = start.activeInside;
  facts.scrolls = start.scrollMax > 0;
  facts.field = start.hasField;
  facts.nestedTrigger = start.hasNested;

  // A press on the popover's own padding, then on plain content.
  const at = await points(page);
  if (at !== null) {
    await page.mouse.click(at.padding.x, at.padding.y);
    await page.waitForTimeout(250);
    const pressed = await snapshot(page);
    facts.openAfterPressOnPadding = pressed.open > 0;
    facts.focusAfterPressOnPadding = pressed.active;
    if (pressed.open === 0 && !(await open())) return facts;
    if (at.content !== null) {
      await page.mouse.click(at.content.x, at.content.y);
      await page.waitForTimeout(250);
      const onText = await snapshot(page);
      facts.openAfterPressOnText = onText.open > 0;
      facts.focusInsideAfterPressOnText = onText.activeInside;
      if (onText.open === 0 && !(await open())) return facts;
    }
  }

  // The wheel, then the keyboard, where it scrolls.
  if (start.scrollMax > 0) {
    const box = await page.locator(HOST).last().boundingBox();
    if (box !== null) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const before = await snapshot(page);
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(250);
      const wheeled = await snapshot(page);
      facts.wheelScrolls = wheeled.scrollTop > before.scrollTop;
      facts.openAfterWheel = wheeled.open > 0;
      // A key's scroll may be smooth and follow a moving highlight: read it
      // once it has settled, or the fact flips from run to run.
      await page.keyboard.press("End");
      await page.waitForTimeout(700);
      const end = await snapshot(page);
      facts.endKeyScrolls = end.scrollTop > wheeled.scrollTop;
      await page.keyboard.press("Home");
      await page.waitForTimeout(700);
      const home = await snapshot(page);
      facts.homeKeyScrollsBack = home.scrollTop < end.scrollTop;
    }
  }

  // Typing in the first field: the text lands, the popover stays, and the
  // focus stays in the field.
  if (start.hasField) {
    const field = page.locator(HOST).last().locator(FIELD).first();
    try {
      await field.click({ timeout: 1500 });
      await page.keyboard.type("zq");
      await page.waitForTimeout(250);
      const typed = await snapshot(page);
      facts.typedLands = (await field.inputValue()).includes("zq");
      facts.openAfterTyping = typed.open > 0;
      facts.focusAfterTyping = typed.active.split(" ")[0] ?? "";
      if (typed.open > 0) {
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
        await page.waitForTimeout(150);
      }
    } catch (err) {
      if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
      facts.typedLands = "field not reachable";
    }
    if ((await snapshot(page)).open === 0 && !(await open())) return facts;
  }

  // A popup opened from inside: it opens over the popover, Escape closes it
  // alone, and the popover is still there.
  if (start.hasNested) {
    const nested = page
      .locator(HOST)
      .last()
      .locator(
        '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled]), [aria-haspopup="dialog"]:not([disabled])',
      )
      .first();
    const before = await snapshot(page);
    try {
      await nested.click({ timeout: 1500 });
      await page.waitForTimeout(450);
      const opened = await snapshot(page);
      facts.nestedOpens = opened.popups > before.popups;
      if (opened.popups > before.popups) {
        const esc = await key(page, "Escape");
        await page.waitForTimeout(250);
        const after = await snapshot(page);
        facts.escapeClosesNestedOnly =
          after.popups === before.popups && after.open === before.open;
        facts.popupsAfterNestedEscape = `${esc.popups} → ${after.popups}`;
      }
    } catch (err) {
      if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
      facts.nestedOpens = "trigger not reachable";
    }
    if ((await snapshot(page)).open === 0 && !(await open())) return facts;
  }

  // Tab, then Escape and where focus goes back to.
  const tab = await key(page, "Tab");
  facts.openAfterTab = tab.open > 0;
  facts.focusInsideAfterTab = tab.activeInside;
  if (tab.open === 0 && !(await open())) return facts;
  const esc = await key(page, "Escape");
  await page.waitForTimeout(300);
  const closed = await snapshot(page);
  facts.closedByEscape = esc.open === 0 || closed.open === 0;
  facts.focusAfterEscape = closed.active;
  await closeAll(page);
  return facts;
}

const labelOf = `(el) => (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 50)`;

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
    const labels: string[] = await page.evaluate(
      ({ trigger, label }) => {
        const read = new Function(`return ${label}`)() as (
          el: Element,
        ) => string;
        const seen = new Set<string>();
        for (const el of document.querySelectorAll(trigger)) {
          if (el.getClientRects().length === 0) continue;
          const text = read(el);
          if (text !== "") seen.add(text);
        }
        return [...seen];
      },
      { trigger: TRIGGER, label: labelOf },
    );
    for (const label of labels.slice(0, max)) {
      const name = `${path} · ${label}`;
      const open = async (): Promise<boolean> => {
        const index = await page.evaluate(
          ({ trigger, label: fn, wanted }) => {
            const read = new Function(`return ${fn}`)() as (
              el: Element,
            ) => string;
            return [...document.querySelectorAll(trigger)].findIndex(
              (el) => el.getClientRects().length > 0 && read(el) === wanted,
            );
          },
          { trigger: TRIGGER, label: labelOf, wanted: label },
        );
        if (index < 0) return false;
        try {
          await page.locator(TRIGGER).nth(index).click({ timeout: 2000 });
        } catch (err) {
          if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
          return false;
        }
        await page.waitForTimeout(500);
        return (await snapshot(page)).open > 0;
      };
      const facts = await drive(page, open);
      if (facts === null) unopened.push(name);
      else records[name] = facts;
      await closeAll(page);
      if (new URL(page.url()).pathname !== new URL(pathUrl(path)).pathname)
        await load();
    }
  }
});

if (Object.keys(records).length === 0) {
  // Two runs that opened nothing would compare as equal.
  console.log("no popover was opened: nothing to compare");
  process.exitCode = 1;
}
const result = { records, unopened };
if (out !== "") writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
