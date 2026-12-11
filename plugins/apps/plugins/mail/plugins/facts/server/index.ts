import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { addMailFactToCalendar, removeMailFactFromCalendar } from "../core";
import { addFactToCalendar, removeFactFromCalendar } from "./internal/calendar";

export default {
  description:
    "Mail's facts, server half: POST /api/mail/facts/calendar — a card's invitation, booking or deadline created in one click as an event on the user's primary Google calendar (the fact read from the message's sort, the thread in equin as the event's source, the email's Gmail link in its description) — and its Undo, POST /api/mail/facts/calendar/remove.",
  httpRoutes: {
    [addMailFactToCalendar.route]: implement(
      addMailFactToCalendar,
      async ({ body }) => addFactToCalendar(body),
    ),
    [removeMailFactFromCalendar.route]: implement(
      removeMailFactFromCalendar,
      async ({ body }) => {
        await removeFactFromCalendar(body.eventId);
      },
    ),
  },
} satisfies ServerPluginDefinition;
