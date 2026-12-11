import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export {
  useCalendarAccess,
  type CalendarAccess,
} from "./internal/use-calendar-access";
export { CalendarGrantButton } from "./internal/calendar-grant-button";

export default {
  description:
    "The calendar scope on the shared Google connection, web half: useCalendarAccess() (granted / missing / disconnected, as a read) and CalendarGrantButton (the scope-grant popup), so a consumer never imports auth nor names the scope.",
} satisfies PluginDefinition;
