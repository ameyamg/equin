// E2E verification: a click on a natively disabled form control picks it.
//
// A disabled `<textarea>` / `<input>` / `<button>` gets pointer events but no
// `click` — the browser never dispatches one to it. A picker that completed its
// pick on `click` sat armed while the press did nothing (an unlisted background
// supervisor's disabled "Description agents get" field could not be picked;
// the user had to click its row's padding instead). The pick completes on the
// press's `pointerup`, which every element gets.
//
// Usage: ./equin run plugins/wish/plugins/element-picker/e2e/pick-disabled-control.ts [--headed]
import {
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
  run: "auto",
} satisfies E2eScript;

const OUT = "/tmp/pick-disabled-control";

await withBrowser(async (h) => {
  const { page } = await h.session();

  await page.goto(pathUrl("/"), { waitUntil: "domcontentloaded" });
  await page
    .getByRole("button", { name: "Wish" })
    .first()
    .waitFor({ state: "attached", timeout: 30_000 });

  // A disabled textarea in the middle of the page, over everything else.
  await page.evaluate(() => {
    const field = document.createElement("textarea");
    field.disabled = true;
    field.id = "e2e-disabled-field";
    field.placeholder = "Disabled field";
    Object.assign(field.style, {
      position: "fixed",
      left: "40%",
      top: "45%",
      width: "240px",
      height: "60px",
      zIndex: "2147483000",
    });
    document.body.append(field);
  });

  // Arm the picker from the action bar (hovered open when it floats).
  const bar = page.locator('[data-source*="floating-action"]').first();
  if (await bar.isVisible()) await bar.hover();
  const picker = page.getByRole("button", { name: "Pick UI element" }).first();
  await picker.waitFor({ state: "visible", timeout: 10_000 });
  await picker.click();
  const overlay = page.locator("[data-element-picker]").first();
  await overlay.waitFor({ state: "attached", timeout: 10_000 });

  const box = (await page.locator("#e2e-disabled-field").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x - 30, y);
  await page.mouse.move(x, y);
  await page.waitForTimeout(200);
  await page.mouse.click(x, y);
  await page.waitForTimeout(600);
  await snap(page, OUT, "picked");

  const stillArmed = (await page.locator("[data-element-picker]").count()) > 0;
  const editor = page.locator('[contenteditable="true"]').first();
  const chips = await editor.locator('button[contenteditable="false"]').count();

  const r = report("element-picker: pick a disabled form control");
  r.ok("the pick disarms the picker", !stillArmed);
  r.ok("pick produced a ui-context chip", chips > 0, `chips=${chips}`);
  await r.finish();
});
