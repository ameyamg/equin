// Replays the Mail sorting check's checked messages (Mail v2 design §5):
// each is sorted again by the model with the CURRENT prompt,
// from the bodies Mail stored when the sample was drawn, and the numbers
// print beside the ones the sample was drawn with. Run it before changing
// the prompt — on a worktree (its database is a fork of main's,
// so it holds the user's answers) after a build of the change:
//
//   ./equin run plugins/apps/plugins/mail/plugins/sorting/plugins/check/e2e/replay.ts
//
// Costs Haiku calls (one per 8 messages), no
// Gmail call unless Mail's cache evicted a body. Writes nothing. Prints
// counts and message ids only — never a subject, address or body.

import {
  agentFetch,
  report,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";
import { endpointPath } from "@plugins/infra/plugins/endpoints/e2e";
import {
  numbersText,
  ReplayFrameSchema,
  replaySortSample,
  type ReplayResult,
} from "../core";

export const e2e = {
  kind: "tool",
  target: "build",
  writes: false,
  run: {
    manual: ["accounts", "timing"],
    why: "Replays the user's checked Mail sample through Haiku (a minute or more, model calls on their account).",
  },
} satisfies E2eScript;

const r = report("mail sorting replay");
const res = await agentFetch(endpointPath(replaySortSample, {}), {
  method: "POST",
});
let result: ReplayResult | null = null;
let error: string | null = null;
if (!res.ok || res.body === null) {
  error = `HTTP ${res.status}: ${await res.text()}`;
} else {
  const decoder = new TextDecoder();
  let buffered = "";
  const handle = (line: string) => {
    if (line.trim() === "") return;
    const frame = ReplayFrameSchema.parse(JSON.parse(line));
    if ("reading" in frame) {
      if (frame.reading.done % 20 === 0)
        console.log(`bodies read: ${frame.reading.done}/${frame.reading.of}`);
    } else if ("progress" in frame)
      console.log(`model calls: ${frame.progress.done}/${frame.progress.of}`);
    else if ("result" in frame) result = frame.result;
    else error = frame.error;
  };
  for await (const chunk of res.body) {
    buffered += decoder.decode(chunk, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(buffered);
}
const out = result as ReplayResult | null;
if (error !== null) r.ok("replay ran", false, error);
else if (out === null)
  r.ok("replay ran", false, "the stream ended with no result");
else {
  console.log("\n— as the sample was sorted —");
  console.log(numbersText(out.before));
  console.log("\n— replayed with the current prompt —");
  console.log(numbersText(out.after));
  console.log(
    `\n${out.changed.length} sorts moved, ${out.skipped} skipped, ${out.calls} model calls`,
  );
  for (const c of out.changed)
    console.log(
      `  ${c.id}: ${c.before.bundle}${c.before.needs ? "+needs" : ""} → ${c.after.bundle}${c.after.needs ? "+needs" : ""}${c.factChanged ? ` (fact changed: ${c.factKind.before ?? "none"} → ${c.factKind.after ?? "none"})` : ""}`,
    );
  r.ok("replay ran", true);
}
await r.finish();
