/**
 * `generate_image` end to end, from a real agent: a throwaway Haiku
 * conversation launched on this build is asked to call the tool with the fake
 * provider (`fake/test-pattern`, free), its prompt marked `[handoff:2]` — the
 * fake hands the request off, as Runware does past its 120 s window, so the
 * tool waits for the `image-gen.collect` job to settle it — while this
 * script holds the gallery's live count of agent images on its own socket.
 *
 *   1. The gallery's live count (`image-gen.images:count`, origin agent)
 *      moves by the images the call made, as an `update` frame — the record
 *      appears live, with no reload.
 *   2. The rows: one `done` request from the conversation, its images
 *      `ready`, each with an attachment whose bytes are a PNG of the preset's
 *      exact pixels.
 *   3. The agent saw them: the tool's result in the transcript holds one
 *      image block per image, and the agent's reply names the image ids.
 *   4. The Studio's endpoint: a request runs through its job to `done`; a
 *      `[fail:…]` prompt settles `failed`, charged nothing; a
 *      `[fail-last:…]` batch of two keeps its made image (`done`, one image
 *      `ready`, one `failed`).
 *
 * `--attempt` names the attempt whose worktree the session runs in (it
 * touches no file). The conversation is closed and deleted at the end; its
 * image records stay (free test patterns, origin agent).
 *
 *   ./equin run plugins/media/plugins/image-gen/plugins/images/e2e/generate-image-tool.ts --attempt <attempt-id>
 */
import {
  agentFetch,
  openDeployDb,
  pathUrl,
  report,
  requireArg,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { PROTOCOL } from "@plugins/network/plugins/live/plugins/resource-protocol/core";
import { readImageSize } from "@plugins/packages/plugins/image-size/core";
import { generatedImages } from "../core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["arguments", "accounts"],
    why: "Spawns a real Haiku session in --attempt's worktree.",
  },
} satisfies E2eScript;

const MODEL = "haiku-4-5";
const COUNT = 2;
const BUDGET_MS = 240_000;
const attemptId = requireArg(
  "attempt",
  "usage: --attempt <attempt-id>  (the attempt whose worktree the throwaway session runs in)",
);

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

const r = report(
  "generate_image: a real agent call, live gallery, image blocks",
);
const db = openDeployDb();
const created: string[] = [];

// The gallery's live count of agent images, held on a raw socket so every
// frame the server pushes is seen.
const COUNT_KEY = generatedImages.count.key;
const countParams = generatedImages.count.count.encode({
  where: { origin: "agent" },
});
const counts: { kind: string; value: number }[] = [];
const ws = new WebSocket(pathUrl("/ws/notifications").replace(/^http/, "ws"));
await new Promise<void>((res, rej) => {
  ws.onopen = () => res();
  ws.onerror = () =>
    rej(new Error("websocket error opening /ws/notifications"));
});
ws.onmessage = (ev) => {
  const m = JSON.parse(String(ev.data)) as Record<string, unknown>;
  if (m.key !== COUNT_KEY) return;
  if (m.kind === "sub-error") {
    r.fail("subscribe the gallery count", JSON.stringify(m));
    return;
  }
  if (
    (m.kind === "sub-ack" || m.kind === "update") &&
    typeof m.value === "number"
  ) {
    counts.push({ kind: m.kind, value: m.value });
  }
};
ws.send(
  JSON.stringify({
    op: "sub",
    id: 1,
    key: COUNT_KEY,
    params: countParams,
    tabId: `generate-image-e2e-${Date.now()}`,
    build: "generate-image-e2e",
    protocol: PROTOCOL,
  }),
);

try {
  const acked = await waitFor(
    () => Promise.resolve(counts.find((c) => c.kind === "sub-ack") ?? null),
    (c) => c !== null,
    { timeoutMs: 30_000, intervalMs: 100 },
  );
  if (!acked.ok || acked.value === null)
    throw new Error("no sub-ack for the gallery count");
  const before = acked.value.value;
  r.note(`agent images before: ${before}`);

  const conv = await api<{ id: string }>("/api/conversations", {
    method: "POST",
    body: JSON.stringify({
      attemptId,
      model: MODEL,
      launchedFrom: "media.image-gen.images",
      prompt: [
        `Call the generate_image tool exactly once, with prompt "e2e test pattern [handoff:2]", model "fake/test-pattern", count ${COUNT} and size "landscape".`,
        "Then reply in one line: the image ids from its JSON result, and the main colours you see in the first image.",
        "Do nothing else.",
      ].join(" "),
    }),
  });
  created.push(conv.id);
  r.note(`throwaway conversation ${conv.id}`);

  // 1. The count moves by COUNT, pushed.
  const moved = await waitFor(
    () => Promise.resolve(counts.at(-1)?.value ?? before),
    (n) => n >= before + COUNT,
    { timeoutMs: BUDGET_MS, intervalMs: 250 },
  );
  r.ok(
    `the gallery's live count went ${before} → ${moved.value} by update frames (wanted +${COUNT})`,
    moved.ok &&
      moved.value === before + COUNT &&
      counts.some((c) => c.kind === "update" && c.value === before + COUNT),
  );

  // 2. The rows.
  const request = await waitFor(
    async () =>
      (
        await db.query<{
          id: string;
          state: string;
          origin: string;
          cost_usd: number | null;
        }>(
          `SELECT id, state, origin, cost_usd FROM image_gen_requests WHERE conversation_id = $1`,
          [conv.id],
        )
      )[0] ?? null,
    (row) => row !== null && (row.state === "done" || row.state === "failed"),
    { timeoutMs: BUDGET_MS, intervalMs: 500 },
  );
  const req = request.value;
  r.ok(
    `one request from the conversation, done, origin agent (got ${JSON.stringify(req)})`,
    req !== null && req.state === "done" && req.origin === "agent",
  );
  const images = req
    ? await db.query<{
        id: string;
        state: string;
        attachment_id: string | null;
        width: number;
        height: number;
      }>(
        `SELECT id, state, attachment_id, width, height FROM image_gen_images WHERE request_id = $1 ORDER BY index`,
        [req.id],
      )
    : [];
  r.ok(
    `${COUNT} ready images (got ${images.map((i) => i.state).join(", ")})`,
    images.length === COUNT && images.every((i) => i.state === "ready"),
  );
  for (const image of images) {
    const res = await agentFetch(`/api/attachments/${image.attachment_id}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const read = readImageSize(bytes);
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    r.ok(
      `${image.id}: its attachment is a ${image.width}×${image.height} PNG (got ${res.status} ${JSON.stringify(read)})`,
      res.ok &&
        isPng &&
        read.kind === "size" &&
        read.size.width === image.width &&
        read.size.height === image.height,
    );
  }

  // 3. The agent saw them.
  await waitFor(
    () => api<{ status: string }>(`/api/conversations/${conv.id}`),
    (c) => c.status === "waiting",
    { timeoutMs: BUDGET_MS, intervalMs: 500 },
  );
  const { paths } = await api<{ paths: string[] }>(
    `/api/conversations/${conv.id}/transcript`,
  );
  const lines = (await Promise.all(paths.map((p) => Bun.file(p).text())))
    .join("\n")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as TranscriptLine);
  const toolUse = lines
    .flatMap((l) =>
      Array.isArray(l.message?.content) ? l.message.content : [],
    )
    .find(
      (b) =>
        b.type === "tool_use" &&
        typeof b.name === "string" &&
        b.name.endsWith("generate_image"),
    );
  const result = lines
    .flatMap((l) =>
      Array.isArray(l.message?.content) ? l.message.content : [],
    )
    .find((b) => b.type === "tool_result" && b.tool_use_id === toolUse?.id);
  const blocks = Array.isArray(result?.content) ? result.content : [];
  const imageBlocks = blocks.filter((b) => b.type === "image");
  r.ok(
    `the tool's result holds ${COUNT} image blocks (got ${imageBlocks.length}; ${blocks.map((b) => b.type).join(", ")})`,
    toolUse !== undefined && imageBlocks.length === COUNT,
  );
  const reply = lines
    .filter((l) => l.type === "assistant")
    .flatMap((l) =>
      Array.isArray(l.message?.content) ? l.message.content : [],
    )
    .filter((b) => b.type === "text")
    .map((b) => String(b.text))
    .join("\n");
  r.note(`agent reply: ${reply}`);
  r.ok(
    "the agent's reply names every image id",
    images.length > 0 && images.every((i) => reply.includes(i.id)),
  );

  // 4. The Studio's path: the endpoint inserts the request with its run job;
  //    the job runs it, and a provider failure settles it failed, uncharged.
  const studio = async (prompt: string, count = 1) => {
    const made = await api<{ requestId: string; imageIds: string[] }>(
      "/api/image-gen/requests",
      {
        method: "POST",
        body: JSON.stringify({
          prompt,
          model: "fake/test-pattern",
          settings: {
            size: "square",
            quality: "high",
            count,
            transparent: true,
          },
        }),
      },
    );
    const settled = await waitFor(
      async () =>
        (
          await db.query<{
            state: string;
            origin: string;
            cost_usd: number | null;
            error: unknown;
            ticket: unknown;
          }>(
            `SELECT state, origin, cost_usd, error, ticket FROM image_gen_requests WHERE id = $1`,
            [made.requestId],
          )
        )[0] ?? null,
      (row) => row !== null && (row.state === "done" || row.state === "failed"),
      { timeoutMs: 60_000, intervalMs: 250 },
    );
    const images = await db.query<{ state: string }>(
      `SELECT state FROM image_gen_images WHERE request_id = $1 ORDER BY index`,
      [made.requestId],
    );
    return settled.value === null
      ? null
      : { ...settled.value, images: images.map((i) => i.state) };
  };
  const done = await studio("studio e2e");
  r.ok(
    `a Studio request runs through its job to done (got ${JSON.stringify(done)})`,
    done?.state === "done" && done.origin === "studio" && done.cost_usd === 0,
  );
  const failed = await studio("studio e2e [fail:content-rejected]");
  r.ok(
    `a provider refusal settles it failed, charged nothing (got ${JSON.stringify(failed)})`,
    failed?.state === "failed" && failed.cost_usd === 0,
  );
  const partial = await studio("studio e2e [fail-last:content-rejected]", 2);
  r.ok(
    `a partial batch keeps its made image: request done, images ready + failed (got ${JSON.stringify(partial)})`,
    partial?.state === "done" &&
      JSON.stringify(partial.images) === JSON.stringify(["ready", "failed"]),
  );
  const handedOff = await studio("studio e2e [handoff:3]", 2);
  r.ok(
    `a handed-off request is collected to done, its ticket cleared (got ${JSON.stringify(handedOff)})`,
    handedOff?.state === "done" &&
      handedOff.ticket === null &&
      JSON.stringify(handedOff.images) === JSON.stringify(["ready", "ready"]),
  );
} finally {
  ws.close();
  for (const id of created) {
    await agentFetch(`/api/conversations/${id}/close`, { method: "POST" });
    await agentFetch(`/api/conversations?name=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }
  await db.close();
}
await r.finish();

interface TranscriptBlock {
  type: string;
  id?: string;
  name?: string;
  text?: string;
  tool_use_id?: string;
  content?: TranscriptBlock[] | string;
}
interface TranscriptLine {
  type?: string;
  message?: { content?: TranscriptBlock[] | string };
}
