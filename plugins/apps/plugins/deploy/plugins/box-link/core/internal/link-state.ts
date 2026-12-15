import { z } from "zod";
import { SshTunnelFailureKindSchema } from "@plugins/infra/plugins/ssh/core";
import { UnreachableFailureSchema } from "@plugins/packages/plugins/unreachable/core";
import { wholeRecord } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { BoxBeatFrameSchema } from "./protocol";

/**
 * Why a link that was live is being re-established, within its grace:
 *
 * - `slept` — this computer slept since the box was last heard (or just woke);
 * - `restarting` — a deploy run of the deployment is active: the box's
 *   backend restarts as part of it;
 * - `network` — anything else (SSH lost, equin not answering yet).
 */
export const ReconnectCauseSchema = z.enum(["slept", "restarting", "network"]);
export type ReconnectCause = z.infer<typeof ReconnectCauseSchema>;

/**
 * What a failure says about the box once the grace is over: `down` — SSH
 * answers but equin does not (the stream refused, a 502, the stream closed);
 * `unreachable` — the SSH transport itself failed (dns, unreachable,
 * timeout, a dropped session).
 */
export const LinkFailureClassSchema = z.enum(["down", "unreachable"]);
export type LinkFailureClass = z.infer<typeof LinkFailureClassSchema>;

/**
 * Why a link is `refused` — the user must act; nothing retries it:
 * the SSH failures a respawn cannot fix (`auth` — the box refused the link
 * key, `host-key-mismatch`, `forwarding-refused` — the link account's key
 * line does not permit a site's port), and the two set-up steps a link needs
 * before it can dial at all (`no-link-key`: this computer has no link key for
 * the server yet; `unverified`: its host key was never pinned by a connection
 * check). Deploying a site fixes `auth`, `forwarding-refused` and
 * `no-link-key`: converge mints and installs the link key and permits every
 * site's port. `no-ssh-key` is the legacy reason from when the link logged in
 * with the deploy key: nothing writes it any more, it is kept so rows written
 * before read back.
 */
export const LinkRefusalSchema = z.enum([
  "auth",
  "host-key-mismatch",
  "forwarding-refused",
  "no-link-key",
  "no-ssh-key",
  "unverified",
]);
export type LinkRefusal = z.infer<typeof LinkRefusalSchema>;

/**
 * Whether deploying a site of the server is what clears each refusal —
 * converge mints and installs the link key and permits every site's port, and
 * a successful deploy run reopens the link. A deploy logs in with the deploy
 * key, so a missing or refused LINK key never stands in its way; a changed or
 * never-pinned host key does (fix the connection first). Every surface that
 * offers the next step for a refused link reads it here, so a new refusal
 * must decide.
 */
export const REFUSAL_FIXED_BY_DEPLOY: Record<LinkRefusal, boolean> = {
  auth: true,
  "host-key-mismatch": false,
  "forwarding-refused": true,
  "no-link-key": true,
  "no-ssh-key": true,
  unverified: false,
};

/**
 * The dial that never reached the box, when the SSH transport's failure was
 * one (`null`: it was not — a timeout, a dropped session — or `then` is
 * `down`). Defaults to `null` for a state persisted before it existed (the
 * side-table's `state` is compared at boot, never restored).
 */
const LinkDialFailureSchema = UnreachableFailureSchema.nullable().default(null);

/**
 * Where one deployment's link stands. Deploying, failed and behind-main are
 * NOT link states: the site row overlays them from the deploy runs and the
 * running commit (`deploy.site-health`).
 *
 * - `connecting` — started (the tunnel spawned), no hello yet;
 * - `live` — hello received, beats current;
 * - `reconnecting` — was live, lost, within its grace (`graceUntil`, epoch
 *   ms); `then` is what it will be once the grace runs out (and `sshKind`
 *   the transport's own failure kind, carried into `unreachable`);
 * - `down` — SSH answers, equin does not;
 * - `unreachable` — the SSH transport fails (`sshKind` when ssh said why;
 *   `dial` when the dial never reached the box — the name did not
 *   resolve, no route, nothing on its port — from the latest attempt: what
 *   the health row reads as caused by the internet);
 * - `refused` — see {@link LinkRefusalSchema};
 * - `outdated` — the box's release has no stream route (`route-missing`) or
 *   speaks another protocol version (`protocol`): deploy it again. Retried
 *   after the next successful deploy run.
 */
export const LinkStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("connecting") }),
  z.object({ kind: z.literal("live") }),
  z.object({
    kind: z.literal("reconnecting"),
    cause: ReconnectCauseSchema,
    graceUntil: z.number(),
    then: LinkFailureClassSchema,
    /** What ssh said, when `then` is `unreachable` and it said why. */
    sshKind: SshTunnelFailureKindSchema.nullable(),
    dial: LinkDialFailureSchema,
  }),
  z.object({ kind: z.literal("down") }),
  z.object({
    kind: z.literal("unreachable"),
    sshKind: SshTunnelFailureKindSchema.nullable(),
    dial: LinkDialFailureSchema,
  }),
  z.object({ kind: z.literal("refused"), reason: LinkRefusalSchema }),
  z.object({
    kind: z.literal("outdated"),
    reason: z.enum(["route-missing", "protocol"]),
  }),
]);
export type LinkState = z.infer<typeof LinkStateSchema>;
export type LinkStateKind = LinkState["kind"];

/** What the box said in its last hello: the build it runs, when it started. */
export const BoxHelloInfoSchema = z.object({
  buildId: z.string().nullable(),
  /** The box backend's start (epoch ms, the box's clock). */
  startedAt: z.number(),
  /** The protocol version it spoke. */
  v: z.number().int(),
});
export type BoxHelloInfo = z.infer<typeof BoxHelloInfoSchema>;

/** The last heartbeat heard, as the box sent it. */
export const BoxBeatSchema = BoxBeatFrameSchema.omit({ kind: true });
export type BoxBeat = z.infer<typeof BoxBeatSchema>;

/**
 * One deployment's link, as this computer holds it.
 *
 * - `since` — when `state` took its current kind (epoch ms, this computer's
 *   clock);
 * - `lastHeardAt` — the last frame of any kind (epoch ms), `null` when
 *   nothing was ever heard;
 * - `lastBeat` — the last heartbeat (the meters), dimmed by the UI outside
 *   `live`;
 * - `lastError` — the last failure in words (ssh's stderr, the stream's
 *   status or error), kept until the next hello;
 * - `hello` — the last hello's build and start, `null` before the first.
 *
 * Outside `live`, `lastHeardAt` / `lastBeat` are what the box said last —
 * persisted on every state change, so a restart of this computer keeps them.
 */
export const BoxLinkSchema = z.object({
  deploymentId: z.string(),
  state: LinkStateSchema,
  since: z.number(),
  lastHeardAt: z.number().nullable(),
  lastBeat: BoxBeatSchema.nullable(),
  lastError: z.string().nullable(),
  hello: BoxHelloInfoSchema.nullable(),
});
export type BoxLink = z.infer<typeof BoxLinkSchema>;

/**
 * Every link this instance holds, keyed by deployment id — ONE value for the
 * handful of deployments. A deployment absent here is not linked from this
 * instance (a real box from a worktree: real boxes link from main only). Served
 * from memory by `box-link/link` (`source: "external"`), pushed on every
 * frame that changes it.
 */
export const boxLinks = liveValue("deploy.box-links", {
  schema: wholeRecord(BoxLinkSchema, {
    reason: "one entry per linked deployment — a handful",
  }),
  needsMachine: { feature: "The live link to a deployed site" },
});
