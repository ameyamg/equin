# host-query

The deploy app's side of a deployed site's **host-only** routes
([`analytics/host-only`](../analytics/plugins/host-only/CLAUDE.md)): a section
on a deployment's page that reads data kept on the box reads it through here.
It ships in the local app only — never in a deployed closure, which must stay
free of SSH (that is why it is not part of `host-only`, which ships on the box).

## Server — `hostOnlyQueryOverSsh(deploymentId, path, schema)`

1. Resolves the deployment row and its server's **link target**
   ([`box-link/link-key`](../box-link/plugins/link-key/CLAUDE.md)'s
   `resolveLinkTarget`): the box's `equin-link` account, the link key, the
   pinned host key. Never the deploy key (root): a host-only route needs
   nothing but the gateway's loopback port. An unverified server is refused,
   never trusted; no link key yet is `link-not-installed` (`no-key`), never a
   fallback.
2. GETs `http://127.0.0.1:<loopbackPort><path>` over a one-shot forward
   (`requestOverLink`, 10 s answer deadline). It reaches the install's
   **gateway**, never the backend socket: `hostOnly` answers only a request
   with exactly the gateway's one proxy hop — the same hop a `curl` on the box
   had.
3. Parses the body with `schema`.

The answer is `{ kind: "answer", value } | HostQueryFailure | { kind: "not-found" }`,
never an empty value. The failures (core, `HOST_QUERY_FAILURE_ARMS`):

- `link-not-installed { cause, stderr }` — the box does not let this
  computer's link in yet: `no-key` (none minted), `key-refused` (ssh `auth`:
  no `equin-link` account yet), `port-not-permitted` (`forwarding-refused`:
  the site was added after the server's last deploy). One fix for all three:
  deploy the site once.
- `no-ssh-key` — no deploy key (the upload's only: it takes root).
- `unverified` · `ssh-failed` (the SSH failure kind, plus `disconnected`).
- `request-failed` — no answer or an HTTP error, in curl's codes
  (`CURL_EXIT`): 7 the port refused (site down), 22 an HTTP error other than
  404, 28 the deadline, `null` the connection closed with no answer.
- `route-missing` — the site answered 404: on the box's own hop nothing else
  404s a host-only route, so its release does not serve this route (rendered
  as "deploy it again").
- `unreadable-answer` — not JSON, not the schema, or over `maxAnswerBytes`
  (left unread).

A consumer spreads the arms beside its own answer's in its result schema.

- `path` must sit under `HOST_ONLY_PREFIX` and hold only what a URL carries
  verbatim (`[A-Za-z0-9/_.~?=&%+-]`) — throws otherwise. Encode queries as
  base64url or `URLSearchParams`.
- At most two SSH sessions run at once, across every consumer and the
  upload (a semaphore; more readers queue).
- It reads Postgres (deployment, server, pinned host key) and the link key on
  every call. A live value serving it is therefore `source: "external"` with
  `changes: { snapshot }`: the remote answer has no change signal here, and a
  `db` arm would label it fresh. The read is undeclared: `no-db-backed-notify`
  follows the loader into it, so each serving plugin sanctions it in its own
  `exempt/index.ts`.
- From a worktree, a real box's link key is refused (`main-only`): the read
  throws central's refusal, as the deploy key's did.

## Server — `hostOnlyWriteOverSsh(deploymentId, path, body, schema, { maxSeconds? })`

The POST sibling: the JSON body as the request's body (never an argv or a
process list); `body === undefined` sends none (a route whose question is its
`?q=`). Same resolution, failure union, path rules, session semaphore and
stand-in arm (a POST through this instance's gateway). `maxSeconds` (default
10, 1..600) is the answer's deadline for a route whose work grows with a file.
A route's own refusals are arms of its 200 answer. Requests:
`hostQueryRequest` / `hostWriteRequest`, mapping: `mapLinkOutcome`, both in
`server/internal/query-over-ssh.ts` with the query's three effects injected
(`query-over-ssh.test.ts`, no box).

## Machine — `uploadToBoxDataDir(deploymentId, dataDir, localPath, name)`

Copies one local file into a declared data dir of the box: the dir's place is
the install's `EQUIN_DIR` (`deriveInstall(compositionId).dataDir`) joined with
`relativeToDataRoot(dataDir)`. Root never writes in that dir, which is the run
user's: a symlink it planted would redirect root's write. Instead:
- `sshUpload` lands the file in a root-only stage (`mktemp -d` under `/var/tmp`).
- `BOX_DELIVER_SH`, on stdin, has the run user (`runuser`) make the dir (0750)
  and write the file beside its name, then rename it in place.
- The stage is removed either way.
Answers `uploaded` · `no-ssh-key` · `unverified` · `ssh-failed` · `not-found`.
A stand-in server copies into this instance's own dir. Pure sequence and
paths: `machine/internal/upload.ts` (`upload.test.ts`).

`install -o` takes root, so an upload dials with the **deploy key** — unlike
the read-only queries — and only through servers' `withServerDeployAgent`: an
ssh-agent run central holds for this one transfer (`UPLOAD_AGENT_TTL_MS`),
never the key's bytes. It resolves its own target (`resolveServerSshEndpoint`,
`require-pinned`), so the queries' credential is not shared with it.

### Stand-in box (demos)

`markServerBoxIsThisInstance(serverId)` (table `deploy_host_stand_ins`, one row
per server, cascades with it) marks a server whose box is THIS instance: a
demo's server, whose host-only data (analytics, messages) the demo wrote into
its own database. `hostOnlyQueryOverSsh` then fetches the route through this
instance's own gateway (`namespaceUrl(runtimeNamespace(), path)`, owner
principal, one hop, the same 10 s deadline) instead of SSH, and maps it onto
the same failures: network error -> `request-failed` 7, 404 -> `route-missing`,
any other HTTP >= 400 -> `request-failed` 22. No SSH key or pinned host key is needed. Used by
`deploy/fixtures` (`box: "this-instance"`). `standInServerIds()` lists the
marked servers (the box link reads their stream in-process, no tunnel and no
gateway connection); `deployHostStandIns` is exported for the box link's targets trigger.

## Web

- `HostQueryFailureState({ failure, subject })` — each failure as a sentence
  naming what failed and what to do, with the raw stderr under it.
  `HostQueryErrorState` is the same alert shape for a consumer's own refusals.
- `useDeploymentShips(deploymentId, pluginId)` — `pending | failed | yes | no`:
  does the deployment's composition closure include the plugin? A section gate
  (`useAvailable`) is `useShipsGate(deploymentId, pluginId)` — `kind !== "no"`,
  so the card shows while loading and on a failed read; every tab gated on one
  plugin spells it through that hook.
- `useDeploymentShipsEach(deploymentId, pluginIds)` — the same question for a
  set known only at run time (an open slot's contributors): `pending | failed |
  ready { shipped }`, one closure walk (`useCompositionIncludesEach`).

Consumers: `analytics/dashboard`, `analytics/sessions`, `site-messages/inbox`,
`site-feeds/editor`.

Run the tests with `./equin test plugins/apps/plugins/deploy/plugins/host-query`.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The deploy app's shared pieces for a section that reads its deployment's box over SSH: HostQueryFailureState renders every way the read can fail (the link not installed yet — deploy once, no deploy key, unverified host, SSH failure, failed request, unreadable answer) in one vocabulary, and useDeploymentShips(deploymentId, pluginId) answers whether the deployment's composition closure includes a plugin (useShipsGate: the tab gate over it — shown unless the answer is no); useDeploymentShipsEach(deploymentId, pluginIds) answers which of several plugins it ships. hostOnlyQueryOverSsh(deploymentId, path, schema, { maxAnswerBytes? }): resolves a deployment's server and its link target (the box's equin-link account with the link key and the pinned host key — never the deploy key), sends one GET of a host-only route to the install's gateway on its loopback port over a one-shot forward (two SSH sessions at most), refuses an answer over maxAnswerBytes unread, and answers the parsed answer, which of the link, SSH, the request or the answer failed (link-not-installed: deploy the site once), or not-found. hostOnlyWriteOverSsh(deploymentId, path, body, schema, { maxSeconds? }): the POST sibling — the JSON body as the request's body, never in an argv — with the same resolution, failures and stand-in arm. markServerBoxIsThisInstance(serverId) marks a demo's server whose box is this instance: its host-only routes are answered through this instance's own gateway, no SSH (the same answer cap applies); standInServerIds() lists those servers. withBoxSshSession(fn) runs a plugin's own SSH session to a box under the same two-session cap.
- Web:
  - Uses:
    - `network/live.LiveRowResult`
    - `network/live.useLive`
    - `plugin-meta/composition.useCompositionIncludes`
    - `plugin-meta/composition.useCompositionIncludesEach`
    - `primitives/css/spacing.Stack`
    - `primitives/css/text.Text`
  - Exports (types):
    - `DeploymentShips`
    - `DeploymentShipsEach`
    - `HostQuerySubject`
  - Exports (values):
    - `HostQueryErrorState`
    - `HostQueryFailureState`
    - `useDeploymentShips`
    - `useDeploymentShipsEach`
    - `useShipsGate`
- Server:
  - Uses:
    - `apps/deploy/box-link/link-key.requestOverLink`
    - `apps/deploy/box-link/link-key.resolveLinkTarget`
    - `apps/deploy/deployments._deployDeployments`
    - `apps/deploy/servers._deployServers`
    - `database.db`
    - `ids.idRef`
  - DB schema: `plugins/apps/plugins/deploy/plugins/host-query/server/internal/tables.ts`
  - Exports (types):
    - `HostQueryAnswer`
    - `HostQueryOptions`
    - `HostWriteOptions`
  - Exports (values):
    - `deployHostStandIns`
    - `hostOnlyQueryOverSsh`
    - `hostOnlyWriteOverSsh`
    - `markServerBoxIsThisInstance`
    - `standInServerIds`
    - `withBoxSshSession`
- Core:
  - Uses: `infra/ssh.SshFailureKindSchema`
  - Exports (types): `HostQueryFailure`
  - Exports (values):
    - `CURL_EXIT`
    - `HOST_QUERY_FAILURE_ARMS`
    - `isHostQueryFailure`
- Cross-plugin:
  - Imported by:
    - `apps/deploy/analytics/dashboard`
    - `apps/deploy/analytics/sessions`
    - `apps/deploy/box-access/audit`
    - `apps/deploy/box-link/link`
    - `apps/deploy/box-os`
    - `apps/deploy/fixtures`
    - `apps/deploy/site-feeds/editor`
    - `apps/deploy/site-messages/inbox`
    - `apps/deploy/site-messages/mail-flow`
    - `apps/deploy/site-mirror/pull`
    - `apps/deploy/site-subscribers/list`
- Machine:
  - Exports (types): `BoxUploadAnswer`
  - Exports (values): `uploadToBoxDataDir`

<!-- AUTOGENERATED:END -->
