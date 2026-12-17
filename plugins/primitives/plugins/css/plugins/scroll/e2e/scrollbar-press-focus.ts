// Checks, on real screens with classic scrollbars, the two halves of "the
// focus stays where the reader put it" (scroll's CLAUDE.md, "The keyboard
// scrolls the scroller last clicked"):
//
// 1. A press on a scrollbar keeps a focused text field's focus: the script
//    focuses the field, drags the thumb of the largest scroller on screen
//    (or of the open popup's, when `--clicks` opened one), then types — the
//    letters must land in the field, and the drag must have scrolled.
// 2. A click on a sideways scroller's plain content, then ArrowRight, scrolls
//    it (reported when the screen has one).
//
// Classic scrollbars need the real Chrome binary (`--headed`, windowless);
// the headless shell hides every scrollbar. The script forces a 14 px bar
// with `::-webkit-scrollbar`, as a mouse-attached Mac or Windows draws one.
//
// Usage:
//   ./equin run plugins/primitives/plugins/css/plugins/scroll/e2e/scrollbar-press-focus.ts \
//     --headed --path /agents/tasks [--clicks "Filter|Status"] [--field "Search"] [--height 420]
//   … --sideways-only   (a screen with no text field: only the sideways check)
//
// `--clicks` presses each control by accessible name, in order, before the
// checks (opening a popup); `--field` is the text field's placeholder or
// accessible name (default: the first text field in the popup, else on the
// screen).

import {
  arg,
  flag,
  numArg,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitForScreenReady } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["arguments"],
    why: "Needs a screen with a text field beside a list long enough to scroll on the deploy it opens, and --headed for classic scrollbars.",
  },
} satisfies E2eScript;

const path = arg("path", "/agents/tasks");
const clicks = arg("clicks", "")
  .split("|")
  .map((c) => c.trim())
  .filter((c) => c !== "");
const fieldName = arg("field", "");
const sidewaysOnly = flag("sideways-only");
if (!flag("headed"))
  throw new Error(
    "scrollbar-press-focus: pass --headed (the headless shell draws no scrollbar)",
  );

const r = report();

await withBrowser(async (h) => {
  const { page } = await h.session({
    colorScheme: "light",
    // A short window (`--height`) clamps a popup's list, so it scrolls.
    viewport: { width: 1400, height: numArg("height", 900) },
  });
  await page.goto(pathUrl(path));
  await waitForScreenReady(page);
  await page.addStyleTag({
    content:
      // The app's `scrollbar-color` / `scrollbar-width` win over the
      // `::-webkit-scrollbar` pseudos in Chrome: reset them first.
      "*{scrollbar-color:auto!important;scrollbar-width:auto!important}*::-webkit-scrollbar{width:14px!important;height:14px!important}*::-webkit-scrollbar-thumb{background:#888!important}*::-webkit-scrollbar-track{background:#eee!important}",
  });
  await page.waitForTimeout(1000);
  for (const name of clicks) {
    await page
      .getByRole("button", { name, exact: true })
      .or(page.getByRole("menuitem", { name, exact: true }))
      .or(page.getByRole("option", { name, exact: true }))
      .or(page.getByRole("combobox", { name, exact: true }))
      .or(page.getByText(name, { exact: true }))
      .first()
      .click();
    await page.waitForTimeout(600);
  }

  const checkField = async () => {
    await page
      .locator("input:not([type]),input[type=text],input[type=search],textarea")
      .first()
      .waitFor();
    // The field, and the scroller whose bar is pressed: inside the open popup
    // when there is one.
    const probe = await page.evaluate((fieldName) => {
      // An open popup holding a text field (a floating pill elsewhere on the
      // screen, or a closed panel kept mounted, is not one).
      const popups = [
        ...document.querySelectorAll("[data-overlay-panel]"),
      ].filter(
        (p) =>
          p.getBoundingClientRect().width > 0 &&
          p.querySelector("input,textarea") !== null,
      );
      const root: ParentNode = popups.at(-1) ?? document;
      const fields = [
        ...root.querySelectorAll<HTMLInputElement>(
          "input:not([type]),input[type=text],input[type=search],textarea",
        ),
      ].filter((f) => f.getBoundingClientRect().width > 0);
      const field =
        fieldName === ""
          ? fields[0]
          : fields.find(
              (f) =>
                f.placeholder === fieldName ||
                f.getAttribute("aria-label") === fieldName,
            );
      if (field === undefined) return { error: "no text field" };
      field.setAttribute("data-probe-field", "");
      let scroller: HTMLElement | null = null;
      let area = 0;
      const candidates = [
        ...(root === document ? [] : [root as HTMLElement]),
        ...root.querySelectorAll<HTMLElement>("*"),
      ];
      for (const el of candidates) {
        const style = getComputedStyle(el);
        if (style.overflowY !== "auto" && style.overflowY !== "scroll")
          continue;
        if (el.scrollHeight <= el.clientHeight + 8) continue;
        if (el.offsetWidth - el.clientWidth < 8) continue;
        const box = el.getBoundingClientRect();
        if (box.width * box.height > area) {
          scroller = el;
          area = box.width * box.height;
        }
      }
      if (scroller === null) return { error: "no scroller with a classic bar" };
      scroller.setAttribute("data-probe-scroller", "");
      const box = scroller.getBoundingClientRect();
      const bar = scroller.offsetWidth - scroller.clientWidth;
      return {
        x: box.right - bar / 2 - 1,
        top: box.top + 12,
        bottom: box.bottom - 10,
        inPopup: popups.length > 0,
        fieldInside: scroller.contains(field),
      };
    }, fieldName);
    if ("error" in probe) {
      r.ok(`${path}: a text field beside a scroller`, false, probe.error);
      return;
    }
    const read = () =>
      page.evaluate(() => {
        const field =
          document.querySelector<HTMLInputElement>("[data-probe-field]");
        const scroller = document.querySelector("[data-probe-scroller]");
        return {
          focusKept: document.activeElement === field,
          top: scroller?.scrollTop ?? -1,
          value: field?.value ?? "",
        };
      });
    await page.locator("[data-probe-field]").focus();
    const before = await read();
    // Drag the thumb down.
    await page.mouse.move(probe.x, probe.top);
    await page.mouse.down();
    await page.mouse.move(probe.x, Math.min(probe.top + 80, probe.bottom), {
      steps: 6,
    });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const dragged = await read();
    r.ok(
      `${path}: the thumb drag scrolled the ${probe.inPopup ? "popup's" : "screen's"} list`,
      dragged.top > before.top,
      `${before.top} → ${dragged.top}`,
    );
    r.ok(
      `${path}: the field kept the focus through the thumb drag`,
      dragged.focusKept,
    );
    // A press on the track (paging): back to the top, then near the end.
    await page.mouse.click(probe.x, probe.bottom);
    await page.waitForTimeout(400);
    const paged = await read();
    r.ok(
      `${path}: the field kept the focus through a press on the track`,
      paged.focusKept,
    );
    await page.keyboard.type("zq");
    const typed = await read();
    r.ok(
      `${path}: typing lands in the field`,
      typed.value.endsWith("zq"),
      JSON.stringify(typed.value),
    );
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
  };
  if (sidewaysOnly)
    console.log("(--sideways-only: no scrollbar press checked)");
  else await checkField();

  // A sideways scroller: click its plain content, ArrowRight.
  const sideways = await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>("*")) {
      const style = getComputedStyle(el);
      if (style.overflowX !== "auto" && style.overflowX !== "scroll") continue;
      if (el.scrollWidth <= el.clientWidth + 40) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 100 || box.height < 20 || box.top < 0) continue;
      if (box.bottom > innerHeight) continue;
      const hit = document.elementFromPoint(box.left + 20, box.top + 10);
      if (hit === null || !el.contains(hit)) continue;
      if (
        hit.closest("button,a,input,textarea,[tabindex],[contenteditable=true]")
      )
        continue;
      el.setAttribute("data-probe-x", "");
      return [box.left + 20, box.top + 10] as const;
    }
    return null;
  });
  if (sideways === null) {
    console.log(`(no sideways scroller with plain content on ${path})`);
    if (sidewaysOnly)
      r.ok(`${path}: a sideways scroller with plain content`, false);
  } else {
    await page.keyboard.press("Escape");
    await page.mouse.click(sideways[0], sideways[1]);
    const left = () =>
      page.evaluate(
        () => document.querySelector("[data-probe-x]")?.scrollLeft ?? -1,
      );
    const x0 = await left();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(400);
    const x1 = await left();
    r.ok(
      `${path}: ArrowRight scrolls the sideways scroller clicked`,
      x1 > x0,
      `${x0} → ${x1}`,
    );
  }
  await r.finish();
});
