import { missingScopes, useAccountStatus } from "@plugins/auth/web";
import {
  mapResource,
  type ResourceResult,
  type ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { CALENDAR_SCOPES } from "../../core";

/** Whether the Google connection carries the calendar scope: `granted`, `missing` (grant it), or no Google account (`disconnected`). */
export type CalendarAccess = "granted" | "missing" | "disconnected";

/** The calendar scope on the shared Google connection, as a read (loading and failure are states). */
export function useCalendarAccess():
  ResourceResult<CalendarAccess> | ResourceUnavailable {
  return mapResource(useAccountStatus("google"), (account) => {
    if (account === null || !account.connected) return "disconnected";
    return missingScopes([...CALENDAR_SCOPES], account.scopes).length === 0
      ? "granted"
      : "missing";
  });
}
