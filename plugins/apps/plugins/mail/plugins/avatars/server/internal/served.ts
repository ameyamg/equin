import { asc, desc, or, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import { isNoReplyAddress } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { Attachments } from "@plugins/infra/plugins/attachments/server";
import {
  MAIL_CONTACTS_MAX,
  mailAvatarAttachmentLinks,
  mailAvatars,
  mailContacts,
} from "../../core";
import { mailAvatarAttachments } from "./schema-attachments";
import { _mailAvatars, _mailContacts } from "./tables";

// The lookup-only `mail.avatars:rows`, from `mail_avatars` (its wire columns
// by name; `source_url` stays on the server). The change feed routes a
// resolved row to its one address's readers.
const mailAvatarsServed = serveCollection(mailAvatars, { from: _mailAvatars });

const linksServed = serveCollection(mailAvatarAttachmentLinks, {
  from: mailAvatarAttachments.table,
});

/** `%`, `_` and `\` taken literally in a LIKE pattern. */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// `mail.contacts`: the People directory's addresses matching a typed prefix.
// An index-less scan of a table a few thousand rows long (one row per
// contact address), re-read when a sync replaces it.
const mailContactsServed = serveValue(mailContacts, {
  source: "db",
  reads: {
    tables: [_mailContacts],
    reason:
      "the directory is replaced whole by each contacts sync, so any write may change any prefix's answer",
  },
  throttleMs: 2000,
  loader: async ({ prefix }) => {
    if (prefix === "") return { people: [] };
    const c = _mailContacts;
    const starts = `${likeLiteral(prefix)}%`;
    const rows = await db
      .select({ address: c.address, name: c.name, saved: c.saved })
      .from(c)
      .where(
        or(
          sql`${c.address} like ${starts}`,
          sql`lower(${c.name}) like ${starts}`,
          sql`lower(${c.name}) like ${`% ${likeLiteral(prefix)}%`}`,
        ),
      )
      .orderBy(desc(c.saved), asc(c.address))
      .limit(MAIL_CONTACTS_MAX * 3);
    return {
      people: rows
        .filter((r) => !isNoReplyAddress(r.address))
        .slice(0, MAIL_CONTACTS_MAX),
    };
  },
});

export const mailAvatarsContributions = [
  ...mailContactsServed.declare,
  ...mailAvatarsServed.declare,
  ...linksServed.declare,
  Attachments.Link({ link: mailAvatarAttachments, served: linksServed }),
];
