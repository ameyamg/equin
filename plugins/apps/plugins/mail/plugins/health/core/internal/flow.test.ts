import { ownFailure } from "@plugins/shell/plugins/health-report/core";
import { describe, expect, test } from "bun:test";
import {
  emailFlow,
  type EmailHopEntry,
  type EmailHopId,
  type EmailHopStatus,
} from "./flow";

const ok = (note: string, summary?: string): EmailHopStatus => ({
  level: "ok",
  note,
  ...(summary !== undefined ? { summary } : {}),
});
const unknown = (note: string): EmailHopStatus => ({ level: "unknown", note });

function path(
  hops: Partial<Record<EmailHopId, EmailHopStatus>>,
): EmailHopEntry[] {
  return Object.entries(hops).map(([hop, status]) => ({
    hop: hop as EmailHopId,
    name: hop,
    status: status!,
  }));
}

const focusOf = (entries: EmailHopEntry[]) =>
  emailFlow(entries).steps.find((s) => s.focus)?.hop ?? null;

// The prototype's states (proto-1796061481-ghcf57, direction flow).
describe("emailFlow — the prototype's states", () => {
  test("ok: green throughout, the canary's line vouches", () => {
    const flow = emailFlow(
      path({
        site: ok("6 visitor messages notified this week"),
        resend: ok("Delivered 4:12 PM"),
        mx: ok("route1.mx.cloudflare.net"),
        routing: ok("hello@ → me"),
        gmail: ok("Inbox", "Canary in Inbox · 38 s round trip"),
        mailapp: ok("Synced", "me · synced 6:41 PM"),
      }),
    );
    expect(flow.status).toEqual({
      state: "ok",
      summary: "Canary in Inbox · 38 s round trip",
    });
    expect(flow.steps.every((s) => s.passed && !s.focus)).toBe(true);
  });

  test("bounced: the cause is the routing rule, not the bounce", () => {
    const entries = path({
      site: {
        level: "attention",
        note: "1 visitor message not notified",
        impact: "1 visitor message not notified",
      },
      resend: { level: "critical", note: "Bounced 3:08 PM" },
      mx: ok("route1.mx.cloudflare.net"),
      routing: {
        level: "critical",
        note: "No rule for hello@",
        summary: "No rule for hello@",
      },
      gmail: unknown("Never reached"),
      mailapp: unknown("—"),
    });
    const flow = emailFlow(entries);
    expect(focusOf(entries)).toBe("routing");
    expect(flow.status).toEqual({
      state: "critical",
      causedBy: ownFailure,
      summary: "No rule for hello@",
    });
    expect(flow.steps.map((s) => s.passed)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(flow.impacts).toEqual(["1 visitor message not notified"]);
  });

  test("suppressed: Resend is the cause", () => {
    const entries = path({
      site: { level: "attention", note: "3 not notified" },
      resend: { level: "critical", note: "Refuses hello@ — suppressed" },
      mx: ok("route1"),
      routing: ok("hello@ → me"),
      gmail: unknown("Never reached"),
      mailapp: unknown("—"),
    });
    expect(focusOf(entries)).toBe("resend");
  });

  test("missing: the MX is the cause, routing skipped", () => {
    const entries = path({
      site: ok("Notified"),
      resend: ok("Delivered"),
      mx: { level: "critical", note: "Points at Namecheap" },
      routing: unknown("Skipped"),
      gmail: { level: "critical", note: "Not in Inbox or Spam after 15 min" },
      mailapp: unknown("—"),
    });
    const flow = emailFlow(entries);
    expect(focusOf(entries)).toBe("mx");
    expect(flow.steps.map((s) => s.passed)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(flow.status.state).toBe("critical");
    expect(flow.status.summary).toBe("mx: Points at Namecheap");
  });

  test("spam: attention on Gmail", () => {
    const entries = path({
      site: ok("Notified"),
      resend: ok("Delivered"),
      mx: ok("route1"),
      routing: ok("Forwarded"),
      gmail: {
        level: "attention",
        note: "Put in Spam",
        title: "Email lands in Spam",
      },
      mailapp: ok("Seen"),
    });
    const flow = emailFlow(entries);
    expect(focusOf(entries)).toBe("gmail");
    expect(flow.status).toEqual({
      state: "attention",
      causedBy: ownFailure,
      summary: "gmail: Put in Spam",
      title: "Email lands in Spam",
    });
  });

  test("disconnected: Gmail can't be read, the Mail app is the cause", () => {
    const entries = path({
      site: ok("Notified"),
      resend: ok("Delivered"),
      mx: ok("route1"),
      routing: ok("hello@ → me"),
      gmail: unknown("Can't look"),
      mailapp: { level: "critical", note: "Gmail access revoked" },
    });
    expect(focusOf(entries)).toBe("mailapp");
    expect(emailFlow(entries).status.state).toBe("critical");
  });

  test("delayed: attention on Resend", () => {
    const entries = path({
      site: { level: "attention", note: "1 waiting" },
      resend: { level: "attention", note: "Retrying" },
      mx: ok("route1"),
      routing: unknown("Not reached yet"),
      gmail: unknown("—"),
      mailapp: ok("Synced"),
    });
    expect(focusOf(entries)).toBe("resend");
    expect(emailFlow(entries).status.state).toBe("attention");
  });
});

describe("emailFlow — edges", () => {
  test("no step on this host: absent", () => {
    expect(emailFlow(path({ site: { level: "absent" } })).status).toEqual({
      state: "absent",
    });
  });

  test("absent steps are left out; the Mail app alone is the old Mail row", () => {
    const flow = emailFlow(
      path({ site: { level: "absent" }, mailapp: ok("Synced", "me · synced") }),
    );
    expect(flow.steps.map((s) => s.hop)).toEqual(["mailapp"]);
    expect(flow.status).toEqual({ state: "ok", summary: "me · synced" });
  });

  test("a step not known yet: unknown with no summary (Checking…)", () => {
    expect(
      emailFlow(path({ mx: { level: "pending" }, mailapp: ok("Synced") }))
        .status,
    ).toEqual({ state: "unknown" });
  });

  test("an unreadable step with nothing broken greys the row", () => {
    expect(
      emailFlow(path({ gmail: unknown("Can't look"), mailapp: ok("x") }))
        .status,
    ).toEqual({ state: "unknown", summary: "Can't look" });
  });

  test("steps arrive in any order and are drawn in path order", () => {
    const flow = emailFlow(
      path({ mailapp: ok("a"), site: ok("b"), mx: ok("c") }),
    );
    expect(flow.steps.map((s) => s.hop)).toEqual(["site", "mx", "mailapp"]);
  });

  test("info in progress: info, transitioning", () => {
    expect(
      emailFlow(
        path({
          mailapp: { level: "info", note: "first sync…", transitioning: true },
        }),
      ).status,
    ).toEqual({ state: "info", summary: "first sync…", transitioning: true });
  });
});
