import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { granted } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import {
  formatTurnForAnswer,
  reportRequired,
} from "@plugins/tasks/plugins/outcome-report/plugins/capability/core";
import { TURN_ADDRESSEES } from "../../core";
import { _turnAddressees } from "../../server/internal/tables";
import { TURN_FOR_TOOL } from "./report-line";

export const turnForTool = Mcp.tool({
  name: TURN_FOR_TOOL,
  // Only a mandate whose runs are handed back (an automation's, a
  // supervisor's worker's).
  when: granted(reportRequired),
  description: `Say what happens after the turn you are about to end: are you waiting on the user's answer? Needed only once the user has talked to you in this run (the stop gate asks for it then); call it before your final message.

- \`supervisor\` — nothing is pending on the user: the work is done, or you are blocked on someone else. Your last message of this turn becomes your report to whoever started you (your supervisor, or the automation); they are told, and close or continue the conversation. Pick this even when your message answers the user's request.
- \`user\` — you cannot go on without the user's reply or decision. Name it in \`awaiting\`. Nobody else is told, so the conversation stays open on the user.`,
  inputSchema: {
    to: z
      .enum(TURN_ADDRESSEES)
      .describe(
        "`user` only while you need the user's reply or decision to go on; otherwise `supervisor`.",
      ),
    awaiting: z
      .string()
      .optional()
      .describe(
        "Required with `user`: the question or decision your final message puts to the user.",
      ),
  },
  async handler({ to, awaiting }, { conversationId }) {
    const recorded = to === "user" ? (awaiting ?? "").trim() : null;
    if (recorded === "")
      // Nothing is recorded: an earlier declaration of this turn stands, and
      // without one the stop gate asks again (it holds a stop once, so an
      // agent that stops anyway ends undeclared — not handed back).
      return {
        content: [
          { type: "text", text: formatTurnForAnswer({ kind: "not-recorded" }) },
        ],
      };
    await db
      .insert(_turnAddressees)
      .values({ conversationId, to, awaiting: recorded })
      .onConflictDoUpdate({
        target: _turnAddressees.conversationId,
        set: { to, awaiting: recorded, declaredAt: sql`now()`, usedAt: null },
      });
    return {
      content: [
        { type: "text", text: formatTurnForAnswer({ kind: "noted", to }) },
      ],
    };
  },
});
