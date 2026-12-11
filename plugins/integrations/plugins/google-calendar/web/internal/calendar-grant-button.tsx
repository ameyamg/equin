import type { ReactElement } from "react";
import { GrantAccessButton } from "@plugins/auth/web";
import { CALENDAR_SCOPES } from "../../core";

/** Asks Google for the calendar scope on the connected account, in a popup (other granted scopes are kept). */
export function CalendarGrantButton({
  label = "Grant Google Calendar access",
  variant = "default",
}: {
  label?: string;
  variant?: "default" | "outline";
}): ReactElement {
  return (
    <GrantAccessButton
      providerId="google"
      scopes={[...CALENDAR_SCOPES]}
      label={label}
      variant={variant}
    />
  );
}
