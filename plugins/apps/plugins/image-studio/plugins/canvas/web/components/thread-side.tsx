import { useRef, useState, type ReactNode } from "react";
import { rowOrStale, useLive } from "@plugins/network/plugins/live/web";
import {
  ResourceErrorInline,
  foldResource,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import {
  Button,
  Textarea,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import {
  defineKept,
  submitKept,
  useKept,
} from "@plugins/primitives/plugins/kept-state/web";
import { z } from "zod";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { AgentThread } from "@plugins/conversations/plugins/agent-thread/web";
import {
  generatedImages,
  type ImageRequestId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  useStartStudioThread,
  useStudioThreadOf,
  type StudioRequest,
} from "@plugins/apps/plugins/image-studio/plugins/thread/web";
import "./thread-side.css";

const sendIcon = symbol("arrow-upward");
const studioIcon = symbol("forum");

/** The thread reports no results of its own: its images are records, shown on the stage. */
const NO_RESULTS = [] as const;
const renderNoResult = () => null;

/** The first message being written, per request: kept until the thread starts. */
const firstMessageDraft = defineKept({
  owner: "image-studio.first-message",
  label: "Unsent Image Studio message",
  tier: "work",
  cap: "16 KB",
  schema: z.string(),
  stamp: "nl1v68s27p",
});

/** Quick asks under the empty composer, as in the prototype. */
const QUICK = ["More variations", "Make it warmer", "Remove the text"];

/**
 * The right side of the canvas: the request's Studio thread once it has one
 * (`AgentThread` — the agent's turns, its generate_image steps, a composer),
 * else an empty composer whose first send starts it (D5), carrying the focused
 * image. On a comparison a thread is started only from a picked result
 * (`compared` with no `focusedId`: the composer waits for the pick); it then
 * belongs to the picked image's own request — its model, quality and
 * account — and shows whenever that request is on stage, picked or not.
 */
export function ThreadSide({
  request,
  focusedId,
  compared,
}: {
  request: StudioRequest;
  focusedId: string | null;
  compared: boolean;
}): ReactNode {
  const thread = useStudioThreadOf(request);
  // A thread just started shows at once, before the request (or the task
  // subject) reads it back.
  const [started, setStarted] = useState<{
    requestId: string;
    conversationId: string;
  } | null>(null);
  const startedHere =
    started !== null && started.requestId === request.id
      ? started.conversationId
      : null;
  let body: ReactNode;
  if (thread.status === "ready" && thread.data !== null) {
    body = <Thread conversationId={thread.data} />;
  } else if (startedHere !== null) {
    body = <Thread conversationId={startedHere} />;
  } else if (thread.status === "loading") {
    body = <Loading variant="spinner" />;
  } else if (thread.status === "error") {
    body = (
      <ResourceErrorInline
        variant="block"
        subject="the thread"
        error={thread.error}
        refetch={thread.refetch}
      />
    );
  } else {
    body = (
      <FirstMessage
        request={request}
        focusedId={focusedId}
        needsPick={compared && focusedId === null}
        onStarted={(conversationId) =>
          setStarted({ requestId: request.id, conversationId })
        }
      />
    );
  }
  return (
    <aside className="studio-thread" aria-label="Conversation">
      {body}
    </aside>
  );
}

function Thread({ conversationId }: { conversationId: string }): ReactNode {
  return (
    <AgentThread
      conversationId={conversationId}
      results={NO_RESULTS}
      renderResult={renderNoResult}
      placeholder="Ask for a change…"
      title={
        <Line className="gap-2xs">
          <Icon icon={studioIcon} className="size-4" />
          <Text variant="label" tone="strong" className="font-label-strong">
            Image Studio
          </Text>
        </Line>
      }
    />
  );
}

/**
 * Run `work` unless one is already running (`busy`), flagging it pending
 * meanwhile. Module-level so the try/finally stays out of the component (the
 * React Compiler does not lower one).
 */
async function oneAtATime<T>(
  busy: { current: boolean },
  setPending: (pending: boolean) => void,
  work: () => Promise<T>,
): Promise<T | undefined> {
  if (busy.current) return undefined;
  busy.current = true;
  setPending(true);
  try {
    return await work();
  } finally {
    busy.current = false;
    setPending(false);
  }
}

/**
 * The composer before the thread exists: what the user writes is the
 * thread's first message, with the request and the focused image.
 */
function FirstMessage({
  request,
  focusedId,
  needsPick,
  onStarted,
}: {
  request: StudioRequest;
  focusedId: string | null;
  /** A comparison with no result picked: nothing to continue from yet. */
  needsPick: boolean;
  onStarted: (conversationId: string) => void;
}): ReactNode {
  const draft = useKept(firstMessageDraft, "", { subject: request.id });
  const [words, , , draftHandle] = draft;
  const [refused, setRefused] = useState<string | null>(null);
  const { start, blocked } = useStartStudioThread();
  const focus = useFocus(request.id, focusedId);
  const startWith = async (
    text: string,
  ): Promise<{ ok: true; conversationId: string } | { ok: false }> => {
    const trimmed = text.trim();
    if (trimmed === "" || focus === undefined || needsPick)
      return { ok: false };
    setRefused(null);
    const result = await start({ request, focus, words: trimmed });
    if (result.kind === "refused") {
      setRefused(result.message);
      return { ok: false };
    }
    return { ok: true, conversationId: result.conversationId };
  };
  // One start at a time: a second would file a second thread. Enter (unlike
  // the buttons, which pend) can fire again before the first answer lands.
  const starting = useRef(false);
  const [pending, setPending] = useState(false);
  const once = async (
    run: () => Promise<Awaited<ReturnType<typeof startWith>>>,
  ) => {
    const result = await oneAtATime(starting, setPending, run);
    if (result?.ok) onStarted(result.conversationId);
  };
  // The draft is cleared only once the thread is started: a refusal keeps it.
  const sendDraft = () => once(() => submitKept(draftHandle, startWith));
  const sendQuick = (q: string) => once(() => startWith(q));
  const disabled =
    needsPick || blocked !== null || focus === undefined || pending;
  return (
    <Stack gap="sm" className="studio-first-message">
      <Stack gap="2xs">
        <Text variant="label" tone="strong" className="font-label-strong">
          {needsPick ? "Pick a result" : "Iterate on this image"}
        </Text>
        <Text variant="caption" tone="muted">
          {needsPick
            ? "Click the image to continue from. Its thread keeps that image's model, quality and account."
            : "Say what to change. An agent keeps your model and settings and answers with new images."}
        </Text>
      </Stack>
      <Cluster gap="xs">
        {QUICK.map((q) => (
          <Button
            key={q}
            variant="outline"
            disabled={disabled}
            onClick={() => sendQuick(q)}
          >
            {q}
          </Button>
        ))}
      </Cluster>
      <Textarea
        keep={draft}
        rows={3}
        disabled={needsPick}
        placeholder={
          needsPick ? "Pick a result to continue from" : "Ask for a change…"
        }
        aria-label="Ask for a change"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void sendDraft();
          }
        }}
      />
      <Line className="gap-xs">
        <Fill>
          <Text variant="caption" tone="muted">
            {refused ?? blocked ?? ""}
          </Text>
        </Fill>
        <IconButton
          icon={sendIcon}
          label="Send"
          variant="default"
          disabled={disabled || words.trim() === ""}
          onClick={sendDraft}
        />
      </Line>
    </Stack>
  );
}

/**
 * The image the thread starts from: the focused one, else the batch's first
 * made one — `null` when none of the batch was made (the thread starts from
 * the request alone), `undefined` while the batch loads.
 */
function useFocus(
  requestId: ImageRequestId,
  focusedId: string | null,
): { id: string; attachmentId: string } | null | undefined {
  const batch = useLive(generatedImages, { where: { requestId } });
  const focusedRow = rowOrStale(
    useLive(generatedImages, { id: focusedId ?? null }),
  );
  // A by-id read resolves a trashed image too; it is not on the stage (the
  // batch's read leaves it out), so a `;image` naming one is no focus.
  const focused = focusedRow?.trashed === true ? undefined : focusedRow;
  return foldResource(batch, {
    loading: () => undefined,
    // The batch could not be read: start from the focused image if it is
    // known, else from the request alone — the thread still has the prompt.
    error: () =>
      focused !== undefined && focused.attachmentId !== null
        ? { id: focused.id, attachmentId: focused.attachmentId }
        : null,
    ready: (rows) => {
      const made = [...rows]
        .filter((r) => r.attachmentId !== null)
        .sort((a, b) => a.index - b.index);
      const pick =
        focused !== undefined && focused.attachmentId !== null
          ? focused
          : made[0];
      return pick === undefined || pick.attachmentId === null
        ? null
        : { id: pick.id, attachmentId: pick.attachmentId };
    },
  });
}
