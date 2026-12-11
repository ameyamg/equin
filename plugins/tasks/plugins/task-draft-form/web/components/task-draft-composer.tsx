import { useRef, type Ref } from "react";
import {
  ComposerField,
  ComposerRule,
} from "@plugins/primitives/plugins/text-editor/plugins/composer/web";
import {
  LaunchOptionPills,
  useDraftOptionDefaults,
  type LaunchOptionValues,
} from "@plugins/tasks/plugins/launch-options/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { DependencyPill, type DependencyExtras } from "./dependency-pill";
import { TaskDraftFormSlots } from "../slots";
import type { TaskChainRelateMode } from "@plugins/tasks/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type {
  KeptBinding,
  KeptText,
} from "@plugins/primitives/plugins/kept-state/core";

const launchIcon = symbol("arrow-upward");

export interface TaskDraftComposerProps {
  /** Scopes the editor's namespace; unique per mounted composer. */
  cardId: string;
  /**
   * The task's text — always work, so always kept: the host's kept binding,
   * or a card of its kept chain (`keptField(keptItem(…))`).
   */
  keep: KeptBinding<string> | KeptText;
  /** Contributed launch-option values, keyed by option id. */
  launchOptions: LaunchOptionValues;
  autoFocus: boolean;
  disabled: boolean;
  /** Runs after each edit (the text itself is written through `keep`). */
  onTextChange?: (next: string) => void;
  onLaunchOptionsChange: (next: LaunchOptionValues) => void;
  onSubmitChord: () => void;
  isHead: boolean;
  /** Overrides the head card's placeholder ("Describe the task…"). */
  placeholder?: string | undefined;
  /**
   * Optional host-owned home for this composer's insert-at-caret handle. Omitted,
   * the composer keeps the handle to itself.
   */
  insertRef?:
    React.MutableRefObject<((snippet: string) => void) | null> | undefined;
  /**
   * The composer's own launch control — an ↑ at the end of its bar, disabled
   * while the field is empty, pressing it the same as ⌘↵ (`onSubmitChord`).
   * For a host with no footer of its own (a companion's Wish section); omitted,
   * submitting is the host's button and the chord alone.
   */
  submit?: { pending: boolean } | undefined;
  /** Reaches the `submit` ↑ (a hint anchor on it: the tour's Send). */
  submitRef?: Ref<HTMLButtonElement> | undefined;
  /** The head card's relate toggle, or null for none. */
  relate: {
    value: TaskChainRelateMode | undefined;
    onChange: (next: TaskChainRelateMode | undefined) => void;
    showIndependent?: boolean | undefined;
    extras?: DependencyExtras | undefined;
  } | null;
}

/**
 * One task's composer: the prose field and its bar — the context it carries
 * (the contributed prose actions such as the element picker) and the
 * launch-option pills. The page it is about is never a choice: the filed task
 * always carries the draft page's URL. Everything about the TASK, nothing about the chain card that holds it
 * (drag, remove): so it renders on its own, which is what the composer
 * exhibit does.
 */
export function TaskDraftComposer({
  cardId,
  keep,
  launchOptions,
  autoFocus,
  disabled,
  onTextChange,
  onLaunchOptionsChange,
  onSubmitChord,
  isHead,
  placeholder,
  insertRef: hostInsertRef,
  submit,
  submitRef,
  relate,
}: TaskDraftComposerProps) {
  // Drives the action slot (e.g. the element picker): the snippet lands at the
  // caret, deserialized into its chip by the editor's node extensions. Falls
  // back to the end of the document when the editor was never focused (no live
  // selection). The host may own the handle instead, so its own programmatic
  // inserts go through this exact path.
  const text = Array.isArray(keep) ? keep[0] : (keep as KeptText).value;
  const localInsertRef = useRef<((snippet: string) => void) | null>(null);
  const insertRef = hostInsertRef ?? localInsertRef;
  // The configured seeds of a fresh card. Until they are known the pills are
  // not drawn: a pill would show (and let the user keep) a value that is not
  // the one the card will start with.
  const draftDefaults = useDraftOptionDefaults();
  const defaults =
    draftDefaults.status === "ready" ? draftDefaults.data : undefined;
  const insertText = (snippet: string) => {
    const insert = insertRef.current;
    if (!insert) throw new Error("TaskDraftComposer: editor not mounted");
    insert(snippet);
  };

  return (
    <ComposerField
      keep={keep}
      onChange={onTextChange}
      onSubmit={onSubmitChord}
      submitMode="cmd-enter"
      placeholder={
        isHead ? (placeholder ?? "Describe the task…") : "Next task…"
      }
      disabled={disabled}
      autoFocus={autoFocus}
      minRows={isHead ? 3 : 2}
      maxHeight={isHead ? "20rem" : "8rem"}
      namespace={`task-draft-card-${cardId}`}
      insertRef={insertRef}
      barStart={
        <CardBarStart
          insertText={insertText}
          values={launchOptions}
          defaults={defaults}
          onChange={onLaunchOptionsChange}
          disabled={disabled}
          relate={relate}
        />
      }
      barEnd={
        defaults && (
          <LaunchOptionPills
            side="end"
            values={launchOptions}
            defaults={defaults}
            onChange={onLaunchOptionsChange}
            disabled={disabled}
          />
        )
      }
      submit={
        submit && (
          <IconButton
            ref={submitRef}
            icon={launchIcon}
            label="Launch"
            shortcut="mod+enter"
            variant="default"
            loading={submit.pending}
            disabled={disabled || text.trim() === ""}
            onClick={onSubmitChord}
          />
        )
      }
    />
  );
}

/**
 * The leading half of the card's bar: what the agent will see — the
 * contributed actions that write into the prose (the element picker) — then, past a hairline, the pills that configure what submitting it does.
 *
 * Every card carries the action slot, not just the head: each card owns its own
 * caret-insert handle, so a picked element lands in the prose you are actually
 * writing. (The HOST's funnel is the head card's alone — that is where an
 * insert fired from outside the form has to go, since it must pick one card.)
 */
function CardBarStart({
  insertText,
  values,
  defaults,
  onChange,
  disabled,
  relate,
}: {
  insertText: (text: string) => void;
  values: LaunchOptionValues;
  defaults: LaunchOptionValues | undefined;
  onChange: (next: LaunchOptionValues) => void;
  disabled: boolean;
  relate: TaskDraftComposerProps["relate"];
}) {
  return (
    <>
      <TaskDraftFormSlots.Action.Render>
        {(item) => <item.component insertText={insertText} />}
      </TaskDraftFormSlots.Action.Render>
      <ComposerRule />
      {defaults && (
        <LaunchOptionPills
          side="start"
          values={values}
          defaults={defaults}
          onChange={onChange}
          disabled={disabled}
        />
      )}
      {relate && (
        <DependencyPill
          value={relate.value}
          onChange={relate.onChange}
          showIndependent={relate.showIndependent}
          extras={relate.extras}
          disabled={disabled}
        />
      )}
    </>
  );
}
