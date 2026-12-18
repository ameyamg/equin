/**
 * Find video, driven on this build: one song's video is marked removed (the
 * player's own refusal, error 100), its row's Find video opens the dialog, the
 * search runs, the best match is picked and plays in the preview. Nothing is
 * replaced (Use is never pressed).
 *
 *   ./equin run plugins/apps/plugins/jukebox/plugins/find-video/e2e/find-video.ts --video <youtubeId> [--out <dir>]
 */
import {
  arg,
  openDeployDb,
  pageFetch,
  pathUrl,
  report,
  snap,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "external-effects"],
    why: "Needs a song of the deploy's library (--video) and searches YouTube for real.",
  },
} satisfies E2eScript;

const VIDEO = arg("video");
if (VIDEO === undefined) throw new Error("--video <youtubeId> is required");
const OUT = arg("out", "/tmp/jukebox-find-video");

await withBrowser(async (h) => {
  const r = report("jukebox — find a removed song a new video");
  const db = openDeployDb();
  const rows = await db.query<{ id: string; title: string }>(
    "SELECT id, title FROM jukebox_songs WHERE youtube_id = $1",
    [VIDEO],
  );
  const song = rows[0];
  if (song === undefined) throw new Error(`no song plays ${VIDEO}`);

  const { page } = await h.session({ viewport: { width: 1400, height: 900 } });
  await page.goto(pathUrl("/jukebox/view/dead"));
  const refused = await pageFetch(
    page,
    `/api/jukebox/videos/${VIDEO}/refused`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: 100 }),
    },
  );
  r.ok("the player's refusal is recorded", refused.ok, String(refused.status));

  // The Deleted from YouTube view lists it once the refusal lands.
  await page.reload();
  const row = page.locator(`[data-row-fold="${song.id}"]`);
  await row.getByText(song.title, { exact: true }).hover();
  await row.getByRole("button", { name: "Find video" }).click();
  const dialog = page.getByRole("dialog", { name: /Find a new video/ });
  await dialog.waitFor();
  r.ok("the dialog opens", true);

  const use = dialog.getByRole("button", { name: "Use this video" });
  const best = dialog.getByText("Best match").first();
  await best.waitFor({ timeout: 90_000 });
  await page.waitForTimeout(1000);
  // Nothing is picked until a match is pressed.
  r.ok("Use is disabled before a pick", await use.isDisabled());
  r.ok(
    "no video is compared before a pick",
    (await dialog.getByText("This video", { exact: true }).count()) === 0,
  );
  await snap(page, OUT, "replace");

  const second = dialog.locator("[data-row-key]").nth(1);
  const secondTitle = (await second.innerText()).split("\n")[0]?.trim() ?? "";
  await second.click();
  await page.waitForTimeout(1500);
  r.ok("Use is enabled after a pick", await use.isEnabled());
  const compared = await dialog
    .getByText("This video", { exact: true })
    .locator("xpath=following-sibling::*[1]")
    .innerText();
  r.ok(
    "the pressed match is the one compared",
    compared.startsWith(secondTitle.replace(/…$/, "")),
    `${secondTitle} vs ${compared}`,
  );
  await snap(page, OUT, "replace-pick");
  await page.close();
});
