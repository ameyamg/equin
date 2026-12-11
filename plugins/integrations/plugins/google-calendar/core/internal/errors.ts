import type { GoogleApiRefusal } from "@plugins/integrations/plugins/google-api/core";

/** Google Calendar refused a call, in Google's words (status, reason, message, the activation link when the project has the Calendar API off). */
export class GoogleCalendarApiError extends Error {
  constructor(
    /** What was asked, in words ("events.insert"). */
    readonly what: string,
    readonly refusal: GoogleApiRefusal,
  ) {
    super(
      refusal.serviceDisabled !== null
        ? `Google Calendar refused ${what}: the ${refusal.serviceDisabled.title} is turned off in the Google Cloud project${refusal.serviceDisabled.activationUrl ? ` — turn it on at ${refusal.serviceDisabled.activationUrl}` : ""}`
        : `Google Calendar refused ${what} (HTTP ${refusal.status}${refusal.reason ? `, ${refusal.reason}` : ""}): ${refusal.message}`,
    );
    this.name = "GoogleCalendarApiError";
  }
}
