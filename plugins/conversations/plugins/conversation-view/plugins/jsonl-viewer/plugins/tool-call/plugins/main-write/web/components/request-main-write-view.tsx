import type { ReactElement } from "react";
import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { GrantCard } from "@plugins/auth/plugins/privileged-access/web";

/** `request_main_write`'s input, as its card draws it. */
export const RequestMainWriteInputSchema = z.looseObject({
  reason: z.string(),
  minutes: z.number().optional(),
  /** request_box_window's: the site, or the server (one that hosts no site), and the tier it asks for. */
  site: z.string().optional(),
  server: z.string().optional(),
  tier: z.number().optional(),
});
type RequestMainWriteInput = z.infer<typeof RequestMainWriteInputSchema>;

/** The grant id the tool's answer leads with (`grant_id: pgr-…`). */
function grantIdOf(content: string | undefined): string | null {
  return /^grant_id: (pgr-\S+)/.exec(content ?? "")?.[1] ?? null;
}

/**
 * An agent asking to change main: the request drawn live where it was asked
 * (the grant's card — Approve with Touch ID / Deny, then the open window's
 * writes and Close now).
 */
export function RequestMainWriteView({
  event,
  input,
}: ToolViewProps<RequestMainWriteInput>): ReactElement {
  const grantId = grantIdOf(event.result?.content);
  return (
    <ToolCallCard
      event={event}
      summary={
        <Text as="span">
          {input.tier === undefined
            ? "Asks to change main"
            : input.site === undefined && input.server !== undefined
              ? // The agent's own words for the server: the card below names the registered one.
                `Asks for a tier ${input.tier} window on server "${input.server}"`
              : `Asks for a tier ${input.tier} window on ${input.site ?? "the site"}'s box`}
          : {input.reason}
        </Text>
      }
      defaultOpen
    >
      {grantId !== null ? (
        <GrantCard grantId={grantId} />
      ) : (
        <Text as="p" variant="caption" tone="muted">
          {event.result?.content ?? "Waiting for the request to be recorded…"}
        </Text>
      )}
    </ToolCallCard>
  );
}

/** `request_account_write`'s input, as its card draws it. */
export const RequestAccountWriteInputSchema = z.looseObject({
  provider: z.string(),
  reason: z.string(),
  minutes: z.number().optional(),
});
type RequestAccountWriteInput = z.infer<typeof RequestAccountWriteInputSchema>;

/** An agent asking for live writes to a real account from its worktree: the same live grant card. */
export function RequestAccountWriteView({
  event,
  input,
}: ToolViewProps<RequestAccountWriteInput>): ReactElement {
  const grantId = grantIdOf(event.result?.content);
  return (
    <ToolCallCard
      event={event}
      summary={
        <Text as="span">
          Asks to write to your real {input.provider} account: {input.reason}
        </Text>
      }
      defaultOpen
    >
      {grantId !== null ? (
        <GrantCard grantId={grantId} />
      ) : (
        <Text as="p" variant="caption" tone="muted">
          {event.result?.content ?? "Waiting for the request to be recorded…"}
        </Text>
      )}
    </ToolCallCard>
  );
}
