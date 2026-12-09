// Image Studio end to end on this checkout's build, with the free test model:
//
//  1. /images: the prompt bar picks "Test pattern", 3 images, and generates.
//  2. The new request's canvas opens with its 3 images on the stage.
//  3. A click on another image focuses it (`;image=`); a click on the focused
//     one opens the viewer, which carries Iterate, Remix and an Info panel
//     naming the prompt.
//  4. Esc closes the viewer, Esc again is ← Gallery; the gallery searched by
//     the prompt shows the 3 images.
//
// Usage:
//   ./equin run plugins/apps/plugins/image-studio/plugins/gallery/e2e/studio-flow.ts [--headed]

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
    why: "The free test model is offered to the developer audience only: it needs Developer mode on in the build's config.",
  },
} satisfies E2eScript;

const PROMPT = `A lighthouse on a cliff at dusk ${Date.now().toString(36)}`;
const r = report("image studio flow");

await withBrowser(async (h) => {
  const { page } = await h.session();
  await page.goto(pageUrl("/images"), { waitUntil: "load" });

  // A build with no image account shows the connect screen first.
  const useTest = page.getByRole("button", { name: "Use the test model" });
  const prompt = page.getByRole("textbox", { name: "Describe a new image" });
  await Promise.race([
    prompt.waitFor({ timeout: 60_000 }),
    useTest.waitFor({ timeout: 60_000 }),
  ]);
  if (await useTest.isVisible()) await useTest.click();

  // 1. Test model, 3 images.
  await page.getByRole("button", { name: /^Image model:/ }).click();
  await page.getByRole("menuitemradio", { name: /Test pattern/ }).click();
  await page.getByRole("button", { name: "×1" }).click();
  await page.getByRole("menuitemradio", { name: "3 images" }).click();
  await prompt.fill(PROMPT);
  await prompt.press("Enter");

  // 2. The canvas.
  await page.waitForURL(/\/images\/canvas\/igr-/, { timeout: 30_000 });
  r.ok("the canvas opened", true);
  const tiles = page.locator(".studio-stage-tile");
  await page.waitForFunction(
    () => document.querySelectorAll(".studio-stage-tile img").length === 3,
    undefined,
    { timeout: 30_000 },
  );
  r.eq("three images on the stage", await tiles.count(), 3);

  // 3. Focus another image, then open the viewer on it.
  await tiles.nth(1).click();
  await page.waitForURL(/;image=img-/);
  r.ok("a click focuses the image", page.url().includes(";image="));
  await page.locator(".studio-stage-focused img").click();
  const viewer = page.getByRole("dialog", { name: /^Image viewer:/ });
  await viewer.waitFor();
  for (const action of ["Iterate", "Remix"]) {
    const button = viewer.getByRole("button", { name: action });
    await button.waitFor({ timeout: 10_000 }).catch((err: unknown) => {
      if (!(err instanceof Error && err.name === "TimeoutError")) throw err;
    });
    r.ok(`the viewer offers ${action}`, await button.isVisible());
  }
  const info = viewer.getByRole("complementary", { name: "Info" });
  if (!(await info.isVisible()))
    await viewer.getByRole("button", { name: "Info" }).click();
  await info.getByText(PROMPT).first().waitFor({ timeout: 15_000 });
  r.ok("the Info panel names the prompt", true);

  // 4. Esc closes the viewer, Esc again is ← Gallery.
  await page.keyboard.press("Escape");
  await viewer.waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await page.waitForURL(/\/images(;[^/]*)?$/, { timeout: 15_000 });
  r.ok("Esc goes back to the gallery", true);
  r.eq("the sent prompt was cleared", await prompt.inputValue(), "");
  await page.getByRole("textbox", { name: "Search prompts…" }).fill(PROMPT);
  await page.waitForFunction(
    (p) => document.querySelectorAll(`img[alt="${p}"]`).length === 3,
    PROMPT,
    { timeout: 15_000 },
  );
  r.ok("the gallery shows the three images", true);
});

await r.finish();
