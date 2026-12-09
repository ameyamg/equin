import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { z } from "zod";
import {
  defineKept,
  useDraft,
  useKept,
} from "@plugins/primitives/plugins/kept-state/web";
import { defineStore } from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { attachmentMarkdown } from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";
import {
  MAX_IMAGE_REFERENCES,
  imgIdKind,
  type ImageReference,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { KeptBinding } from "@plugins/primitives/plugins/kept-state/core";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import {
  GenerationSettingsSchema,
  type GenerationSettings,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";

/**
 * The prompt being written: work the user made and the server does not have
 * yet, so a reload or an upgrade gives it back; cleared once a request takes
 * it (`submitKept`).
 */
const promptDraft = defineKept({
  owner: "image-studio.prompt",
  label: "Unsent image prompt",
  tier: "work",
  cap: "16 KB",
  schema: z.string(),
  stamp: "nl1v68s27p",
});

/**
 * The images the next request starts from: generated ones by id, uploads by
 * attachment. Work, like the prompt — sent with it, cleared with it.
 *
 * An upload is linked to the request only once it is sent, and the server
 * reclaims unlinked uploads after an hour. Its entry carries its attachment
 * markdown (`link`) so the draft holds it alive for as long as the draft lives
 * (text-editor/paste-images holds every attachment a kept draft names).
 */
const DraftReferenceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("image"), id: imgIdKind.schema }),
  z.object({
    kind: z.literal("attachment"),
    id: z.string().uuid(),
    name: z.string(),
    link: z.string(),
  }),
]);
export type DraftReference = z.infer<typeof DraftReferenceSchema>;

const referencesDraft = defineKept({
  owner: "image-studio.prompt-references",
  label: "Unsent image references",
  tier: "work",
  cap: "16 KB",
  schema: z.array(DraftReferenceSchema).max(MAX_IMAGE_REFERENCES),
  stamp: "13cuiv6dbuz",
});

/** An uploaded image as a draft reference. */
export function attachmentReference(id: string, name: string): DraftReference {
  return { kind: "attachment", id, name, link: attachmentMarkdown(id, name) };
}

/** What the request is sent with. */
export function toImageReference(r: DraftReference): ImageReference {
  return r.kind === "image"
    ? { kind: "image", id: r.id }
    : { kind: "attachment", id: r.id };
}

/**
 * The prompt bar's knobs — the model and the settings last chosen. A
 * preference of this device, not work: kept across reloads and tabs (every
 * tab reads the one entry), for a year without a change. A model that has
 * left the catalog since falls back to the preferred one where it is read.
 */
const PickSchema = z.object({
  modelId: z.string().nullable(),
  settings: GenerationSettingsSchema,
});
export type PromptPick = z.infer<typeof PickSchema>;

const promptPick = defineStore({
  owner: "image-studio.prompt-pick",
  label: "Image Studio prompt settings",
  area: "local",
  cap: "4 KB",
  ttl: 365 * 24 * 60 * 60 * 1000,
  whenFull: "refuse",
  schema: PickSchema,
});

const INITIAL_PICK: PromptPick = {
  // `null`: the default model (the preferred one among those offered).
  modelId: null,
  settings: { size: "square", quality: null, count: 1, transparent: false },
};

const NO_REFERENCES: DraftReference[] = [];

interface PromptDraftContextValue {
  prompt: KeptBinding<string>;
  pick: KeptBinding<PromptPick>;
  references: KeptBinding<DraftReference[]>;
  addReference: (reference: DraftReference) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Put words in the prompt and focus it (a suggestion chip). */
  suggest: (prompt: string) => void;
}

const PromptDraftContext = createContext<PromptDraftContextValue | null>(null);

/**
 * The next request's references alone, for every gallery tile (Use as
 * reference): apart from the prompt, so typing does not re-render the tiles.
 */
interface ReferencesContextValue {
  references: readonly DraftReference[];
  /** Add an image to the next request's references (deduped, capped). */
  addReference: (reference: DraftReference) => void;
}

const ReferencesContext = createContext<ReferencesContextValue | null>(null);

/** The gallery's prompt draft, shared by the prompt bar and the empty state's suggestions. */
export function PromptDraftProvider({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  const prompt = useKept(promptDraft, "", { subject: "gallery" });
  const pick = useDraft(promptPick, INITIAL_PICK);
  const references = useKept(referencesDraft, NO_REFERENCES, {
    subject: "gallery",
  });
  const setReferences = references[1];
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const setPrompt = prompt[1];
  const addReference = useCallback(
    (reference: DraftReference) => {
      setReferences((list) =>
        list.some((r) => r.id === reference.id) ||
        list.length >= MAX_IMAGE_REFERENCES
          ? list
          : [...list, reference],
      );
      focusElement(inputRef.current, { reveal: false });
    },
    [setReferences],
  );
  const value = useMemo(
    () => ({
      prompt,
      pick,
      references,
      addReference,
      inputRef,
      suggest: (words: string) => {
        setPrompt(words);
        focusElement(inputRef.current, { reveal: false });
      },
    }),
    [prompt, pick, references, addReference, setPrompt],
  );
  const referenceList = references[0];
  const referencesValue = useMemo(
    () => ({ references: referenceList, addReference }),
    [referenceList, addReference],
  );
  return (
    <PromptDraftContext value={value}>
      <ReferencesContext value={referencesValue}>{children}</ReferencesContext>
    </PromptDraftContext>
  );
}

export function usePromptDraft(): PromptDraftContextValue {
  const value = useContext(PromptDraftContext);
  if (value === null)
    throw new Error("usePromptDraft is used outside a PromptDraftProvider");
  return value;
}

/** The next request's references, and adding one (a tile's Use as reference). */
export function usePromptReferences(): ReferencesContextValue {
  const value = useContext(ReferencesContext);
  if (value === null)
    throw new Error(
      "usePromptReferences is used outside a PromptDraftProvider",
    );
  return value;
}

/**
 * A developer chose to go on with the free test model before any real model
 * is connected: a device preference, so a reload does not bring the connect
 * screen back.
 */
const testModelChosen = defineStore({
  owner: "image-studio.test-model-chosen",
  label: "Image Studio test model chosen",
  area: "local",
  cap: "1 KB",
  ttl: 365 * 24 * 60 * 60 * 1000,
  whenFull: "refuse",
  schema: z.boolean(),
});

export function useTestModelChosen(): readonly [
  boolean,
  (chosen: boolean) => void,
] {
  const [chosen, setChosen] = useDraft(testModelChosen, false);
  return [chosen, setChosen] as const;
}

export type { GenerationSettings };
