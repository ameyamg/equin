// ─── What a history record's label change says of its message (read-only) ─────
//
//   ./equin run plugins/integrations/plugins/gmail/plugins/api/scripts/history-labels-probe.ts \
//     --since <history id> [--check 8]
//
// The Mail provider (apps/mail/providers/gmail, `changesSince`) applies a
// label-only change from `history.list` alone — each labelsAdded /
// labelsRemoved entry's `message.labelIds` taken as the message's labels —
// instead of re-reading the thread (`threads.get` metadata, 40 units). This
// probe checks that on the connected account:
//
// 1. every label entry carries `message.labelIds`;
// 2. how many messages a record lists in `messages` with no typed entry —
//    changes the provider skips (nothing a summary holds moved);
// 3. for up to `--check` messages, the labels of the LAST record naming the
//    message equal its labels now (`messages.get` minimal).
//
// Prints counts and verdicts only. One `history.list` page (2 units) plus
// `--check` × `messages.get` minimal (5 units each).

import { getGmailToken } from "@plugins/integrations/plugins/gmail/server";
import { createQuotaPacer } from "../core";
import { createGmailClient } from "../server";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const since = arg("--since");
if (!since) throw new Error("--since <history id> is required");
const check = Number(arg("--check") ?? "8");

const gmail = createGmailClient({
  // A probe boots no external-service catalogue, so it calls Google
  // directly instead of through the `gmail` client.
  fetch: (url, init) => fetch(url, init),
  accessToken: async (o?: { refused?: string }) => {
    const t = await getGmailToken({ refused: o?.refused });
    if (!t.ok) throw new Error(`No Gmail token: ${t.message}`);
    return t.accessToken;
  },
  pacer: createQuotaPacer(),
});

const page = await gmail.listHistory({
  startHistoryId: since,
  maxResults: 500,
});
if (page.kind === "expired") throw new Error(`history ${since} is expired`);

let labelEntries = 0;
let withLabels = 0;
let untyped = 0;
let added = 0;
let deleted = 0;
const last = new Map<string, string[]>();
for (const rec of page.history) {
  const typed = new Set<string>();
  for (const c of rec.messagesAdded ?? []) {
    added++;
    typed.add(c.message.id);
  }
  for (const c of rec.messagesDeleted ?? []) {
    deleted++;
    typed.add(c.message.id);
  }
  for (const c of [...(rec.labelsAdded ?? []), ...(rec.labelsRemoved ?? [])]) {
    labelEntries++;
    typed.add(c.message.id);
    if (c.message.labelIds !== undefined) {
      withLabels++;
      last.set(c.message.id, [...c.message.labelIds].sort());
    }
  }
  for (const m of rec.messages ?? []) if (!typed.has(m.id)) untyped++;
}
console.log(
  `records ${page.history.length}, messagesAdded ${added}, messagesDeleted ${deleted}, label entries ${labelEntries}`,
);
console.log(
  `${withLabels === labelEntries ? "ok  " : "FAIL"} label entries carrying message.labelIds: ${withLabels}/${labelEntries}`,
);
// Informational: such a message changed nothing a summary holds, and the
// provider skips it (it was re-read before).
console.log(
  `     messages listed with no typed entry in their record: ${untyped}`,
);
let same = 0;
let differ = 0;
for (const [id, labels] of [...last].slice(-check)) {
  const m = await gmail.getMessage(id, { format: "minimal" });
  const now = [...(m.labelIds ?? [])].sort();
  if (now.join(",") === labels.join(",")) same++;
  else differ++;
}
console.log(
  `${differ === 0 ? "ok  " : "FAIL"} last record's labels = labels now: ${same} same, ${differ} differ`,
);
