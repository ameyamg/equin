import {
  createContext,
  useContext,
  useMemo,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { z } from "zod";
import {
  defineKept,
  useKept,
} from "@plugins/primitives/plugins/kept-state/web";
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

/** The prompt bar's knobs — where the user left them, kept for the place. */
const PickSchema = z.object({
  modelId: z.string().nullable(),
  settings: GenerationSettingsSchema,
});
export type PromptPick = z.infer<typeof PickSchema>;

const promptPick = defineKept({
  owner: "image-studio.prompt-pick",
  tier: "view",
  schema: PickSchema,
});

const INITIAL_PICK: PromptPick = {
  // `null`: the default model (the preferred one among those offered).
  modelId: null,
  settings: { size: "square", quality: null, count: 1, transparent: false },
};

interface PromptDraftContextValue {
  prompt: KeptBinding<string>;
  pick: KeptBinding<PromptPick>;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** Put words in the prompt and focus it (a suggestion chip). */
  suggest: (prompt: string) => void;
}

const PromptDraftContext = createContext<PromptDraftContextValue | null>(null);

/** The gallery's prompt draft, shared by the prompt bar and the empty state's suggestions. */
export function PromptDraftProvider({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  const prompt = useKept(promptDraft, "", { subject: "gallery" });
  const pick = useKept(promptPick, INITIAL_PICK);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const setPrompt = prompt[1];
  const value = useMemo(
    () => ({
      prompt,
      pick,
      inputRef,
      suggest: (words: string) => {
        setPrompt(words);
        focusElement(inputRef.current, { reveal: false });
      },
    }),
    [prompt, pick, setPrompt],
  );
  return <PromptDraftContext value={value}>{children}</PromptDraftContext>;
}

export function usePromptDraft(): PromptDraftContextValue {
  const value = useContext(PromptDraftContext);
  if (value === null)
    throw new Error("usePromptDraft is used outside a PromptDraftProvider");
  return value;
}

export type { GenerationSettings };
