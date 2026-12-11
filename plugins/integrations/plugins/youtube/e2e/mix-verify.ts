// Drives the `youtube/mix` exhibit: a video, handed over to its Mix, which
// then moves on by itself.
//
//   1. the seed video plays alone — the state names it, its title and channel,
//      and no playlist;
//   2. "Continue with its Mix" loads RD<seed> from entry 1 — the state follows
//      the entry the player holds (its id is ids[index], title known);
//   3. Next moves to entry 2; a picked "up next" entry plays at its index;
//   4. "Skip to its last seconds": the entry ends and YouTube moves on by
//      itself — or, as in the harness's Chrome, refuses the entry (error 5),
//      and Next moves past it;
//   5. "Back to the seed" loads the single video again.
//
// Usage (chrome-headless-shell does not really play YouTube, so pass
// --headed for the real Chrome, still windowless):
//   ./equin run plugins/integrations/plugins/youtube/e2e/mix-verify.ts --headed

import {
  boot,
  pathUrl,
  report,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["native-helper"],
    why: "Plays real YouTube videos, which only the real Chrome binary can (--headed): chrome-headless-shell answers a seek with error 5.",
  },
} satisfies E2eScript;

const r = report("youtube mix");
const SEED = "dQw4w9WgXcQ";
const STATE = '[data-testid="yt-state"]';

await withBrowser(async ({ session }) => {
  const { page, captured } = await session({
    viewport: { width: 1320, height: 1400 },
  });
  await boot(page, pathUrl("/debug/exhibit/youtube/mix"), { marker: STATE });

  // The viewer shows the exhibit at each of its widths: drive the first.
  const state = page.locator(STATE).first();
  const card = page.locator(`div:has(> ${STATE})`).first();
  const button = (name: string) =>
    card.getByRole("button", { name, exact: true });
  const read = async () => (await state.innerText()).trim();
  /** Wait (up to `ms`) until the readout matches, and return it. */
  const until = async (
    what: string,
    test: (s: string) => boolean,
    ms = 30_000,
  ) => {
    const settled = await waitFor(read, test, { timeoutMs: ms });
    r.ok(what, settled.ok, settled.value);
    return settled.value;
  };
  const entry = (s: string) => /entry (\d+) of (\d+)/.exec(s);
  const idOf = (s: string) => s.split(" · ")[0] ?? "";

  // 1. the seed alone
  await until(
    "the seed plays alone, title and channel known",
    (s) =>
      s.startsWith(SEED) &&
      s.endsWith("single video") &&
      !s.includes("not known"),
  );

  // 2. its Mix, from entry 1
  await button("Continue with its Mix").click();
  const first = await until(
    "the Mix loads at entry 1, its title known",
    (s) => entry(s)?.[1] === "1" && !s.includes("not known"),
  );
  r.ok("entry 1 is not the seed", idOf(first) !== SEED, first);

  // 3. Next, then a picked entry
  await button("Next").click();
  await until(
    "Next moves to entry 2",
    (s) => entry(s)?.[1] === "2" && idOf(s) !== idOf(first),
  );
  const picked = card
    .locator("button")
    .filter({ hasText: /^[\w-]{11}$/ })
    .nth(2);
  const pickedId = (await picked.innerText()).trim();
  await picked.click();
  await until(
    `picking ${pickedId} plays it at entry 5`,
    (s) => idOf(s) === pickedId && entry(s)?.[1] === "5",
  );

  // 4. a seek near the entry's end. In the harness's Chrome YouTube never
  // lets a Mix entry run on (raw IFrame API too: a playlist entry stalls and
  // answers error 5 within ~30 s of play or on a seek, a single video does
  // not), so the natural advance is not observable here — what is: whichever
  // way the entry goes (ended → the next entry, or refused → error 5 on it),
  // the state names it, and Next moves on from a refused entry.
  const skippable = await waitFor(
    () => button("Skip to its last seconds").isEnabled(),
    (enabled) => enabled,
  );
  r.ok("the entry's length is known (skip enabled)", skippable.ok);
  const before = await read();
  await button("Skip to its last seconds").click();
  const after = await until(
    "the entry ends (the next one plays) or is refused (error on it)",
    (s) => entry(s)?.[1] === "6" || s.startsWith("error 5 · " + idOf(before)),
    60_000,
  );
  if (after.startsWith("error")) {
    r.note("YouTube refused the entry (error 5): checking that Next moves on");
    await button("Next").click();
    await until(
      "Next moves past the refused entry to entry 6",
      (s) => entry(s)?.[1] === "6" && !s.startsWith("error"),
    );
  }

  // 5. back to one video
  await button("Back to the seed").click();
  await until(
    "back to the seed alone",
    (s) => s.startsWith(SEED) && s.endsWith("single video"),
  );

  r.ok(
    "no page errors",
    captured.pageErrors.length === 0,
    captured.pageErrors.join("\n"),
  );
});

await r.finish();
