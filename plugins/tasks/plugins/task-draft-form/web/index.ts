import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { TaskDraftFormSlots as TaskDraftFormSlotGroup } from "./slots";

export { TaskDraftPopover } from "./components/task-draft-popover";
export type {
  TaskDraftPopoverProps,
  TaskDraftRelate,
} from "./components/task-draft-popover";
export type {
  CardDraft,
  TaskDraftHintAnchors,
} from "./components/task-draft-form";

export {
  useActiveRelateTask,
  useActiveRelateContext,
} from "./active-relate-context";
export type { ActiveRelateContext } from "./active-relate-context";

export { TaskDraftFormSlots } from "./slots";
export type { TaskDraftActionProps } from "./slots";

export { appendSnippet, draftInsert, draftSeed } from "./insert-request";
export { useApplyInsert } from "./use-apply-insert";

export { TaskDraftComposer } from "./components/task-draft-composer";
export type { TaskDraftComposerProps } from "./components/task-draft-composer";

export { DraftPageProvider, NO_DRAFT_PAGE, useDraftPage } from "./draft-page";
export type { DraftPage, DraftPagePicker, FiledPage } from "./draft-page";

export { submitChain } from "./internal/submit";
export type { SubmitArgs, SubmitOutcome } from "./internal/submit";
export type { TaskDraftInsert } from "./insert-request";

export default {
  description:
    "Reusable popover + chain form for drafting one or more tasks. Powers the Wish toolbar button and the conversation new-child-task button.",
  slots: TaskDraftFormSlotGroup,
} satisfies PluginDefinition;
