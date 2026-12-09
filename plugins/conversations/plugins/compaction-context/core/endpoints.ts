import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

export const CompactionContextResponseSchema = z.object({
  /**
   * What the agent's context gets back, every contribution's part joined —
   * `""` when no contribution had anything to restore.
   */
  context: z.string(),
});
export type CompactionContextResponse = z.infer<
  typeof CompactionContextResponseSchema
>;

export const CompactionContextRequestSchema = z.object({
  /**
   * Which agent of the conversation was compacted: the sub-agent's `agent_id`
   * off the hook payload, or `null` for the conversation's own session. A
   * sub-agent inherits the conversation's id from its parent, so the id alone
   * does not say whose context — and whose transcript — this is.
   */
  agentId: z.string().min(1).nullable(),
});
export type CompactionContextRequest = z.infer<
  typeof CompactionContextRequestSchema
>;

/**
 * The conversation's context was just compacted: every CompactionContext
 * contribution restores its part, and the joined text is returned for the hook
 * to inject. A POST, not a GET — contributions record what they hand back.
 */
export const compactionContext = defineEndpoint({
  route: "POST /api/conversations/:id/compaction-context",
  body: CompactionContextRequestSchema,
  response: CompactionContextResponseSchema,
  agentWrite: "agent-channel",
  internal: {
    why: "Called only by the compaction hook of the agent process, through the shared client; no browser code calls it.",
  },
});
