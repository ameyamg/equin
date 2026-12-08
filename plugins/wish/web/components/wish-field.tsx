import type { PluginId } from "@plugins/framework/plugins/plugin-id/core";
import { useCallback, useRef, useState } from "react";
import { z } from "zod";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import {
  DEFAULT_DRAFT_TTL,
  submitKept,
  useDraft,
} from "@plugins/primitives/plugins/kept-state/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import {
  TaskDraftComposer,
  appendSnippet,
  submitChain,
  useApplyInsert,
  useDraftPage,
  type TaskDraftHintAnchors,
  type TaskDraftInsert,
} from "@plugins/tasks/plugins/task-draft-form/web";
import { useHintAnchor } from "@plugins/hints/web";
import {
  TaskLaunch,
  useDraftOptionDefaults,
  withDraftDefaults,
  type LaunchOptionValues,
} from "@plugins/tasks/plugins/launch-options/web";
import {
  Stack,
  insetClass,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { WISHES_CATEGORY_ID } from "../../core";

const filedIcon = symbol("check-circle");

/** What the user chose on the field besides its text: the launch options. */
interface WishFieldChoices {
  /** Only the launch options the user changed; the rest resolve to their defaults. */
  options: LaunchOptionValues;
}

const wishTextStore = defineStore<string>({
  owner: "wish.field.text",
  label: "Wish field text",
  area: "local",
  cap: "64 KB",
  ttl: DEFAULT_DRAFT_TTL,
  whenFull: "refuse",
  schema: z.string(),
});

const wishChoicesStore = defineStore<WishFieldChoices>({
  owner: "wish.field.choices",
  label: "Wish field choices",
  area: "local",
  cap: "16 KB",
  ttl: DEFAULT_DRAFT_TTL,
  whenFull: "refuse",
  schema: z.object({
    options: z.record(z.string(), z.unknown()),
  }),
});

const freshChoices = (): WishFieldChoices => ({ options: {} });

/** What the field says about the last submit. */
type Outcome =
  | { kind: "idle" }
  | { kind: "filed"; summary: string }
  | { kind: "failed"; message: string };

function firstLine(text: string): string {
  const line =
    text
      .split("\n")
      .find((l) => l.trim())
      ?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/**
 * The Wish field a companion shows: the standard task composer (its tool row,
 * the launch-option pills and its own ↑) filing ONE task under Wishes, as the
 * toolbar's Wish button does — with no footer, no chain, and the outcome said
 * inline rather than as a toast (a companion shows none).
 *
 * The draft outlives the panel closing or reloading: the text and the choices
 * are drafts of their own, apart from the toolbar popover's (a companion is a
 * different place to be writing in).
 *
 * The page it is about is the `DraftPage` around it: its URL is what the Page
 * URL toggle attaches, and with none (the tray) there is no toggle and no URL.
 *
 * `filedFrom` is the plugin id of the surface it sits in, recorded as the
 * task's "Filed from".
 *
 * A host that other code opens (the phone's Wish sheet, opened by `openWish` /
 * `insertIntoWishDraft`) hands the pending `insert` — added at the caret, a
 * seed only into an empty field, then `onInsertTaken` — the `hintAnchors` the tour points at, and
 * `onFiled`, told the filed task ids.
 */
export function WishField({
  filedFrom,
  insert,
  onInsertTaken,
  hintAnchors,
  onFiled,
}: {
  filedFrom: PluginId;
  insert?: TaskDraftInsert | undefined;
  /** Told the id of `insert` once the field took it: drop it at its source. */
  onInsertTaken?: ((id: number) => void) | undefined;
  hintAnchors?: TaskDraftHintAnchors | undefined;
  onFiled?: ((taskIds: string[]) => void) | undefined;
}) {
  const textBinding = useDraft(wishTextStore, "");
  const [text, setText, , textKept] = textBinding;
  // The editor's insert-at-caret handle while it is mounted; until then an
  // insert is appended to the text as its own paragraph. Either way it adds.
  const insertRef = useRef<((snippet: string) => void) | null>(null);
  const applyInsert = useCallback(
    (snippet: string) => {
      const atCaret = insertRef.current;
      if (atCaret) atCaret(snippet);
      else setText((prev) => appendSnippet(prev, snippet));
    },
    [setText],
  );
  useApplyInsert(insert, text.trim() === "", applyInsert, onInsertTaken);
  const panelAnchorRef = useHintAnchor(hintAnchors?.panel);
  const sendAnchorRef = useHintAnchor(hintAnchors?.send);
  const [choices, setChoices, , choicesKept] = useDraft(
    wishChoicesStore,
    freshChoices,
  );
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const fetchEndpoint = useFetchEndpoint();
  const registeredOptions = TaskLaunch.Option.useContributions();
  const draftDefaults = useDraftOptionDefaults();
  const page = useDraftPage();

  const submit = async () => {
    const trimmed = text.trim();
    // The card seeds from the configured defaults: not known yet, nothing to file.
    if (!trimmed || submitting || draftDefaults.status !== "ready") return;
    const launchOptions = withDraftDefaults(
      registeredOptions,
      draftDefaults.data,
    );
    setSubmitting(true);
    try {
      // Both drafts clear only once the server took the wish: a reload while
      // it is on its way keeps them.
      const result = await submitKept(choicesKept, () =>
        submitKept(textKept, () =>
          submitChain(fetchEndpoint, {
            cards: [
              {
                localId: "wish-field",
                text: trimmed,
                options: choices.options,
                linkedToPrev: false,
              },
            ],
            target: { kind: "category", categoryId: WISHES_CATEGORY_ID },
            filedFrom,
            relate: undefined,
            page: page.read?.() ?? null,
            options: launchOptions,
          }),
        ),
      );
      if (result.ok) {
        setOutcome({ kind: "filed", summary: firstLine(trimmed) });
        onFiled?.(result.taskIds ?? []);
      } else {
        setOutcome({
          kind: "failed",
          message: result.errorMessage ?? "Submit failed",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Stack
      ref={panelAnchorRef}
      gap="2xs"
      className={insetClass({ x: "xs", b: "xs" })}
    >
      <TaskDraftComposer
        cardId="wish-field"
        keep={textBinding}
        insertRef={insertRef}
        launchOptions={choices.options}
        autoFocus
        disabled={submitting}
        onTextChange={() => {
          if (outcome.kind !== "idle") setOutcome({ kind: "idle" });
        }}
        onLaunchOptionsChange={(options) =>
          setChoices((prev) => ({ ...prev, options }))
        }
        onSubmitChord={() => void submit()}
        isHead
        placeholder="Fix, change or build anything…"
        submit={{ pending: submitting }}
        submitRef={sendAnchorRef}
        relate={null}
      />
      {outcome.kind === "filed" && (
        <Stack
          direction="row"
          gap="xs"
          align="center"
          className={cn("text-success", insetClass({ x: "sm" }))}
        >
          <Icon icon={filedIcon} className="size-4" />
          <Text variant="caption">
            Filed — an agent is on “{outcome.summary}”
          </Text>
        </Stack>
      )}
      {outcome.kind === "failed" && (
        <Text
          as="div"
          variant="caption"
          tone="destructive"
          className={insetClass({ x: "sm" })}
        >
          {outcome.message}
        </Text>
      )}
    </Stack>
  );
}
