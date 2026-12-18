/**
 * Broken links, driven on this build: the view lists every song whose video
 * is dead, its header's Find new videos opens the dialog over the whole list
 * ("1 of N"), Skip walks it to its end and the toast says every broken link
 * was reviewed; then one song is given a new video (`--video`, a YouTube id no
 * song links to) through the endpoint Use calls, and leaves the open view
 * without a reload.
 *
 *   ./equin run plugins/apps/plugins/jukebox/plugins/find-video/e2e/broken-links.ts --video <youtubeId> [--out <dir>]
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
import { DEAD_VIDEO_STATUSES } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "external-effects"],
    why: "Gives one of the deploy's broken songs a new video (--video), and the dialog searches YouTube for real.",
  },
} satisfies E2eScript;

const VIDEO = arg("video");
if (VIDEO === undefined) throw new Error("--video <youtubeId> is required");
const OUT = arg("out", "/tmp/jukebox-broken-links");

await withBrowser(async (h) => {
  const r = report("jukebox — the Broken links view");
  const db = openDeployDb();
  const dead = await db.query<{ id: string; title: string }>(
    `SELECT s.id, s.title FROM jukebox_songs s
       JOIN jukebox_videos v ON v.video_id = s.youtube_id
      WHERE v.status = ANY($1)`,
    [[...DEAD_VIDEO_STATUSES]],
  );
  const taken = await db.query(
    "SELECT 1 FROM jukebox_songs WHERE youtube_id = $1",
    [VIDEO],
  );
  if (taken.length > 0) throw new Error(`a song already links to ${VIDEO}`);
  const n = dead.length;
  if (n < 2) throw new Error(`needs two broken songs, the library has ${n}`);

  const { page } = await h.session({ viewport: { width: 1400, height: 900 } });
  await page.goto(pathUrl("/jukebox/view/dead"));
  const header = page.getByRole("heading", { name: "Broken links" });
  await header.waitFor();
  r.ok(
    "the sidebar lists Broken links",
    (await page.getByText("Broken links", { exact: true }).count()) > 1,
  );
  for (const s of dead) {
    await page.getByText(s.title, { exact: true }).first().waitFor();
  }
  r.ok(`every broken song is listed (${n})`, true);
  r.ok(
    "no Shuffle on Broken links",
    (await page.getByRole("button", { name: "Shuffle" }).count()) === 0,
  );
  await snap(page, OUT, "broken");

  await page.getByRole("button", { name: "Find new videos" }).click();
  const dialog = page.getByRole("dialog", { name: /Find a new video/ });
  await dialog.waitFor();
  r.ok(
    `the review counts 1 of ${n}`,
    await dialog.getByText(`1 of ${n}`).isVisible(),
  );
  await snap(page, OUT, "broken-review");
  for (let k = 0; k < n; k++) {
    await dialog.getByRole("button", { name: "Skip" }).click();
  }
  await dialog.waitFor({ state: "detached" });
  const toast = page.getByText("Every broken link reviewed");
  await toast.waitFor();
  r.ok("walked to its end, the toast says so", true);

  const song = dead[0]!;
  const replaced = await pageFetch(
    page,
    `/api/jukebox/songs/${song.id}/video`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ videoId: VIDEO }),
    },
  );
  r.ok("the song is given a new video", replaced.ok, String(replaced.status));
  await page
    .getByText(song.title, { exact: true })
    .waitFor({ state: "detached", timeout: 10_000 });
  r.ok("it leaves the open view without a reload", true);
  r.ok(
    `the header counts ${n - 1}`,
    (await page.getByText(new RegExp(`^${n - 1} songs?\\b`)).count()) > 0,
  );
  await snap(page, OUT, "after-replace");
  await page.close();
});
