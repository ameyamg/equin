import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { readBecomeSupervisorAnswer } from "@plugins/tasks/plugins/supervisor-run/core";
import { Refusal } from "./target-chip";

/** `become_supervisor`'s input, as its card draws it. */
export const BecomeSupervisorInputSchema = z.looseObject({
  reason: z.string(),
});
type BecomeSupervisorInput = z.infer<typeof BecomeSupervisorInputSchema>;

/**
 * One line: the mandate the task took (Supervisor) and whether it switched;
 * inside, the agent's reason (what the user is shown in the bell).
 */
export function BecomeSupervisorView({
  event,
  input,
}: ToolViewProps<BecomeSupervisorInput>) {
  const answer = event.result
    ? readBecomeSupervisorAnswer(event.result.content)
    : null;
  const refused = answer?.kind === "refused" ? answer : null;
  return (
    <ToolCallCard
      event={event}
      leading={
        <Badge
          variant={refused !== null ? "failed" : "primary"}
          shape="pill"
          className={rigidClass()}
        >
          Supervisor
        </Badge>
      }
      summary={input.reason.split("\n", 1)[0]}
      note={
        answer?.kind === "switched"
          ? "· switched"
          : refused !== null
            ? "· refused"
            : undefined
      }
      isError={refused !== null || undefined}
      defaultOpen={refused !== null}
    >
      <Stack gap="sm">
        {refused !== null && <Refusal message={refused.message} />}
        {answer?.kind === "text" && (
          <Text as="p" variant="caption" tone="muted">
            {answer.text}
          </Text>
        )}
        <div className="prose-xs text-caption text-muted-foreground">
          <Markdown>{input.reason}</Markdown>
        </div>
      </Stack>
    </ToolCallCard>
  );
}
