import type { ReactElement } from "react";
import { z } from "zod";
import type {
  ToolCall,
  ToolViewProps,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { IdChip } from "@plugins/active-data/plugins/id-chip/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  readReleaseGrantAnswer,
  type GrantKind,
} from "@plugins/auth/plugins/privileged-access/core";

/** The release tools take no input. */
export const ReleaseGrantInputSchema = z.looseObject({});
type ReleaseGrantInput = z.infer<typeof ReleaseGrantInputSchema>;

/** What each release tool hands back, in words. */
const WHAT: Record<GrantKind, string> = {
  "main.write": "the window to change main",
  "box.window": "the box window",
  "account.write": "the live account writes",
};

/**
 * A release tool's call, on one line: what it handed back — each grant's
 * chip, opening its card — or that it held nothing to hand back.
 */
function ReleaseGrantCard({
  event,
  grantKind,
}: {
  event: ToolCall;
  grantKind: GrantKind;
}): ReactElement {
  const answer = event.result
    ? readReleaseGrantAnswer(event.result.content)
    : null;
  return (
    <ToolCallCard
      event={event}
      summary={`Hands back ${WHAT[grantKind]}`}
      aside={
        answer?.kind === "released" ? (
          <Cluster gap="xs">
            {answer.grantIds.map((id) => (
              <IdChip key={id} id={id} />
            ))}
          </Cluster>
        ) : undefined
      }
      note={
        answer?.kind === "released"
          ? "· handed back"
          : answer?.kind === "nothing"
            ? "· nothing to hand back"
            : undefined
      }
    >
      {answer?.kind === "text" && (
        <Text as="p" variant="caption" tone="muted">
          {answer.text}
        </Text>
      )}
    </ToolCallCard>
  );
}

export function ReleaseMainWriteView({
  event,
}: ToolViewProps<ReleaseGrantInput>): ReactElement {
  return <ReleaseGrantCard event={event} grantKind="main.write" />;
}

export function ReleaseBoxWindowView({
  event,
}: ToolViewProps<ReleaseGrantInput>): ReactElement {
  return <ReleaseGrantCard event={event} grantKind="box.window" />;
}

export function ReleaseAccountWriteView({
  event,
}: ToolViewProps<ReleaseGrantInput>): ReactElement {
  return <ReleaseGrantCard event={event} grantKind="account.write" />;
}
