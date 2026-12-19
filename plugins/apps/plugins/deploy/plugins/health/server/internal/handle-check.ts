import { implement, HttpError } from "@plugins/infra/plugins/endpoints/server";
import { sshRun } from "@plugins/infra/plugins/ssh/server";
import { platformTagFromUname } from "@plugins/release/core";
import { checkServerSsh } from "../../shared/endpoints";
import { serverHealth } from "./tables";
import { SecretsRefusedError } from "@plugins/infra/plugins/secrets/core";
import { withServerDeployAgent } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { resolveServerSshEndpoint } from "./ssh-target";

/**
 * The probe's agent run: one `sshRun` (its own 15 s default) plus central's
 * open and close — a minute is far more than it needs and still short.
 */
const CHECK_AGENT_TTL_MS = 60_000;

export const handleCheckSsh = implement(checkServerSsh, async ({ params }) => {
  const resolved = await resolveServerSshEndpoint(
    params.id,
    "learn-if-unpinned",
  );
  if (resolved.kind === "not-found") throw new HttpError(404, "Not found");
  const { server: row, endpoint, pinnedHostKey } = resolved;
  // An enrolled machine (`./equin box enroll`) holds no deploy key by design,
  // so there is nothing for this check to prove: its reachability is box
  // access's (the read-only account's probe, `box enroll`'s own check). Said
  // here, not left to the agent run's "no key", which would tell the user to
  // generate one: the one thing an enrolled machine must not get.
  if (row.boxEnrolledAt !== null)
    throw new HttpError(
      409,
      `"${row.name}" is enrolled for box access: it holds no deploy key, so "Verify connection" has nothing to verify. Re-run ./equin box enroll ${row.name} --user <your login> from main's checkout to check it again.`,
    );

  // "Verify connection" proves the DEPLOY key reaches the box, so it dials
  // with it — through central's agent run, never its bytes.
  const run = await (async () => {
    try {
      return await withServerDeployAgent(
        params.id,
        {
          purpose: `Verify connection to server ${row.name}`,
          ttlMs: CHECK_AGENT_TTL_MS,
        },
        (credential) =>
          sshRun(
            { ...endpoint, ...credential },
            // `uname -sm` is deliberate: like the bare `true` it replaced, it
            // cannot fail on its own on a reachable POSIX host, so ANY non-zero
            // exit is still an SSH-layer problem. That removes the exit-255
            // ambiguity between "ssh itself failed" and "the remote command
            // happened to exit 255". It is also read-only, and it makes the
            // platform a byproduct of a probe that already runs — so which
            // artifact a server accepts is DISCOVERED rather than typed into a
            // field a human can get wrong.
            ["uname", "-sm"],
          ),
      );
    } catch (err) {
      // Not main: the deploy key is main's only — the refusal says why.
      if (err instanceof SecretsRefusedError)
        throw new HttpError(403, err.message);
      throw err;
    }
  })();
  if (run.kind === "no-key") {
    throw new HttpError(
      409,
      "No SSH key is configured for this server. Generate one first.",
    );
  }
  const result = run.value;

  // Parsed only from a successful probe: a failure has no output to read, so its
  // platform is null on this check's own terms rather than a stale guess.
  // `platformTagFromUname` returns a discriminated result — an unsupported host
  // (`unsupported host FreeBSD amd64`) lands as `ok: true, platform: null`,
  // which is a state of its own, distinct from "never probed" and from a failed
  // probe. See the state table in `shared/schemas.ts`.
  const probedPlatform = result.ok ? platformTagFromUname(result.stdout) : null;

  await serverHealth.upsert(params.id, {
    ok: result.ok,
    checkedAt: new Date(),
    failureKind: result.ok ? null : result.kind,
    failureMessage: result.ok ? null : result.message,
    // Stamped AS OF this check — this is what makes "verified" exact without
    // `servers` ever having to invalidate us. See `shared/schemas.ts`.
    checkedPublicKey: row.sshPublicKey,
    // Same upsert as the verdict: one write, one lifecycle, no second source of
    // truth to keep in step.
    platform: probedPlatform?.ok ? probedPlatform.tag : null,
    // A failed check never drops the pin: only a successful learn adds one, and
    // only the explicit forget-host-key action removes one.
    hostKeyLine: result.ok
      ? (result.learnedHostKey ?? pinnedHostKey)
      : pinnedHostKey,
  });
  // The upsert is what fires the DB change-feed and refreshes the live
  // resource — no explicit notify, same as the keypair handler.

  // Never returns the private key or the ssh argv; `stderr` is OpenSSH's own
  // diagnostic text, which the UI shows verbatim for the `unknown` kind.
  return result.ok
    ? { ok: true as const }
    : {
        ok: false as const,
        kind: result.kind,
        message: result.message,
        stderr: result.stderr,
      };
});
