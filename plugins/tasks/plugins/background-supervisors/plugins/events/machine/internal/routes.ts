import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { getBackgroundSupervisor } from "@plugins/tasks/plugins/background-supervisors/server";
import { flushRoleEvents as flushRoleEventsEndpoint } from "../../core";
import { flushRoleEvents } from "./deliver";

export const handleFlushRoleEvents = implementMachine(
  flushRoleEventsEndpoint,
  async ({ params }) => {
    if (!(await getBackgroundSupervisor(params.id)))
      throw new HttpError(404, `No background supervisor "${params.id}".`);
    await flushRoleEvents(params.id, "now");
  },
);
