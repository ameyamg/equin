import { describe, expect, test } from "bun:test";
import { GoogleCalendarApiError } from "../../core";
import { createCalendarClient } from "./client";

type Call = { url: string; init: RequestInit };

/** What Google answers: a JSON body. */
function answer(body: unknown, init: { status?: number } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json" },
  });
}

function client(answers: Response[]) {
  const calls: Call[] = [];
  const tokens: (string | undefined)[] = [];
  const c = createCalendarClient({
    accessToken: async (o) => {
      tokens.push(o?.refused);
      return o?.refused ? "fresh" : "stale";
    },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = answers.shift();
      if (!next) throw new Error("no answer left");
      return next;
    },
  });
  return { c, calls, tokens };
}

const EVENT = {
  title: "Show",
  span: {
    kind: "instants" as const,
    start: new Date("2026-12-11T18:00:00Z"),
    end: new Date("2026-12-11T19:00:00Z"),
  },
  source: { title: "Show — equin Mail", url: "http://equin.localhost/mail" },
};

describe("createCalendarClient", () => {
  test("insert posts the event and reads its id and link", async () => {
    const { c, calls } = client([
      answer({
        id: "ev1",
        htmlLink: "https://www.google.com/calendar/event?eid=x",
        status: "confirmed",
      }),
    ]);
    expect(await c.insertEvent(EVENT)).toEqual({
      id: "ev1",
      htmlLink: "https://www.google.com/calendar/event?eid=x",
    });
    expect(calls[0]!.url).toBe(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    );
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(calls[0]!.init.body as string).source).toEqual(
      EVENT.source,
    );
  });

  test("a 401 is sent once more with a refreshed token", async () => {
    const { c, calls, tokens } = client([
      new Response("", { status: 401 }),
      answer({ id: "ev1", htmlLink: "https://www.google.com/e" }),
    ]);
    await c.insertEvent(EVENT);
    expect(tokens).toEqual([undefined, "stale"]);
    expect(
      (calls[1]!.init.headers as Record<string, string>).Authorization,
    ).toBe("Bearer fresh");
  });

  test("a disabled Calendar API is a refusal naming its activation link", async () => {
    const { c } = client([
      answer(
        {
          error: {
            code: 403,
            message: "Calendar API has not been used",
            details: [
              {
                reason: "SERVICE_DISABLED",
                metadata: {
                  service: "calendar-json.googleapis.com",
                  serviceTitle: "Google Calendar API",
                  activationUrl: "https://console.developers.google.com/x",
                },
              },
            ],
          },
        },
        { status: 403 },
      ),
    ]);
    const err = await c.insertEvent(EVENT).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GoogleCalendarApiError);
    expect((err as GoogleCalendarApiError).message).toContain(
      "https://console.developers.google.com/x",
    );
  });

  test("deleting an event already gone is done", async () => {
    const { c, calls } = client([new Response("", { status: 410 })]);
    await c.deleteEvent("ev 1");
    expect(calls[0]!.url).toEndWith("/events/ev%201");
    expect(calls[0]!.init.method).toBe("DELETE");
  });
});
