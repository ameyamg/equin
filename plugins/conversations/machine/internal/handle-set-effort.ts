import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { setConversationEffort } from "../../core/endpoints";
import { setConversationLiveEffort } from "../../server/internal/runtime";

export const handleSetEffort = implementMachine(
  setConversationEffort,
  async ({ params, body }) => {
    const outcome = await setConversationLiveEffort(params.id, body.level);
    if (outcome === null) throw new HttpError(404, "Not found");
    return { outcome };
  },
);
