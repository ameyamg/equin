import { describe, expect, it } from "bun:test";
import type { DataViewRowEntry } from "@plugins/primitives/plugins/data-view/core";
import type { MailThreadRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import { doneAllTarget, drawnThreads } from "./done-all";

const inbox = roleMailboxId("inbox");

function thread(
  id: string,
  over: Partial<Pick<MailThreadRow, "mailboxes" | "locked">> = {},
): MailThreadRow {
  return {
    id,
    mailboxes: [inbox],
    locked: false,
    ...over,
  } as unknown as MailThreadRow;
}

const row = (t: MailThreadRow): DataViewRowEntry<unknown> => ({
  row: t,
  key: t.id,
});

/** A bundle (fold) row over its loaded members, as data-view's fold-by builds it. */
function bundle(members: MailThreadRow[]): DataViewRowEntry<unknown> {
  return {
    row: members[0],
    key: "fold:bundle:code",
    children: members.map(row),
    foldGroup: {
      fieldId: "bundle",
      valueKey: "code",
      label: "Code",
      count: members.length,
      more: true,
      rows: members,
      head: members[0],
    },
  };
}

describe("a day's Done all marks only the rows drawn on their own", () => {
  it("a day's: its rows and the rows attached beneath them, never a bundle row nor its members", () => {
    const entries: DataViewRowEntry<unknown>[] = [
      row(thread("t1")),
      { ...row(thread("t2")), children: [row(thread("t2a"))] },
      bundle([thread("b1"), thread("b2")]),
    ];
    expect(drawnThreads(entries).map((t) => t.id)).toEqual(["t1", "t2", "t2a"]);
    expect(doneAllTarget(drawnThreads(entries))?.ids).toEqual([
      "t1",
      "t2",
      "t2a",
    ]);
  });

  it("leaves locked threads and threads already out of the Inbox, counting the locked", () => {
    const target = doneAllTarget([
      thread("a"),
      thread("p", { locked: true }),
      thread("done", { mailboxes: [] }),
    ]);
    expect(target).toEqual({ ids: ["a"], lockedKept: 1 });
  });

  it("offers nothing when nothing drawn is in the Inbox and unlocked", () => {
    expect(doneAllTarget([])).toBeNull();
    expect(doneAllTarget([thread("p", { locked: true })])).toBeNull();
  });
});
