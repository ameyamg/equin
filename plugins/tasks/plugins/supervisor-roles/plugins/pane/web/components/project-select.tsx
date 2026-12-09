import type { ReactElement } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  WORKSPACE_KINDS,
  workspaceCatalog,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";

// The Select's value for no project of the role's own: never a project id
// prefixed as below.
const NONE = "none";
// A stored workspace that is no project (set through the API): shown as its
// kind, and kept until another is picked.
const OTHER = "other";
const projectValue = (project: string) => `repo:${project}`;

/**
 * The project a role's work runs in: one of the registered repositories
 * (`workspace.catalog`'s repo choices, live), or none of its own — then it
 * runs where its parent role's does (`inherited`, named in the None item),
 * else in the worktree.
 */
export function ProjectSelect({
  value,
  inherited,
  onChange,
}: {
  value: WorkspaceSpec | null;
  /** The parent chain's effective workspace, shown on None; `null`: none. */
  inherited: WorkspaceSpec | null;
  onChange: (workspace: WorkspaceSpec | null) => void;
}): ReactElement {
  const catalog = useLive(workspaceCatalog);
  return foldResource(catalog, {
    loading: () => <Loading variant="block" className="h-8 w-full" />,
    error: (err) => <Placeholder tone="error">{err.message}</Placeholder>,
    ready: (choices) => {
      const repos = choices.flatMap((c) =>
        c.spec.kind === "repo"
          ? [{ project: c.spec.project, label: c.label }]
          : [],
      );
      // A project the catalog no longer lists (removed from Settings since
      // the role named it) reads as broken, so the user sees what to fix.
      const labelOf = (spec: WorkspaceSpec | null) =>
        spec?.kind === "repo"
          ? (repos.find((r) => r.project === spec.project)?.label ??
            `Missing: ${spec.project}`)
          : null;
      const missing =
        value?.kind === "repo" &&
        !repos.some((r) => r.project === value.project)
          ? value.project
          : null;
      const inheritedMissing =
        value === null &&
        inherited?.kind === "repo" &&
        !repos.some((r) => r.project === inherited.project)
          ? inherited.project
          : null;
      const inheritedLabel = labelOf(inherited);
      const noneLabel =
        inheritedLabel === null ? "None" : `Inherited: ${inheritedLabel}`;
      const items: Record<string, string> = { [NONE]: noneLabel };
      for (const r of repos) items[projectValue(r.project)] = r.label;
      const current =
        value === null
          ? NONE
          : value.kind === "repo"
            ? projectValue(value.project)
            : OTHER;
      if (missing !== null) items[current] = `Missing: ${missing}`;
      if (current === OTHER && value !== null)
        items[OTHER] = WORKSPACE_KINDS[value.kind].label;
      const select = (
        <Select
          items={items}
          value={current}
          onValueChange={(v: string | null) => {
            if (v === null || v === OTHER) return;
            if (v === NONE) return onChange(null);
            const project = v.slice(projectValue("").length);
            onChange({ kind: "repo", project });
          }}
        >
          <SelectTrigger aria-label="Project" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(items).map(([v, label]) => (
              <SelectItem key={v} value={v}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
      if (missing === null && inheritedMissing === null) return select;
      return (
        <Stack gap="xs">
          {select}
          <Placeholder tone="error">
            {missing !== null
              ? `Project "${missing}" was removed from Settings → Config → projects: this role's work cannot launch until you pick another (or register it again).`
              : `The parent role's project "${inheritedMissing}" was removed from Settings → Config → projects: pick a project here or on the parent role.`}
          </Placeholder>
        </Stack>
      );
    },
  });
}
