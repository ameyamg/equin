/**
 * Voice mode against a REAL agent, the microphone a recorded WAV (Chromium's
 * fake capture device): open the conversation, press the wave, let the file
 * play, then print what reached the agent and what it answered.
 *
 * - Each user turn sent from the press on (the ledger's rows: its text, with
 *   the `<voice-mode>` note it carries), and the agent's reply to it (its
 *   text, words, sentences, whether it holds a list or code).
 * - `--control`: the same question TYPED into a fresh conversation without
 *   voice mode, its reply measured the same way (the speaking style's effect).
 * - Timings come from the page's `voice-mode` log channel
 *   (`~/.equin/worktrees/<wt>/logs/voice-mode.jsonl`), not from here.
 *
 * Make the WAV with `say -o x.aiff "…[[slnc 3000]]…"` then
 * `afconvert -f WAVE -d LEI16@16000 -c 1 x.aiff x.wav`: the file starts when
 * the microphone opens (the press), so lead with a few seconds of silence and
 * leave room for each reply.
 *
 * Usage:
 *   ./equin run plugins/conversations/plugins/conversation-view/plugins/voice-mode/e2e/real-turn.ts \
 *     --wav <file> --listen-s 180 (--attempt <att-…> [--control "<question>"] | --conversation <conv-…>)
 */

import { readFile } from "node:fs/promises";
import {
  agentFetch,
  arg,
  boot,
  openDeployDb,
  pathUrl,
  report,
  requireArg,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import { turnIdKind } from "@plugins/conversations/plugins/turn-ledger/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "accounts"],
    why: "Spawns a real Sonnet session and needs the speech host's engines installed.",
  },
} satisfies E2eScript;

const MODEL = "sonnet";
const wav = requireArg("wav", "usage: --wav <16 kHz mono WAV>");
const listenMs = Number(arg("listen-s", "120")) * 1000;
const attemptId = arg("attempt");
const reuse = arg("conversation");
const control = arg("control");
if ((attemptId === undefined) === (reuse === undefined))
  throw new Error(
    "pass exactly one of --attempt <att-…> or --conversation <conv-…>",
  );

const r = report("voice mode · a real conversation, spoken to");

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await agentFetch(path, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  if (!res.ok)
    throw new Error(
      `${init?.method ?? "GET"} ${path} → ${res.status} ${await res.text()}`,
    );
  return (await res.json()) as T;
}
const post = <T>(path: string, body: unknown) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });

async function settled(id: string): Promise<void> {
  const s = await waitFor(
    () => api<{ status: string }>(`/api/conversations/${id}`),
    (c) => c.status === "waiting",
    { timeoutMs: 180_000, intervalMs: 1000 },
  );
  if (!s.ok) throw new Error(`${id} is ${s.value.status}, not waiting`);
}

async function create(prompt: string): Promise<string> {
  if (attemptId === undefined) throw new Error("no --attempt to create in");
  const conv = await post<{ id: string }>("/api/conversations", {
    attemptId,
    model: MODEL,
    launchedFrom: "conversations.conversation-view.voice-mode",
    prompt,
  });
  r.note(`conversation ${conv.id}`);
  await settled(conv.id);
  return conv.id;
}

interface Reply {
  /** The user's line the reply answers (its text). */
  user: string;
  text: string;
}

/** Every user line and the assistant text after it, from the session's JSONL. */
async function exchanges(id: string): Promise<Reply[]> {
  const { paths } = await api<{ paths: string[] }>(
    `/api/conversations/${id}/transcript`,
  );
  const out: Reply[] = [];
  for (const path of paths) {
    for (const line of (await readFile(path, "utf8")).split("\n")) {
      if (!line.trim()) continue;
      const ev = JSON.parse(line) as {
        type?: string;
        message?: { content?: unknown };
      };
      const content = ev.message?.content;
      if (ev.type === "user") {
        const text =
          typeof content === "string"
            ? content
            : Array.isArray(content)
              ? content
                  .filter((b: { type?: string }) => b.type === "text")
                  .map((b: { text?: string }) => b.text ?? "")
                  .join("")
              : "";
        if (text) out.push({ user: text, text: "" });
      } else if (ev.type === "assistant" && Array.isArray(content)) {
        const last = out.at(-1);
        if (!last) continue;
        for (const b of content as { type?: string; text?: string }[])
          if (b.type === "text" && b.text)
            last.text += (last.text ? "\n" : "") + b.text;
      }
    }
  }
  return out;
}

function measure(text: string): string {
  const words = text.split(/\s+/).filter(Boolean).length;
  const sentences = text
    .split(/[.!?…]+(?:\s|$)/)
    .filter((s) => s.trim()).length;
  const list = /^\s*(?:[-*•]|\d+\.)\s/m.test(text);
  const code = text.includes("```");
  return `${words} words, ${sentences} sentences, list: ${list}, code: ${code}`;
}

const db = openDeployDb();
try {
  const id = reuse ?? (await create("Reply with only OK."));
  const controlId =
    control !== undefined ? await create("Reply with only OK.") : null;
  if (controlId !== null && control !== undefined) {
    await post(`/api/conversations/${controlId}/turn`, {
      text: control,
      turnId: turnIdKind.mint(),
    });
  }

  const since = new Date();
  await withBrowser(
    async ({ session }) => {
      const { page } = await session({
        viewport: { width: 1100, height: 900 },
      });
      await boot(page, pathUrl(`/agents/c/${id}`), {
        marker: '[aria-label="Voice mode — talk with the agent"]',
        settleMs: 1500,
      });
      await page
        .getByRole("button", { name: /^Voice mode — talk with the agent$/ })
        .click();
      r.note(`pressed the wave; listening for ${listenMs / 1000} s`);
      await page.waitForTimeout(listenMs);
    },
    { microphone: { wav } },
  );

  const rows = await db.query<{ kind: string; state: string; text: string }>(
    `SELECT kind, state, text FROM conversation_turns
      WHERE conversation_id = $1 AND created_at >= $2 ORDER BY created_at`,
    [id, since],
  );
  r.note(`${rows.length} turn(s) sent from the press on`);
  for (const row of rows)
    r.note(`  [${row.kind} · ${row.state}] ${JSON.stringify(row.text)}`);
  r.ok(
    "a spoken turn was sent, carrying its <voice-mode> note",
    rows.some((row) => row.text.includes("<voice-mode")),
  );

  for (const ex of (await exchanges(id)).slice(-rows.length - 1)) {
    r.note(`USER ${JSON.stringify(ex.user.slice(0, 120))}`);
    r.note(`  → ${measure(ex.text)}: ${JSON.stringify(ex.text)}`);
  }
  if (controlId !== null) {
    await settled(controlId);
    const last = (await exchanges(controlId)).at(-1);
    r.note(
      `CONTROL (typed) → ${measure(last?.text ?? "")}: ${JSON.stringify(last?.text ?? "")}`,
    );
  }
} finally {
  await db.close();
}
await r.finish();
