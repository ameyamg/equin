import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@plugins/database/server";
import { executeRows } from "@plugins/database/plugins/sql-rows/core";
import { isNoReplyAddress } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { MAIL_CORRESPONDENTS_MAX, type MailCorrespondent } from "../../core";
import { _mailThreads } from "./tables";

/** `%`, `_` and `\` taken literally in a LIKE pattern. */
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The people an account's cached summaries name (each thread's participants
 * and recipients) whose address, or a word of whose name, starts with
 * `prefix` (already lowercased): the people the account wrote to first
 * (in the most threads the account sent a message in — as Gmail ranks; by
 * thread count alone, newsletters led), then the most threads, then the
 * most recent. The account's own address and automated (no-reply) addresses are
 * left out — nobody writes to them. One scan of the account's summaries
 * (8 ms over 2.6k threads on main, 2026-12-09; the summary cap bounds it).
 */
export async function correspondents(
  db: Db,
  accountId: string,
  me: string,
  prefix: string,
): Promise<MailCorrespondent[]> {
  const starts = `${likeLiteral(prefix)}%`;
  const word = `% ${likeLiteral(prefix)}%`;
  const rows = await executeRows(db, {
    row: z.object({
      address: z.string(),
      name: z.string().nullable(),
      written: z.coerce.number(),
      threads: z.coerce.number(),
    }),
    query: sql`
      with named as (
        select distinct on (t.thread_id, lower(e->>'address'))
          lower(e->>'address') as address,
          nullif(e->>'name', '') as name,
          t.last_message_at as at,
          exists (
            select 1 from jsonb_array_elements(t.summary->'messages') m
            where lower(m->'from'->>'address') = ${me.toLowerCase()}
          ) as wrote
        from ${_mailThreads} t,
          jsonb_array_elements(
            (t.summary->'participants') || (t.summary->'recipients')
          ) e
        where t.account_id = ${accountId}
          and e->>'address' like '%@%'
          and lower(e->>'address') <> ${me.toLowerCase()}
          and (
            lower(e->>'address') like ${starts}
            or lower(e->>'name') like ${starts}
            or lower(e->>'name') like ${word}
          )
        order by t.thread_id, lower(e->>'address'), (e->>'name') is null
      )
      select address,
        (array_agg(name order by at desc) filter (where name is not null))[1] as name,
        count(*) filter (where wrote) as written,
        count(*) as threads
      from named
      group by address
      order by count(*) filter (where wrote) desc, count(*) desc, max(at) desc
      limit ${MAIL_CORRESPONDENTS_MAX * 3}`,
  });
  return rows
    .filter((r) => !isNoReplyAddress(r.address))
    .slice(0, MAIL_CORRESPONDENTS_MAX);
}
