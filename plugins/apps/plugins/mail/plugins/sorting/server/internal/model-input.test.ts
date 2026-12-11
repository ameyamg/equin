import { describe, expect, test } from "bun:test";
import { z } from "zod";
import type {
  MessageContent,
  MessageFacts,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  localDate,
  MODEL_TEXT_MAX,
  messageLinks,
  messageBody,
  ModelAnswerSchema,
  modelMessage,
} from "./model-input";
import { ModelWhenSchema } from "../../core/internal/fact";
import { outcomeOf, type BatchItem } from "./stage2";

const body = (content: string) => ({ content, unknownCharset: null });

const messageText = (m: Parameters<typeof messageBody>[0]) =>
  messageBody(m).text;

describe("what the model reads of a message", () => {
  test("the text part without its quoted history or signature", () => {
    const text = messageText({
      text: body(
        "Hi,\nSee you Saturday.\n\nOn Mon, 1 Dec 2026 at 10:00, Bob <b@x.com> wrote:\n> earlier\n",
      ),
      html: null,
    });
    expect(text).toBe("Hi,\nSee you Saturday.");
    expect(
      messageText({ text: body("Body\n> quoted\nmore\n-- \nSig"), html: null }),
    ).toBe("Body\nmore");
  });
  test("the HTML's text when there is no text part, and capped", () => {
    expect(
      messageText({
        text: null,
        html: body(
          "<style>p{}</style><p>Your code is <b>123&nbsp;456</b></p><div>Valid 10 min</div>",
        ),
      }),
    ).toBe("Your code is 123 456\nValid 10 min");
    expect(
      messageText({ text: body("x".repeat(9_000)), html: null }).length,
    ).toBe(MODEL_TEXT_MAX);
  });
  test("with both versions: the text whole, then the lines only the HTML holds", () => {
    // Cal.com's booking: the date is only in its HTML (main, 2026-12-04).
    expect(
      messageBody({
        text: body(
          "Your event has been scheduled\n\nWhat:\nIntro call\n\nWhere:\nhttps://meet.google.com/abc\n",
        ),
        html: body(
          '<div style="display:none">Preheader</div><p>Your event has been scheduled</p><p>What</p><p>Intro call</p><p>When</p><p>Tuesday, December 8, 2026 | 12:00 - 12:30</p><p>Where</p><p>https://me<span>et.google.com/abc</span></p><p>Manage your email preferences</p><p>© 2026 Cal.com</p>',
        ),
      }),
    ).toEqual({
      text: "Your event has been scheduled\n\nWhat:\nIntro call\n\nWhere:\nhttps://meet.google.com/abc",
      alsoInHtml: "When\nTuesday, December 8, 2026 | 12:00 - 12:30",
    });
  });
  test("a placeholder text part: the HTML's content comes through", () => {
    expect(
      messageBody({
        text: body(
          "If you are reading this you need to update your email client",
        ),
        html: body("<p>Price: 8000€</p><p>From 18 January</p>"),
      }).alsoInHtml,
    ).toBe("Price: 8000€\nFrom 18 January");
  });
  test("nothing added when the HTML says what the text says, or only quotes", () => {
    expect(
      messageBody({
        text: body("Closed #1599.\n"),
        html: body(
          "<p>Closed #1599 .</p><p>Reply to this email directly, or unsubscribe.</p><blockquote>old quoted</blockquote>",
        ),
      }),
    ).toEqual({ text: "Closed #1599.", alsoInHtml: null });
  });
  test("the text first within the cap", () => {
    const both = messageBody({
      text: body("x".repeat(5_990)),
      html: body("<p>A line only the HTML has</p>"),
    });
    expect(both.text.length + (both.alsoInHtml ?? "").length).toBe(
      MODEL_TEXT_MAX,
    );
    expect(both.alsoInHtml).toBe("A line on…");
  });
  test("its https links, once each, in order", () => {
    expect(
      messageLinks({
        text: null,
        html: body(
          '<a href="https://ship.example/t?a=1&amp;b=2">Track <i>parcel</i></a> <a href="http://insecure.example">x</a> <a href=\'https://ship.example/t?a=1&b=2\'>again</a> <a href="mailto:x@y">m</a>',
        ),
      }),
    ).toEqual([
      { url: "https://ship.example/t?a=1&b=2", text: "Track parcel" },
    ]);
    expect(
      messageLinks({ text: body("see https://a.example/x)."), html: null }),
    ).toEqual([{ url: "https://a.example/x", text: "" }]);
  });
  test("a link written as words in the HTML is one too, after the anchors", () => {
    // Cal.com's HTML-only reminder: the call's link is plain text.
    expect(
      messageLinks({
        text: null,
        html: body(
          '<strong>Location: </strong>Google Meet https://meet.google.com/pqu-wpvp-anf<br><a href="https://cal.com/reschedule/x">Reschedule</a>',
        ),
      }),
    ).toEqual([
      { url: "https://cal.com/reschedule/x", text: "Reschedule" },
      { url: "https://meet.google.com/pqu-wpvp-anf", text: "" },
    ]);
  });
  test("its date as a clock face in the user's zone, with the weekday", () => {
    expect(localDate(new Date("2026-12-05T18:30:00Z"), "Europe/Paris")).toBe(
      "Sat 2026-12-05 19:30 (Europe/Paris)",
    );
  });
  test("whether it was sent to the user, and Gmail's tab", () => {
    const content = {
      id: "m",
      from: { name: "Ann", address: "ann@x.com" },
      to: [{ name: null, address: "team@x.com" }],
      cc: [{ name: null, address: "Me@Mine.com" }],
      subject: "Hi",
      date: new Date("2026-12-01T09:00:00Z"),
      text: body("hello https://a.example/"),
      html: null,
    } as unknown as MessageContent;
    const facts = {
      mailboxes: ["role:inbox", "CATEGORY_PERSONAL"],
      from: null,
      list: {
        unsubscribe: null,
        unsubscribePost: null,
        listId: null,
        autoSubmitted: null,
        precedence: null,
      },
    } as unknown as MessageFacts;
    const { message, links } = modelMessage("m1", content, facts, {
      me: "me@mine.com",
      zone: "UTC",
      bundleDecided: null,
    });
    expect(message.addressed).toBe("cc");
    expect(message.from).toBe("Ann <ann@x.com>");
    expect(message.gmailCategory).toBe("CATEGORY_PERSONAL");
    expect(message.links).toEqual([{ n: 1, text: "", host: "a.example" }]);
    expect(links).toHaveLength(1);
  });
});

describe("an answer as the sort it writes", () => {
  const it = {
    sort: {
      accountId: "a",
      messageId: "m",
      threadId: "t",
      bundleDecided: null,
      senderKey: null,
      by: null,
      attempts: 0,
    },
    message: {} as BatchItem["message"],
    links: [],
    sentAt: new Date("2026-12-02T21:53:26Z"),
  } satisfies BatchItem;
  test("a code's validity counts from the message's date and is how long it needs you, whatever the model said", () => {
    // The real Binance mail (2026-12-02): "The verification code will
    // expire after 30 minutes." Answered as a dateless clock face, it was
    // stored as expired at midnight and never shown; and needs came back
    // false for 2 of 5 identical codes.
    const o = outcomeOf(
      it,
      {
        ref: "m1",
        bundle: "account",
        needs: false,
        fact: { kind: "code", code: "539327", validMinutes: 30 },
        links: [],
        journey: null,
      },
      "Europe/Paris",
    );
    expect(o).toEqual({
      ok: true,
      bundle: "account",
      needs: true,
      fact: {
        kind: "code",
        code: "539327",
        expiresAt: "2026-12-02T22:23:26.000Z",
      },
      links: [],
      needsUntil: new Date("2026-12-02T22:23:26.000Z"),
      journey: null,
    });
  });
  test("a code with no stated validity keeps the model's needs, with no end", () => {
    const o = outcomeOf(
      it,
      {
        ref: "m1",
        bundle: "account",
        needs: false,
        fact: { kind: "code", code: "123456" },
        links: [],
        journey: null,
      },
      "Europe/Paris",
    );
    expect(o).toMatchObject({
      ok: true,
      needs: false,
      fact: { kind: "code", code: "123456" },
      needsUntil: null,
    });
  });
  test("an offset the mail names wins; a time that is no instant is unusable; no answer is unusable", () => {
    const at = (when: { date: string; time?: string; offset?: string }) =>
      outcomeOf(
        it,
        {
          ref: "m1",
          bundle: "going-out",
          needs: true,
          fact: { kind: "deadline", title: "Sign", dueAt: when },
          links: [],
          journey: null,
        },
        "Europe/Paris",
      );
    const ny = at({ date: "2026-12-05", time: "19:30", offset: "-05:00" });
    expect(ny.ok && ny.fact).toEqual({
      kind: "deadline",
      title: "Sign",
      dueAt: "2026-12-06T00:30:00.000Z",
    });
    expect(at({ date: "2026-13-05" }).ok).toBe(false);
    expect(at({ date: "2026-04-31" }).ok).toBe(false);
    // No offset: the user's own zone.
    const paris = at({ date: "2026-12-05", time: "19:30" });
    expect(paris.ok && paris.fact).toMatchObject({
      dueAt: "2026-12-05T18:30:00.000Z",
    });
    expect(outcomeOf(it, undefined, "UTC").ok).toBe(false);
  });
  test("a zone's name has no spelling in the answer: only a UTC offset", () => {
    // The real Inbox's AfrikaBurn mail ("12pm SAST") came back as zone
    // "SAST", which no time-zone database reads: unusable on every try.
    const when = (offset: string) =>
      ModelWhenSchema.safeParse({ date: "2026-11-25", time: "12:00", offset })
        .success;
    expect(when("+02:00")).toBe(true);
    expect(when("-05:00")).toBe(true);
    for (const bad of ["SAST", "Africa/Johannesburg", "UTC", "+2", "+15:00"])
      expect(when(bad)).toBe(false);
    // The pattern reaches the schema Claude Code holds the model to.
    expect(JSON.stringify(z.toJSONSchema(ModelAnswerSchema))).toContain(
      "(0\\\\d|1[0-4]):[0-5]",
    );
  });
});
