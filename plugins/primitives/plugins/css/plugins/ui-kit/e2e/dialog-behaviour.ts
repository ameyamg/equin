// What a dialog DOES, written down as facts: its box, where focus lands on
// open, Tab and Shift+Tab (does focus ever leave it?), a press on its own
// padding and on plain content (it must stay open), the wheel and the keyboard
// where it scrolls, typing and arrow keys in its search field, a popup opened
// from inside it and what Escape then closes, Escape and where focus goes
// back to, a press outside, and on a phone the sheet's drag (a short drag
// springs back, a long one closes it). `popover-behaviour.ts` and
// `menu-behaviour.ts` are the same for popovers and menus.
//
// It asserts nothing by itself: it writes one record per dialog it could
// open. Run it on two deploys and compare the two files: a change of a dialog
// host (its padding, its bars, its sheet form) must leave every record the
// same.
//
// A dialog is opened by a state (css-swap's shape): `{ name, path, open }`,
// each `open` step a selector to click, `key:<Key>`, `hover:<selector>`,
// `right:<selector>` (a right click) or `wait:<ms>`. The dialog is the
// topmost open `[data-overlay-panel]` once the steps ran (`DialogContent`'s
// `[data-slot="dialog-panel"]`, a `BottomSheet`, or any popup drawn as a
// sheet on a phone). Every reopen reloads the page and runs the steps again.
//
// Nothing is written: Enter is never pressed, no confirm or submit button is
// clicked (the default button is recorded, not pressed), what is typed is
// typed into a search or filter field only and cleared.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/ui-kit/e2e/dialog-behaviour.ts \
//     --states "$EQUIN_SCRATCH/states.json" --out "$EQUIN_SCRATCH/dialogs.json" \
//     [--width 1400] [--height 900] [--touch] [--type a] [--url <deploy>]
import { readFileSync, writeFileSync } from "node:fs";
import type { CDPSession, Page } from "playwright";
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
    why: "Needs the list of dialogs to open, and is read as a pair of two deploys.",
  },
} satisfies E2eScript;

const stateSchema = z.object({
  name: z.string(),
  path: z.string(),
  open: z.array(z.string()),
});

const statesFile = arg("states", "");
if (statesFile === "")
  throw new Error("dialog-behaviour: --states <file.json> is required");
const states = z
  .array(stateSchema)
  .parse(JSON.parse(readFileSync(statesFile, "utf8")));
const out = arg("out", "");
// A short window makes a dialog scroll: `--height 330`.
const width = numArg("width", 1400);
const height = numArg("height", 900);
// A phone: with a narrow `--width`, every dialog draws as a bottom sheet.
const touch = process.argv.includes("--touch");
// What is typed in a search field: one letter by default; a word that matches
// something (`--type pres`) drives the result list and its arrow keys.
const typedText = arg("type", "a");

/** The dialog under test, tagged once its steps opened it. */
const TAG = "data-dialog-behaviour";
const PANEL = "[data-overlay-panel]";
// Only a field that filters what the dialog shows: typing in one saves
// nothing. A field that holds a value (a name, a setting) may autosave, so it
// is never typed in.
const FIELD =
  'input[type="search"]:not([disabled]), input[role="combobox"]:not([disabled]), input[role="searchbox"]:not([disabled]), input[placeholder*="earch" i]:not([disabled]), input[placeholder*="ilter" i]:not([disabled]), input[placeholder*="ind" i]:not([disabled])';
const NESTED =
  '[aria-haspopup="menu"]:not([disabled]), [aria-haspopup="listbox"]:not([disabled]), [aria-haspopup="dialog"]:not([disabled])';
/** The box that is the popup: what "inside the dialog" means for focus. */
const POPUP_ROOT =
  '[data-slot="dialog-content"], [data-sheet-mover], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
const ROWS =
  '[role="option"], [role^="menuitem"], [role="treeitem"], [data-row-key]';
const LIT =
  '[aria-selected="true"], [data-highlighted], [data-selected]:not([data-selected="false"]), .bg-selected-fill';

type Facts = Record<string, string | number | boolean | null>;

interface Snapshot {
  /** The tagged dialog is drawn and not closing. */
  open: boolean;
  /** Open floating panels of any kind. */
  panels: number;
  active: string;
  activeInside: boolean;
  scrollTop: number;
  scrollMax: number;
  lit: string | null;
  activeDescendant: string | null;
}

/** The page-side helpers, installed once per document (`window.__dlg`). */
function install(cfg: {
  tag: string;
  panel: string;
  popupRoot: string;
  lit: string;
}): void {
  const clean = (s: string) =>
    s
      .replace(/«r[0-9a-z]+»|:r[0-9a-z]+:|base-ui-[\w-]+/g, "<id>")
      .replace(/\s+/g, " ")
      .trim();
  const visible = (el: Element) =>
    el.getClientRects().length > 0 &&
    !el.hasAttribute("data-closed") &&
    !el.hasAttribute("data-ending-style") &&
    getComputedStyle(el).visibility !== "hidden";
  const dialog = (): HTMLElement | null => {
    const el = document.querySelector<HTMLElement>(`[${cfg.tag}]`);
    return el !== null && el.isConnected && visible(el) ? el : null;
  };
  const root = (panel: HTMLElement): HTMLElement =>
    panel.closest<HTMLElement>(cfg.popupRoot) ?? panel;
  const words = (el: Element | null): string => {
    if (el === null || el === document.body) return "body";
    const role = el.getAttribute("role");
    const slot = el.getAttribute("data-slot");
    const label = clean(
      el.getAttribute("aria-label") ??
        el.getAttribute("placeholder") ??
        el.textContent,
    ).slice(0, 30);
    return clean(
      `${el.tagName.toLowerCase()}${role === null ? "" : `[role=${role}]`}${slot === null ? "" : `[${slot}]`} ${label}`,
    );
  };
  const scroller = (panel: HTMLElement): HTMLElement | null =>
    [panel, ...panel.querySelectorAll<HTMLElement>("*")].find(
      (el) =>
        el.scrollHeight > el.clientHeight + 1 &&
        /auto|scroll/.test(getComputedStyle(el).overflowY),
    ) ?? null;
  const api = {
    tagTop(): boolean {
      for (const old of document.querySelectorAll(
        `[${cfg.tag}], [${cfg.tag}-root]`,
      )) {
        old.removeAttribute(cfg.tag);
        old.removeAttribute(`${cfg.tag}-root`);
      }
      const open = [
        ...document.querySelectorAll<HTMLElement>(cfg.panel),
      ].filter(visible);
      const top = open[open.length - 1];
      if (top === undefined) return false;
      top.setAttribute(cfg.tag, "");
      // The popup around it: what a field or a nested trigger is looked for in.
      root(top).setAttribute(`${cfg.tag}-root`, "");
      return true;
    },
    snapshot() {
      const panel = dialog();
      const active = document.activeElement;
      const s = panel === null ? null : scroller(panel);
      const litEl = panel?.querySelector(cfg.lit) ?? null;
      const ad = active?.getAttribute("aria-activedescendant") ?? null;
      return {
        open: panel !== null,
        panels: [...document.querySelectorAll(cfg.panel)].filter(visible)
          .length,
        active: words(active),
        activeInside:
          panel !== null && active !== null && root(panel).contains(active),
        scrollTop: Math.round(s?.scrollTop ?? 0),
        scrollMax: s === null ? 0 : Math.round(s.scrollHeight - s.clientHeight),
        lit: litEl === null ? null : clean(litEl.textContent).slice(0, 40),
        activeDescendant:
          ad === null
            ? null
            : clean(
                document.getElementById(ad)?.textContent ?? "(missing)",
              ).slice(0, 40),
      };
    },
    /** What the dialog is, at rest. */
    describe(args: { field: string; nested: string; rows: string }) {
      const panel = dialog();
      if (panel === null) return null;
      const r = root(panel);
      const box = panel.getBoundingClientRect();
      const rbox = r.getBoundingClientRect();
      const s = scroller(panel);
      const tabbables = [
        ...r.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]',
        ),
      ].filter((el) => el.getClientRects().length > 0);
      const submit =
        [...r.querySelectorAll('button[type="submit"]')].find(
          (el) => el.getClientRects().length > 0,
        ) ?? null;
      const top = r.querySelector('[data-slot="sheet-top"]');
      const cs = getComputedStyle(panel);
      return {
        host:
          panel.getAttribute("data-slot") ??
          `overlay-panel(${r.getAttribute("data-slot") ?? r.getAttribute("role") ?? "?"})`,
        popup:
          r === panel
            ? "panel"
            : (r.getAttribute("data-slot") ??
              r.getAttribute("role") ??
              r.tagName.toLowerCase()),
        sheet:
          r.closest("[data-sheet-mover]") !== null ||
          panel.querySelector("[data-sheet-mover]") !== null ||
          panel.closest("[data-sheet-mover]") !== null,
        box: `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)}`,
        popupBox: `${Math.round(rbox.x)},${Math.round(rbox.y)} ${Math.round(rbox.width)}x${Math.round(rbox.height)}`,
        padding: `${cs.paddingTop} ${cs.paddingRight} ${cs.paddingBottom} ${cs.paddingLeft}`,
        panelScroll: `${panel.scrollHeight}/${panel.clientHeight}`,
        scroller:
          s === null
            ? "none"
            : `${s === panel ? "panel" : words(s).split(" ")[0]} ${s.scrollHeight}/${s.clientHeight}`,
        tabbables: tabbables.length,
        rows: r.querySelectorAll(args.rows).length,
        hasField: r.querySelector(args.field) !== null,
        hasNested: [...r.querySelectorAll(args.nested)].some(
          (el) => el.getClientRects().length > 0,
        ),
        submitButton: submit === null ? null : words(submit),
        hasForm: r.querySelector("form") !== null,
        closeCorner:
          r.querySelector('[data-slot="dialog-close-corner"]') !== null,
        sheetTop:
          top === null ? null : Math.round(top.getBoundingClientRect().height),
        sheetTopGrabber:
          top === null
            ? null
            : (top.firstElementChild?.getBoundingClientRect().width ?? 0),
      };
    },
    /** A point on the panel's padding (top-left + 3px), one on plain text,
     *  and the panel's top strip (where a sheet is grabbed). */
    points() {
      const panel = dialog();
      if (panel === null) return null;
      const box = panel.getBoundingClientRect();
      const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
      let content: { x: number; y: number } | null = null;
      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
        const el = n.parentElement;
        if (el === null || (n.textContent ?? "").trim() === "") continue;
        if (
          el.closest(
            'button, a, input, textarea, select, label, kbd, [role="button"], [role="option"], [role^="menuitem"], [role="treeitem"], [role="tab"], [role="switch"], [role="checkbox"], [role="slider"], [contenteditable="true"], [data-row-key], [tabindex="0"], [data-slot="sheet-top"]',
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
      const sheet =
        panel.closest<HTMLElement>("[data-sheet-mover]") ??
        panel.querySelector<HTMLElement>("[data-sheet-mover]");
      const strip = root(panel).querySelector('[data-slot="sheet-top"]');
      const sb = strip?.getBoundingClientRect() ?? null;
      const shb = (sheet ?? panel).getBoundingClientRect();
      const hit = (x: number, y: number) =>
        words(document.elementFromPoint(x, y)).split(" ")[0] ?? "";
      return {
        padding: {
          x: box.left + 3,
          y: box.top + 3,
          hit: hit(box.left + 3, box.top + 3),
        },
        content:
          content === null
            ? null
            : {
                ...content,
                hit: words(document.elementFromPoint(content.x, content.y)),
              },
        strip:
          sb === null
            ? null
            : {
                x: sb.left + sb.width / 2,
                y: sb.top + Math.min(12, sb.height / 2),
              },
        sheetHeight: shb.height,
        sheetTop: shb.top,
      };
    },
    sheetTopNow(): number | null {
      const panel = dialog();
      if (panel === null) return null;
      const sheet =
        panel.closest<HTMLElement>("[data-sheet-mover]") ??
        panel.querySelector<HTMLElement>("[data-sheet-mover]") ??
        panel;
      return Math.round(sheet.getBoundingClientRect().top);
    },
  };
  (window as unknown as { __dlg: typeof api }).__dlg = api;
}

type Api = {
  tagTop(): boolean;
  snapshot(): Snapshot;
  describe(args: { field: string; nested: string; rows: string }): Facts | null;
  points(): {
    padding: { x: number; y: number; hit: string };
    content: { x: number; y: number; hit: string } | null;
    strip: { x: number; y: number } | null;
    sheetHeight: number;
    sheetTop: number;
  } | null;
  sheetTopNow(): number | null;
};

async function call<K extends keyof Api>(
  page: Page,
  name: K,
  ...args: Parameters<Api[K]>
): Promise<ReturnType<Api[K]>> {
  return page.evaluate(
    ([n, a]) => {
      const w = window as unknown as {
        __dlg: Record<string, (...x: unknown[]) => unknown>;
      };
      return w.__dlg[n]!(...a);
    },
    [name, args] as const,
  ) as Promise<ReturnType<Api[K]>>;
}

const snapshot = (page: Page) => call(page, "snapshot");

async function key(page: Page, k: string, wait = 250): Promise<Snapshot> {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
  return snapshot(page);
}

/** A press where a finger or a mouse would make it. */
async function press(page: Page, x: number, y: number): Promise<void> {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** A finger down on (x, y), dragged `dy` down in `steps` moves, held, let go. */
async function drag(
  page: Page,
  cdp: CDPSession,
  x: number,
  y: number,
  dy: number,
  steps: number,
): Promise<number | null> {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let i = 1; i <= steps; i += 1) {
    await page.waitForTimeout(30);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y + (dy * i) / steps }],
    });
  }
  // Held still before the release, so it is a drag, never a flick.
  await page.waitForTimeout(250);
  const mid = await call(page, "sheetTopNow");
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  return mid;
}

const records: Record<string, Facts> = {};
const unopened: string[] = [];

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width, height },
    colorScheme: "light",
    touch,
  });
  const cdp = await page.context().newCDPSession(page);
  for (const state of states) {
    /** Load the screen, run the steps, tag the dialog they opened. */
    const open = async (): Promise<boolean> => {
      await page.goto(pathUrl(state.path));
      await waitForScreenReady(page);
      await page.waitForTimeout(1200);
      await page.evaluate(install, {
        tag: TAG,
        panel: PANEL,
        popupRoot: POPUP_ROOT,
        lit: LIT,
      });
      try {
        for (const step of state.open) {
          if (step.startsWith("key:"))
            await page.keyboard.press(step.slice("key:".length));
          else if (step.startsWith("wait:"))
            await page.waitForTimeout(Number(step.slice("wait:".length)));
          else if (step.startsWith("right:"))
            await page
              .locator(step.slice("right:".length))
              .first()
              .click({ button: "right", timeout: 4000 });
          else if (step.startsWith("hover:"))
            await page
              .locator(step.slice("hover:".length))
              .first()
              .hover({ timeout: 4000 });
          else await page.locator(step).first().click({ timeout: 4000 });
          await page.waitForTimeout(600);
        }
      } catch (err) {
        if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
        console.log(
          `${state.name}: step timed out: ${err.message.split("\n")[0]}`,
        );
        return false;
      }
      await page.waitForTimeout(400);
      return call(page, "tagTop");
    };
    const ensure = async (): Promise<boolean> =>
      (await snapshot(page)).open || open();

    if (!(await open())) {
      unopened.push(state.name);
      continue;
    }
    const facts: Facts = {};
    const start = await snapshot(page);
    const at = await call(page, "describe", {
      field: FIELD,
      nested: NESTED,
      rows: ROWS,
    });
    if (at === null) {
      unopened.push(state.name);
      continue;
    }
    Object.assign(facts, at);
    facts.panelsOnOpen = start.panels;
    facts.focusOnOpen = start.active;
    facts.focusInsideOnOpen = start.activeInside;
    facts.litOnOpen = start.lit;

    // Tab N times, then Shift+Tab: does the focus ever leave the popup?
    const n = Math.min(Number(at.tabbables) + 2, 25);
    const seq: string[] = [];
    let left = false;
    for (let i = 0; i < n; i += 1) {
      const s = await key(page, "Tab", 120);
      seq.push(s.active);
      if (!s.activeInside) left = true;
      if (!s.open) break;
    }
    facts.tabSequence = seq.join(" | ");
    const back: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const s = await key(page, "Shift+Tab", 120);
      back.push(s.active);
      if (!s.activeInside) left = true;
      if (!s.open) break;
    }
    facts.shiftTabSequence = back.join(" | ");
    facts.focusLeftDialog = left;
    facts.openAfterTabs = (await snapshot(page)).open;

    // A press on the panel's own padding, then on plain content.
    if (!(await ensure())) {
      facts.notReopened = "padding press";
      records[state.name] = facts;
      continue;
    }
    const pts = await call(page, "points");
    if (pts !== null) {
      facts.paddingPressLandsOn = pts.padding.hit;
      await press(page, pts.padding.x, pts.padding.y);
      await page.waitForTimeout(350);
      const p = await snapshot(page);
      facts.openAfterPressOnPadding = p.open;
      facts.focusAfterPressOnPadding = p.active;
      if (pts.content !== null && (await ensure())) {
        const again = await call(page, "points");
        const c = again?.content ?? null;
        if (c !== null) {
          facts.contentPressLandsOn = c.hit;
          await press(page, c.x, c.y);
          await page.waitForTimeout(350);
          const t = await snapshot(page);
          facts.openAfterPressOnText = t.open;
          facts.focusAfterPressOnText = t.active;
        }
      }
    }

    // The wheel, then the keyboard, where it scrolls.
    if (!(await ensure())) {
      facts.notReopened = "scroll";
      records[state.name] = facts;
      continue;
    }
    const rest = await snapshot(page);
    facts.scrolls = rest.scrollMax > 0;
    facts.scrollMax = rest.scrollMax;
    if (rest.scrollMax > 0) {
      const box = await page.locator(`[${TAG}]`).boundingBox();
      if (box !== null) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(400);
        facts.scrollTopAfterWheel = (await snapshot(page)).scrollTop;
        for (const k of ["PageDown", "End", "Home"]) {
          // A key's scroll may be smooth: read it once it settled.
          const s = await key(page, k, 700);
          facts[`scrollTopAfter${k}`] = s.scrollTop;
          facts[`focusAfter${k}`] = s.active;
          facts[`openAfter${k}`] = s.open;
        }
      }
    }

    // Typing and arrow keys in the first search or filter field.
    if (at.hasField === true && (await ensure())) {
      const field = page.locator(`[${TAG}-root]`).locator(FIELD).first();
      try {
        await field.click({ timeout: 2000 });
        await page.keyboard.type(typedText);
        await page.waitForTimeout(900);
        const typed = await snapshot(page);
        facts.typedLands = (await field.inputValue()).endsWith(typedText);
        facts.openAfterTyping = typed.open;
        facts.focusAfterTyping = typed.active;
        facts.rowsAfterTyping = await page
          .locator(`[${TAG}]`)
          .locator(ROWS)
          .count();
        facts.buttonsAfterTyping = await page
          .locator(`[${TAG}]`)
          .locator("button")
          .count();
        facts.litAfterTyping = typed.lit;
        const d1 = await key(page, "ArrowDown");
        const d2 = await key(page, "ArrowDown");
        const u1 = await key(page, "ArrowUp");
        facts.arrowLit = `${d1.lit} → ${d2.lit} → ${u1.lit}`;
        facts.arrowActiveDescendant = `${d1.activeDescendant} → ${d2.activeDescendant} → ${u1.activeDescendant}`;
        facts.focusAfterArrows = u1.active;
        facts.openAfterArrows = u1.open;
        if (u1.open) {
          await field.fill("");
          await page.waitForTimeout(300);
        }
      } catch (err) {
        if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
        facts.typedLands = "field not reachable";
      }
    }

    // A popup opened from inside: Escape closes it alone.
    if (at.hasNested === true && (await ensure())) {
      const nested = page
        .locator(`[${TAG}-root]`)
        .locator(NESTED)
        .filter({ visible: true })
        .first();
      const before = await snapshot(page);
      try {
        facts.nestedTrigger = (
          (await nested.getAttribute("aria-label")) ??
          (await nested.textContent()) ??
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 30);
        try {
          await nested.click({ timeout: 2000 });
          facts.nestedClick = "plain";
        } catch (err) {
          // A trigger revealed on hover: pressed where it is all the same.
          if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
          await nested.click({ timeout: 2000, force: true });
          facts.nestedClick = "forced";
        }
        await page.waitForTimeout(600);
        const opened = await snapshot(page);
        facts.nestedOpens = opened.panels > before.panels;
        facts.dialogOpenWithNested = opened.open;
        if (opened.panels > before.panels) {
          const esc = await key(page, "Escape", 500);
          facts.nestedClosedByEscape = esc.panels === before.panels;
          facts.dialogOpenAfterNestedEscape = esc.open;
          facts.focusAfterNestedEscape = esc.active;
        }
      } catch (err) {
        if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
        facts.nestedOpens = "trigger not reachable";
      }
    }

    // Escape, and where the focus goes back to.
    if (!(await ensure())) {
      facts.notReopened = "escape";
      records[state.name] = facts;
      continue;
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const closed = await snapshot(page);
    facts.closedByEscape = !closed.open;
    facts.focusAfterEscape = closed.active;

    // A press outside.
    if (await open()) {
      await press(page, 5, 5);
      await page.waitForTimeout(600);
      facts.closedByOutsidePress = !(await snapshot(page)).open;
    }

    // The sheet's drag: a short one springs back, a long one closes it.
    if (touch && (await ensure())) {
      const p = await call(page, "points");
      if (p?.strip == null) facts.drag = "no sheet top strip";
      else {
        const top0 = await call(page, "sheetTopNow");
        const mid = await drag(page, cdp, p.strip.x, p.strip.y, 40, 6);
        await page.waitForTimeout(600);
        const s = await snapshot(page);
        facts.shortDragMovedSheet =
          mid === null || top0 === null ? null : mid - top0;
        facts.openAfterShortDrag = s.open;
        facts.sheetBackAfterShortDrag =
          (await call(page, "sheetTopNow")) === top0;
        if (await ensure()) {
          const q = await call(page, "points");
          if (q?.strip != null) {
            await drag(
              page,
              cdp,
              q.strip.x,
              q.strip.y,
              Math.round(q.sheetHeight * 0.7),
              14,
            );
            await page.waitForTimeout(800);
            facts.openAfterLongDrag = (await snapshot(page)).open;
          }
        }
      }
    }
    records[state.name] = facts;
    console.log(`read ${state.name}`);
  }
});

if (Object.keys(records).length === 0) {
  // Two runs that opened nothing would compare as equal.
  console.log("no dialog was opened: nothing to compare");
  process.exitCode = 1;
}
const result = { records, unopened };
if (out !== "") writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result, null, 2));
