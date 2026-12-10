import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  readAdoptTaskAnswer,
  readRouteTaskAnswer,
} from "@plugins/tasks/plugins/background-supervisors/plugins/sessions/core";
import { Refusal, TaskChip } from "./target-chip";

/** `adopt_task`'s input, as its card draws it. */
export const AdoptTaskInputSchema = z.looseObject({
  task_id: z.string(),
  after: z.array(z.string()).optional(),
  start: z.string().optional(),
  model: z.string().optional(),
});
type AdoptTaskInput = z.infer<typeof AdoptTaskInputSchema>;

/** `route_task`'s input, as its card draws it. */
export const RouteTaskInputSchema = z.looseObject({
  task_id: z.string(),
  background_supervisor: z.string(),
});
type RouteTaskInput = z.infer<typeof RouteTaskInputSchema>;

/** One line: the adopted task's chip, then how it was adopted. */
export function AdoptTaskView({ event, input }: ToolViewProps<AdoptTaskInput>) {
  const answer = event.result
    ? readAdoptTaskAnswer(event.result.content)
    : null;
  const refused = answer?.kind === "refused" ? answer : null;
  const note =
    answer?.kind === "adopted"
      ? `· adopted${answer.after.length > 0 ? `, after ${answer.after.length} task${answer.after.length === 1 ? "" : "s"}` : ""}${answer.model !== null ? `, armed with ${answer.model}` : ", not armed"}`
      : refused !== null
        ? "· not adopted"
        : undefined;
  return (
    <ToolCallCard
      event={event}
      aside={<TaskChip taskId={input.task_id.trim()} />}
      note={note}
      isError={refused !== null || undefined}
      defaultOpen={refused !== null}
    >
      {refused !== null && <Refusal message={refused.message} />}
      {answer?.kind === "adopted" && answer.after.length > 0 && (
        <Text as="p" variant="caption" tone="muted">
          Runs after {answer.after.join(", ")}
        </Text>
      )}
    </ToolCallCard>
  );
}

/** One line: the routed task's chip, then the background supervisor it went to. */
export function RouteTaskView({ event, input }: ToolViewProps<RouteTaskInput>) {
  const answer = event.result
    ? readRouteTaskAnswer(event.result.content)
    : null;
  const refused = answer?.kind === "refused" ? answer : null;
  const roleId =
    answer?.kind === "routed" ? answer.roleId : input.background_supervisor;
  return (
    <ToolCallCard
      event={event}
      aside={<TaskChip taskId={input.task_id.trim()} />}
      note={refused !== null ? "· not routed" : `→ ${roleId}`}
      isError={refused !== null || undefined}
      defaultOpen={refused !== null}
    >
      {refused !== null && <Refusal message={refused.message} />}
    </ToolCallCard>
  );
}
