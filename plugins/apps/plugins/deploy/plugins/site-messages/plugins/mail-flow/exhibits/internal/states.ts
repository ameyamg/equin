import type { MailAccountStatus } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type {
  Canary,
  MailReach,
  MailRouting,
  MailSend,
  NotifySummary,
  SiteMailFlowState,
} from "../../core";

/**
 * The prototype's states (proto-1796061481-ghcf57, direction flow), as the
 * facts this plugin and the Mail cache would read in each — what the Email
 * row's exhibits draw and `states.test.ts` pins.
 */
export const EMAIL_STATES = [
  "ok",
  "spam",
  "bounced",
  "suppressed",
  "missing",
  "disconnected",
  "delayed",
  "asked",
  "rechecking",
  "ask-missed",
] as const;
export type EmailState = (typeof EMAIL_STATES)[number];

/** The instant every state is read at. */
export const NOW = Date.parse("2026-11-24T16:20:00Z");

const CONTACT = "hello@equin.ai";
const ACCOUNT = "etiennefg.pot@gmail.com";
const min = (n: number) => new Date(NOW - n * 60_000).toISOString();

function send(
  over: Partial<MailSend> & Pick<MailSend, "id" | "purpose">,
): MailSend {
  return {
    createdAt: min(8),
    sendState: "sent",
    sendError: null,
    sentAt: min(8),
    delivery: "delivered",
    deliveryDetail: null,
    deliveryAt: min(8),
    ...over,
  };
}

function canary(over: Partial<Canary> = {}): Canary {
  return {
    ...send({ id: "msend-1", purpose: "canary" }),
    arrival: {
      mailbox: "inbox",
      seenAt: new Date(NOW - 8 * 60_000 + 38_000).toISOString(),
    },
    ...over,
  };
}

const earlier = canary({
  id: "msend-0",
  createdAt: min(248),
  sentAt: min(248),
  deliveryAt: min(248),
  arrival: {
    mailbox: "inbox",
    seenAt: new Date(NOW - 248 * 60_000 + 41_000).toISOString(),
  },
});

const QUIET: NotifySummary = {
  ok: 6,
  problems: 0,
  problemsSince: null,
  delayed: 0,
  delayedSince: null,
};

function routing(over: Partial<MailRouting> = {}): MailRouting {
  return {
    domain: "equin.ai",
    checkedAt: min(5),
    mx: {
      kind: "read",
      verdict: {
        kind: "cloudflare",
        hosts: [
          "route1.mx.cloudflare.net",
          "route2.mx.cloudflare.net",
          "route3.mx.cloudflare.net",
        ],
      },
    },
    spf: true,
    cloudflare: {
      kind: "read",
      zoneId: "zone",
      enabled: true,
      status: "ready",
      route: { kind: "forward", by: "catch-all", to: [ACCOUNT] },
    },
    ...over,
  };
}

function site(
  over: Partial<Extract<SiteMailFlowState, { kind: "site" }>>,
): SiteMailFlowState {
  const canaries = over.canaries ?? [canary(), earlier];
  return {
    kind: "site",
    contact: CONTACT,
    canaries,
    latestSend: canaries[0] ?? null,
    notify: QUIET,
    deliveryEvents: true,
    routing: routing(),
    ask: null,
    ...over,
  };
}

/** The Spam state's check, 3 h old: what a Check again is asked over. */
const spamEarlier = canary({
  id: "msend-0",
  createdAt: min(180),
  sentAt: min(180),
  deliveryAt: min(180),
  arrival: { mailbox: "spam", seenAt: min(179) },
});

const ACCOUNT_OK: MailAccountStatus = {
  kind: "account",
  address: ACCOUNT,
  providerId: "gmail",
  connection: "connected",
  changeSignal: {
    push: { kind: "live", since: min(600) },
    everyMs: 30_000,
    idleEveryMs: 600_000,
    watching: false,
    ticking: false,
  },
  mailboxColors: null,
  syncedAt: min(1),
  syncFailure: null,
};

const CONNECTED: MailReach = { kind: "connected", address: ACCOUNT };

export interface EmailStateFacts {
  site: SiteMailFlowState;
  mail: MailReach;
  account: MailAccountStatus;
}

export function factsOf(state: EmailState): EmailStateFacts {
  switch (state) {
    case "ok":
      return { site: site({}), mail: CONNECTED, account: ACCOUNT_OK };
    case "spam":
      return {
        site: site({
          canaries: [
            canary({ arrival: { mailbox: "spam", seenAt: min(7) } }),
            earlier,
          ],
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    case "bounced": {
      const bounced = canary({
        delivery: "bounced",
        deliveryAt: min(8),
        deliveryDetail: "550 5.1.1 Address does not exist",
        arrival: null,
      });
      return {
        site: site({
          canaries: [bounced, earlier],
          notify: { ...QUIET, ok: 5, problems: 1, problemsSince: min(70) },
          routing: routing({
            cloudflare: {
              kind: "read",
              zoneId: "zone",
              enabled: true,
              status: "ready",
              route: { kind: "nowhere", why: "no-rule" },
            },
          }),
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    }
    case "suppressed": {
      const suppressed = canary({
        delivery: "suppressed",
        deliveryDetail: "Resend has suppressed sending to this address",
        arrival: null,
      });
      return {
        site: site({
          canaries: [suppressed, earlier],
          notify: { ...QUIET, ok: 3, problems: 3, problemsSince: min(60 * 49) },
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    }
    case "missing":
      return {
        site: site({
          canaries: [
            canary({
              createdAt: min(20),
              sentAt: min(20),
              deliveryAt: min(20),
              arrival: null,
            }),
            earlier,
          ],
          routing: routing({
            mx: {
              kind: "read",
              verdict: {
                kind: "elsewhere",
                hosts: ["eforward1.registrar-servers.com"],
                others: ["eforward1.registrar-servers.com"],
              },
            },
            spf: false,
          }),
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    case "disconnected":
      return {
        site: site({
          canaries: [
            canary({
              createdAt: min(20),
              sentAt: min(20),
              deliveryAt: min(20),
              arrival: null,
            }),
            earlier,
          ],
        }),
        mail: { kind: "unreadable", why: "the Mail app is disconnected" },
        account: {
          kind: "not-connected",
          address: ACCOUNT,
          message: "Gmail access was revoked (invalid_grant)",
        },
      };
    case "delayed": {
      const delayed = canary({
        createdAt: min(20),
        sentAt: min(20),
        delivery: "delayed",
        deliveryAt: min(19),
        deliveryDetail: "421 4.3.0 Temporary failure",
        arrival: null,
      });
      return {
        site: site({
          canaries: [delayed, earlier],
          notify: { ...QUIET, ok: 5, delayed: 1, delayedSince: min(28) },
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    }
    // Check again, just pressed after a fix (a Gmail filter): the site has
    // not sent the new check yet; the old Spam verdict is not shown as fresh.
    case "asked":
      return {
        site: site({
          canaries: [spamEarlier],
          ask: { askedAt: min(0.5), check: null },
          routing: routing({ checkedAt: min(0.4) }),
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    // The asked check left the site and Resend delivered it; Gmail has not
    // seen it yet.
    case "rechecking": {
      const asked = canary({
        id: "msend-2",
        createdAt: min(1),
        sentAt: min(1),
        deliveryAt: min(0.8),
        arrival: null,
      });
      return {
        site: site({
          canaries: [asked, spamEarlier],
          ask: { askedAt: min(1.2), check: asked },
          routing: routing({ checkedAt: min(1.1) }),
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
    }
    // The asked check never came back from the site (its job not running,
    // or the box link down).
    case "ask-missed":
      return {
        site: site({
          canaries: [spamEarlier],
          ask: { askedAt: min(5), check: null },
          routing: routing({ checkedAt: min(4.9) }),
        }),
        mail: CONNECTED,
        account: ACCOUNT_OK,
      };
  }
}
