/**
 * Read aloud on demand, and a click moving the voice: the `voice-mode/read-aloud`
 * exhibit (one agent message, voice mode off) on this machine's REAL speech
 * host. Nothing is played on a speaker — the harness's Chromium has no audio
 * output (`--disable-audio-output`); what the voice said is checked from the
 * audio frames the page receives and from where the player is.
 *
 * - Read aloud reads the message from its first sentence (timed from the press,
 *   cold — the voice opening — and warm — the voice already open: the same
 *   wait as a normal reply's first sentence).
 * - While it plays, a click on a later sentence moves the voice there, and on
 *   an earlier one moves it back; each jump timed from the click to that
 *   sentence playing, and the transcript's heard part following it.
 * - A click in the code block, or a drag that selects text, moves nothing.
 * - Stop reading silences it; with voice mode off the voice then closes.
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/read-aloud.ts [--shots <dir>] [--jumps <n>]
 */

import { existsSync, readFileSync } from "node:fs";
import type { Page } from "playwright";
import { worktreeDataDir } from "@plugins/infra/plugins/paths/core";
import { joinAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import {
  arg,
  boot,
  pathUrl,
  report,
  targetNamespace,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { speakableSentences } from "@plugins/media/plugins/speech/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: false,
  run: {
    manual: ["timing"],
    why: "Runs the real speech host (the voice set up on this machine) and reports its latencies.",
  },
} satisfies E2eScript;

const shots = arg("shots");
const JUMPS = Number(arg("jumps") ?? "6");
const r = report("voice mode · read a message aloud, and jump in it");

/** The exhibit's message (exhibits/internal/read-aloud.tsx), as the voice cuts it. */
const MESSAGE = `I looked at why the build failed this morning. The type check stopped on the new import in the reader, because the barrel did not export it yet.

\`\`\`ts
export { readStep } from "./reader";
\`\`\`

I added the export and ran the checks again. Everything passed on the second run, including the end to end test of the voice surface. The push is ready whenever you want it. Should I land it now, or wait until the other change is reviewed?`;
const SENTENCES = speakableSentences(MESSAGE, { closed: true });

const STATE = "[data-read-aloud-state]";
const NOW = "[data-read-aloud-now]";

/** Waits in the page (each frame) until the sentence playing is `text`: ms from `since`. */
async function playingAfter(
  page: Page,
  text: string,
  since: number,
  timeoutMs = 10_000,
): Promise<number | null> {
  return await page.evaluate(
    async ({ text, since, timeoutMs, selector }) => {
      const el = document.querySelector(selector);
      const until = performance.now() + timeoutMs;
      while (performance.now() < until) {
        if (el?.textContent === `Now: ${text}`)
          return performance.now() - since;
        await new Promise((r) => requestAnimationFrame(r));
      }
      return null;
    },
    { text, since, timeoutMs, selector: NOW },
  );
}

/**
 * The viewport point of the middle of `word` in the message: its first
 * occurrence, or — `word` being a sentence — that sentence's first word.
 */
async function wordPoint(
  page: Page,
  word: string,
): Promise<{ x: number; y: number }> {
  return await page.evaluate((word) => {
    const root = document.querySelector("[data-exhibit-transcript]")!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n as Text).data.indexOf(word);
      if (at < 0) continue;
      const first = word.split(" ")[0]!;
      const range = document.createRange();
      range.setStart(n, at);
      range.setEnd(n, at + first.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    throw new Error(`no "${word}" in the message`);
  }, word);
}

/** Clicks `word` (or a sentence's first word) and answers the page's clock at the click. */
async function clickWord(page: Page, word: string): Promise<number> {
  const { x, y } = await wordPoint(page, word);
  await page.mouse.move(x, y);
  const at = await page.evaluate(() => performance.now());
  await page.mouse.click(x, y);
  return at;
}

/** The message's text drawn faint (not heard yet): the read-aloud highlight. */
async function faintText(page: Page): Promise<string> {
  return await page.evaluate(() => {
    const h = CSS.highlights.get("read-aloud-ahead");
    const range = h ? [...h][0] : undefined;
    return range instanceof Range ? range.toString() : "";
  });
}

/**
 * What the page logged since `sinceMs` (wall clock): each play and jump, the
 * time from the press to its first sentence HEARD — scheduling plus the lead
 * or pause the player puts before it, which "Now" does not show.
 */
function heardAfterPress(sinceMs: number): { what: string; ms: number }[] {
  const log = joinAppPath(
    worktreeDataDir(targetNamespace()),
    "logs",
    "voice-mode.jsonl",
  );
  if (!existsSync(log)) return [];
  return readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { t: number; line: string })
    .filter((e) => e.t >= sinceMs)
    .flatMap((e) => {
      const m =
        /^exhibit-read-aloud (\w+) .*: heard (\d+) ms after the press$/.exec(
          e.line,
        );
      return m ? [{ what: m[1]!, ms: Number(m[2]) }] : [];
    });
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

await withBrowser(async ({ session }) => {
  const { page } = await session({ viewport: { width: 1000, height: 900 } });
  const startedAt = Date.now();

  // The audio the page receives: speak sessions, and binary frames on them.
  let speakOpens = 0;
  let frames = 0;
  let transcribeOpens = 0;
  page.on("websocket", (ws) => {
    if (!ws.url().includes("/ws/media/speech")) return;
    ws.on("framesent", (f) => {
      if (typeof f.payload !== "string") return;
      if (f.payload.includes('"capability":"speak"')) speakOpens++;
      if (f.payload.includes('"capability":"transcribe"')) transcribeOpens++;
    });
    ws.on("framereceived", (f) => {
      if (typeof f.payload !== "string") frames++;
    });
  });

  await boot(page, pathUrl("/debug/exhibit/voice-mode/read-aloud"), {
    marker: STATE,
  });
  const state = page.locator(STATE).first();
  const setup = await waitFor(
    async () => await state.innerText(),
    (t) => t.includes("voice setup: ready"),
    { timeoutMs: 15_000 },
  );
  if (!setup.ok) {
    r.ok("the voice is set up on this machine", false, await state.innerText());
    return;
  }
  r.ok(
    "the message is cut into the sentences the voice says",
    SENTENCES.length >= 6,
    JSON.stringify(SENTENCES),
  );

  // ── Read aloud, cold: the voice opens in the press ──────────────────
  const coldAt = await page.evaluate(() => performance.now());
  await page.getByRole("button", { name: "Read aloud", exact: true }).click();
  const cold = await playingAfter(page, SENTENCES[0]!, coldAt, 30_000);
  r.ok(
    "Read aloud reads the message from its first sentence (voice closed before)",
    cold !== null,
  );
  console.log(
    `      cold play → first sentence playing: ${cold?.toFixed(0)} ms`,
  );
  r.eq(
    "one speak session, no microphone",
    [speakOpens, transcribeOpens],
    [1, 0],
  );

  // Let the voice reach the second sentence, then jump forward.
  const second = await playingAfter(page, SENTENCES[1]!, 0, 20_000);
  r.ok("it reads on to the next sentence", second !== null);
  if (shots) await page.screenshot({ path: `${shots}/reading.png` });

  const forwardTo = 4;
  const forwardAt = await clickWord(page, SENTENCES[forwardTo]!);
  const forward = await playingAfter(page, SENTENCES[forwardTo]!, forwardAt);
  r.ok("a click on a later sentence moves the voice there", forward !== null);
  console.log(`      jump forward → playing: ${forward?.toFixed(0)} ms`);
  const faintAfterForward = squash(await faintText(page));
  r.ok(
    "the heard part follows the jump forward (the sentences before it drawn heard)",
    !faintAfterForward.includes(squash(SENTENCES[forwardTo - 1]!)) &&
      faintAfterForward.includes(squash(SENTENCES[forwardTo + 1]!)),
    faintAfterForward.slice(0, 120),
  );
  if (shots) await page.screenshot({ path: `${shots}/jumped.png` });

  const backTo = 1;
  const backAt = await clickWord(page, SENTENCES[backTo]!);
  const back = await playingAfter(page, SENTENCES[backTo]!, backAt);
  r.ok("a click on an earlier sentence moves the voice back", back !== null);
  console.log(`      jump back → playing: ${back?.toFixed(0)} ms`);
  const faintAfterBack = squash(await faintText(page));
  r.ok(
    "the heard part follows the jump back (the later sentences faint again)",
    faintAfterBack.includes(squash(SENTENCES[forwardTo]!)) &&
      !faintAfterBack.includes(squash(SENTENCES[backTo - 1]!)),
    faintAfterBack.slice(0, 120),
  );

  // ── More jumps, for the numbers ──────────────────────────────────────
  const jumps: number[] = [];
  for (let i = 0; i < JUMPS; i++) {
    const to = i % 2 === 0 ? SENTENCES.length - 1 : 2;
    const at = await clickWord(page, SENTENCES[to]!);
    const ms = await playingAfter(page, SENTENCES[to]!, at);
    if (ms === null) {
      r.ok(`jump ${i + 1} to sentence ${to} plays it`, false);
      break;
    }
    jumps.push(ms);
  }
  if (jumps.length > 0)
    console.log(
      `      ${jumps.length} more jumps → playing: median ${median(jumps).toFixed(0)} ms, max ${Math.max(...jumps).toFixed(0)} ms (${jumps.map((j) => j.toFixed(0)).join(", ")})`,
    );

  // ── Clicks that are not jumps ────────────────────────────────────────
  await clickWord(page, SENTENCES[1]!);
  await playingAfter(page, SENTENCES[1]!, 0);
  const code = await wordPoint(page, "readStep");
  await page.mouse.click(code.x, code.y);
  await page.waitForTimeout(400);
  const afterCode = (await page.locator(NOW).innerText()).replace(/^Now: /, "");
  r.ok(
    "a click in the code block moves nothing",
    afterCode === SENTENCES[1] ||
      afterCode === SENTENCES[2] ||
      afterCode === "—",
    afterCode,
  );
  // A drag selecting words of the last sentence: a selection, not a jump.
  const from = await wordPoint(page, "wait");
  const to = await wordPoint(page, "reviewed");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const afterDrag = (await page.locator(NOW).innerText()).replace(/^Now: /, "");
  r.ok(
    "a drag that selects text moves nothing",
    afterDrag !== SENTENCES.at(-1),
    afterDrag,
  );
  const selected = await page.evaluate(() => String(window.getSelection()));
  r.ok("the drag selected the text", selected.includes("until"), selected);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());

  // ── Warm play: the voice open, the message from its start ───────────
  await page.getByRole("button", { name: "Stop reading", exact: true }).click();
  const stopped = await waitFor(
    async () => await page.locator(NOW).innerText(),
    (t) => t === "Now: —",
    { timeoutMs: 3_000 },
  );
  r.ok("Stop reading silences it", stopped.ok);
  r.ok(
    "the audio the page received is the voice's (PCM frames)",
    frames > 20,
    `${frames} frames`,
  );
  const closed = await waitFor(
    async () => await state.innerText(),
    (t) => t.startsWith("Session: idle"),
    { timeoutMs: 5_000 },
  );
  r.ok("voice mode off: the voice closes once nothing is read", closed.ok);
  // Cold again (closed above): open and read once more, then warm.
  await page.getByRole("button", { name: "Read aloud", exact: true }).click();
  await playingAfter(page, SENTENCES[0]!, 0, 30_000);
  await page.getByRole("button", { name: "Stop reading", exact: true }).click();
  const warmAt = await page.evaluate(() => performance.now());
  await page.getByRole("button", { name: "Read aloud", exact: true }).click();
  const warm = await playingAfter(page, SENTENCES[0]!, warmAt);
  r.ok("Read aloud again reads from the start", warm !== null);
  console.log(
    `      warm play (voice open) → first sentence playing: ${warm?.toFixed(0)} ms — the first-sentence wait of a reply`,
  );
  await page.getByRole("button", { name: "Stop reading", exact: true }).click();

  // What was HEARD, from the page's log (flushed over HTTP: give it a moment).
  await page.waitForTimeout(3_000);
  const heard = heardAfterPress(startedAt);
  const plays = heard.filter((h) => h.what === "play").map((h) => h.ms);
  const jumped = heard.filter((h) => h.what === "jump").map((h) => h.ms);
  console.log(
    `      heard after the press — plays: ${plays.join(", ")} ms; jumps (${jumped.length}): ${jumped.join(", ")} ms`,
  );
  const warmHeard = plays.at(-1);
  r.ok(
    "a jump is heard no later than a message's first sentence from silence (+50 ms)",
    jumped.length > 0 &&
      warmHeard !== undefined &&
      median(jumped) <= warmHeard + 50,
    `jump median ${jumped.length ? median(jumped) : "—"} ms; warm play ${warmHeard} ms`,
  );
});

await r.finish();
