import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { partialMessageServed } from "./internal/partial-message";
import { handleCreate } from "./internal/handle-create";
import {
  handleInterrupt,
  handleInterruptWriting,
} from "./internal/handle-interrupt";
import { handleSetEffort } from "./internal/handle-set-effort";
import { handlePostTurn } from "./internal/handle-post-turn";
import { handleRetryTurn } from "./internal/handle-retry-turn";
import { handleStop } from "./internal/handle-stop";
import { handleWithdrawTurn } from "./internal/handle-withdraw-turn";
import {
  createConversation,
  interruptConversationTurn,
  interruptConversationWriting,
  postConversationTurn,
  retryConversationTurn,
  setConversationEffort,
  stopConversation,
  withdrawConversationTurn,
} from "../core/endpoints";

export default {
  description:
    "The conversations domain's desktop half: the conversations.partial-message live value — the text the agent is writing, held in memory while a page watches, from the conversation's runtime (watchPartial). And the endpoints that drive an agent, each declared needsMachine: launching a conversation, sending a turn (and retrying or withdrawing a failed one), interrupting the running turn so a queued message starts now (or only while the agent is still writing the message the page saw — a spoken turn's, never a running tool), changing how much the running agent thinks (live, without a restart), and stopping it.",
  httpRoutes: {
    [createConversation.route]: handleCreate,
    [postConversationTurn.route]: handlePostTurn,
    [retryConversationTurn.route]: handleRetryTurn,
    [withdrawConversationTurn.route]: handleWithdrawTurn,
    [interruptConversationTurn.route]: handleInterrupt,
    [interruptConversationWriting.route]: handleInterruptWriting,
    [stopConversation.route]: handleStop,
    [setConversationEffort.route]: handleSetEffort,
  },
  contributions: [...partialMessageServed.declare],
} satisfies MachinePluginDefinition;
