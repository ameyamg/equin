import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { projectRunIdKind } from "./id-kind";

export const RunProjectCommandResponseSchema = z.object({
  runId: projectRunIdKind.schema,
  /**
   * The same command was already running on the project's main: this is
   * that run, joined — not a second one.
   */
  joined: z.boolean(),
});
export type RunProjectCommandResponse = z.infer<
  typeof RunProjectCommandResponseSchema
>;

/**
 * A person's Run: run the declared command `:command` of the registered
 * project `:project` in the project's own checkout (its main), on the
 * interactive lane, as a `manual` run. Answers at once with the run (the
 * Runs list shows it live); the same command already running there is
 * joined. 404 for an unknown project, 422 when the checkout's manifest is
 * missing, invalid or does not declare the command. A run on main that
 * fails files a `project-run-failed` report sent to the project's role; one
 * that passes closes it.
 */
export const runProjectCommandEndpoint = defineEndpoint({
  route: "POST /api/projects/:project/commands/:command/run",
  response: RunProjectCommandResponseSchema,
  needsMachine: { feature: "Running a project's command" },
});
