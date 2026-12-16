import type { ReactNode } from "react";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  DecisionCard,
  useDecisionDrafts,
} from "@plugins/tasks/plugins/decisions/web";
import {
  decisionIdKind,
  type DecisionRow,
} from "@plugins/tasks/plugins/decisions/core";
import {
  conversationIdKind,
  taskIdKind,
} from "@plugins/tasks/plugins/task-ids/core";

const OPENED = new Date("2026-12-01T10:00:00Z");

/** An open decision no database holds: the card reads its thread as empty. */
const DECISION: DecisionRow = {
  id: decisionIdKind.parse("dec-1700000000-exhbt1"),
  taskId: taskIdKind.parse("task-1700000000-exhbt1"),
  openedByConversationId: conversationIdKind.parse("conv-1700000000-exhbt1"),
  label: "D1",
  state: "decision",
  stateLabel: null,
  question: "Which of the two layouts should the settings page use?",
  body: "Both are built behind a flag. The first keeps every section on one page; the second splits them into tabs.",
  options: [
    { key: "A", text: "One long page, sections folded.", recommended: true },
    { key: "B", text: "Tabs, one section each.", recommended: false },
  ],
  fromDecisionId: null,
  outcome: null,
  openedAt: OPENED,
  updatedAt: OPENED,
  closedAt: null,
  seenAt: OPENED,
  tab: "needs",
  taskTitle: "Settings page layout",
  pendingQuestions: 0,
  unconsumedAnswers: 0,
  isNew: false,
  latestAgentAt: null,
  $columns: {},
};

/**
 * The decision card where it is answered — in a scroller owned by the scroll
 * owner (the Decisions inbox's detail pane is one) — after enough text to
 * scroll, so its Ask toggle sits low in a scrolled viewport. The toggle's
 * `keepInPlace` hands it to the owner, which keeps it under the pointer as
 * the chat opens above it. Drives `dom/auto-scroll/e2e/anchor-invariant.ts`'s
 * `decision-ask-open`.
 *
 * The scroller is `[data-decision-scroller]`.
 */
export default function AskInScrollerExhibit(): ReactNode {
  const draft = useDecisionDrafts().part(DECISION.id);
  return (
    <Scroll own className="h-dvh" data-decision-scroller="">
      <Stack gap="md">
        {Array.from({ length: 30 }, (_, i) => (
          <Text key={i}>
            Earlier context, paragraph {i + 1}: what the agent did before it
            asked.
          </Text>
        ))}
        <DecisionCard
          decision={DECISION}
          draft={draft}
          under={null}
          seenBefore={OPENED}
        />
      </Stack>
    </Scroll>
  );
}
