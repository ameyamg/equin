import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { parseSavedSymbolName } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import { SupervisorEventStream } from "@plugins/tasks/plugins/background-supervisors/plugins/events/server";
import { publishSupervisorEvent } from "@plugins/tasks/plugins/background-supervisors/plugins/events/machine";
import {
  MISSING_RENDERER_KINDS,
  MISSING_RENDERERS_STREAM,
  reportMissingRenderer,
} from "../../core";

export const missingRenderersStream = SupervisorEventStream({
  id: MISSING_RENDERERS_STREAM,
  label: "Missing renderers",
  icon: parseSavedSymbolName("auto-awesome"),
  description:
    "Transcript rows that fall back to raw JSON: tools, events and attachments no renderer draws",
  kinds: () => MISSING_RENDERER_KINDS,
});

/**
 * One row seen falling back: an event keyed by its kind and dispatch key, so
 * every sighting of one tool folds into one line of the role's next message.
 * Nobody waits on it — the row still shows, as raw JSON.
 */
export const handleReportMissingRenderer = implementMachine(
  reportMissingRenderer,
  async ({ body }) => {
    await publishSupervisorEvent({
      stream: MISSING_RENDERERS_STREAM,
      key: `${body.kind}:${body.key}`,
      kind: body.kind,
      title: `No renderer for ${body.key}`,
      ref: body.conversationId,
      waited: false,
    });
  },
);
