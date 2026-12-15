// The tag picker answers the arrow keys, on THIS checkout's build: the
// Prototypes gallery's first card → Edit tag opens the shared picker, then
//
// 1. the search field holds focus; ↓ enters the rows (No tag or the first tag);
// 2. ↓ walks every row down to "New tag", each a different row, nothing picked
//    (the popover stays open);
// 3. End lands on "New tag", Home on the first row, ↑ from there returns to the
//    search field;
// 4. ← on a tag with children folds it (fewer rows), → unfolds it;
// 5. Escape closes the popover;
// 6. reopened, Enter on a tag picks it (the popover closes, the tag is ✓ on
//    the next open) — then the card's tag is put back as it was.
//
// Needs at least one prototype and one tag with a sub-tag in the build's
// prototypes data.
//
// Usage:
//   ./equin run plugins/tag-tree/plugins/picker/e2e/keyboard.ts [--out <prefix>]
//
// Writes `<out>-<step>.png`; exits non-zero on the first broken expectation.

import type { Locator, Page } from "playwright";
import {
  arg,
  pathUrl,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["stateful"],
    why: "Needs a prototype and a nested tag tree in the build's prototypes data; picks a tag and puts the old one back.",
  },
} satisfies E2eScript;

const out = arg("out", "/tmp/tag-picker-keyboard");

const PICKER = "[data-tag-picker]";
// The rows in reach: a row folding away stays drawn, inert, until its fold
// ends (the tree draws its rows through row-fold).
const rows = (page: Page): Locator =>
  page.locator(`${PICKER} [data-tree-row]:not([data-row-fold][inert] *)`);

function expect(ok: boolean, what: string): void {
  if (!ok) throw new Error(what);
  console.log(`✓ ${what}`);
}

/** The focused element's text, and whether it is one of the picker's rows. */
async function focused(
  page: Page,
): Promise<{ row: boolean; field: boolean; text: string }> {
  return page.evaluate((picker) => {
    const el = document.activeElement as HTMLElement | null;
    return {
      row: el?.matches(`${picker} [data-tree-row]`) ?? false,
      field: el?.matches(`${picker} input`) ?? false,
      text: el?.textContent?.trim() ?? "",
    };
  }, PICKER);
}

async function openPicker(page: Page): Promise<void> {
  const card = page
    .getByRole("button", { name: "Edit tag", exact: true })
    .first();
  await card.hover({ force: true });
  await card.click({ force: true });
  await page.locator(PICKER).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(300);
}

/** The ✓-marked (selected) tag row's id, or null when untagged. */
async function selectedId(page: Page): Promise<string | null> {
  return page
    .locator(`${PICKER} [data-tree-id]`)
    .evaluateAll(
      (els) =>
        els
          .find((el) =>
            (el.getAttribute("class") ?? "").includes("bg-selected"),
          )
          ?.getAttribute("data-tree-id") ?? null,
    );
}

await withBrowser(async (h) => {
  const { page } = await h.session({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
  });
  await page.goto(pathUrl("/prototypes"));
  await page
    .getByRole("button", { name: "Edit tag", exact: true })
    .first()
    .waitFor({ state: "attached", timeout: 30_000 });
  await openPicker(page);
  const original = await selectedId(page);
  await snap(page, out, "open");

  // 1. The search field, then ↓ into the rows.
  expect((await focused(page)).field, "the search field holds focus on open");
  await page.keyboard.press("ArrowDown");
  const first = await focused(page);
  expect(first.row, `↓ from the search enters the rows (on "${first.text}")`);

  // 2. ↓ walks every row, without picking.
  const total = await rows(page).count();
  const seen = [first.text];
  for (let i = 1; i < total; i++) {
    await page.keyboard.press("ArrowDown");
    const f = await focused(page);
    if (!f.row) throw new Error(`↓ left the rows at step ${i}`);
    seen.push(f.text);
  }
  expect(
    seen.at(-1) === "New tag",
    `↓ walks all ${total} rows down to New tag`,
  );
  expect(
    (await page.locator(PICKER).count()) === 1,
    "walking picks nothing: the popover stays open",
  );
  await snap(page, out, "walked");

  // 3. Home / End / ↑ back to the field.
  await page.keyboard.press("Home");
  expect(
    (await focused(page)).text === first.text,
    "Home lands on the first row",
  );
  await page.keyboard.press("End");
  expect((await focused(page)).text === "New tag", "End lands on New tag");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowUp");
  expect(
    (await focused(page)).field,
    "↑ from the first row returns to the search",
  );

  // 4. ← folds a tag with children, → unfolds it.
  await page.keyboard.press("ArrowDown");
  let folded = false;
  for (let i = 0; i < total && !folded; i++) {
    const before = await rows(page).count();
    await page.keyboard.press("ArrowLeft");
    const after = await rows(page).count();
    if (after < before) {
      folded = true;
      const name = (await focused(page)).text;
      console.log(`✓ ← folds "${name}" (${before} → ${after} rows)`);
      await snap(page, out, "folded");
      await page.keyboard.press("ArrowRight");
      expect(
        (await rows(page).count()) === before,
        `→ unfolds "${name}" again`,
      );
      expect(
        (await focused(page)).text === name,
        "focus stays on the row folded and unfolded",
      );
    } else {
      await page.keyboard.press("ArrowDown");
    }
  }
  expect(folded, "some tag has children to fold");

  // 5. Escape closes. Waited for, not slept on: the popover's exit waits
  // for the animations inside it, and the unfold just above may still be
  // running (its duration at most), which a loaded headless host stretches.
  await page.keyboard.press("Escape");
  await page
    .locator(PICKER)
    .waitFor({ state: "detached", timeout: 3_000 })
    .catch((err: unknown) => {
      if (!(err instanceof Error && err.name === "TimeoutError")) throw err;
    });
  expect(
    (await page.locator(PICKER).count()) === 0,
    "Escape closes the popover",
  );

  // 6. Enter picks the focused tag.
  await openPicker(page);
  await page.keyboard.press("ArrowDown");
  // Past "No tag" (a tagged card's first row), onto a tag the card does not carry.
  let target = await page.evaluate(
    () => document.activeElement?.getAttribute("data-tree-id") ?? null,
  );
  for (let i = 0; target === null || target === original; i++) {
    if (i >= total) throw new Error("no tag besides the card's own to pick");
    await page.keyboard.press("ArrowDown");
    target = await page.evaluate(
      () => document.activeElement?.getAttribute("data-tree-id") ?? null,
    );
  }
  try {
    await page.keyboard.press("Enter");
    await page.locator(PICKER).waitFor({ state: "detached", timeout: 10_000 });
    console.log("✓ Enter picks and closes the popover");
    await page.waitForTimeout(800);
    await openPicker(page);
    expect(
      (await selectedId(page)) === target,
      `the card now carries ${target}`,
    );
    await snap(page, out, "picked");
  } finally {
    // Put the card's tag back, whatever failed above.
    if ((await page.locator(PICKER).count()) === 0) await openPicker(page);
    if (original === null) {
      await rows(page)
        .filter({ hasText: /^No tag$/ })
        .click();
    } else {
      await page.locator(`${PICKER} [data-tree-id="${original}"]`).click();
    }
    await page.locator(PICKER).waitFor({ state: "detached", timeout: 10_000 });
    console.log(`✓ the card's tag restored (${original ?? "none"})`);
  }
});
