import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  interruptConversationTurn,
  interruptConversationWriting,
} from "../../core/endpoints";
import { interruptConversation } from "../../server/internal/runtime";
import { isWritingMessage } from "./partial-message";

async function interrupt(id: string): Promise<void> {
  try {
    await interruptConversation(id);
  } catch (err) {
    if (err instanceof Error && err.message.includes("not found")) {
      throw new HttpError(404, "Not found");
    }
    throw err;
  }
}

export const handleInterrupt = implementMachine(
  interruptConversationTurn,
  async ({ params }) => {
    await interrupt(params.id);
    return { ok: true as const };
  },
);

export const handleInterruptWriting = implementMachine(
  interruptConversationWriting,
  async ({ params, body }) => {
    if (!isWritingMessage(params.id, body.messageId)) {
      return { interrupted: false };
    }
    await interrupt(params.id);
    return { interrupted: true };
  },
);
