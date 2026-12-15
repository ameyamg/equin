import { rowOrStale, useLive } from "@plugins/network/plugins/live/web";
import { Card } from "@plugins/primitives/plugins/css/plugins/card/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import {
  paneTarget,
  usePaneToggle,
} from "@plugins/primitives/plugins/pane/web";
import { decisionDetailPane } from "@plugins/tasks/plugins/decisions/plugins/inbox/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Markdown } from "@plugins/primitives/plugins/markdown/web";
import { UserMessageText } from "@plugins/conversations/plugins/conversation-view/plugins/user-message/web";
import {
  decisionIdKind,
  decisionsList,
  type DecisionId,
} from "@plugins/tasks/plugins/decisions/core";

/** The delivered turn escapes what the user typed (`escapeText`): read it back. */
const unescapeText = (s: string): string =>
  s
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");

interface TagProps {
  content: string;
  attrs: Record<string, string>;
}

/**
 * The label, then the decision's live question once read (none once it is
 * gone) — the row that opens the decision beside the transcript, through the
 * same pane toggle as its `dec-…` chip (current while open, a second click
 * closes it, ⌘/middle-click opens it in a new browser tab).
 */
function Heading({ id, label }: { id: DecisionId; label: string }) {
  const row = rowOrStale(useLive(decisionsList, { id }));
  const link = usePaneToggle()(
    paneTarget(decisionDetailPane, { decisionId: id }),
  );
  return (
    <Row size="sm" selected={link.current} {...activationProps(link)}>
      <Text variant="caption" tone="muted">
        {label}
        {row !== undefined ? ` · ${row.question}` : null}
      </Text>
    </Row>
  );
}

/** The picked option's text, read live (none while unread or no longer offered). */
function PickedOption({ id, pick }: { id: DecisionId; pick: string }) {
  const row = rowOrStale(useLive(decisionsList, { id }));
  const option = row?.options.find((o) => o.key === pick);
  return (
    <Text variant="label" className="block">
      {`Picked ${pick}`}
      {option !== undefined ? ` — ${option.text}` : null}
    </Text>
  );
}

/**
 * One `<decision-answer>` / `<decision-question>` of a delivered answers turn:
 * the label and the decision's question, the pick (with its option's text)
 * when there is one, then the note as a user turn draws it.
 */
function DecisionAnswerCard({ content, attrs }: TagProps) {
  const label = attrs.label ?? "Decision";
  const id = decisionIdKind.is(attrs.decision ?? "")
    ? (attrs.decision as DecisionId)
    : null;
  const pick = attrs.pick;
  const note = unescapeText(content);
  return (
    <Card>
      <Stack gap="xs">
        {id !== null ? (
          <Heading id={id} label={label} />
        ) : (
          <Text variant="caption" tone="muted">
            {label}
          </Text>
        )}
        {pick !== undefined ? (
          id !== null ? (
            <PickedOption id={id} pick={pick} />
          ) : (
            <Text variant="label">{`Picked ${pick}`}</Text>
          )
        ) : null}
        {note !== "" ? <UserMessageText text={note} /> : null}
      </Stack>
    </Card>
  );
}

/**
 * The tag in the user's voice (a delivered answers turn). Block form is the
 * card; a tag on one line (turns delivered before the block form) stays in its
 * paragraph: the label and pick, then the note inline.
 */
export function DecisionAnswerEcho({
  content,
  attrs,
  form,
}: TagProps & { form: "block" | "inline" }) {
  if (form === "block")
    return <DecisionAnswerCard content={content} attrs={attrs} />;
  const head = `${attrs.label ?? "Decision"}${attrs.pick !== undefined ? ` · Picked ${attrs.pick}` : ""}`;
  return (
    <span>
      <Text as="span" variant="label">
        {head}
      </Text>
      {content.trim() !== "" ? (
        <>
          {" — "}
          <Markdown inline>{content}</Markdown>
        </>
      ) : null}
    </span>
  );
}

/** The tag in an agent's text (an agent quoting a delivered answer). */
export function DecisionAnswerBlock(props: TagProps) {
  return <DecisionAnswerCard {...props} />;
}
