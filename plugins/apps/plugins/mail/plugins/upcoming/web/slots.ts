import { defineItemActions } from "@plugins/primitives/plugins/data-view/web";
import type { MailUpcomingRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";

/** Upcoming's row actions (the hover cluster): Hide. */
export const UpcomingItemActions = defineItemActions<MailUpcomingRow>();
