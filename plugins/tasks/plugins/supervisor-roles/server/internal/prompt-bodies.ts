import type { ConfigValues } from "@plugins/config_v2/core";
import {
  fillPrompt,
  joinPrompts,
  type PromptText,
} from "@plugins/config_v2/plugins/prompts/core";
import { supervisorPromptConfig, type SupervisorRole } from "../../core";

/** The Supervisor roles section's title (the composer writes `## …`). */
export const SUPERVISOR_ROLES_HEADING = "Supervisor roles";

/** The Supervisor prompt section's title (the composer writes `## …`). */
export const SUPERVISOR_HEADING = "Supervisor";

export type SupervisorPromptValues = ConfigValues<
  (typeof supervisorPromptConfig)["fields"]
>;

/** What the Supervisor roles section lists of a role. */
type ListedRole = Pick<
  SupervisorRole,
  "name" | "id" | "description" | "parentRoleId"
>;

/**
 * The Supervisor roles section's body: the roles prompt filled with the
 * listed roles — one item each, name, id, description (its further lines
 * indented under the item), a sub-role nested under its parent when the
 * parent is listed too (else at the top level), in the order given.
 * Nothing when no role is listed.
 */
export function supervisorRolesBody(
  values: SupervisorPromptValues,
  listed: readonly ListedRole[],
): PromptText | null {
  if (listed.length === 0) return null;
  const ids = new Set<string>(listed.map((r) => r.id));
  const childrenOf = new Map<string | null, ListedRole[]>();
  for (const r of listed) {
    const parent =
      r.parentRoleId !== null && ids.has(r.parentRoleId)
        ? r.parentRoleId
        : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), r]);
  }
  const lines: string[] = [];
  const walk = (parent: string | null, depth: number) => {
    const indent = "  ".repeat(depth);
    for (const r of childrenOf.get(parent) ?? []) {
      // A multi-line description stays inside its list item.
      const description = r.description.trim().replace(/\n/g, `\n${indent}  `);
      lines.push(
        `${indent}- **${r.name}** (\`${r.id}\`)${description ? ` — ${description}` : ""}`,
      );
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return fillPrompt(supervisorPromptConfig, values, "rolesPrompt", {
    roles: lines.join("\n"),
  });
}

/**
 * The Supervisor section's body, from what applies to the root: a role
 * session reads which role it works for (the role session prompt), for a
 * sub-role which role it is under (the parent role prompt), and how it makes
 * sub-roles of its own (the sub-roles prompt); then the shared prompt, then —
 * for a root granted `decisions.open` — the decisions prompt filled with its
 * root task id. The sub-roles, shared and decisions prompts are read trimmed
 * (a blank one adds nothing). Nothing when none says anything.
 */
export function supervisorBody(
  values: SupervisorPromptValues,
  opts: {
    role: Pick<SupervisorRole, "name" | "id"> | null;
    /** The role's parent, for a sub-role's session; else `null`. */
    parentRole: Pick<SupervisorRole, "name" | "id"> | null;
    decisionsTaskId: string | null;
  },
): PromptText | null {
  const trimmed: SupervisorPromptValues = {
    ...values,
    prompt: values.prompt.trim(),
    decisionsPrompt: values.decisionsPrompt.trim(),
    subRolesPrompt: values.subRolesPrompt.trim(),
  };
  return joinPrompts([
    opts.role === null
      ? null
      : fillPrompt(supervisorPromptConfig, values, "roleSessionPrompt", {
          roleName: opts.role.name,
          roleId: opts.role.id,
        }),
    opts.role === null || opts.parentRole === null
      ? null
      : fillPrompt(supervisorPromptConfig, values, "parentRolePrompt", {
          parentRoleName: opts.parentRole.name,
          parentRoleId: opts.parentRole.id,
        }),
    opts.role === null
      ? null
      : fillPrompt(supervisorPromptConfig, trimmed, "subRolesPrompt", {}),
    fillPrompt(supervisorPromptConfig, trimmed, "prompt", {}),
    opts.decisionsTaskId === null
      ? null
      : fillPrompt(supervisorPromptConfig, trimmed, "decisionsPrompt", {
          taskId: opts.decisionsTaskId,
        }),
  ]);
}
