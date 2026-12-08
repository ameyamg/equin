# deploy

`./equin deploy converge|ship|restart|maintain|check-edge` — the verbs over a deployment.
**converge** makes a host serve a composition; **ship** puts a bundle on it and
activates it behind a health gate; **restart** restarts the installed service
on the release `current` names and holds the same gate. Design:
`research/2026-07-29-global-composition-production-deployment.md` (D3 + D4).

The first command contributed as a **group**: `cli/index.ts` declares `deploy`
with `subcommands: [converge, ship, restart]` and no `run` of its own, and each
subcommand is an ordinary leaf reaching its own implementation through a lazy
`import()`. The declaration union makes "both runs and routes" a type error, so
a group cannot accidentally acquire a body.

```
cli/index.ts                    the group + its leaves (data only)    
cli/converge.ts                 the converge action
cli/ship.ts                     the ship action
cli/restart.ts                  the restart action
cli/check-edge.ts               the live cache check (`internal/edge-cache.ts` judges, + its test)
cli/internal/target.ts          `(composition, --server)` → everything both verbs act on, the deploy key as an agent run (`withTarget`)
cli/internal/closure-guards.ts  converge's pre-mutation refusals
cli/internal/converge-script.ts the generated host state (+ its test)
cli/internal/secret-env.ts      the approved deploy secrets, fetched and rendered for stdin
cli/internal/edge-purge.ts      a cloudflare edge's token + zones, resolved before any mutation; ship's purge
cli/internal/activate-script.ts the generated activation (extract, swap or host restart) + health gate (+ its test)
cli/internal/restart-script.ts  the generated restart + the same health gate (+ its test)
```

**The deploy key is held by central, never by this CLI.** `deploy-ssh` is
sealed (infra/secrets): `withTarget` (`target.ts`) resolves the target, then
opens one ssh-agent run for the whole invocation through servers'
`withServerDeployAgent`, as this checkout's namespace (main's for the Deploy
app's deploys, which spawn this CLI in main's checkout; a worktree is refused
main's key). Every `sshRun` / `sshUpload` signs through that agent
(`DeployTarget.credential`). The run's life is the verb's own SSH budgets plus
`DEPLOY_AGENT_MARGIN_MS`, recorded in central's audit with the command line as
its purpose; it ends when the verb returns, or at the process's exit when a
refusal calls `process.exit`.

**Root writes only where the run user cannot.** Converge and ship run as root,
and the run user (`svc-<c>`) is both the app and what an agent's tier-2
window acts as (`apps/deploy/box-access`). A write follows a symlink in
the dir it lands in, so root never writes in a dir that user can write:
- The install dir, `releases/` and every release in it are `root:root`,
  not writable by group or others: the env file, the credentials,
  `current`, the uploaded bundle and a release's `extract-dir`. Converge
  sets this up. It refuses a swapped (symlinked) layout dir or a planted
  entry, and takes over releases chowned to the run user by older ships.
  Ship's pre-flight refuses a box that is not set up this way before the
  upload, and the activate script checks again before it writes
  (`root_only_dirs`).
- The run user writes `runtime/` (its extractions) and `data/` only.
  Root acts there as the run user (`runuser`): pruning extractions,
  reading the gateway log for a failed gate.

**A restart is a recorded run, not a repair script.** `deploy restart` is what
the box link's `down` (the server answers SSH, equin does not run) offers as
*Restart site*: `systemctl restart` of the unit, then the ship's gate —
ready, `/api/health` naming the run id of the release `current` points at,
and that process settling (`SETTLE_GATE_SH`, shared). It converges and ships
nothing, so it has nothing to revert: a release that will not come back fails
the run with the unit's journal, and the next move is a deploy. The Deploy app
launches it as the `restart` verb (`apps/deploy/deployments`), so it lands in
the site's history like a converge or a ship.

`target.ts` is what the two verbs share, and it is not a grab-bag: both must
resolve a target the SAME way, because every refusal in it is one a half-done
deploy would otherwise discover on the host. The budgets live there together —
each bounds a different external wait, and `ACTIVATE_MS` has to exceed the
health gate's own `READY_ATTEMPTS × READY_INTERVAL_SEC` plus `SETTLE_DEADLINE_SEC`,
which is only checkable by eye if all are in one place.

**A release is live once the process that took over reports its boot settled**
(`SETTLE_GATE_SH`), not on its first ready answer — the same definition as a
local build (`build/cli/internal/stay-up.ts`). Readiness is the barrier BEFORE
the post-ready boot phases, so a release that crashes in `onReady` answers once
and is respawned: another `startedAt` answering, or no answer for the last
`SETTLE_SILENCE_SEC` when the deadline passes,
fails the gate and reverts; the same process still unsettled at the deadline
passes with a `[warn] staying up is unproven` line.

**Deploy secrets travel only on stdin.** Converge asks this checkout's backend for
the deployment's approved env (refusing, before any host mutation, while a secret is
missing, new or changed — `apps/deploy/deploy-secrets`), generates the script from the
KEYS alone, and hands the `KEY=value` lines to `runScript`'s `stdin`; the script reads
them first thing (`SECRET_ENV_SH`) and encrypts each into a systemd credential
(`SECRET_CREDENTIALS_SH`) — never into the env file. No value is in argv, the
uploaded script or the transcript. Ship's health gate then asks the running app
whether it can read every installed credential, and fails the ship if not
(`apps/deploy/deploy-secrets` CLAUDE.md, *On the box*).

**A ship swaps the backend; it restarts the host only when the host changes.**
The activate script extracts the bundle while the previous release serves, then
runs the new release's `launch swap` (`infra/launcher` § A release host): the
gateway boots the new backend beside the serving one and switches once it is
ready, so no visitor waits and the old backend drains its in-flight requests.
`current` flips after the gate passes. A release whose only host difference is
the gateway binary hands the running gateway over to its own first (`[gateway
handover]`: the gateway's keeper keeps the sockets and the backend — no request
waits), then swaps the backend. A release that changes the rest of the host
(Postgres, PgBouncer, the gateway's flags, how they start) exits 3 and gets
the old path, announced as `[host restart]`: flip, `systemctl restart`, gate — already
extracted, so the gap is ~2 s rather than the ~6 s an extract-after-stop cost.
A failed swap changes nothing; a swapped release failing the gate is swapped
back to the previous release's extraction (`<release>/extract-dir`), falling
back to a host restart on it. Extractions no process of the unit runs from are
pruned after the gate — safe for open tabs, because a release is served from
a dist of its own in the data root, never from its extraction: the release's
`launch` prepares it before its backend boots, beside one address dir that
keeps every address a tab used within a day (web-artifacts'
`served-addresses`). Design:
`research/2026-11-14-global-zero-wait-site-deploys.md`.

**Every request the edge sees is logged, bounded.** Caddy writes one JSON line
per request (protocol, status, size, full duration, client) to the install's
`edgeAccessLogPath` (`/var/log/caddy/<composition>.access.log`), rotated past
100 MB, 30 gzipped rolls, 14 days at most (`caddySite`). It is the box's only
record of what a visitor's browser asked for and when it cancelled (behind
Cloudflare, of what reached the box: a page or module answered from the
edge's cache never does); Caddy's
journal keeps only the responses it could not finish. Converge creates the file
caddy-owned before `caddy validate` (root) can create it root-owned, which
fails the reload with "permission denied".

**Visitor addresses are masked in that log**: only the /24 (IPv4) or /48
(IPv6) network is kept, of both `remote_ip` and `client_ip`
(`EDGE_ACCESS_LOG_IPV4_MASK` / `_IPV6_MASK`). This was the user's call
(2026-11-25), and it matches the analytics, which keep only the country. The
file is 0640, so the agents' read-only account can read it through its dir's
default ACL.

**Every box installs every update, not only security fixes** (step 3a,
`UPDATE_POLICY_SH`). Ubuntu's defaults take the security origins only:
equin.ai had 74 packages from noble-updates and a Caddy release never
installed (2026-12-08). Converge writes `/etc/apt/apt.conf.d/52equin-updates`:
unattended-upgrades also takes `<codename>-updates` and Caddy's repository,
removes unused kernels, and never reboots (`Automatic-Reboot "false"`, stated):
when a box reboots is a separate policy's call. Its timers stay the distro's.

**A box reboots only in its weekly window, and only when an update asks**
(step 4d; `BOX_REBOOT_WINDOW` in `apps/deploy/box-os`, Sunday 03:00 UTC, the
one knob). `equin-reboot-window.timer` has no random delay and is not
`Persistent`, so installing or moving it never fires it. Its oneshot runs only
when `/var/run/reboot-required` exists, after apt's own services, and reboots
under the deploy lock. The OS health row expects that cadence.

**`deploy maintain` runs the box's own maintenance now** (`maintain.ts`;
the script is `boxMaintenanceSh` in `apps/deploy/box-os`). It starts the
units the timers start, never its own apt or reboot: `apt-daily.service`,
`apt-daily-upgrade.service`, then `equin-reboot-window.service` with
`--no-block` (reboots only if an update asked). The apt half runs under the
deploy lock, so no deploy lands mid-upgrade; the window then takes the lock
once the script lets it go. apt's periodic stamps are removed first, or
`apt.systemd.daily` skips a second run the same day; the stamps it writes back
are how the script knows each job succeeded (that script always exits 0).
Each unit is judged by its own end — waited for until no longer activating,
then its `Result` and its stamp — never by `systemctl start`'s return, which
comes back early when an upgrade restarts systemd or dbus. A
box without the window (converged before it existed) is refused before
anything runs. After the script the CLI follows the reboot from here — the
boot id changes, or the window skipped because no reboot is asked any more —
reading the box every 5 s for at most 15 min (nothing on a rebooting box can
signal back), then holds the site's health gate (`restartScript` in
`gate-only` mode). The Deploy app launches it as the `maintain` verb, from the
server's OS row in the health report.

**Every deploy script runs under the box's deploy lock**: `runScript` runs
`flock -o /run/equin-box.lock bash <script>` (`BOX_DEPLOY_LOCK`). Converge,
ship, restart and the reboot never overlap; the reboot keeps the lock until
shutdown. `/run` is root's, so no other account can take it first.
The same command first checks the login user is root (`internal/locked-script.ts`):
one that is not exits 86 before `flock`, and `runScript` refuses with
"<verb> needs root; the server's sshUser is <user>" — a refusal, not a
deploy-script fault.

**Ubuntu Pro and Livepatch** (step 4c), when the user set the box deploy
secret `UBUNTU_PRO_TOKEN` (`for: "box"`, optional; any site's Settings →
Secrets). Converge attaches once (token on `pro`'s stdin, never argv) and
turns Livepatch on if off. No token: Pro is left as it is; detach by hand.

**converge's `apt-get` waits for the box's own apt runs** (`APT_GET_SH`): a
function of that name, so every call in the script goes through it. It waits
for apt-daily / apt-daily-upgrade through a transient unit ordered after them
(the lists lock `apt-get update` takes has no timeout), then runs with
`DPkg::Lock::Timeout`.

**Every converge installs the agents' read-only access and proves it**
(steps 10 and 11, generated by `apps/deploy/box-access`):
- the `equin-inspect` account, its key's forced command, its slice with no IP;
- polkit, the read ACLs, and the one `inspect-sql` sudoers line;
- then a self-test as that account. A denial that does not hold fails the
  converge.

The key is minted on the first converge (`ensureInspectPublicKey`). Agents use
it through `./equin box run|sql`, never through the deploy key.

**Every converge installs the link account and checks it from here** (step
14, generated by `apps/deploy/box-link/link-key`): `equin-link`, no password,
a `/usr/sbin/nologin` shell, a root-owned home, and the link key's line
`restrict,port-forwarding,permitopen="127.0.0.1:<port>"…,permitlisten="127.0.0.1:1",command="/bin/false"`
with one `permitopen` per deployment on the server (every row's
`loopbackPort`, read from `listDeployments`, this one's included) — never a
wildcard. The box link's tunnels and host-query log in as it, so the deploy
key is used by deploy runs only. After the script, `verifyLinkAccess`
(`link-key/machine`) dials with the link key itself: a stdio forward
(`ssh -W`) to every permitted port must open (or find nothing listening —
right after a first converge nothing is), and `true`, a forward to
`127.0.0.1:22`, a permitted port spelled `localhost` and a remote forward
(`-R`) must be refused. **The check warns, it never fails the converge**: the
box is already converged and the site serves, and what breaks the check is
usually the box's sshd policy (`AllowUsers` / `AllowGroups` leaving the account
out, `AllowTcpForwarding no`, a `Match` block) or the network, not the site. A
failure prints a `!!! WARNING` block naming what failed and the likely cause;
the box link's own state (`refused` / `unreachable`) keeps showing it. The key
is minted on the first converge (`ensureLinkKey`, `deploy-link`:
instance-scoped, main-only); converge then re-reads the stored key and warns if
another converge of the same server minted a different one at the same time.

**The deploy key carries no forward** (step 15, `deployKeyForwardingRetireSh`).
The Deploy app's install command (`apps/deploy/ssh-setup`) writes
`restrict,pty <key>`; before the link account it wrote
`restrict,pty,port-forwarding,permitopen="127.0.0.1:*" <key>` for the box
link's tunnel. Converge replaces exactly that line (for the registry's public
key) with the new one, in place, byte-level (`LC_ALL=C`): every other byte is
proven kept before the atomic `put`, else the file is left untouched with a
`[warn]` — never a failed deploy. sshd reads the file at login only, so the
session doing it is unaffected. Any other line of the key that still forwards
gets a `[warn]`, to edit by hand.

**The edge: direct, or behind Cloudflare.** A deployment's `edge`
(`apps/deploy/deployments` `core/edge.ts`) is what visitors reach first, and
converge derives the box from it. `direct` is the original shape: Caddy sees
the visitor, the world may reach 80/443 (TCP) and 443 (UDP). `cloudflare`
means the hostnames' DNS records are proxied by Cloudflare:

- Converge reads Cloudflare's published ranges on the box
  (`CLOUDFLARE_RANGES_SH`) before any write, and stops on a failed read, a
  token that is not a CIDR, or a list shorter than `CLOUDFLARE_MIN_RANGES`.
- The root Caddyfile trusts those ranges only and reads the client from
  `CF-Connecting-IP`; the site block sets `X-Forwarded-For` to `{client_ip}`,
  so the backend still receives `<visitor>, 127.0.0.1` and
  `requestClientIp` (analytics, contact-form limits, site-reports admission)
  names the visitor, not a Cloudflare server.
- ufw admits SSH from anywhere and 80/443 (TCP) from Cloudflare's ranges
  only, so neither the CDN nor the trusted header can be bypassed. The rule
  set is rebuilt (reset, then enable) whenever it is not exactly one rule per
  published range.
- TLS is still Caddy's Let's Encrypt certificate, renewed by HTTP-01 through
  Cloudflare on port 80.
- Both settings are server-wide, so converge refuses a server whose sites
  disagree on `edge`.

**Temporary: the invalid-packet watch** (`INVALID_WATCH` in
`converge-script.ts`, step 9). ufw drops every packet conntrack marks invalid
and, at `LOGLEVEL=low`, logs none of them, so whether Cloudflare's own traffic
is among them (and behind the rare 520/522/525) could not be read. On a
`cloudflare` edge, converge installs its own nftables table
(`inet equin_invalid_watch`) that counts and logs them by source (Cloudflare or
not) and drops nothing; with the flag off, converge removes it. Read it with
`nft list counters table inet equin_invalid_watch` and
`journalctl -k --grep equin-invalid`. Once the question is answered: flip the
flag to `false`, converge, then delete the flag and both scripts.

What converge cannot do — the Cloudflare zone — is a checklist, in order:

1. Add the zone and switch the registrar's nameservers to Cloudflare's, with
   every record **DNS only** (grey), so nothing changes yet.
2. SSL/TLS **Full (strict)**: never Flexible, which makes the origin see
   `http` and breaks canonical and sitemap origins. **Leave "Always Use
   HTTPS" off**: Caddy redirects to HTTPS itself after answering the ACME
   challenge, and Cloudflare redirecting first breaks HTTP-01 renewal.
   WebSockets on (the default).
3. **Set the Cloudflare token; converge and ship keep the one Cache Rule.**
   The cache policy is the code's, not the dashboard's. Cloudflare never
   caches HTML on its own, whatever the origin says, so the zone gets one
   rule that only hands the decision to the origin — declared in
   `cli/internal/edge-rule.ts` (`EDGE_CACHE_RULE`, ref
   `equin_origin_decides`): every path outside the site block's live paths
   (`EDGE_LIVE_PATHS`: `/api/`, `/ws/`, `/gateway/`, the gateway's public
   hold routes `/_gateway/hold/`) **Eligible for cache**,
   Edge TTL **Use cache-control header if present, bypass cache if not**
   (`bypass_by_default`), Browser TTL **Respect origin**
   (`respect_origin` — left out, the zone's Browser Cache TTL replaced the
   shell's `no-cache` with `max-age=14400` for browsers), nothing else. Converge and ship read the zone's
   Cache Rules before touching the host and write the rule when it is
   missing, drifted, or the hand-made `origin decides` of earlier setups;
   they refuse a zone holding any other Cache Rule (a later rule would
   override ours — delete it in the dashboard). From there the origin
   decides everything: the shell and the unhashed root files are `no-cache`
   to the browser and, behind this edge, kept at the edge for
   `EDGE_DOCUMENT_MAX_AGE_SEC` (10 min, `stale-while-revalidate`
   `EDGE_DOCUMENT_STALE_SEC`, `stale-if-error`
   `EDGE_DOCUMENT_ERROR_STALE_SEC` — the last good copy while the box
   reboots, so visitors get the page, not Cloudflare's 521; Always Online
   must stay off, or Cloudflare ignores it) by the site block's
   `Cloudflare-CDN-Cache-Control`, tagged `Cache-Tag:
   equin-documents-<composition>` (both read and stripped by Cloudflare;
   200/304 only, never `/api/*`, `/ws/*`); `/api/*` `no-store`;
   `/artifacts/*`, `/assets/*` and the asset mirror's files — the site's film
   included — immutable; a missing `/artifacts/*` `no-store`. Video is the
   exception a source decides: a mirrored video carries `CDN-Cache-Control:
   no-store` unless its asset-mirror source declares `videoAtCdn: "stored"`
   (`infra/asset-mirror`) — only the website's film does, since Cloudflare's
   CDN terms frown on a zone whose bytes are mostly video. If video ever
   dominates, the route is R2 / Stream.

   **Every ship and converge purges the HTML** (`edge-purge.ts`): after the
   script — a passed or failed gate alike, since a failed one served pages
   and swapped back; a converge may change the env or restart — it purges the
   composition's tag in every zone of its hostnames, so a visitor reads the
   new pages from then on. A session lost before the script ended (timeout,
   disconnect) says so: the host may still change after that purge, and the
   same deploy run again purges after it. The token is the Cloudflare account in
   Settings → Accounts (`auth/cloudflare`: a Custom Token with `Zone · Zone ·
   Read`, `Zone · Cache Purge · Purge` and `Zone · Cache Rules · Edit` on the
   site's zone). Converge and ship both **refuse** a `cloudflare` edge, before
   touching the host, while it is missing, reads no zone for a hostname, may
   not purge one (probed with a tag nothing carries) or may not keep its
   Cache Rule (the refusal names the dashboard steps) — a site caching HTML that no deploy can purge
   cannot be produced. A purge that fails after the script fails the run,
   saying the edge may serve the previous pages for at most 10 min.
4. Proxy the records (orange), then set the deployment's edge to
   `cloudflare` and converge. Between the two, visitors briefly read as
   Cloudflare addresses, so keep it to minutes.
5. Check it: `./equin deploy check-edge <hostname> [--uncached <path…>] [--mx cloudflare]`
   asks the live site, twice per URL, whether the shell is stored at the edge
   (`HIT`) yet `no-cache` to the browser, the API is never stored, a
   content-addressed module is (`HIT`), a missing module
   is not pinned, and each `--uncached` path (none today) is never stored. Public requests
   only; it also passes with no CDN in front, on the origin's headers alone.
   `--mx cloudflare` also requires every MX host to be Cloudflare Email
   Routing's (`integrations/cloudflare`'s `judgeMx`).
6. **Email Routing** — moving the nameservers ends the registrar's email
   forwarding, so mail to the domain must be routed by Cloudflare before the
   switch (2026-11-23…26: the MX still named Namecheap's forwarder, then the
   catch-all was left Disabled; ~2.5 days of mail refused, nothing alerted):
   - Email → Email Routing → enable it; let it add its MX records
     (`route1/2/3.mx.cloudflare.net`) and its SPF include
     (`include:_spf.mx.cloudflare.net`), and delete any other MX.
   - Destination addresses: add the Gmail account and verify it.
   - Routing rules: a rule for the contact address (`hello@`) → that
     account, or the catch-all **Enabled** with the same action. A Disabled
     catch-all with no matching rule answers 550, and Cloudflare's activity
     log does not show it.
   - Gmail: filter `to:(<domain>)` → **Never send it to Spam** (forwarded
     mail fails SPF at Gmail; without it the notifications land in Spam).
   - The Cloudflare token (Settings → Accounts) also needs `Zone · Email
     Routing Rules · Read` and `Zone · Zone Settings · Read`, so the health
     report's Email row can read the rule.
   - Resend → Webhooks: an endpoint at `https://<hostname>/api/site-messages/resend-events`
     for `email.delivered`, `email.delivery_delayed`, `email.bounced`,
     `email.complained`, `email.suppressed` and `email.failed`; its signing
     secret is the site's `RESEND_WEBHOOK_SECRET` deploy secret (Deploy → the
     site → Secrets, approve, deploy).
   - Check it: `./equin deploy check-edge <hostname> --mx cloudflare`, and
     the health report's **Email** row (the path a mail takes, verified by a
     mail check every 4 h — `apps/deploy/site-messages/mail-flow`).
7. Rollback is the reverse order: grey records, then `direct` and converge.

Design: `research/2026-11-23-global-cloudflare-in-front-of-equin-ai.md`.

**A restart never answers a visitor with a 502.** Every restart of the unit (a
host-changing ship, converge's restart gate, a crash) closes the loopback port
until the new gateway binds. Caddy holds a request whose dial is refused for
`EDGE_RESTART_HOLD_SEC` (`caddySite`) instead of answering an empty 502 — a
refused dial never reached the install, so it is sent once, not retried; a
request cut mid-flight is re-sent only for GET. Past the bound the install is
down and the 502 is the true answer. The unit stops in order (`KillMode=mixed`,
`TimeoutStopSec=RELEASE_STOP_TIMEOUT_S`): systemd signals only the
self-extractor, which forwards to the launcher, which stops the gateway (drain,
then the backend) before Postgres. And converge restarts only when the
configuration really changed: `put` stages in the script's private `$STAGE`,
never beside its target, so a no-op converge moves no directory mtime the
restart gate reads (it used to restart the site on every deploy, through the
drop-in's `.new`).

**Every response says HTTPS only.** The site block sends
`Strict-Transport-Security: max-age=<1 year>` (`HSTS_MAX_AGE_SEC`, no
`includeSubDomains`, no `preload`) on either edge, so a returning visitor's
browser skips the `http://` → `https://` redirect. It is the code's, like the
cache policy — Cloudflare's own HSTS setting stays off.

Both generated scripts send their progress to **stderr** (`exec 1>&2`): a FAILED
`sshRun` returns stderr only, and the failing run is the one whose log matters.

All three remote scripts open with `REMOTE_SCRIPT_STRICT_SH`
(`internal/remote-preamble.ts`): `set -Eeuo pipefail` and an ERR trap that
names the exit status, line, command and `# ── N. …` step of whatever stops the
script, since `set -e` alone stops silently (a captured `out="$(…)"` that
failed ended a converge with no reason given, drun-1796746535-fiyi13). A
command whose failure is expected is read in a condition or `|| rc=$?`, never
left to `set -e`.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: `./equin deploy converge|ship|restart|maintain|update|check-edge` — ask main to deploy main's code to a site and wait until it is live (update, a deploy request), converge a host to serve a composition (run user, dirs, env, Caddy, systemd, firewall), ship release bundles to it behind a health gate, restart its installed service behind the same gate, run the server's own maintenance (apt's daily units, then the reboot window) and follow its reboot back to a serving site, and check a live site's caches against the code.

<!-- AUTOGENERATED:END -->
