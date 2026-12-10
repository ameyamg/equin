import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { ConversationStatusSchema } from "@plugins/tasks/plugins/tasks-core/core";
import { isAgentBusy } from "@plugins/conversations/core";
import {
  automaticTurnReadiness,
  submitAutomaticTurn,
} from "@plugins/conversations/plugins/automatic-turn/server";
import {
  compactionTurn,
  sendCompaction,
  type CompactionPorts,
} from "./compaction";

const productionPorts: CompactionPorts = {
  readiness: (conversationId, exec) =>
    automaticTurnReadiness(conversationId, { own: compactionTurn, exec }),
  submit: (conversationId, turn) =>
    submitAutomaticTurn(conversationId, { ...turn, typedText: turn.text }),
};

export const sendCompactionJob = defineJob({
  name: "self-compact.send",
  description:
    "When an agent that asked to compact its context stops being busy (or stops waiting on the user), sends it /compact with what it said to keep, then what it said to continue with.",
  hold: "instant",
  input: z.object({}),
  // Two runs for one conversation at once send the same two turns (their ids
  // are minted with the request), which the ledger no-ops the second time.
  dedup: "none",
  event: z
    .object({
      conversationId: z.string(),
      status: ConversationStatusSchema,
    })
    .passthrough(),
  // Main-only: a forked worktree DB inherits main's pending requests and
  // trigger rows, and must not type into main's agents (as watch.deliver).
  when: (event) => isMain() && !isAgentBusy(event.status),
  run: async ({ event }) => {
    if (!event) return;
    await sendCompaction(event.conversationId, productionPorts);
  },
});
