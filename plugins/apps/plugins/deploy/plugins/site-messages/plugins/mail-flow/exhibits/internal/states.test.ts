import { ownFailure } from "@plugins/shell/plugins/health-report/web";
import { describe, expect, test } from "bun:test";
import {
  emailFlow,
  type EmailHopEntry,
  type EmailHopStatus,
} from "@plugins/apps/plugins/mail/plugins/health/core";
import { siteMailHops } from "../../core";
import { factsOf, NOW, type EmailState } from "./states";

const clock = (iso: string) => iso.slice(11, 16);

/** The Mail app's step in each state, as the cache's verdict gives it. */
function mailapp(state: EmailState): EmailHopStatus {
  return state === "disconnected"
    ? { level: "critical", note: "Gmail access revoked" }
    : { level: "ok", note: "synced", summary: "synced" };
}

function flowOf(state: EmailState) {
  const f = factsOf(state);
  const { hops, lead } = siteMailHops(f.site, f.mail, NOW, clock);
  const entries: EmailHopEntry[] = [
    ...Object.entries(hops).map(([hop, status]) => ({
      hop: hop as EmailHopEntry["hop"],
      name: hop,
      status,
    })),
    { hop: "mailapp", name: "mailapp", status: mailapp(state) },
  ];
  return { flow: emailFlow(entries), hops, lead };
}

const levels = (state: EmailState) =>
  Object.fromEntries(
    flowOf(state).flow.steps.map((s) => [s.hop, s.status.level]),
  );
const focus = (state: EmailState) =>
  flowOf(state).flow.steps.find((s) => s.focus)?.hop ?? null;

// The prototype's states (proto-1796061481-ghcf57?direction=flow), from facts.
describe("the Email row from the site's facts", () => {
  test("ok: green throughout, the round trip vouches", () => {
    const { flow, lead } = flowOf("ok");
    expect(flow.status).toEqual({
      state: "ok",
      summary: "Mail check in Inbox · 38 s round trip · 16:12",
    });
    expect(flow.steps.every((s) => s.passed)).toBe(true);
    expect(lead).toBe("sent 16:12, seen 16:12");
  });

  test("spam: Gmail needs attention", () => {
    expect(focus("spam")).toBe("gmail");
    expect(flowOf("spam").flow.status).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "Mail to hello@equin.ai lands in Gmail's Spam",
    });
  });

  test("bounced: the routing rule is the cause; Gmail never reached", () => {
    expect(levels("bounced")).toEqual({
      site: "attention",
      resend: "critical",
      mx: "ok",
      routing: "critical",
      gmail: "unknown",
      mailapp: "ok",
    });
    expect(focus("bounced")).toBe("routing");
    expect(flowOf("bounced").flow.impacts).toEqual([
      "1 visitor message not notified · since 15:10",
    ]);
  });

  test("suppressed: Resend is the cause", () => {
    expect(focus("suppressed")).toBe("resend");
    expect(flowOf("suppressed").flow.status.summary).toBe(
      "hello@equin.ai is on Resend's suppression list: nothing is sent to it",
    );
  });

  test("missing: the MX points at Namecheap; routing skipped; Gmail missing", () => {
    expect(levels("missing")).toEqual({
      site: "ok",
      resend: "ok",
      mx: "critical",
      routing: "unknown",
      gmail: "unknown",
      mailapp: "ok",
    });
    expect(focus("missing")).toBe("mx");
  });

  test("disconnected: Gmail can't be checked, never green; the Mail app is the cause", () => {
    expect(levels("disconnected").gmail).toBe("unknown");
    expect(focus("disconnected")).toBe("mailapp");
  });

  test("delayed: Resend retrying; the in-flight check is not missing", () => {
    expect(levels("delayed")).toEqual({
      site: "attention",
      resend: "attention",
      mx: "ok",
      routing: "ok",
      gmail: "ok",
      mailapp: "ok",
    });
    expect(focus("delayed")).toBe("resend");
  });
});

describe("time moves the steps", () => {
  test("a check in flight is pending, then missing at its deadline", () => {
    // The path all green but for the check itself: nothing upstream explains it.
    const f = factsOf("ok");
    const site = { ...f.site } as Extract<typeof f.site, { kind: "site" }>;
    const fresh = {
      ...site.canaries[0]!,
      createdAt: new Date(NOW - 60_000).toISOString(),
      sentAt: new Date(NOW - 60_000).toISOString(),
      arrival: null,
    };
    const inFlight = { ...site, canaries: [fresh] };
    const before = siteMailHops(inFlight, f.mail, NOW, clock);
    expect(before.hops.gmail).toEqual({ level: "pending" });
    expect(before.nextChangeAt).toBe(NOW - 60_000 + 15 * 60_000);
    const after = siteMailHops(inFlight, f.mail, before.nextChangeAt!, clock);
    expect(after.hops.gmail.level).toBe("critical");
  });

  test("a delay past 2 h turns red", () => {
    const f = factsOf("delayed");
    const later = NOW + 2 * 60 * 60_000;
    expect(siteMailHops(f.site, f.mail, later, clock).hops.resend.level).toBe(
      "critical",
    );
  });

  test("no mail check for over 4 h 45: the site stopped checking", () => {
    const f = factsOf("ok");
    const later = NOW + 5 * 60 * 60_000;
    expect(siteMailHops(f.site, f.mail, later, clock).hops.site.level).toBe(
      "attention",
    );
  });

  test("no site: every step absent", () => {
    const { hops } = siteMailHops(
      { kind: "none" },
      { kind: "pending" },
      NOW,
      clock,
    );
    expect(Object.values(hops).every((h) => h.level === "absent")).toBe(true);
  });

  test("the rule forwards elsewhere than the Mail app's account: Gmail unknown, not missing", () => {
    const f = factsOf("missing");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const r = site.routing!;
    const elsewhere = {
      ...site,
      routing: {
        ...r,
        mx:
          factsOf("ok").site.kind === "site"
            ? (factsOf("ok").site as typeof site).routing!.mx
            : r.mx,
        cloudflare: {
          kind: "read" as const,
          zoneId: "z",
          enabled: true,
          status: "ready",
          route: {
            kind: "forward" as const,
            by: "rule" as const,
            to: ["other@gmail.com"],
          },
        },
      },
    };
    expect(siteMailHops(elsewhere, f.mail, NOW, clock).hops.gmail.level).toBe(
      "unknown",
    );
  });

  test("a site just deployed, nothing sent yet: info, never grey", () => {
    const f = factsOf("ok");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const fresh = { ...site, canaries: [], latestSend: null };
    const { hops } = siteMailHops(fresh, f.mail, NOW, clock);
    expect([hops.site.level, hops.resend.level, hops.gmail.level]).toEqual([
      "info",
      "info",
      "info",
    ]);
  });
});

describe("Check again: a check asked for after a fix", () => {
  test("asked: every step it re-checks pends; the old Spam verdict is not shown", () => {
    expect(levels("asked")).toEqual({
      site: "pending",
      resend: "pending",
      mx: "ok",
      routing: "ok",
      gmail: "pending",
      mailapp: "ok",
    });
    const { flow, lead } = flowOf("asked");
    expect(flow.status).toEqual({
      state: "unknown",
      summary: "Checking again — waiting for the site to send it",
    });
    expect(lead).toBe("checking again — asked 16:19");
    expect(
      siteMailHops(factsOf("asked").site, factsOf("asked").mail, NOW, clock)
        .checking,
    ).toBe(true);
  });

  test("asked: routing facts older than the ask pend too", () => {
    const f = factsOf("asked");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const old = {
      ...site,
      routing: {
        ...site.routing!,
        checkedAt: new Date(NOW - 60 * 60_000).toISOString(),
      },
    };
    const { hops } = siteMailHops(old, f.mail, NOW, clock);
    expect([hops.mx.level, hops.routing.level]).toEqual(["pending", "pending"]);
  });

  test("rechecking: Resend delivered it; Gmail checks again, then the arrival answers", () => {
    expect(levels("rechecking")).toMatchObject({
      resend: "ok",
      gmail: "pending",
    });
    expect(flowOf("rechecking").hops.gmail).toEqual({
      level: "pending",
      note: "Checking again — sent 16:19",
    });
    const f = factsOf("rechecking");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const seen = {
      ...site.canaries[0]!,
      arrival: {
        mailbox: "inbox" as const,
        seenAt: new Date(NOW).toISOString(),
      },
    };
    const arrived = {
      ...site,
      canaries: [seen, ...site.canaries.slice(1)],
      ask: { askedAt: site.ask!.askedAt, check: seen },
    };
    const after = siteMailHops(arrived, f.mail, NOW, clock);
    expect(after.hops.gmail.level).toBe("ok");
    expect(after.checking).toBe(false);
  });

  test("rechecking with no delivery event yet: Resend pends until it says", () => {
    const f = factsOf("rechecking");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const sent = { ...site.canaries[0]!, delivery: null, deliveryAt: null };
    const s = {
      ...site,
      canaries: [sent, ...site.canaries.slice(1)],
      latestSend: sent,
      ask: { askedAt: site.ask!.askedAt, check: sent },
    };
    expect(siteMailHops(s, f.mail, NOW, clock).hops.resend.level).toBe(
      "pending",
    );
  });

  test("the asked check never comes back: the site step says so, the timer was armed for it", () => {
    const asked = siteMailHops(
      factsOf("asked").site,
      factsOf("asked").mail,
      NOW,
      clock,
    );
    expect(asked.nextChangeAt).toBe(NOW - 30_000 + 3 * 60_000);
    expect(levels("ask-missed").site).toBe("attention");
    expect(focus("ask-missed")).toBe("site");
  });

  test("a scheduled check in flight keeps the last verdict (no flicker every 4 h)", () => {
    const f = factsOf("ok");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const fresh = {
      ...site.canaries[0]!,
      id: "msend-9",
      createdAt: new Date(NOW - 60_000).toISOString(),
      sentAt: new Date(NOW - 60_000).toISOString(),
      arrival: null,
    };
    const s = {
      ...site,
      canaries: [fresh, ...site.canaries],
      ask: {
        askedAt: new Date(NOW - 5 * 60 * 60_000).toISOString(),
        check: site.canaries[1]!,
      },
    };
    expect(siteMailHops(s, f.mail, NOW, clock).hops.gmail.level).toBe("ok");
  });

  test("an asked check that never leaves the site (its run died) stops the wait at 3 min", () => {
    const f = factsOf("asked");
    const site = f.site as Extract<typeof f.site, { kind: "site" }>;
    const stuck = {
      ...site.canaries[0]!,
      id: "msend-3",
      createdAt: new Date(NOW - 20_000).toISOString(),
      sendState: "pending" as const,
      sentAt: null,
      delivery: null,
      deliveryAt: null,
      arrival: null,
    };
    const s = { ...site, ask: { askedAt: site.ask!.askedAt, check: stuck } };
    const during = siteMailHops(s, f.mail, NOW, clock);
    expect(during.checking).toBe(true);
    expect(during.nextChangeAt).toBe(NOW - 30_000 + 3 * 60_000);
    const after = siteMailHops(s, f.mail, during.nextChangeAt!, clock);
    expect(after.checking).toBe(false);
    expect(after.hops.site).toMatchObject({
      level: "attention",
      note: "The site never sent the mail check asked for at 16:19",
    });
  });
});
