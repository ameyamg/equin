import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";

export {
  createCalendarClient,
  type CalendarClient,
  type CalendarClientOptions,
  type InsertedCalendarEvent,
} from "./internal/client";
export { getCalendarToken, type CalendarTokenResult } from "./internal/token";

export default {
  description:
    "Google Calendar API client over the user's own Google connection: createCalendarClient({ accessToken }) — insertEvent (on the primary calendar, with its source link) and deleteEvent, a refusal a GoogleCalendarApiError (with the activation link when the project has the Calendar API off); getCalendarToken brokers the calendar.events.owned scope.",
} satisfies ServerPluginDefinition;
