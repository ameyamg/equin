import { useState } from "react";
import { PickerPill } from "@plugins/primitives/plugins/text-editor/plugins/composer/plugins/picker-pill/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import {
  WORKSPACE_KINDS,
  type WorkspaceChoice,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";
import type { LaunchControlProps } from "@plugins/tasks/plugins/launch-options/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import {
  choiceFor,
  specToStore,
  useWorkspaceCatalog,
} from "../internal/catalog";
import { AddRepositoryForm } from "./add-repository-form";
import { workspaceCard } from "./workspace-card";

/** The pill's resting glyph: the default workspace's. */
export const worktreeIcon = WORKSPACE_KINDS.worktree.icon;
const addIcon = symbol("add");
const unavailableIcon = symbol("block");

/** The pill's glyph for a chosen workspace: its kind's. */
export function workspaceIconOf(spec: WorkspaceSpec): IconRef {
  return WORKSPACE_KINDS[spec.kind].icon;
}

/**
 * The chosen workspace as the pill's text — never rendered for the default
 * worktree. The profile's label once the catalog is in; its id until then
 * (the stored value itself, not a stand-in).
 */
export function WorkspacePillValue({ value }: { value: WorkspaceSpec }) {
  const catalog = useWorkspaceCatalog();
  if (catalog.status === "error") throw catalog.error;
  const choice =
    catalog.status === "ready" ? choiceFor(catalog.data, value) : undefined;
  if (choice) return <>{choice.label}</>;
  return (
    <>
      {value.kind === "scratch"
        ? value.profile
        : value.kind === "repo"
          ? value.project
          : value.kind}
    </>
  );
}

/**
 * The menu rows: every registered workspace — the worktree, each scratch
 * profile, each registered repository — one plain line each, its details in a
 * hover card, then Add a repository…, which turns the menu into its form (a
 * repository added there is selected). A profile a bare task cannot launch
 * (its input has no defaults) is listed disabled, tucked in a "Needs input"
 * submenu so the menu shows only what can be picked.
 */
export function WorkspacePillMenu({
  value,
  onChange,
  disabled,
}: LaunchControlProps<WorkspaceSpec | null>) {
  const catalog = useWorkspaceCatalog();
  const [adding, setAdding] = useState(false);
  if (catalog.status === "error") throw catalog.error;
  if (catalog.status === "loading") return <Loading />;
  if (adding) {
    return (
      // No width of its own: the menu panel sizes to it within the theme's
      // menu bounds, and a fixed width past the max overflowed the panel.
      <Stack gap="none">
        <AddRepositoryForm
          onAdded={(spec) => {
            setAdding(false);
            onChange(spec);
          }}
          onCancel={() => setAdding(false)}
        />
      </Stack>
    );
  }
  const current = choiceFor(catalog.data, value);
  const row = (choice: WorkspaceChoice) => (
    <PickerPill.Item
      key={choice.key}
      icon={
        <Icon
          icon={choice.icon}
          aria-hidden
          className="size-3.5 text-muted-foreground"
        />
      }
      selected={choice === current}
      info={workspaceCard(choice)}
      // The worktree is the default: picking it clears the choice.
      onSelect={() => onChange(specToStore(choice))}
      disabled={disabled || choice.unavailable !== undefined}
    >
      {choice.label}
    </PickerPill.Item>
  );
  const available = catalog.data.filter((c) => c.unavailable === undefined);
  const unavailable = catalog.data.filter((c) => c.unavailable !== undefined);
  return (
    <>
      {available.map(row)}
      {unavailable.length > 0 && (
        <PickerPill.Sub
          icon={
            <Icon
              icon={unavailableIcon}
              aria-hidden
              className="size-3.5 text-muted-foreground"
            />
          }
          label="Needs input"
          note={String(unavailable.length)}
        >
          {unavailable.map(row)}
        </PickerPill.Sub>
      )}
      <PickerPill.Item
        keepOpen
        icon={
          <Icon
            icon={addIcon}
            aria-hidden
            className="size-3.5 text-muted-foreground"
          />
        }
        onSelect={() => setAdding(true)}
        disabled={disabled}
      >
        Add a repository…
      </PickerPill.Item>
    </>
  );
}
