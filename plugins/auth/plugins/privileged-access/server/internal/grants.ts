import { and, eq, inArray, sql } from "drizzle-orm";
import type { DbExecutor } from "@plugins/database/server";
import type {
  ConversationId,
  TaskId,
} from "@plugins/tasks/plugins/task-ids/core";
import {
  MAIN_WRITE_GRANT_HEADER,
  mainWriteRefusedMessage,
  type MainWriteAnswer,
  type MainWriteAsk,
} from "@plugins/infra/plugins/endpoints/core";
import { sha256Hex } from "@plugins/packages/plugins/string-hash/core";
import {
  GATE_ROW_ID,
  GRANT_REASON_MAX,
  MAIN_WRITE_DEFAULT_MINUTES,
  MAIN_WRITE_MAX_MINUTES,
  privilegedGrantIdKind,
  type GrantCloseReason,
  type MainWriteWatchEvent,
  type PrivilegedGrantId,
} from "../../core";
import { audit } from "./audit";
import { _mainWriteGate, _privilegedGrants } from "./tables";

export type GrantRecord = typeof _privilegedGrants.$inferSelect;

/** The window token's stored form: its sha256, hex. */
export const tokenHash = (token: string): string => sha256Hex(token);

/** A fresh window token: 32 random bytes, hex. Shown once, in the event turn. */
export function mintToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readGrant(
  exec: DbExecutor,
  id: string,
): Promise<GrantRecord | null> {
  if (!privilegedGrantIdKind.is(id)) return null;
  const [row] = await exec
    .select()
    .from(_privilegedGrants)
    .where(eq(_privilegedGrants.id, privilegedGrantIdKind.key(id)))
    .limit(1);
  return row ?? null;
}

/** Whether the gate refuses (true) or only lists (false) a tool's write without a window. */
export async function readEnforce(exec: DbExecutor): Promise<boolean> {
  const [row] = await exec
    .select({ enforce: _mainWriteGate.enforce })
    .from(_mainWriteGate)
    .where(eq(_mainWriteGate.gate, GATE_ROW_ID))
    .limit(1);
  return row?.enforce ?? false;
}

export async function setEnforce(
  exec: DbExecutor,
  enforce: boolean,
): Promise<void> {
  const now = new Date();
  await exec
    .insert(_mainWriteGate)
    .values({ gate: GATE_ROW_ID, enforce, changedAt: now })
    .onConflictDoUpdate({
      target: _mainWriteGate.gate,
      set: { enforce, changedAt: now },
    });
  await audit(
    exec,
    "enforce.changed",
    enforce
      ? "Main refuses a tool's write without an open window"
      : "Main lists a tool's write without an open window, and runs it",
  );
}

export type RequestOutcome =
  | { kind: "requested"; grant: GrantRecord }
  | { kind: "already"; grant: GrantRecord }
  | { kind: "refused"; message: string };

/**
 * `request_main_write`: one grant per conversation at a time — a request while
 * one is waiting or open answers that one.
 */
export async function requestMainWrite(
  exec: DbExecutor,
  args: {
    conversationId: ConversationId;
    taskId: TaskId;
    reason: string;
    minutes: number | undefined;
    now: Date;
  },
): Promise<RequestOutcome> {
  const reason = args.reason.trim();
  if (reason === "")
    return {
      kind: "refused",
      message: "Say why main must change: reason is empty.",
    };
  if (reason.length > GRANT_REASON_MAX)
    return {
      kind: "refused",
      message: `The reason is ${reason.length} characters; keep it under ${GRANT_REASON_MAX}.`,
    };
  const minutes = args.minutes ?? MAIN_WRITE_DEFAULT_MINUTES;
  if (
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > MAIN_WRITE_MAX_MINUTES
  )
    return {
      kind: "refused",
      message: `minutes must be a whole number from 1 to ${MAIN_WRITE_MAX_MINUTES} (default ${MAIN_WRITE_DEFAULT_MINUTES}).`,
    };
  const [live] = await exec
    .select()
    .from(_privilegedGrants)
    .where(
      and(
        eq(_privilegedGrants.conversationId, args.conversationId),
        inArray(_privilegedGrants.state, ["requested", "open"]),
      ),
    )
    .limit(1);
  if (live !== undefined) return { kind: "already", grant: live };
  const [grant] = await exec
    .insert(_privilegedGrants)
    .values({
      id: privilegedGrantIdKind.mint(),
      kind: "main.write",
      conversationId: args.conversationId,
      taskId: args.taskId,
      reason,
      minutes,
      state: "requested",
      requestedAt: args.now,
      writes: 0,
    })
    .returning();
  if (grant === undefined)
    throw new Error("privileged_grants insert returned no row");
  await audit(
    exec,
    "grant.requested",
    `${args.conversationId} asked to change main for ${minutes} min: ${reason}`,
    { grantId: grant.id as PrivilegedGrantId, at: args.now },
  );
  return { kind: "requested", grant };
}

/**
 * Close every waiting or open grant of `conversationId` (a hand-back, the
 * session's end). A waiting one closes too: nobody is left to use it.
 */
export async function closeConversationGrants(
  exec: DbExecutor,
  conversationId: ConversationId,
  reason: GrantCloseReason,
  now: Date,
): Promise<GrantRecord[]> {
  const closed = await exec
    .update(_privilegedGrants)
    .set({ state: "closed", closeReason: reason, closedAt: now })
    .where(
      and(
        eq(_privilegedGrants.conversationId, conversationId),
        inArray(_privilegedGrants.state, ["requested", "open"]),
      ),
    )
    .returning();
  for (const g of closed) {
    await audit(exec, "grant.closed", `closed: ${reason}`, {
      grantId: g.id as PrivilegedGrantId,
      at: now,
    });
  }
  return closed;
}

/** Close one grant if it is still waiting or open; null when it was not. */
export async function closeGrant(
  exec: DbExecutor,
  id: string,
  reason: GrantCloseReason,
  now: Date,
): Promise<GrantRecord | null> {
  if (!privilegedGrantIdKind.is(id)) return null;
  const [closed] = await exec
    .update(_privilegedGrants)
    .set({ state: "closed", closeReason: reason, closedAt: now })
    .where(
      and(
        eq(_privilegedGrants.id, privilegedGrantIdKind.key(id)),
        inArray(_privilegedGrants.state, ["requested", "open"]),
      ),
    )
    .returning();
  if (closed === undefined) return null;
  await audit(exec, "grant.closed", `closed: ${reason}`, {
    grantId: closed.id as PrivilegedGrantId,
    at: now,
  });
  return closed;
}

/**
 * The gate's decision for a write on main no browser of the user's sent
 * (`mainWriteAuthority`, infra/endpoints):
 *
 * - with a token: allowed while its window is open and unexpired (counted and
 *   audited), else refused saying why — even in watch mode, so an agent never
 *   believes a dead window still works;
 * - without one: listed in the watch list (`watch`), and refused only once
 *   the user switched the gate to enforce.
 */
export async function decideMainWrite(
  exec: DbExecutor,
  ask: MainWriteAsk,
  watch: (event: MainWriteWatchEvent) => void,
): Promise<MainWriteAnswer> {
  if (ask.grantToken !== null) {
    const [grant] = await exec
      .select()
      .from(_privilegedGrants)
      .where(eq(_privilegedGrants.tokenSha256, tokenHash(ask.grantToken)))
      .limit(1);
    if (grant === undefined)
      return {
        kind: "refuse",
        message: `${ask.route} was refused: the ${MAIN_WRITE_GRANT_HEADER} token opens no window on main. Ask for one with request_main_write.`,
      };
    if (grant.state !== "open")
      return {
        kind: "refuse",
        message: `${ask.route} was refused: your window ${grant.id} is closed (${grant.closeReason ?? grant.state}). If main still must change, ask again with request_main_write.`,
      };
    if (
      grant.expiresAt === null ||
      grant.expiresAt.getTime() <= ask.at.getTime()
    ) {
      await closeGrant(exec, grant.id, "expired", ask.at);
      return {
        kind: "refuse",
        message: `${ask.route} was refused: your window ${grant.id} ran out at ${grant.expiresAt?.toISOString() ?? "?"}. If main still must change, ask again with request_main_write.`,
      };
    }
    await exec
      .update(_privilegedGrants)
      .set({
        writes: sql`${_privilegedGrants.writes} + 1`,
        lastWriteAt: ask.at,
      })
      .where(eq(_privilegedGrants.id, grant.id));
    await audit(
      exec,
      "write.allowed",
      `${ask.method} ${ask.path} (${ask.caller})`,
      {
        grantId: grant.id as PrivilegedGrantId,
        at: ask.at,
      },
    );
    return { kind: "allow" };
  }
  const caller = ask.caller;
  if (caller === "agent-browser")
    throw new Error(
      "decideMainWrite: the agent browser is asked about only with a token",
    );
  watch({
    method: ask.method,
    route: ask.route,
    path: ask.path,
    caller,
    userAgent: ask.userAgent,
    at: ask.at,
  });
  if (!(await readEnforce(exec))) return { kind: "allow" };
  return { kind: "refuse", message: mainWriteRefusedMessage(ask.route) };
}
