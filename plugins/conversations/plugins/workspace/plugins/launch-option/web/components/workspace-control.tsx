import { useState } from "react";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { InlinePopover } from "@plugins/primitives/plugins/overlay/plugins/popover/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import type { LaunchControlProps } from "@plugins/tasks/plugins/launch-options/web";
import {
  choiceFor,
  specToStore,
  useWorkspaceCatalog,
} from "../internal/catalog";
import { AddRepositoryForm } from "./add-repository-form";

/**
 * The task detail's control: one select over every registered workspace,
 * keyed by each choice's `key`, and Add a repository… beside it — a popover
 * with the add form; the repository added there is selected. Each host owns
 * the label, so this paints only the control.
 */
export function WorkspaceLaunchControl({
  value,
  onChange,
  disabled,
}: LaunchControlProps<WorkspaceSpec | null>) {
  const catalog = useWorkspaceCatalog();
  const [adding, setAdding] = useState(false);
  if (catalog.status === "error") throw catalog.error;
  if (catalog.status === "loading") return <Loading />;
  const choices = catalog.data;
  const current = choiceFor(choices, value);
  // base-ui resolves the collapsed trigger label from `items`.
  const items = Object.fromEntries(choices.map((c) => [c.key, c.label]));
  return (
    <Stack direction="row" gap="xs" align="center">
      <Select
        items={items}
        value={current ? current.key : null}
        onValueChange={(key: string | null) => {
          const choice = choices.find((c) => c.key === key);
          if (!choice) return;
          onChange(specToStore(choice));
        }}
        disabled={disabled}
      >
        <SelectTrigger aria-label="Task workspace" className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem
              key={choice.key}
              value={choice.key}
              disabled={choice.unavailable !== undefined}
            >
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <InlinePopover
        open={adding}
        onOpenChange={setAdding}
        width="lg"
        trigger={
          <Button variant="ghost" disabled={disabled}>
            Add a repository…
          </Button>
        }
      >
        <AddRepositoryForm
          onAdded={(spec) => {
            setAdding(false);
            onChange(spec);
          }}
          onCancel={() => setAdding(false)}
        />
      </InlinePopover>
    </Stack>
  );
}
