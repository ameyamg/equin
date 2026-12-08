import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { useState, type ReactElement } from "react";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  Button,
  Input,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  RelativeTime,
  useNow,
} from "@plugins/primitives/plugins/relative-time/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import {
  approveGrant,
  bootstrapApprover,
  canonicalJson,
  closeGrant,
  denyGrant,
  boxWindowStatement,
  mainWriteStatement,
  privilegedApprovers,
  privilegedAudit,
  privilegedGrants,
  type ApproveGrantBody,
  type PrivilegedGrantRow,
} from "../../core";
import {
  createPasskey,
  hasPlatformAuthenticator,
  pageSite,
  signStatement,
  type NewPasskey,
} from "../internal/webauthn";

const STATE_BADGE = {
  requested: { label: "Waiting for you", variant: "attention" },
  open: { label: "Open", variant: "success" },
  denied: { label: "Denied", variant: "muted" },
  closed: { label: "Closed", variant: "muted" },
} as const;

const CLOSE_REASON = {
  released: "handed back by the agent",
  "session-ended": "its session ended",
  expired: "its time ran out",
  user: "closed by you",
  "not-delivered": "the agent could not be reached",
} as const;

/**
 * One request for access to main, live: who asks, why and for how long, with
 * Approve (Touch ID) / Deny while it waits, Close now and every write made
 * under it while it is open. Drawn in the transcript where the agent asked
 * and in Settings → Privileged access.
 */
export function GrantCard({ grantId }: { grantId: string }): ReactElement {
  const read = useLive(privilegedGrants, { id: grantId });
  if (read.status === "loading")
    return <Loading variant="block" className="h-24 w-full" />;
  if (read.status === "error")
    return <Placeholder tone="error">{read.error.message}</Placeholder>;
  if (!read.found)
    return (
      <Placeholder>
        Request {grantId} is not on this instance (requests live on main).
      </Placeholder>
    );
  return <GrantBody grant={read.row} />;
}

/** What the grant asks for, as the card's line says it. */
function subjectOf(grant: PrivilegedGrantRow): string {
  if (grant.kind === "main.write") return "change main";
  return grant.boxTier === 3
    ? `run commands as root on ${grant.boxSite ?? "?"}'s server`
    : // The box has one tier-2 account per server: it reaches every site there.
      `run commands as the run user of ${grant.boxSite ?? "?"} — and of any other site on its server — (database writes, restarts)`;
}

/** The canonical statement approving `grant` now on this page's site. */
function statementOf(grant: PrivilegedGrantRow): string {
  const common = {
    grantId: grant.id,
    conversationId: grant.conversationId,
    taskId: grant.taskId,
    reason: grant.reason,
    minutes: grant.minutes,
    issuedAt: new Date(),
    ...pageSite(),
  };
  if (grant.kind === "main.write")
    return canonicalJson(mainWriteStatement(common));
  const tier = grant.boxTier;
  if (
    grant.boxServerId === null ||
    grant.boxSite === null ||
    (tier !== 2 && tier !== 3)
  )
    throw new Error(`${grant.id} names no server, site or tier`);
  return canonicalJson(
    boxWindowStatement({
      ...common,
      server: grant.boxServerId,
      site: grant.boxSite,
      tier,
    }),
  );
}

function GrantBody({ grant }: { grant: PrivilegedGrantRow }): ReactElement {
  const badge = STATE_BADGE[grant.state];
  return (
    <Stack gap="sm" data-testid="main-write-grant" data-state={grant.state}>
      <Stack direction="row" gap="sm" align="center">
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <Text as="span" variant="caption" tone="muted">
          <span className="font-mono">{grant.conversationId}</span> wants to{" "}
          {subjectOf(grant)} for up to {grant.minutes} min
        </Text>
      </Stack>
      <Text as="p">{grant.reason}</Text>
      {grant.state === "requested" && <Answer grant={grant} />}
      {grant.state === "open" && <OpenWindow grant={grant} />}
      {grant.state === "denied" && (
        <Text as="p" variant="caption" tone="muted">
          Denied <RelativeTime date={grant.decidedAt ?? grant.requestedAt} />
          {grant.denyNote ? `: ${grant.denyNote}` : "."}
        </Text>
      )}
      {grant.state === "closed" && (
        <Text as="p" variant="caption" tone="muted">
          Closed{" "}
          {grant.closeReason === null ? "" : CLOSE_REASON[grant.closeReason]}
          {grant.closedAt === null ? "" : " "}
          {grant.closedAt !== null && <RelativeTime date={grant.closedAt} />}
          {grant.kind === "main.write" &&
            ` · ${grant.writes} write${grant.writes === 1 ? "" : "s"} made`}
        </Text>
      )}
    </Stack>
  );
}

function useFailureToast(): (title: string, err: unknown) => void {
  const toast = useToast();
  return (title, err) =>
    toast({
      type: "main-write-approval",
      category: "confirmations",
      variant: "error",
      title,
      description: err instanceof Error ? err.message : String(err),
    });
}

/** What approving calls on the server. */
interface ApprovePorts {
  approve(body: ApproveGrantBody): Promise<unknown>;
  bootstrap(body: NewPasskey & { label: string }): Promise<unknown>;
}

/**
 * Approve `grant`: sign its statement with a primary passkey (the first
 * Approve makes one), or — for a main window only, with no passkey anywhere
 * and none possible here — the plain click D11 allows.
 */
async function approveFlow(
  grant: PrivilegedGrantRow,
  primaries: readonly string[],
  ports: ApprovePorts,
): Promise<void> {
  const site = pageSite();
  const statement = statementOf(grant);
  let credentialIds = primaries;
  if (credentialIds.length === 0) {
    const platform = await hasPlatformAuthenticator();
    // A box window always needs a signature: the box verifies it.
    if (!platform && grant.kind === "main.write") {
      await ports.approve({ statement, proof: { kind: "click" } });
      return;
    }
    // The first Approve makes the passkey (one touch), then signs. Without
    // Touch ID, whichever passkey the browser offers (the Mac password, a
    // password manager's).
    const made = await createPasskey({
      userName: `equin main (${site.rpId})`,
      displayName: "equin main approver",
      ...(platform ? { attachment: "platform" as const } : {}),
      excludeCredentialIds: [],
    });
    await ports.bootstrap({
      ...made,
      label: platform ? "This Mac (Touch ID)" : "First passkey",
    });
    credentialIds = [made.credentialId];
  }
  const proof = await signStatement(statement, credentialIds);
  await ports.approve({ statement, proof });
}

function Answer({ grant }: { grant: PrivilegedGrantRow }): ReactElement {
  const approve = useEndpointMutation(approveGrant, {
    meta: { suppressError: true },
  });
  const deny = useEndpointMutation(denyGrant);
  const bootstrap = useEndpointMutation(bootstrapApprover, {
    meta: { suppressError: true },
  });
  const approvers = useLive(privilegedApprovers);
  const failed = useFailureToast();
  const [note, setNote] = useState("");
  if (approve.kind === "unavailable" || deny.kind === "unavailable")
    return (
      <Text as="p" variant="caption" tone="muted">
        {approve.kind === "unavailable"
          ? approve.message
          : "Not available here."}
      </Text>
    );
  return foldResource(approvers, {
    loading: () => <Loading variant="block" className="h-8 w-40" />,
    error: (err) => <Placeholder tone="error">{err.message}</Placeholder>,
    ready: (rows) => {
      const primaries = rows
        .filter((a) => a.role === "primary")
        .map((a) => a.credentialId);
      const onApprove = async (): Promise<void> => {
        try {
          await approveFlow(grant, primaries, {
            approve: (body) =>
              approve.mutateAsync({ params: { grantId: grant.id }, body }),
            bootstrap: (body) => bootstrap.mutateAsync({ body }),
          });
        } catch (err) {
          failed("Not approved", err);
        }
      };
      return (
        <Stack gap="sm">
          <Stack direction="row" gap="sm" align="center">
            <Button onClick={onApprove} data-testid="main-write-approve">
              {primaries.length === 0
                ? "Approve (sets up Touch ID)"
                : "Approve with Touch ID"}
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                deny.mutateAsync({
                  params: { grantId: grant.id },
                  body: note.trim() === "" ? {} : { note },
                })
              }
              data-testid="main-write-deny"
            >
              Deny
            </Button>
            <Input
              keep={transient("a note to the agent: sent with Deny at once")}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note for the agent (optional)"
              aria-label="Note for the agent"
            />
          </Stack>
        </Stack>
      );
    },
  });
}

/** How long an open window has left, in whole minutes (it runs on the wall clock the user was shown). */
function TimeLeft({ until }: { until: Date }): ReactElement {
  const now = useNow(30_000);
  const fmt = useDateFormatter();
  const minutes = Math.ceil((until.getTime() - now) / 60_000);
  return (
    <>
      {minutes > 0
        ? `Open, ${minutes} min left (until ${fmt.time(until)})`
        : "Time is up: closing"}
    </>
  );
}

function OpenWindow({ grant }: { grant: PrivilegedGrantRow }): ReactElement {
  const close = useEndpointMutation(closeGrant);
  const writes = useLive(privilegedAudit, {
    where: { grantId: grant.id, event: "write.allowed" },
    limit: 20,
  });
  return (
    <Stack gap="sm">
      <Stack direction="row" gap="sm" align="center">
        <Text as="span" variant="caption">
          {grant.expiresAt === null ? (
            // An open grant always has one (a CHECK holds it).
            "Open"
          ) : (
            <TimeLeft until={grant.expiresAt} />
          )}
          {grant.kind === "main.write"
            ? ` · ${grant.writes} write${grant.writes === 1 ? "" : "s"}`
            : " · the box records every command in its journal (equin-window)"}
          {grant.approval === "click" ? " · approved by a click" : ""}
        </Text>
        {close.kind === "available" && (
          <Button
            variant="secondary"
            onClick={() => close.mutateAsync({ params: { grantId: grant.id } })}
            data-testid="main-write-close"
          >
            Close now
          </Button>
        )}
      </Stack>
      {grant.kind === "main.write" &&
        foldResource(writes, {
          loading: () => <Loading variant="block" className="h-6 w-full" />,
          error: (err) => <Placeholder tone="error">{err.message}</Placeholder>,
          ready: (rows) =>
            rows.length === 0 ? (
              <Text as="p" variant="caption" tone="muted">
                No write yet.
              </Text>
            ) : (
              <Stack gap="2xs" as="ul">
                {rows.map((w) => (
                  <Text
                    as="li"
                    key={w.id}
                    variant="caption"
                    className="font-mono"
                  >
                    <RelativeTime date={w.at} /> {w.detail}
                  </Text>
                ))}
              </Stack>
            ),
        })}
    </Stack>
  );
}
