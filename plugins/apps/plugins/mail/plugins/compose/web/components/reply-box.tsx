import { useState, type ReactNode } from "react";
import { SegmentedControl } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { useSurfaceShortcuts } from "@plugins/primitives/plugins/shortcuts/web";
import {
  Button,
  ControlSizeProvider,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Row } from "@plugins/primitives/plugins/css/plugins/row/web";
import { Surface } from "@plugins/primitives/plugins/css/plugins/surface/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { navIcons, symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { Participant } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { answerKinds, type AnswerKind, type MailDraft } from "../../core";
import {
  useDraftEditor,
  useEditorView,
  useMailSignature,
  useOpenCompose,
  useStartDraft,
} from "../internal/use-draft";
import { useComposeActions } from "../internal/windows";
import { ComposeScope } from "./compose-windows";
import {
  RecipientFields,
  RecipientNotes,
  type AnsweredMessage,
} from "./recipients";
import {
  AttachmentList,
  EditorBody,
  EditorFooter,
  SendError,
  SendShortcut,
  AttachOnDrop,
  useSendDraft,
} from "./draft-fields";

const replyIcon = symbol("reply");
const replyAllIcon = symbol("reply-all");
const forwardIcon = symbol("forward");
const listIcon = symbol("group");
const editIcon = symbol("edit");
const popOutIcon = navIcons.expand;

/** Each answer kind as the reply box offers it. */
const KINDS: Record<AnswerKind, { label: string; icon: typeof replyIcon }> = {
  reply: { label: "Reply", icon: replyIcon },
  "reply-list": { label: "Reply to list", icon: listIcon },
  "reply-all": { label: "Reply all", icon: replyAllIcon },
  forward: { label: "Forward", icon: forwardIcon },
};

/** What the reply box needs of the thread it ends: its messages, oldest first. */
export type ReplyThread = {
  id: string;
  messages: readonly {
    id: string;
    isDraft: boolean;
    from: Participant | null;
    to: readonly Participant[];
    cc: readonly Participant[];
    replyTo: readonly Participant[];
    /** The list it came through (`List-Post`), for Reply to list; null: none. */
    listPost: Participant | null;
  }[];
};

const nameOf = (p: Participant) => p.name ?? p.address;

/**
 * The foot of the reading pane (the prototype's): "Reply to <sender>" (or
 * "Follow up with <recipient>" on your own message) with Reply all (when it
 * reaches someone Reply does not) and Forward. An answer is written in place:
 * its head switches it between Reply, Reply to list, Reply all and Forward
 * (the text and the recipients added by hand kept), its recipients are
 * chips, and "Open in a window" moves it to a compose window. A thread whose
 * last message is a draft offers "Continue writing" instead. Keys: r reply,
 * a reply all, f forward.
 */
export function ReplyBox(props: {
  thread: ReplyThread;
  /** The account's address (its own messages are answered as "Follow up"), or null while not known. */
  me: string | null;
}): ReactNode {
  // Its compose is the Mail surface's, or its own where the thread pane is
  // opened in another app.
  return (
    <ComposeScope>
      <ReplyBoxBody {...props} />
    </ComposeScope>
  );
}

function ReplyBoxBody({
  thread,
  me,
}: {
  thread: ReplyThread;
  me: string | null;
}): ReactNode {
  const startDraft = useStartDraft();
  const openCompose = useOpenCompose();
  const toast = useToast();
  const [reply, setReply] = useState<MailDraft | null>(null);
  const last = [...thread.messages].reverse().find((m) => !m.isDraft) ?? null;
  const draft = thread.messages.at(-1)?.isDraft
    ? thread.messages.at(-1)!
    : null;
  const source =
    last === null
      ? null
      : {
          from: last.from,
          to: [...last.to],
          cc: [...last.cc],
          replyTo: [...last.replyTo],
          listPost: last.listPost,
        };
  const kinds: AnswerKind[] =
    source === null ? [] : answerKinds(source, me ?? "");
  const mine =
    last?.from != null &&
    me !== null &&
    last.from.address.toLowerCase() === me.toLowerCase();

  const startAnswer = async (kind: AnswerKind) => {
    if (last === null) return;
    try {
      const d = await startDraft({
        kind,
        threadId: thread.id,
        messageId: last.id,
      });
      setReply(d);
    } catch (err) {
      toast({
        type: "mail-compose-failed",
        title: "Could not start the reply",
        description: err instanceof Error ? err.message : String(err),
        category: "other",
        variant: "error",
      });
    }
  };
  useSurfaceShortcuts([
    {
      id: "mail.reply",
      keys: "r",
      label: "Reply",
      group: "Mail",
      when: () => last !== null && reply === null,
      handler: () => void startAnswer("reply"),
    },
    {
      id: "mail.reply-all",
      keys: "a",
      label: "Reply all",
      group: "Mail",
      when: () => kinds.includes("reply-all") && reply === null,
      handler: () => void startAnswer("reply-all"),
    },
    {
      id: "mail.forward",
      keys: "f",
      label: "Forward",
      group: "Mail",
      when: () => last !== null && reply === null,
      handler: () => void startAnswer("forward"),
    },
  ]);

  if (reply !== null && last !== null && source !== null) {
    return (
      <InlineReply
        key={reply.id}
        draft={reply}
        answered={{ source, me }}
        messageId={last.id}
        kinds={kinds}
        onDone={() => setReply(null)}
      />
    );
  }
  if (draft !== null) {
    return (
      <Inset x="lg" b="lg">
        <Surface level="raised">
          <Row
            icon={<Icon icon={editIcon} />}
            onClick={() =>
              openCompose({
                kind: "continue",
                threadId: thread.id,
                messageId: draft.id,
              })
            }
          >
            <Text tone="muted">Continue writing</Text>
          </Row>
        </Surface>
      </Inset>
    );
  }
  if (last === null) return null;
  const who = mine
    ? last.to.map(nameOf).join(", ") || "the recipients"
    : last.from
      ? nameOf(last.from)
      : "the sender";
  return (
    <Inset x="lg" b="lg">
      <Surface level="raised">
        <Line className="gap-2xs pr-xsm">
          <Fill>
            <Row
              icon={<Icon icon={replyIcon} />}
              onClick={() => startAnswer("reply")}
            >
              <Text tone="muted">
                {mine ? `Follow up with ${who}` : `Reply to ${who}`}
              </Text>
            </Row>
          </Fill>
          {kinds.includes("reply-all") ? (
            <Button variant="ghost" onClick={() => startAnswer("reply-all")}>
              <Icon icon={replyAllIcon} />
              Reply all
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => startAnswer("forward")}>
            <Icon icon={forwardIcon} />
            Forward
          </Button>
        </Line>
      </Surface>
    </Inset>
  );
}

/**
 * An answer being written under the thread: what it answers as (a segmented
 * control: Reply, Reply to list, Reply all, Forward — switched in place),
 * who it goes to (chips, with what is worth knowing), the body, the shared
 * footer, and Open in a window.
 */
function InlineReply({
  draft,
  answered,
  messageId,
  kinds,
  onDone,
}: {
  /** The draft as its start answered it (the seed of the editor). */
  draft: MailDraft;
  answered: AnsweredMessage;
  /** The message it answers (what a switch re-derives from). */
  messageId: string;
  kinds: readonly AnswerKind[];
  onDone: () => void;
}): ReactNode {
  const editor = useDraftEditor(draft);
  const signature = useMailSignature();
  const view = useEditorView();
  const toast = useToast();
  const { open } = useComposeActions();
  const send = useSendDraft(editor, onDone);
  const kind = editor.draft.kind === "new" ? "reply" : editor.draft.kind;
  const switchTo = (next: AnswerKind) => {
    if (next === kind) return;
    editor.switchKind(next, messageId).catch((err: unknown) =>
      toast({
        type: "mail-compose-failed",
        title: `Could not switch to ${KINDS[next].label}`,
        description: err instanceof Error ? err.message : String(err),
        category: "other",
        variant: "error",
      }),
    );
  };
  // The kind it is stays offered even when the thread's last message no
  // longer would offer it.
  const offered = kinds.includes(kind) ? kinds : [...kinds, kind];
  return (
    <Inset x="lg" b="lg">
      <Surface level="raised">
        <SendShortcut send={send}>
          <AttachOnDrop editor={editor}>
          <Stack gap="none">
            <Line className="gap-xsm pt-xsm pr-xsm pl-smd">
              <Fill>
                {/* Keeps the body focused through a press. */}
                <div
                  className="contents"
                  onMouseDownCapture={(e) => e.preventDefault()}
                >
                  <ControlSizeProvider size="xs">
                    <SegmentedControl
                      label="Answer as"
                      variant="track"
                      options={offered.map((k) => ({
                        id: k,
                        label: KINDS[k].label,
                        icon: <Icon icon={KINDS[k].icon} />,
                      }))}
                      value={kind}
                      onChange={switchTo}
                    />
                  </ControlSizeProvider>
                </div>
              </Fill>
              <IconButton
                icon={popOutIcon}
                label="Open in a window"
                onClick={async () => {
                  // What is typed is saved first: the window reads the server's draft.
                  await editor.save();
                  open(draft.id);
                  onDone();
                }}
              />
            </Line>
            <Inset l="lg" r="smd" b="xs" className="border-b border-border">
              <RecipientFields
                editor={editor}
                answered={answered}
                autoFocus={kind === "forward" && editor.content.to === ""}
              />
              <RecipientNotes
                editor={editor}
                answered={answered}
                kind={kind}
                onKind={switchTo}
              />
            </Inset>
            <EditorBody
              editor={editor}
              signature={signature}
              view={view}
              placeholder={kind === "forward" ? "Add a note" : "Write a reply"}
              className={cn("max-h-[42vh]")}
              bodyClassName={cn("min-h-20")}
              autoFocus={kind !== "forward"}
            />
            <AttachmentList editor={editor} />
            <SendError editor={editor} />
            <EditorFooter
              editor={editor}
              signature={signature}
              view={view}
              send={send}
              onDiscarded={onDone}
            />
          </Stack>
          </AttachOnDrop>
        </SendShortcut>
      </Surface>
    </Inset>
  );
}
