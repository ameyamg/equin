import { serveCollection } from "@plugins/network/plugins/live/server";
import { taskUserRequests } from "../../core";
import { tasksUserRequest } from "./tables";

// Each task's recorded user request, by task id.
export const taskUserRequestsServed = serveCollection(taskUserRequests, {
  from: tasksUserRequest,
});
