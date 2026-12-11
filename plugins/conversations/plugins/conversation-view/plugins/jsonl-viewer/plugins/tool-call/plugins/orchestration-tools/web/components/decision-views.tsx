import { z } from "zod";
import type { ToolViewProps } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { ToolCallCard } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { IdChip } from "@plugins/active-data/plugins/id-chip/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  DECISION_STATES,
  decisionIdKind,
  readDecisionLines,
  readDecisionList,
  readDecisionToolAnswer,
  type DecisionState,
  type ReadExchange,
} from "@plugins/tasks/plugins/decisions/core";
import { statePresentation } from "@plugins/tasks/plugins/decisions/web";
import { Refusal } from "./target-chip";

const OptionSchema = z.looseObject({
  key: z.string(),
  text: z.string(),
  recommended: z.boolean().optional(),
});
type DecisionOptionInput = z.infer<typeof OptionSchema>;

/** `open_decision`'s input, as its card draws it. */
export const OpenDecisionInputSchema = z.looseObject({
  label: z.string().optional(),
  state: z.string(),
  stateLabel: z.string().optional(),
  question: z.string(),
  body: z.string().optional(),
  options: z.array(OptionSchema).optional(),
  from: z.string().optional(),
});
type OpenDecisionInput = z.infer<typeof OpenDecisionInputSchema>;

/** `update_decision`'s input, as its card draws it. */
export const UpdateDecisionInputSchema = z.looseObject({
  decision: z.string(),
  edits: z.array(z.unknown()).optional(),
  question: z.string().optional(),
  body: z.string().optional(),
  options: z.array(OptionSchema).optional(),
  state: z.string().optional(),
  stateLabel: z.string().optional(),
  label: z.string().optional(),
  outcome: z.string().optional(),
  reply: z.string().optional(),
  handBack: z.boolean().optional(),
  update: z.string().optional(),
});
type UpdateDecisionInput = z.infer<typeof UpdateDecisionInputSchema>;

function asState(s: string | undefined): DecisionState | null {
  return s !== undefined && (DECISION_STATES as readonly string[]).includes(s)
    ? (s as DecisionState)
    : null;
}

/** The pill a state wears, as the decision surfaces draw it. */
function StatePill({
  state,
  stateLabel,
}: {
  state: string | undefined;
  stateLabel: string | undefined;
}) {
  const known = asState(state);
  if (known === null) return null;
  const pill = statePresentation({
    state: known,
    stateLabel: stateLabel ?? null,
  });
  return (
    <Badge variant={pill.variant} shape="pill">
      {pill.label}
    </Badge>
  );
}

/** The decision's id as a chip opening it — the answer's, else the one the
 *  call named. */
function DecisionChip({ id }: { id: string | null }) {
  return id === null ? null : <IdChip id={id} />;
}

export function OpenDecisionView({
  event,
  input,
}: ToolViewProps<OpenDecisionInput>) {
  const answer = event.result
    ? readDecisionToolAnswer(event.result.content)
    : null;
  const opened = answer?.kind === "opened" ? answer : null;
  const refused =
    answer?.kind === "refused"
      ? `${answer.message} (${answer.reason})`
      : answer?.kind === "text" && event.result?.isError
        ? answer.text
        : null;
  const label = opened?.label ?? input.label;
  return (
    <ToolCallCard
      event={event}
      aside={<DecisionChip id={opened?.id ?? null} />}
      // The chip reads "D1: <question>": the row repeats them only until the
      // answer names the decision.
      summary={
        opened !== null
          ? undefined
          : label !== undefined
            ? `${label} · ${input.question}`
            : input.question
      }
      note={refused !== null ? "· not opened" : undefined}
      isError={refused !== null || undefined}
      defaultOpen={refused !== null}
    >
      <Stack gap="sm">
        {refused !== null && <Refusal message={refused} />}
        {answer?.kind === "text" && refused === null && (
          <Text as="p" variant="caption" tone="muted">
            {answer.text}
          </Text>
        )}
        <Cluster gap="sm" align="baseline">
          <StatePill state={input.state} stateLabel={input.stateLabel} />
          <Text as="span" variant="caption">
            {input.question}
          </Text>
        </Cluster>
        {input.from !== undefined && (
          <Field label="From">
            {decisionIdKind.is(input.from) ? (
              <IdChip id={input.from} />
            ) : (
              <Text as="span" variant="caption">
                {input.from}
              </Text>
            )}
          </Field>
        )}
        {input.options !== undefined && input.options.length > 0 && (
          <Options options={input.options} />
        )}
        {input.body !== undefined && <Body markdown={input.body} />}
      </Stack>
    </ToolCallCard>
  );
}

/** What the update asked for, in words, in the order the tool applies it. */
function asked(input: UpdateDecisionInput): string[] {
  const out: string[] = [];
  if (input.state === "closed") out.push("close");
  else if (input.state !== undefined) out.push(`state: ${input.state}`);
  if (input.edits !== undefined)
    out.push(
      `${input.edits.length} edit${input.edits.length === 1 ? "" : "s"}`,
    );
  if (input.question !== undefined) out.push("question rewritten");
  if (input.body !== undefined) out.push("body rewritten");
  if (input.options !== undefined) out.push("options rewritten");
  if (input.label !== undefined) out.push(`relabel ${input.label}`);
  if (input.reply !== undefined) out.push("reply");
  if (input.handBack === true) out.push("hand back");
  if (input.update !== undefined) out.push("note");
  return out;
}

export function UpdateDecisionView({
  event,
  input,
}: ToolViewProps<UpdateDecisionInput>) {
  const answer = event.result
    ? readDecisionToolAnswer(event.result.content)
    : null;
  const updated = answer?.kind === "updated" ? answer : null;
  const refused =
    answer?.kind === "refused"
      ? `${answer.message} (${answer.reason})`
      : answer?.kind === "text" && event.result?.isError
        ? answer.text
        : null;
  const ref = input.decision.trim();
  const id = updated?.id ?? (decisionIdKind.is(ref) ? ref : null);
  const words = updated !== null ? updated.done : asked(input);
  // The chip names the decision; the label the call gave stands in until then.
  const summary = id === null ? ref : undefined;
  return (
    <ToolCallCard
      event={event}
      aside={<DecisionChip id={id} />}
      summary={summary}
      note={
        refused !== null
          ? "· not done"
          : words.length > 0
            ? `· ${words.join(", ")}`
            : undefined
      }
      isError={refused !== null || undefined}
      defaultOpen={refused !== null}
    >
      <Stack gap="sm">
        {refused !== null && <Refusal message={refused} />}
        {answer?.kind === "text" && refused === null && (
          <Text as="p" variant="caption" tone="muted">
            {answer.text}
          </Text>
        )}
        {updated !== null && (
          <Field label="Now">
            <StatePill state={updated.state} stateLabel={input.stateLabel} />
          </Field>
        )}
        {input.outcome !== undefined && (
          <Field label="Outcome">
            <Text as="span" variant="caption">
              {input.outcome}
            </Text>
          </Field>
        )}
        {input.question !== undefined && (
          <Field label="Question">
            <Text as="span" variant="caption">
              {input.question}
            </Text>
          </Field>
        )}
        {input.options !== undefined && input.options.length > 0 && (
          <Options options={input.options} />
        )}
        {input.reply !== undefined && (
          <Field label="Reply">
            <Body markdown={input.reply} />
          </Field>
        )}
        {input.update !== undefined && (
          <Field label="Note">
            <Body markdown={input.update} />
          </Field>
        )}
        {input.body !== undefined && <Body markdown={input.body} />}
      </Stack>
    </ToolCallCard>
  );
}

/** `list_decisions`' input, as its card draws it. */
export const ListDecisionsInputSchema = z.looseObject({
  all: z.boolean().optional(),
});
type ListDecisionsInput = z.infer<typeof ListDecisionsInputSchema>;

export function ListDecisionsView({
  event,
  input,
}: ToolViewProps<ListDecisionsInput>) {
  const answer = event.result ? readDecisionList(event.result.content) : null;
  const list = answer?.kind === "list" ? answer : null;
  const failed = answer?.kind === "text" ? answer.text : null;
  const count = list?.decisions.length ?? 0;
  return (
    <ToolCallCard
      event={event}
      summary={input.all === true ? "all, closed too" : undefined}
      note={
        failed !== null
          ? "· not listed"
          : list !== null
            ? `· ${count} decision${count === 1 ? "" : "s"}${list.hiddenClosed > 0 ? `, +${list.hiddenClosed} closed` : ""}`
            : undefined
      }
      isError={failed !== null || undefined}
      defaultOpen={failed !== null}
    >
      {failed !== null && <Refusal message={failed} />}
      {list !== null && list.decisions.length > 0 && (
        <Stack gap="xs">
          {list.decisions.map((d) => (
            <Cluster key={d.id} gap="sm" align="baseline">
              <StatePill
                state={d.state}
                stateLabel={d.stateLabel ?? undefined}
              />
              <IdChip id={d.id} />
              <Text as="span" variant="caption" tone="muted">
                {[d.where, ...d.notes].join(" · ")}
              </Text>
            </Cluster>
          ))}
        </Stack>
      )}
    </ToolCallCard>
  );
}

/** `read_decision`'s input, as its card draws it. */
export const ReadDecisionInputSchema = z.looseObject({
  decision: z.string(),
});
type ReadDecisionInput = z.infer<typeof ReadDecisionInputSchema>;

export function ReadDecisionView({
  event,
  input,
}: ToolViewProps<ReadDecisionInput>) {
  const answer = event.result ? readDecisionLines(event.result.content) : null;
  const read = answer?.kind === "decision" ? answer.decision : null;
  const failed = answer?.kind === "text" ? answer.text : null;
  const ref = input.decision.trim();
  const id = read?.id ?? (decisionIdKind.is(ref) ? ref : null);
  return (
    <ToolCallCard
      event={event}
      aside={
        <Cluster gap="sm" align="center">
          <DecisionChip id={id} />
          {read !== null && (
            <StatePill
              state={read.state}
              stateLabel={read.stateLabel ?? undefined}
            />
          )}
        </Cluster>
      }
      // The chip names the decision; the ref the call gave stands in until then.
      summary={id === null ? ref : undefined}
      note={
        failed !== null
          ? "· not read"
          : read !== null && read.where !== ""
            ? `· ${read.where}`
            : undefined
      }
      isError={failed !== null || undefined}
      defaultOpen={failed !== null}
    >
      {failed !== null && <Refusal message={failed} />}
      {read !== null && (
        <Stack gap="sm">
          <Text as="span" variant="caption">
            {read.question}
          </Text>
          {read.from !== null && (
            <Field label="From">
              <IdChip id={read.from} />
            </Field>
          )}
          {read.outcome !== null && (
            <Field label="Outcome">
              <Text as="span" variant="caption">
                {read.outcome}
              </Text>
            </Field>
          )}
          {read.options.length > 0 && <Options options={read.options} />}
          {read.body !== "" && <Body markdown={read.body} />}
          {read.exchanges.length > 0 && <Thread exchanges={read.exchanges} />}
        </Stack>
      )}
    </ToolCallCard>
  );
}

/** A decision's thread as `read_decision` read it: who wrote what, oldest first. */
function Thread({ exchanges }: { exchanges: readonly ReadExchange[] }) {
  return (
    <Stack gap="xs">
      {exchanges.map((e, i) => (
        <Stack key={i} gap="none">
          <Text as="span" variant="caption" tone="muted">
            {[e.kind, e.pick !== null ? `picked ${e.pick}` : null, e.at]
              .filter((x) => x !== null && x !== "")
              .join(" · ")}
          </Text>
          {e.user !== null && (
            <Field label="User">
              <Text as="span" variant="caption" className="whitespace-pre-wrap">
                {e.user}
              </Text>
            </Field>
          )}
          {e.agent !== null && (
            <Field label="Agent">
              <Text as="span" variant="caption" className="whitespace-pre-wrap">
                {e.agent}
              </Text>
            </Field>
          )}
        </Stack>
      ))}
    </Stack>
  );
}

function Options({ options }: { options: readonly DecisionOptionInput[] }) {
  return (
    <Stack gap="xs">
      {options.map((o) => (
        <Cluster key={o.key} gap="sm" align="baseline">
          <Text as="span" variant="code" className={rigidClass()}>
            {o.key}
          </Text>
          <Text as="span" variant="caption">
            {o.text}
          </Text>
          {o.recommended === true && (
            <Text as="span" variant="caption" tone="muted">
              Recommended
            </Text>
          )}
        </Cluster>
      ))}
    </Stack>
  );
}

function Body({ markdown }: { markdown: string }) {
  return (
    <div className="prose-xs text-caption text-muted-foreground">
      <Markdown>{markdown}</Markdown>
    </div>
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
