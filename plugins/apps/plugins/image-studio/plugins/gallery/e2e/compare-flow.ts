// The model menu and comparisons end to end on this checkout's build, with
// the accounts it has connected (Google · Gemini API and Runware — real
// generations, a few cents each):
//
//  1. A single pick: a click on Nano Banana 3's row (Google) picks it alone
//     and closes the menu; one image is generated and its canvas opens on a
//     plain stage (no comparison columns).
//  2. A comparison across both accounts: Nano Banana 3 (Google) plus GPT
//     Image at Low and High (Runware) — the chip reads "3 variants".
//  3. A reload keeps that selection.
//  4. Sent: the canvas shows one column per pair; nothing is picked and the
//     composer waits for a pick.
//  5. Iterate from one result (GPT Image · High): picking it dims the other
//     columns and opens the composer; the thread's new request is GPT
//     Image · High billed to Runware.
//
// Usage:
//   ./equin run plugins/apps/plugins/image-studio/plugins/gallery/e2e/compare-flow.ts [--headed]

import type { Locator, Page } from "playwright";
import {
  pageUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["stateful"],
    why: "Generates real images on the connected Google (Gemini API) and Runware accounts: it spends money and needs both keys.",
  },
} satisfies E2eScript;

const TAG = Date.now().toString(36);
const r = report("image studio compare flow");

const chip = (page: Page): Locator =>
  page.getByRole("button", { name: /^Image model:/ });
const menu = (page: Page): Locator =>
  page.getByRole("menu", { name: "Image models" });
/** A model's row in one account's section of the open menu. */
const row = (page: Page, account: string, model: string): Locator =>
  menu(page)
    .locator(".studio-mm-group")
    .filter({ hasText: account })
    .getByRole("menuitem", { name: new RegExp(`^${model}`) });

async function chipLabel(page: Page): Promise<string> {
  return (await chip(page).getAttribute("aria-label")) ?? "";
}

async function setCount(page: Page, n: number): Promise<void> {
  await page.getByRole("button", { name: /^Images( per model)?: ×/ }).click();
  await page
    .getByRole("menuitemradio", { name: new RegExp(`^${n} images?( each)?$`) })
    .click();
}

await withBrowser(async (h) => {
  const { page } = await h.session();
  await page.goto(pageUrl("/images"), { waitUntil: "load" });
  const prompt = page.getByRole("textbox", { name: "Describe a new image" });
  await prompt.waitFor({ timeout: 60_000 });

  // 1. A single pick.
  await chip(page).click();
  await row(page, "Google · Gemini API", "Nano Banana 3").click();
  await menu(page).waitFor({ state: "hidden" });
  r.eq(
    "a row's click picks it alone",
    await chipLabel(page),
    "Image model: Nano Banana 3",
  );
  await setCount(page, 1);
  await prompt.fill(`A red paper boat on a pond ${TAG}`);
  await prompt.press("Enter");
  await page.waitForURL(/\/images\/canvas\/igr-/, { timeout: 30_000 });
  await page.locator(".studio-stage .studio-stage-tile").first().waitFor();
  r.eq(
    "a single pick is a plain stage",
    await page.locator(".studio-col").count(),
    0,
  );
  await page.keyboard.press("Escape");
  await prompt.waitFor({ timeout: 15_000 });

  // 2. Three pairs across both accounts, two qualities of one model.
  await chip(page).click();
  const gpt = row(page, "Runware", "GPT Image");
  await gpt.hover();
  const qualities = page.getByRole("menu", { name: /GPT Image .* qualities$/ });
  await qualities.waitFor();
  for (const q of ["Low", "High"]) {
    const item = qualities.getByRole("menuitem", { name: new RegExp(`^${q}`) });
    if (!((await item.getAttribute("aria-label")) ?? "").includes("ticked"))
      await item.locator("[data-studio-box]").click();
  }
  // Ticked qualities of a model not yet picked are only remembered: the
  // row's box adds the model with them.
  if (!((await gpt.getAttribute("aria-label")) ?? "").includes("picked"))
    await gpt.locator("[data-studio-box]").click();
  for (const q of ["Medium"]) {
    const item = qualities.getByRole("menuitem", { name: new RegExp(`^${q}`) });
    if (((await item.getAttribute("aria-label")) ?? "").includes("ticked"))
      await item.locator("[data-studio-box]").click();
  }
  await menu(page).getByRole("button", { name: "Done" }).click();
  await menu(page).waitFor({ state: "hidden" });
  r.eq(
    "three pairs read as variants",
    await chipLabel(page),
    "Image model: 3 variants",
  );

  // 3. A reload keeps it.
  await page.reload({ waitUntil: "load" });
  await prompt.waitFor({ timeout: 60_000 });
  r.eq(
    "a reload keeps the selection",
    await chipLabel(page),
    "Image model: 3 variants",
  );

  // 4. The comparison's canvas.
  await prompt.fill(`A lighthouse on a cliff at dusk ${TAG}`);
  await prompt.press("Enter");
  await page.waitForURL(/\/images\/canvas\/igr-/, { timeout: 30_000 });
  const cols = page.locator(".studio-col");
  await cols.nth(2).waitFor({ timeout: 30_000 });
  r.eq("one column per pair", await cols.count(), 3);
  const names = await cols.evaluateAll((els) =>
    els.map((el) => el.getAttribute("aria-label")),
  );
  r.eq(
    "the columns in the order sent",
    names.join(" | "),
    "Nano Banana 3 | GPT Image 2.6 · Low | GPT Image 2.6 · High",
  );
  const composer = page.getByRole("textbox", { name: "Ask for a change" });
  r.eq(
    "nothing is continued before a pick",
    await composer.getAttribute("placeholder"),
    "Pick a result to continue from",
  );

  // 5. Pick GPT Image · High and iterate on it.
  const high = cols.nth(2);
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".studio-col img").length === 3 ||
      document.querySelector(".studio-col [data-failed]") !== null,
    undefined,
    { timeout: 180_000 },
  );
  await high.locator(".studio-stage-tile").first().click();
  await page.waitForURL(/;image=img-/);
  await page.locator(".studio-cols-picked").waitFor({ timeout: 10_000 });
  r.ok("the pick dims the others", true);
  const pickedRequest = /\/canvas\/(igr-[^;/]+)/.exec(page.url())?.[1];
  r.ok("the route is the picked result's request", pickedRequest !== undefined);
  await composer.fill("Make it warmer");
  await composer.press("Enter");
  // The thread's new request takes the stage.
  await page.waitForFunction(
    (old) => !location.pathname.includes(old!),
    pickedRequest,
    { timeout: 600_000 },
  );
  // The new request alone on a plain stage, its image made.
  const made = page.locator(".studio-stage .studio-stage-tile img").first();
  await made.waitFor({ timeout: 300_000 });
  await made.click();
  const viewer = page.getByRole("dialog", { name: /^Image viewer:/ });
  await viewer.waitFor();
  // The Info panel's open state is remembered: open it only when it is
  // not open once the viewer has settled.
  const info = viewer.getByRole("complementary", { name: "Info" });
  await info.waitFor({ timeout: 3_000 }).catch((err: unknown) => {
    if (!(err instanceof Error && err.name === "TimeoutError")) throw err;
  });
  if (!(await info.isVisible()))
    await viewer.getByRole("button", { name: "Info" }).click();
  await info.getByText("Billed to").waitFor({ timeout: 15_000 });
  const text = await info.innerText();
  r.ok("the iteration keeps the model", /GPT Image/.test(text));
  r.ok("the iteration keeps the quality", /Quality\s*High/.test(text));
  r.ok("the iteration keeps the account", /Billed to\s*Runware/.test(text));
});

await r.finish();
