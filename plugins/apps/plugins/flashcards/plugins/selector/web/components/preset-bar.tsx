import { useState, type ReactElement } from "react";
import type { DeckId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  deletePresetEndpoint,
  PRESET_NAME_MAX,
  PRESETS_PER_DECK_MAX,
  savePresetEndpoint,
  type Preset,
} from "@plugins/apps/plugins/flashcards/plugins/presets/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { Input } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import type { CheckNode } from "@plugins/primitives/plugins/tree/core";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { presetOf, presetPick } from "../internal/preset-match";
import "./preset-bar.css";

const closeIcon = symbol("close");
const checkIcon = symbol("check");
const addIcon = symbol("add");

/**
 * The deck's presets (the prototype's `.presets`), above the section tree:
 * each a selection saved under a name, with how much of it is known —
 * pressed, its sections are picked again; the one the selection is, filled.
 * A selection that is none of them can be saved as one: the dashed chip
 * turns into a name field (Enter saves, Esc leaves). The row and the chip
 * are always drawn, the chip disabled while there is nothing to save: picking
 * a first section must not push the tree under the pointer.
 */
export function PresetBar({
  deckId,
  nodes,
  picked,
  presets,
  onPick,
}: {
  deckId: DeckId;
  nodes: readonly CheckNode[];
  /** The deck's picked sections, closed over the tree. */
  picked: ReadonlySet<string>;
  presets: readonly Preset[];
  onPick: (next: ReadonlySet<string>) => void;
}): ReactElement {
  const save = useEndpointMutation(savePresetEndpoint);
  const remove = useEndpointMutation(deletePresetEndpoint);
  const toast = useToast();
  const [naming, setNaming] = useState(false);
  const [draft, setDraft] = useState("");
  const on = presetOf(nodes, presets, picked);
  // Saving is offered for a selection that is no preset yet.
  const savable = on === null && picked.size > 0;

  const leave = () => {
    setNaming(false);
    setDraft("");
  };
  // `mutate`, never awaited: a refused save is shown by the mutation layer's
  // error toast; a full deck answers `too-many`, said here.
  const submit = () => {
    const name = draft.trim();
    if (name === "") return;
    save.mutate(
      {
        params: { deckId },
        body: { name, nodeIds: [...picked] as Preset["nodeIds"] },
      },
      {
        onSuccess: (res) => {
          if (res.kind === "too-many") {
            toast({
              type: "flashcards-presets-full",
              category: "other",
              title: "Not saved",
              description: `A deck holds at most ${PRESETS_PER_DECK_MAX} presets: delete one first.`,
            });
            return;
          }
          leave();
        },
      },
    );
  };

  return (
    <div className="fc-presets" role="group" aria-label="Presets">
      {presets.map((preset) => {
        const active = preset === on;
        const pct =
          preset.total === 0
            ? 0
            : Math.round((preset.known / preset.total) * 100);
        return (
          <span
            key={preset.id}
            className="fc-preset"
            data-on={active ? "" : undefined}
          >
            <button
              type="button"
              className="fc-preset-apply"
              aria-pressed={active}
              onClick={() => {
                leave();
                onPick(presetPick(nodes, preset));
              }}
            >
              <span className="fc-preset-name">{preset.name}</span>
              <small className="fc-preset-pct">{pct}%</small>
            </button>
            <IconButton
              icon={closeIcon}
              className="fc-preset-remove"
              label={`Delete preset ${preset.name}`}
              tooltip="Delete this preset (what you know of its cards is kept)"
              onClick={() =>
                remove.mutateAsync({ params: { presetId: preset.id } })
              }
            />
          </span>
        );
      })}
      {savable && naming ? (
        <form
          className="fc-preset-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Input
            bare
            autoFocus
            keep={transient(
              "a preset's name while it is typed: the chip row's own, left with Esc",
            )}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                leave();
              }
            }}
            placeholder="Name this selection"
            maxLength={PRESET_NAME_MAX}
            autoComplete="off"
            aria-label="Preset name"
          />
          <button
            type="submit"
            className="fc-preset-save"
            aria-label="Save preset"
            disabled={save.isPending}
          >
            <Icon icon={checkIcon} className="fc-preset-save-icon" />
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="fc-preset fc-preset-new"
          disabled={!savable}
          title={
            savable
              ? undefined
              : on === null
                ? "Pick sections to save them as a preset"
                : "This selection is already a preset"
          }
          onClick={() => setNaming(true)}
        >
          <Icon icon={addIcon} className="fc-preset-new-icon" />
          Save as preset
        </button>
      )}
    </div>
  );
}
