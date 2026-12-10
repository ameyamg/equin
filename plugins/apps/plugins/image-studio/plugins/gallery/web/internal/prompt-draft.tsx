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
  MAX_COMPARISON_VARIANTS,
  MAX_IMAGE_REFERENCES,
  imgIdKind,
  type ImageReference,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { KeptBinding } from "@plugins/primitives/plugins/kept-state/core";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import {
  DEFAULT_ASPECT_RATIO,
  GenerationSettingsSchema,
  type AspectRatio,
  type GenerationSettings,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { ModelPairSchema } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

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
 * The prompt bar's knobs — the (model, quality) pairs and the settings last
 * chosen. A preference of this device, not work: kept across reloads and
 * tabs (every tab reads the one entry), for a year without a change. A pair
 * whose model has left the catalog since is dropped where it is read
 * (`fitPairs`); none left, the preferred model.
 */
const PickSchema = z.object({
  /** Empty: the default model (the preferred one among those offered). */
  pairs: z.array(ModelPairSchema).max(MAX_COMPARISON_VARIANTS),
  size: GenerationSettingsSchema.shape.size,
  /** Images per pair. */
  count: z.number().int().min(1),
  transparent: z.boolean(),
});
export type PromptPick = z.infer<typeof PickSchema>;

/** The stamp (`schemaStamp`) of {@link SingleModelPickSchema}, what entries written before comparisons carry. */
const SINGLE_MODEL_PICK_STAMP = "p597paz70q";

/** The stamp of {@link PickSchema} while sizes were three presets, before aspect ratios. */
const SIZE_PRESET_PICK_STAMP = "1q1c1mo4d9t";

/**
 * A size preset as the aspect ratio it reads as now: landscape and portrait
 * were 16:9 / 9:16 on Google's models (3:2 / 2:3 on Runware's) — the wider
 * reading, as a phone or a screen frames it.
 */
const PRESET_RATIO = {
  square: "1:1",
  landscape: "16:9",
  portrait: "9:16",
} as const satisfies Record<string, AspectRatio>;
const SizePresetSchema = z.enum(["square", "landscape", "portrait"]);

/** The pick as the bar kept it before comparisons: one model (or the default) and its settings. */
const SingleModelPickSchema = z.object({
  modelId: z.string().nullable(),
  settings: GenerationSettingsSchema.extend({ size: SizePresetSchema }),
});

/** The pick as the bar kept it while sizes were presets. */
const SizePresetPickSchema = z.object({
  pairs: z.array(ModelPairSchema).max(MAX_COMPARISON_VARIANTS),
  size: SizePresetSchema,
  count: z.number().int().min(1),
  transparent: z.boolean(),
});

const promptPick = defineStore({
  owner: "image-studio.prompt-pick",
  label: "Image Studio prompt settings",
  area: "local",
  cap: "4 KB",
  ttl: 365 * 24 * 60 * 60 * 1000,
  whenFull: "refuse",
  schema: PickSchema,
  migrate: {
    [SINGLE_MODEL_PICK_STAMP]: (old: unknown): PromptPick => {
      const { modelId, settings } = SingleModelPickSchema.parse(old);
      return {
        pairs: modelId === null ? [] : [{ modelId, quality: settings.quality }],
        size: PRESET_RATIO[settings.size],
        count: settings.count,
        transparent: settings.transparent,
      };
    },
    [SIZE_PRESET_PICK_STAMP]: (old: unknown): PromptPick => {
      const pick = SizePresetPickSchema.parse(old);
      return { ...pick, size: PRESET_RATIO[pick.size] };
    },
  },
});

const INITIAL_PICK: PromptPick = {
  pairs: [],
  size: DEFAULT_ASPECT_RATIO,
  count: 1,
  transparent: false,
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

export type { GenerationSettings };
