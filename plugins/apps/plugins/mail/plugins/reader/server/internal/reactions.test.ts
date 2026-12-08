import { describe, expect, test } from "bun:test";
import type { SourceMessage } from "./message";
import { foldReactions } from "./reactions";

function msg(id: string, over: Partial<SourceMessage> = {}): SourceMessage {
  return {
    id,
    from: { name: id, address: `${id}@example.com` },
    to: [],
    cc: [],
    replyTo: [],
    sender: null,
    listPost: null,
    signedBy: [],
    subject: "s",
    date: new Date("2026-12-05T10:00:00Z"),
    unread: false,
    starred: false,
    isDraft: false,
    mailboxes: [],
    text: null,
    html: null,
    rfc822MessageId: `<${id}@x>`,
    inReplyTo: null,
    reaction: null,
    attachments: [],
    ...over,
  };
}

describe("foldReactions", () => {
  test("a reaction to a message of the thread is folded onto it", () => {
    const out = foldReactions([
      msg("a"),
      msg("b", { inReplyTo: "<a@x>" }),
      msg("r", { inReplyTo: "<b@x>", reaction: { emoji: "❤️" } }),
    ]);
    expect(out.map((f) => f.message.id)).toEqual(["a", "b"]);
    expect(out[0]!.reactions).toEqual([]);
    expect(out[1]!.reactions).toEqual([
      {
        emoji: "❤️",
        from: { name: "r", address: "r@example.com" },
        date: "2026-12-05T10:00:00.000Z",
      },
    ]);
  });

  test("a reaction to a message not in the thread stays a message", () => {
    const out = foldReactions([
      msg("a"),
      msg("r", { inReplyTo: "<gone@x>", reaction: { emoji: "👍" } }),
    ]);
    expect(out.map((f) => f.message.id)).toEqual(["a", "r"]);
    expect(out.every((f) => f.reactions.length === 0)).toBe(true);
  });

  test("a reaction is never folded onto another reaction", () => {
    const out = foldReactions([
      msg("r1", { inReplyTo: "<none@x>", reaction: { emoji: "👍" } }),
      msg("r2", { inReplyTo: "<r1@x>", reaction: { emoji: "😂" } }),
    ]);
    expect(out.map((f) => f.message.id)).toEqual(["r1", "r2"]);
  });
});
