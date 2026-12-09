import { defineItemActions } from "@plugins/primitives/plugins/data-view/web";
import type { MailParcelRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";

/** Deliveries' row actions (the hover cluster): Hide. */
export const DeliveriesItemActions = defineItemActions<MailParcelRow>();
