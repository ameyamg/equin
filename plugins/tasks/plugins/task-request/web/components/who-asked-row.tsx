import { useLive } from "@plugins/network/plugins/live/web";
import {
  SectionLabel,
  Text,
} from "@plugins/primitives/plugins/css/plugins/text/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import type { TaskAuthorKind } from "@plugins/tasks/plugins/tasks-core/core";
import { taskUserRequests, type UserRequestEvidence } from "../../core";

/**
 * The task header's "Who asked" row, for a task an agent filed: "You" with
 * the words the server found you wrote (a turn, or your answer to a
 * decision) when the agent cited a request of yours, else the filing agent —
 * whatever the task's text claims. A task you filed (its Author already says
 * You) or code filed has no row.
 */
export function WhoAskedRow({
  taskId,
  authorKind,
}: {
  taskId: string;
  authorKind: TaskAuthorKind;
}) {
  if (authorKind !== "agent") return null;
  return <AgentWhoAsked taskId={taskId} />;
}

function AgentWhoAsked({ taskId }: { taskId: string }) {
  const read = useLive(taskUserRequests, { id: taskId });
  if (read.status === "error") throw read.error;
  if (read.status === "loading") return null;
  return (
    <Stack direction="row" align="baseline" gap="md">
      <SectionLabel as="span">Who asked</SectionLabel>
      {read.found ? (
        <Fill>
          <Stack gap="2xs">
            <Text variant="body">You</Text>
            <Text variant="caption" tone="muted">
              {`${whereWords(read.row.evidence)}: “${read.row.words}”`}
            </Text>
          </Stack>
        </Fill>
      ) : (
        <Text
          variant="body"
          tone="muted"
          title="The agent filed it without citing a request of yours. Anything its text says about who asked is the agent's claim."
        >
          The agent (no request of yours recorded)
        </Text>
      )}
    </Stack>
  );
}

function whereWords(evidence: UserRequestEvidence): string {
  switch (evidence.kind) {
    case "turn":
      return "You wrote";
    case "launch":
      return "You wrote, in its task's prompt";
    case "decision":
      return `Your answer to ${evidence.label}`;
  }
}
