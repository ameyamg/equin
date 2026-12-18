import { z } from "zod";

/**
 * The statement an approver's passkey signs, and its one byte encoding: RFC
 * 8785 (JCS) narrowed to what a statement holds — ASCII keys sorted, no
 * whitespace, values only objects, arrays, strings, booleans and safe
 * integers (no floats, no null: an absent key instead). The challenge is the
 * raw SHA-256 of those bytes, so the box (D6) can check a signature with
 * openssl from the same bytes. Design:
 * `research/2026-11-27-global-main-write-gate-privileged-access.md`.
 */
export type CanonicalValue =
  | string
  | boolean
  | number
  | readonly CanonicalValue[]
  | { readonly [key: string]: CanonicalValue };

/** The canonical bytes of `value` (as a string: ASCII keys, UTF-8 when encoded). Throws on what a statement may not hold. */
export function canonicalJson(value: CanonicalValue): string {
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value))
      throw new Error(`canonicalJson: ${value} is not a safe integer`);
    return String(value);
  }
  if (Array.isArray(value))
    return `[${value.map((v: CanonicalValue) => canonicalJson(v)).join(",")}]`;
  const record = value as { readonly [key: string]: CanonicalValue };
  const keys = Object.keys(record).sort();
  for (const key of keys) {
    if (!/^[\x20-\x7e]+$/.test(key))
      throw new Error(`canonicalJson: key ${JSON.stringify(key)} is not ASCII`);
  }
  return `{${keys
    .map((k) => {
      const v = record[k];
      if (v === undefined || v === null)
        throw new Error(`canonicalJson: key ${k} has no value (omit it)`);
      return `${JSON.stringify(k)}:${canonicalJson(v)}`;
    })
    .join(",")}}`;
}

/** `YYYY-MM-DDTHH:MM:SSZ`: the one time spelling a statement holds. */
export function statementTime(at: Date): string {
  return at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// A real instant in its one spelling: `2026-99-99T00:00:00Z` matches the
// pattern but is no date, and would pass every clock check as NaN.
const time = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
  .refine((v) => {
    const at = new Date(v);
    return Number.isFinite(at.getTime()) && statementTime(at) === v;
  }, "not a real UTC time");

/** A `main.write` window's statement (`uses: "window"`). */
export const MainWriteStatementSchema = z.strictObject({
  v: z.literal(1),
  kind: z.literal("main.write"),
  uses: z.literal("window"),
  grantId: z.string(),
  issuedAt: time,
  expiresAt: time,
  origin: z.string(),
  rpId: z.string(),
  reason: z.string(),
  requestedBy: z.strictObject({
    conversationId: z.string(),
    taskId: z.string(),
  }),
  scope: z.strictObject({ conversationId: z.string(), notAfter: time }),
});
export type MainWriteStatement = z.infer<typeof MainWriteStatementSchema>;

/**
 * An `account.write` window's statement (`uses: "window"`): live writes to
 * one account (`providerId`) from one agent checkout until `notAfter`.
 */
export const AccountWriteStatementSchema = z.strictObject({
  v: z.literal(1),
  kind: z.literal("account.write"),
  uses: z.literal("window"),
  grantId: z.string(),
  issuedAt: time,
  expiresAt: time,
  origin: z.string(),
  rpId: z.string(),
  reason: z.string(),
  requestedBy: z.strictObject({
    conversationId: z.string(),
    taskId: z.string(),
  }),
  scope: z.strictObject({
    checkout: z.string(),
    providerId: z.string(),
    notAfter: time,
  }),
});
export type AccountWriteStatement = z.infer<typeof AccountWriteStatementSchema>;

/**
 * An approvers.change's `grantId`: the nonce the page mints. The box's gate
 * (apps/deploy/box-access) is generated from this same pattern.
 */
export const APPROVERS_CHANGE_NONCE_RE = /^nonce-[0-9a-f]{32}$/;
/**
 * A passkey's credential id or public key in an approvers.change: one
 * base64url token, as the box's approvers file holds it (one word each). The
 * box's gate is generated from this same pattern.
 */
export const PASSKEY_TOKEN_RE = /^[A-Za-z0-9_-]+$/;

const passkeyToken = z.string().regex(PASSKEY_TOKEN_RE, "not base64url");

/**
 * An `approvers.change` statement (`uses: "once"`): add a passkey, remove
 * one, or both. Its `grantId` is a fresh nonce, refused once seen. Main
 * accepts only what every box would apply too (the same patterns).
 */
export const ApproversChangeStatementSchema = z.strictObject({
  v: z.literal(1),
  kind: z.literal("approvers.change"),
  uses: z.literal("once"),
  grantId: z.string().regex(APPROVERS_CHANGE_NONCE_RE, "not nonce-<32 hex>"),
  issuedAt: time,
  expiresAt: time,
  origin: z.string(),
  rpId: z.string(),
  reason: z.string(),
  scope: z
    .strictObject({
      add: z
        .strictObject({
          credentialId: passkeyToken,
          publicKey: passkeyToken,
          role: z.enum(["primary", "recovery"]),
        })
        .optional(),
      remove: passkeyToken.optional(),
    })
    .refine((s) => s.add !== undefined || s.remove !== undefined, {
      message: "an approvers.change adds or removes a passkey",
    }),
});
export type ApproversChangeStatement = z.infer<
  typeof ApproversChangeStatementSchema
>;

/** The tiers of box access a window opens (D6): 2 = the site's run user, 3 = root. */
export const BOX_WINDOW_TIERS = [2, 3] as const;
export type BoxWindowTier = (typeof BOX_WINDOW_TIERS)[number];

/**
 * A `box.window` statement (`uses: "window"`, D6 tiers 2 and 3): the box
 * itself verifies it (apps/deploy/box-access's `window-gate`), so every field
 * it checks is here — the server it opens (`scope.server`, the box's own id),
 * the tier, and the conversation whose commands may run under it.
 *
 * `scope.site` is the site the window is about. A tier-2 window always names
 * one (it is that site's run user). A tier-3 window is root on the whole
 * server: it names the site it was asked for, or none — a server that hosts no
 * site. "None" is the key's absence (a statement holds no null).
 */
export const BoxWindowStatementSchema = z.strictObject({
  v: z.literal(1),
  kind: z.literal("box.window"),
  uses: z.literal("window"),
  grantId: z.string(),
  issuedAt: time,
  expiresAt: time,
  origin: z.string(),
  rpId: z.string(),
  reason: z.string(),
  requestedBy: z.strictObject({
    conversationId: z.string(),
    taskId: z.string(),
  }),
  scope: z
    .strictObject({
      server: z.string(),
      site: z.string().optional(),
      tier: z.union([z.literal(2), z.literal(3)]),
      taskId: z.string(),
      notAfter: time,
    })
    .refine((s) => s.tier === 3 || s.site !== undefined, {
      message: "a tier-2 window names its site",
    }),
});
export type BoxWindowStatement = z.infer<typeof BoxWindowStatementSchema>;

/** What a passkey ever signs. */
export type Statement =
  | MainWriteStatement
  | BoxWindowStatement
  | AccountWriteStatement
  | ApproversChangeStatement;

/** The statement opening `grant` as a window from `issuedAt`. Pure: the browser builds it, the server rebuilds it to compare. */
export function mainWriteStatement(args: {
  grantId: string;
  conversationId: string;
  taskId: string;
  reason: string;
  minutes: number;
  issuedAt: Date;
  origin: string;
  rpId: string;
}): MainWriteStatement {
  const expiresAt = statementTime(
    new Date(args.issuedAt.getTime() + args.minutes * 60_000),
  );
  return {
    v: 1,
    kind: "main.write",
    uses: "window",
    grantId: args.grantId,
    issuedAt: statementTime(args.issuedAt),
    expiresAt,
    origin: args.origin,
    rpId: args.rpId,
    reason: args.reason,
    requestedBy: { conversationId: args.conversationId, taskId: args.taskId },
    scope: { conversationId: args.conversationId, notAfter: expiresAt },
  };
}

/** The statement opening a `box.window` grant from `issuedAt`. Pure, like {@link mainWriteStatement}. */
export function boxWindowStatement(args: {
  grantId: string;
  conversationId: string;
  taskId: string;
  reason: string;
  minutes: number;
  issuedAt: Date;
  origin: string;
  rpId: string;
  server: string;
  /** The site the window is about; null for a tier-3 window on a server with no site. */
  site: string | null;
  tier: BoxWindowTier;
}): BoxWindowStatement {
  if (args.site === null && args.tier !== 3)
    throw new Error(
      `boxWindowStatement: a tier-${args.tier} window names its site`,
    );
  const expiresAt = statementTime(
    new Date(args.issuedAt.getTime() + args.minutes * 60_000),
  );
  return {
    v: 1,
    kind: "box.window",
    uses: "window",
    grantId: args.grantId,
    issuedAt: statementTime(args.issuedAt),
    expiresAt,
    origin: args.origin,
    rpId: args.rpId,
    reason: args.reason,
    requestedBy: { conversationId: args.conversationId, taskId: args.taskId },
    scope: {
      server: args.server,
      ...(args.site === null ? {} : { site: args.site }),
      tier: args.tier,
      taskId: args.taskId,
      notAfter: expiresAt,
    },
  };
}

/** The statement opening an `account.write` grant from `issuedAt`. Pure, as {@link mainWriteStatement}. */
export function accountWriteStatement(args: {
  grantId: string;
  conversationId: string;
  taskId: string;
  reason: string;
  minutes: number;
  checkout: string;
  providerId: string;
  issuedAt: Date;
  origin: string;
  rpId: string;
}): AccountWriteStatement {
  const expiresAt = statementTime(
    new Date(args.issuedAt.getTime() + args.minutes * 60_000),
  );
  return {
    v: 1,
    kind: "account.write",
    uses: "window",
    grantId: args.grantId,
    issuedAt: statementTime(args.issuedAt),
    expiresAt,
    origin: args.origin,
    rpId: args.rpId,
    reason: args.reason,
    requestedBy: { conversationId: args.conversationId, taskId: args.taskId },
    scope: {
      checkout: args.checkout,
      providerId: args.providerId,
      notAfter: expiresAt,
    },
  };
}

/** A window statement: what opens a grant. */
export type WindowStatement =
  MainWriteStatement | BoxWindowStatement | AccountWriteStatement;

/** A grant as its statement reads it: the kinds' own fields, discriminated. */
export type GrantForStatement = {
  id: string;
  conversationId: string;
  taskId: string;
  reason: string;
  minutes: number;
} & (
  | { kind: "main.write" }
  | {
      kind: "box.window";
      server: string;
      /** Null: a tier-3 window on a server that hosts no site. */
      site: string | null;
      tier: BoxWindowTier;
    }
  | { kind: "account.write"; checkout: string; providerId: string }
);

/**
 * The one statement opening `grant` from `issuedAt` on `site` — what the
 * browser signs and the server rebuilds to compare, for every window kind.
 */
export function windowStatement(
  grant: GrantForStatement,
  issuedAt: Date,
  site: { origin: string; rpId: string },
): WindowStatement {
  const common = {
    grantId: grant.id,
    conversationId: grant.conversationId,
    taskId: grant.taskId,
    reason: grant.reason,
    minutes: grant.minutes,
    issuedAt,
    origin: site.origin,
    rpId: site.rpId,
  };
  switch (grant.kind) {
    case "main.write":
      return mainWriteStatement(common);
    case "box.window":
      return boxWindowStatement({
        ...common,
        server: grant.server,
        site: grant.site,
        tier: grant.tier,
      });
    case "account.write":
      return accountWriteStatement({
        ...common,
        checkout: grant.checkout,
        providerId: grant.providerId,
      });
  }
}

/** Parse a window statement of any kind. */
export const WindowStatementSchema = z.discriminatedUnion("kind", [
  MainWriteStatementSchema,
  BoxWindowStatementSchema,
  AccountWriteStatementSchema,
]);

/**
 * A grant row read as a {@link GrantForStatement}: a row without its kind's
 * scope (a CHECK forbids it — a broken table) throws.
 */
export function grantForStatement(row: {
  id: string;
  kind: "main.write" | "box.window" | "account.write";
  conversationId: string;
  taskId: string;
  reason: string;
  minutes: number;
  boxServerId: string | null;
  boxSite: string | null;
  boxTier: number | null;
  checkout: string | null;
  providerId: string | null;
}): GrantForStatement {
  const base = {
    id: row.id,
    conversationId: row.conversationId,
    taskId: row.taskId,
    reason: row.reason,
    minutes: row.minutes,
  };
  switch (row.kind) {
    case "main.write":
      return { ...base, kind: "main.write" };
    case "box.window": {
      const tier = row.boxTier;
      if (
        row.boxServerId === null ||
        (tier !== 2 && tier !== 3) ||
        (tier === 2 && row.boxSite === null)
      )
        throw new Error(
          `grant ${row.id}: a box.window without its server or tier, or a tier-2 one without its site`,
        );
      return {
        ...base,
        kind: "box.window",
        server: row.boxServerId,
        site: row.boxSite,
        tier,
      };
    }
    case "account.write":
      if (row.checkout === null || row.providerId === null)
        throw new Error(
          `grant ${row.id}: an account.write grant has no checkout or provider`,
        );
      return {
        ...base,
        kind: "account.write",
        checkout: row.checkout,
        providerId: row.providerId,
      };
  }
}
