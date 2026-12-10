import { SystemPrompt } from "@plugins/conversations/plugins/system-prompt/server";
import { getConfig } from "@plugins/config_v2/server";
import {
  conversationMandate,
  grantOf,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { tasksFile } from "@plugins/tasks/plugins/tasks-core/core";
import { decisionsOpen } from "@plugins/tasks/plugins/decisions/plugins/capability/core";
import { mandateIsKindOf } from "@plugins/tasks/plugins/orchestration/plugins/mandate/plugins/definitions/server";
import {
  subSupervisorMandate,
  supervisorMandate,
} from "@plugins/tasks/plugins/mandate-presets/core";
import { getTask } from "@plugins/tasks/plugins/tasks-core/server";
import { workspaceOfConversation } from "@plugins/conversations/plugins/workspace/server";
import {
  roleSharesProject,
  supervisorPromptConfig,
  backgroundSupervisorMandate,
  LEGACY_LISTING_SECTION_ID,
  type BackgroundSupervisor,
} from "../../core";
import type { PromptText } from "@plugins/config_v2/plugins/prompts/core";
import {
  SUPERVISOR_HEADING,
  BACKGROUND_SUPERVISORS_HEADING,
  supervisorBody,
  backgroundSupervisorsBody,
} from "./prompt-bodies";
import {
  getBackgroundSupervisor,
  listBackgroundSupervisors,
  supervisorOfTask,
} from "./roles";

/**
 * The listed roles working on the conversation's project, for an agent whose
 * mandate lets it file into a backlog (`tasks.file` with `backlog`): an agent
 * in an external repository sees only that project's roles, an equin agent
 * none of theirs. Nothing when no such role is listed.
 */
export async function renderBackgroundSupervisors(
  conversationId: string,
): Promise<PromptText | null> {
  const grant = await grantOf(tasksFile, conversationId);
  if (grant?.backlog !== true) return null;
  const roles = await listBackgroundSupervisors();
  const { spec } = await workspaceOfConversation(conversationId);
  return backgroundSupervisorsBody(
    getConfig(supervisorPromptConfig),
    roles.filter((r) => r.listed && roleSharesProject(r, spec)),
  );
}

/**
 * The Supervisor section, for the conversation at the ROOT of a supervisor
 * mandate (an ad-hoc supervisor, or a role's session) — never a worker below
 * it (see {@link supervisorBody}).
 */
export async function renderSupervisorPrompt(
  conversationId: string,
): Promise<PromptText | null> {
  const mandate = await conversationMandate(conversationId);
  if (mandate.kind === "none" || mandate.at !== "root") return null;
  if (!mandateIsKindOf(mandate.mandateId, supervisorMandate)) return null;
  let role: BackgroundSupervisor | null = null;
  if (mandate.mandateId === backgroundSupervisorMandate.id) {
    const roleId = await supervisorOfTask(mandate.rootTaskId);
    role = roleId === null ? null : await getBackgroundSupervisor(roleId);
    if (role === null)
      throw new Error(
        `Task ${mandate.rootTaskId} states the background-supervisor mandate but owns no existing background supervisor.`,
      );
  }
  let parentTaskId: string | null = null;
  if (mandate.mandateId === subSupervisorMandate.id) {
    const root = await getTask(mandate.rootTaskId);
    parentTaskId = root?.folderId ?? null;
    if (parentTaskId === null)
      throw new Error(
        `Task ${mandate.rootTaskId} states the sub-supervisor mandate but has no parent task.`,
      );
  }
  const decisions = (await grantOf(decisionsOpen, conversationId)) === true;
  return supervisorBody(getConfig(supervisorPromptConfig), {
    role,
    parentTaskId,
    decisionsTaskId: decisions ? mandate.rootTaskId : null,
  });
}

/** The Background supervisors section's id — what the listing notice re-sends. */
export const BACKGROUND_SUPERVISORS_SECTION_ID = LEGACY_LISTING_SECTION_ID;

export const backgroundSupervisorsSection = SystemPrompt.Section({
  id: BACKGROUND_SUPERVISORS_SECTION_ID,
  label: "Background supervisors",
  heading: BACKGROUND_SUPERVISORS_HEADING,
  followsMandate: true,
  render: renderBackgroundSupervisors,
});

export const supervisorPromptSection = SystemPrompt.Section({
  id: "supervisor-prompt",
  label: "Supervisor prompt",
  heading: SUPERVISOR_HEADING,
  followsMandate: true,
  render: renderSupervisorPrompt,
});
