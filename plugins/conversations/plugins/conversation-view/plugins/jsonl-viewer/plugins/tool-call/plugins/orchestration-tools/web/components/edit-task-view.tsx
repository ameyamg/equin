import { Fragment } from "react";
import { z } from "zod";
import { IdChip } from "@plugins/active-data/plugins/id-chip/web";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { modelDisplayLabel } from "@plugins/conversations/plugins/model-provider/core";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { readManageAnswer } from "@plugins/tasks/core";
import {
  TaskTrackSchema,
  TRACK_META,
} from "@plugins/tasks/plugins/task-track/core";
import { Refusal, TaskChip } from "./target-chip";

/**
 * `edit_task`'s input, as its card draws it. Strict: a key this view does not
 * know (a field added to the tool since, a call the tool rejected) makes the
 * input unparsed, so the card falls back to the generic view with the raw
 * input — an edit is never dropped from the card.
 */
export const EditTaskInputSchema = z.strictObject({
  task_id: z.string(),
  title: z.string().optional(),
  description: z.string().nullable().optional(),
  add_after: z.array(z.string()).optional(),
  remove_after: z.array(z.string()).optional(),
  start: z.enum(["armed", "manual"]).optional(),
  model: z.string().optional(),
  /** Calls made before edit_task could move a task between tracks lack it. */
  track: TaskTrackSchema.optional(),
  /** Hands the task to a background supervisor's backlog (`srole-…`). */
  background_supervisor: z.string().optional(),
});
type EditTaskInput = z.infer<typeof EditTaskInputSchema>;
type EditField = Exclude<keyof EditTaskInput, "task_id">;

/**
 * Every edit the call can make: its words in the row and its line in the
 * body, one entry per input field. Exhaustive by type — a field added to the
 * schema without its entry does not compile — so the opened card shows every
 * edit the call made.
 */
const EDITS: {
  [K in EditField]: {
    words: (input: EditTaskInput) => string | null;
    line: (input: EditTaskInput) => React.ReactNode;
  };
} = {
  title: {
    words: () => "renamed",
    line: (i) => (
      <Field label="Title">
        <Text as="span">{i.title}</Text>
      </Field>
    ),
  },
  track: {
    words: (i) => (i.track ? `track: ${TRACK_META[i.track].label}` : null),
    line: (i) =>
      i.track && (
        <Field label="Track">
          <Text as="span">{TRACK_META[i.track].label}</Text>
        </Field>
      ),
  },
  start: {
    words: (i) =>
      i.start === "armed"
        ? i.model
          ? `armed to launch on ${modelDisplayLabel(i.model)}`
          : "armed to launch"
        : "disarmed",
    line: (i) => (
      <Field label="Start">
        <Text as="span">
          {i.start === "armed"
            ? "Armed: launches once nothing it runs after is pending"
            : "Manual: a person starts it"}
        </Text>
      </Field>
    ),
  },
  model: {
    // Read with `start` in the row's words.
    words: (i) =>
      i.start === undefined ? `model: ${modelDisplayLabel(i.model!)}` : null,
    line: (i) => (
      <Field label="Model">
        <Text as="span">{modelDisplayLabel(i.model!)}</Text>
      </Field>
    ),
  },
  add_after: {
    words: (i) => countWords("+", i.add_after!.length, "prerequisite"),
    line: (i) => (
      <Field label="Now runs after">
        <Chips ids={i.add_after!} />
      </Field>
    ),
  },
  remove_after: {
    words: (i) => countWords("−", i.remove_after!.length, "prerequisite"),
    line: (i) => (
      <Field label="No longer runs after">
        <Chips ids={i.remove_after!} />
      </Field>
    ),
  },
  background_supervisor: {
    words: (i) => `handed to ${i.background_supervisor}`,
    line: (i) => (
      <Field label="Handed to">
        <IdChip id={i.background_supervisor!} />
      </Field>
    ),
  },
  description: {
    words: (i) =>
      i.description === null ? "description cleared" : "description rewritten",
    line: (i) =>
      i.description === null ? (
        <Field label="Description">
          <Text as="span" tone="muted">
            Cleared
          </Text>
        </Field>
      ) : (
        <div className="prose-xs text-caption text-muted-foreground">
          <Markdown>{i.description!}</Markdown>
        </div>
      ),
  },
};

/** The fields the call set, in the order the tool applies them. */
const EDIT_ORDER: readonly EditField[] = [
  "title",
  "track",
  "description",
  "add_after",
  "remove_after",
  "start",
  "model",
  "background_supervisor",
];

function countWords(sign: string, n: number, noun: string): string | null {
  return n > 0 ? `${sign}${n} ${noun}${n === 1 ? "" : "s"}` : null;
}

function setFields(input: EditTaskInput): EditField[] {
  return EDIT_ORDER.filter((key) => {
    const value = input[key];
    return value !== undefined && !(Array.isArray(value) && value.length === 0);
  });
}

export function EditTaskView({ event, input }: ToolViewProps<EditTaskInput>) {
  const answer = event.result ? readManageAnswer(event.result.content) : null;
  // The tool's own refusal, or any failed call whose answer is not one: its
  // words are part of what the opened card shows.
  const failure =
    answer?.kind === "refused"
      ? answer.message
      : event.result?.isError === true && answer?.kind === "text"
        ? answer.text
        : null;
  const fields = setFields(input);
  const words = fields
    .map((key) => EDITS[key].words(input))
    .filter((w): w is string => w !== null);

  return (
    <ToolCallCard
      event={event}
      aside={<TaskChip taskId={input.task_id} />}
      // The edit's words are short and are what the row is about: the rigid
      // note keeps them whole, the task chip yields beside them.
      note={words.length > 0 ? `· ${words.join(", ")}` : undefined}
      isError={failure !== null || undefined}
    >
      {failure !== null && <Refusal message={failure} />}
      {fields.length > 0 && (
        <Stack gap="sm">
          {fields.map((key) => (
            <Fragment key={key}>{EDITS[key].line(input)}</Fragment>
          ))}
        </Stack>
      )}
    </ToolCallCard>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Cluster gap="sm" align="baseline">
      <Text as="span" variant="caption" tone="muted" className={rigidClass()}>
        {label}
      </Text>
      {children}
    </Cluster>
  );
}

function Chips({ ids }: { ids: readonly string[] }) {
  return (
    <>
      {ids.map((id) => (
        <TaskChip key={id} taskId={id} />
      ))}
    </>
  );
}
