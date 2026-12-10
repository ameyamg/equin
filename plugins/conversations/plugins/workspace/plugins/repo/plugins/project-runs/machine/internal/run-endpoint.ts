import { getConfig } from "@plugins/config_v2/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import {
  findProject,
  projectsConfig,
} from "@plugins/conversations/plugins/workspace/core";
import { runProjectCommandEndpoint } from "../../core";
import { startProjectRun } from "./runs";

/** POST /api/projects/:project/commands/:command/run — a person's Run. */
export const handleRunProjectCommand = implementMachine(
  runProjectCommandEndpoint,
  async ({ params }) => {
    const project = findProject(
      getConfig(projectsConfig).projects,
      params.project,
    );
    if (!project)
      throw new HttpError(
        404,
        `No registered project "${params.project}" (Settings → Config → projects).`,
      );
    const started = await startProjectRun(
      {
        project,
        checkout: project.path,
        target: "main",
        purpose: "manual",
        command: params.command,
        attemptId: null,
        conversationId: null,
        // A person clicked it and is watching the Runs list.
        lane: "interactive",
      },
      { join: true },
    );
    if (started.kind === "refused") throw new HttpError(422, started.reason);
    return { runId: started.run.id, joined: started.kind === "joined" };
  },
);
