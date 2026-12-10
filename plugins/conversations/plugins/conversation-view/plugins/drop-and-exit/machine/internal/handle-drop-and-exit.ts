import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { deleteConversation } from "@plugins/conversations/server";
import {
  getConversation,
  markConversationClosed,
} from "@plugins/tasks/plugins/tasks-core/server";
import { dropAndExit } from "../../shared/endpoints";
import { settleTaskOnExit } from "../../server/internal/settle-task-on-exit";

export const handleDropAndExit = implementMachine(
  dropAndExit,
  async ({ params }) => {
    const { id } = params;

    const conversation = await getConversation(id);
    if (!conversation) {
      throw new HttpError(404, "Conversation not found");
    }

    // The user chose Drop from the exit menu: anything not yet in `main` drops.
    const { settled, equinMainSha } = await settleTaskOnExit(
      conversation,
      "drop-and-close",
    );

    // The ledger pull covers the `main` the decision just read from git.
    await markConversationClosed(id, { mainSha: equinMainSha });
    await deleteConversation(id);

    return { ok: true, dropped: settled === "dropped" };
  },
);
