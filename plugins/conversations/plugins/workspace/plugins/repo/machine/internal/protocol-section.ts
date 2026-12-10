import { SystemPrompt } from "@plugins/conversations/plugins/system-prompt/server";
import type { PromptText } from "@plugins/config_v2/plugins/prompts/core";
import { renderConfigPrompt } from "@plugins/config_v2/plugins/prompts/server";
import { findWorkspaceOfConversation } from "@plugins/conversations/plugins/workspace/server";
import {
  commandLine,
  PROJECT_FILE,
  projectProtocolPromptsConfig,
  RESULT_ENV,
} from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";
import {
  projectOf,
  readProjectFile,
  runProjectCommandTool,
} from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/machine";
import { landTool } from "./land-tool";

/** The commands a checkout's manifest declares, in a sentence — or why none can be read. */
async function declaredCommands(checkout: string): Promise<string> {
  const file = await readProjectFile(checkout);
  if (file.kind === "missing")
    return `none — the repository has no ${PROJECT_FILE} yet, so nothing can be run or landed until it declares a \`check\``;
  if (file.kind === "invalid")
    return `none readable — ${PROJECT_FILE} is invalid (${file.reason})`;
  return Object.entries(file.manifest.commands)
    .map(([name, cmd]) => `\`${name}\` (${commandLine(cmd)})`)
    .join(", ");
}

/**
 * §7 of the foreign-project protocol: an agent in a `repo` workspace loads
 * the repository's own CLAUDE.md, never equin's, so how equin runs the
 * project's commands reaches it here — the manifest's shape, the commands its
 * checkout declares at spawn, the run tool, the `$EQUIN_RESULT` contract and
 * the land. Nothing for any other workspace.
 */
async function renderProjectProtocol(
  conversationId: string,
): Promise<PromptText | null> {
  const found = await findWorkspaceOfConversation(conversationId);
  if (!found.found) return null;
  const { path, spec } = found.workspace;
  if (spec.kind !== "repo") return null;
  const project = projectOf(spec.project);
  return renderConfigPrompt(projectProtocolPromptsConfig, "protocol", {
    project: project.name,
    checkout: path,
    projectFile: PROJECT_FILE,
    commands: await declaredCommands(path),
    resultEnv: RESULT_ENV,
    runTool: runProjectCommandTool.toolName,
    landTool: landTool.toolName,
  });
}

export const projectProtocolSection = SystemPrompt.Section({
  id: "project-protocol",
  label: "Project protocol",
  heading: "Project protocol",
  followsMandate: false,
  render: (conversationId) => renderProjectProtocol(conversationId),
});
