# Box access for a machine that hosts no site (the MS-A2 mini PC)

Status: **approved by the user; Task A implemented** (task-1797622099-1t7r6r, under
task-1797621429-4ixog5). Not done yet: enrolling the MS-A2 itself (the user runs the
command; nothing below was run against the machine) and Task B. Where the
implementation differs from the text below, "As built" at the end says how.
Builds on [`2026-11-25-global-box-investigation-access.md`](2026-11-25-global-box-investigation-access.md)
and `plugins/apps/plugins/deploy/plugins/box-access/CLAUDE.md`.

## Context

The user owns a home machine (`ms-a2`, Ubuntu 26.04, 192.168.1.49, user `epot`) that
agents should maintain over SSH. Today an agent cannot connect at all, and the only
option offered was a passphrase-less key with full login: a standing credential with no
approval and no record. The user declined it and asked for the Touch ID mechanism.

That mechanism (`box-access`) exists only for deployed sites. What it needs on a box is
installed by a site's deploy (converge), its CLI and its window request resolve a
**site** to a server, and a window's grant must name a site.

**Outcome:** the same guarantees on a machine with no site. Tier 1 (read-only) is always
open; tier 3 (root) needs a window the user approves with Touch ID; the machine verifies
the signature on every command and journals each one. Tier 2 (a site's run user) does
not exist there: there is no site.

## What the code already allows, and what it does not

Keyed by **server** already (no change needed):
- the three keys (`readTierKey` / `ensureTierPublicKey`, one per server and tier);
- `window-gate` at tier 3 and `window-shell 3` (no site argument);
- `tier3Target`, `box-access.window-close`, `box-access.approvers-push` (they read
  `deploy_servers`, never a deployment);
- the audit's journal read and parser.

Bound to a **site** (what this plan changes):

| Where | Binding |
|---|---|
| `box-access/core` `inspectAccessConvergeSh`, `inspectSelfTestSh` | one string mixing the site-free install (accounts, scripts, slice, polkit, sandbox) with `inspect-sql`, the run user's ACLs, Caddy's log |
| `box-access/core` `windowAccessConvergeSh`, `windowSelfTestSh` | the tier-3 install (box-id, approvers, gate, root's key line) is welded to the tier-2 account |
| `window-gate` | refuses a tier-3 statement whose `scope.site` is not a slug |
| `privileged-access` | `scope.site: z.string()`; the CHECK needs `box_site IS NOT NULL`; `grantForStatement` throws on a null site; every sentence reads "`<site>`'s box" |
| `request_box_window` | finds the server through `deploy_deployments` |
| `./equin box` | `resolveSite()` first; no `--server` |
| converge (`./equin deploy converge`) | needs a composition, a root login and the deploy key |
| the Agent access tab | a site page tab, read by deployment id |

## Design

### 1. The machine is a server in the registry, with no deployment

`deploy_servers` is already the registry of boxes, and everything that must reach the
machine later (window close, approver pushes, the keys) reads it. A home machine is a
row there with zero deployments. No new registry, no "kind" column: what a server *is*
stays derived from what points at it.

It gets **no deploy key**. The deploy key is an unrestricted login, which is exactly the
standing credential the user refused. So "Verify connection" (which logs in with it) is
not how this machine's host key gets pinned; enrollment pins it (§3).

### 2. A window is on a server; a site is optional (tier 3 only)

- `box.window`'s scope becomes `{ server, site: string | null, tier, taskId, notAfter }`.
  Tier 2 still requires a site. Tier 3 may name none.
- `window-gate`: at tier 3, `scope.site` is a slug **or null**; a null site is recorded
  and journaled as `-` (what `window-shell` already writes for an absent site). Tier 2
  is unchanged. A box whose gate predates this refuses a siteless statement loudly
  ("names no site") until its next deploy; site-addressed windows keep working on it.
- `privileged_grants`: the CHECK becomes
  `box_server_id IS NOT NULL AND box_tier IN (2,3) AND (box_tier = 3 OR box_site IS NOT NULL)`.
  New nullable column `box_server_name`: the server's name when the window was asked,
  resolved by the tool from the registry (never agent-supplied), so the card the user
  signs under says **"run commands as root on ms-a2"** rather than a `srv-…` id.
  `grantTitle`, `grantSubject`, `GrantCard`'s `subjectOf`, `tell.ts`'s three texts and
  the health row all name the site when there is one, else the server.
- `request_box_window({ site } | { server }, tier, reason, minutes?)`: exactly one of
  the two. `server` (a name or `srv-…` id) is resolved in `deploy_servers`; with
  `server`, tier 2 is refused ("tier 2 is a site's run user: name the site").
- `./equin box run --server <name|id>`: resolves the server directly; tier 1 and 3.
  `--site` is unchanged. `box sql` refuses `--server` (no site database).
  Internally `runOnBox` takes one target, `{ server, site: Deployment | null }`, so the
  "which account, which window" logic has a single spelling.

### 3. Enrollment: one command the user runs, once

A machine with no site has no converge, and agents have no root there. So the first
install is a command **the user** runs in their own terminal (their SSH passphrase and
the machine's sudo password are typed by them, to `ssh` and `sudo` directly; equin
never sees either):

```sh
./equin box enroll ms-a2 --host 192.168.1.49 --user epot
```

What it does:
1. Refuses unless main holds a primary approver passkey (it does: "This Mac (Touch
   ID)", 2026-12-08). The first passkey reaches a box only at install time, trusted on
   first use; an install with none would leave a gate nobody can open.
2. Creates the `deploy_servers` row (name `ms-a2`, no deploy key) if absent, mints the
   tier-1 and tier-3 keys (`ensureTierPublicKey`), reads the approvers and the unexpired
   approver changes in one snapshot (as converge does).
3. Generates the **box base** script (below), prints its path and what it installs,
   uploads and runs it through the system `ssh -t <user>@<host> sudo bash <script>`
   (the user's own config and agent, an interactive TTY for the two prompts).
4. Pins the host key: learned on the first tier-1 connection, and refused if the user's
   `~/.ssh/known_hosts` holds a different key for that host (it already holds this
   machine's ed25519 key).
5. Proves it from outside: a tier-1 command runs; a tier-3 command with no window is
   refused `no-window`.

**The box base script** is the site-free half of what converge installs today, from the
same generators, split rather than copied:

- `box-access/core`: `inspectBaseConvergeSh` (accounts, `inspect-shell` / `-sandbox` /
  `-run`, the sudoers line, slice drop-in, polkit rule, cron/at deny) and
  `inspectSiteConvergeSh` (`inspect-sql`, its sudoers line, the ACLs);
  `windowBaseConvergeSh` (`/etc/equin/box-id`, approvers + consumed changes, the gate,
  `window-shell`, root's tier-3 key line) and `windowSiteConvergeSh` (the tier-2
  account, `site-sql`, its sudoers). The self-tests split the same way.
- Converge composes base + site, in today's order. **The script converge generates for
  equin.ai must come out byte-identical** (checked by diffing the generated script
  before and after the split).
- The base script is self-contained (`put` / `staged` helpers included), takes the root
  lock, and ends with the base self-tests: the read-only account's denials (sudo, its
  own key and scripts, cron, the network, the sandbox escape probes) and tier 3 refusing
  with no window and with a forged one. Any denial that does not hold fails the
  enrollment.

**Later updates** of the gate or scripts need no terminal: `./equin box enroll ms-a2`
run by an agent inside an open tier-3 window sends the same script through the window
(on stdin), so an update is a Touch ID approval and is journaled like any root command.

### 4. The record

`journalctl -t equin-inspect -t equin-window` on the machine, as on a site's box.
The audit read becomes keyed by server (`readAgentAccessAudit(serverId)`; the site tab
passes its deployment's server), and the Deploy app's **server page** gains the same
Agent access section, so the machine's record is readable without a site page.

### 5. Probes that assume a deploy

`box-os` probes every registered server every 6 h through the tier-1 key. Its OS checks
(pending reboot, apt lag, end of support) are right for this machine too. The checks of
what converge installs (Caddy's version, the weekly reboot window, the update policy)
apply only to a server with a deployment; they are skipped for one without, not
reported as "behind".

## What it does not stop (unchanged, stated for this machine)

- Both keys and an open window's assertion are readable by any agent on the Mac: a
  deliberate agent could run commands in another conversation's **open** window. No
  agent can open one: that takes the passkey.
- A process detached as root outlives its window.
- Tier 1 reads every journal and world-readable file on the machine (not `/home/epot`,
  which Ubuntu creates `750`). It has no network and cannot write outside its private
  `/tmp`.
- The user's own passphrase-protected key keeps its full login. That is theirs.

## For the setup task that follows

- "Key-only SSH" must keep root reachable by key: set `PermitRootLogin
  forced-commands-only` (stricter than today's default, and all tier 3 needs), never
  `no`.
- Tier 3 has no TTY and a 600 s limit per command. A step that needs the LUKS
  passphrase (enrolling the TPM) is one the user types into their own terminal; the
  agent prepares and verifies around it.
- The host is a DHCP lease. The pinned host key makes a changed address safe (another
  machine at that address fails the pin, loudly); after the reservation, the server's
  host is edited once.

## Unverified until implementation

- **Ubuntu 26.04 ships `sudo-rs`**, not classic sudo. The sudoers lines and `sudo -n`
  used here are plain, and the self-test proves each on the machine, but this is the
  likeliest place for a surprise (equin.ai's box is an older Ubuntu).
- `python3`, `openssl`, `polkit` present on a minimal install (the script installs
  what is missing, as converge does).
- Whether the forced-command request can carry the base script on stdin through
  `window-shell 3` within its limits (§3, later updates).

## Work, in two tasks (supervisor mode)

One context will not hold all of it (the gate, the two script generators and their
tests are ~3,500 lines to change carefully, plus the grant schema and the CLI), so I
will switch to supervisor mode and run these as child tasks.

### Task A: the mechanism, and enrolling the MS-A2 (this is the "done when")

Files:
- `plugins/auth/plugins/privileged-access/`: `core/internal/statement.ts` (nullable
  site), `core/internal/records.ts` (`boxServerName`, `grantTitle`),
  `server/internal/tables.ts` (CHECK, column; migration generated by `./equin build`),
  `server/internal/grants.ts` (`GrantAsk`, `grantSubject`, `readBoxWindow`),
  `machine/internal/tell.ts`, `web/components/grant-card.tsx`,
  `web/components/open-windows-row.tsx`; tests `grants.test.ts`, `statement.test.ts`.
- `plugins/apps/plugins/deploy/plugins/box-access/`: `core/internal/window-gate.ts`,
  `core/internal/box-scripts.ts`, `core/internal/window-scripts.ts` (the base / site
  split, the standalone base script), `server/internal/windows.ts`
  (`request_box_window`'s `server` arm); tests `window-gate.test.ts` (a siteless tier-3
  window opens, runs, closes; tier 2 still needs its site), `box-scripts.test.ts`.
- `plugins/framework/plugins/cli/plugins/deploy/cli/internal/converge-script.ts`:
  compose base + site.
- `plugins/framework/plugins/cli/plugins/box/cli/`: `--server`, the `enroll`
  subcommand, `internal/session.ts`.
- `…/tool-call/plugins/main-write/web/components/request-main-write-view.tsx`: the
  transcript card names the server.
- Docs: both CLAUDE.md files.

Then, with the user: they run the enroll command; I verify.

### Task B: the record and the probes (after A)

- `box-access/plugins/audit`: read by server; the Agent access section on the server
  page (`servers/web/components/server-page.tsx` through its section slot).
- `box-os`: scope the converge-state checks to servers with a deployment.

## Verification

1. `./equin test` on the three plugins' suites; the gate tests run the real script with
   real signatures.
2. The converge script generated for `website` before and after the split: identical.
3. `./equin build`; a window request against a fake server row in the worktree: the
   card reads "run commands as root on ms-a2" (screenshot).
4. After the push, on the real machine (main's backend owns the grants):
   - the user runs `./equin box enroll ms-a2 --host 192.168.1.49 --user epot`; its
     self-tests pass;
   - `./equin box run --server ms-a2 'uname -a; systemctl is-system-running'` works
     with no user action;
   - `./equin box run --server ms-a2 --tier 3 'id'` is refused `no-window`;
   - `request_box_window({ server: "ms-a2", tier: 3, reason })`, the user approves with
     Touch ID, the same command prints `uid=0(root)`;
   - `./equin box run --server ms-a2 'journalctl -t equin-inspect -t equin-window -n 20'`
     shows all three (the read, the refusal, the root command);
   - `release_box_window`, then the tier-3 command is refused again.
5. equin.ai is untouched until its own next deploy, which installs the new gate; its
   site windows keep working before and after.

## As built (Task A)

What the user signs, what the machine enforces and what the user does are as designed.
The differences are in spelling and in where code sits:

- **No site is an absent key, not `null`.** The statement's canonical JSON holds no
  null (`canonicalJson` refuses one), so a server-addressed window's scope is
  `{ server, tier: 3, taskId, notAfter }` with no `site` key. In TypeScript it is
  `site: string | null`; the grant's `boxSite` column is null. The gate takes an absent
  key at tier 3 only, refuses a present key that is not a slug (a JSON `null` included),
  and records / journals the site as `-`.
- **The generators are split in place.** `box-scripts.ts` and `window-scripts.ts` return
  base parts and site parts; `inspectAccessConvergeSh`, `inspectSelfTestSh`,
  `windowAccessConvergeSh` and `windowSelfTestSh` keep their names and interleave the
  parts in the order they had, so `converge-script.ts` composes nothing new (its only
  change: the `put` / `staged` helper, `PUT_HELPER_SH`, moved to box-access core, which
  the base script needs). There are no `inspectSiteConvergeSh` / `windowSiteConvergeSh`
  exports. The base entry points are `inspectBaseConvergeSh`, `inspectBaseSelfTestSh`,
  `windowBaseConvergeSh`, `windowBaseSelfTestSh`, composed by `boxBaseScript`.
- **Byte identity, measured.** The `website` converge script (both edges) generated at
  the merge base and after the split with the old gate text: identical (`cmp`). With the
  new gate, the only difference is inside `window-gate` itself (the siteless tier-3
  arm): equin.ai's box gets it at its next deploy and behaves the same for
  site-addressed windows.
- **The lock is the caller's.** The base script takes no lock itself; both callers run
  it under the box's deploy lock (`flock -o /run/equin-box.lock bash <script>`), as
  converge's scripts are run.
- **The host key is pinned from the user's `known_hosts`**, not learned and then
  compared: enroll reads the host's lines there (their own `ssh` has just accepted that
  key) and makes them the pin for its first tier-1 connection, so another key fails by
  construction. Only when their file holds no line for the host (another known-hosts
  file, a `HostKeyAlias`) is the key learned on first use, with a warning.
- **The script travels by `scp`, then `ssh -t … sudo`**, over one shared connection
  (the passphrase is asked once), to a file in the user's home that is removed when the
  run ends. Enroll refuses to start without a terminal, and outside main's checkout.
- **Preflight refusals** (before anything is written, each named): not root, no systemd,
  no cgroup v2, a missing command, `visudo -cqf` unusable or refusing the account's
  sudoers line, no `@includedir /etc/sudoers.d` (in `/etc/sudoers-rs` when sudo-rs has
  one), an sshd config `sshd -T` cannot read back, `PermitRootLogin no`,
  `PubkeyAuthentication no` (both asked per account). `AllowUsers` / `AllowGroups`
  only warns.
- **A deploy server cannot be enrolled** (it holds a deploy key): converge owns its box
  access and "Verify connection" its pin; enrolling it would overwrite both.
- **The later update's journal entry names the script by sha256**: the gate journals
  the command, not its stdin, so the command checks the script's hash before running it.
- **The base self-test's whole-host scans skip network mounts** (NFS, CIFS, sshfs…): a
  home machine may mount some, and the scan must stay inside a command's time limit. A
  site's converge scans as before. A very large local disk could still make the
  in-sandbox scan outlast its 120 s: the self-test then fails with "did not run in a
  sandbox with its own /tmp, so the sandbox was not tested".
- **`box sql --server` is refused** (a server addressed by itself has no database), as
  is `--tier 2 --server`.
- `open-windows-row.tsx` needed no change: it draws `grantTitle`, which now names the
  server.

Still unverified, because nothing ran on the machine: everything under "Unverified
until implementation" above. The enroll run is the proof of each.

## As built (Task B)

- **The record is read by server.** `deploy.box-access.audit` takes `serverId`
  (was `deploymentId`; the `deployment-missing` reason is gone). A site's Agent access
  tab reads its deployment's row and passes its server, so its content is unchanged.
  The server page gains an **Agent access** section (main column, shut by default:
  its body reads the box over SSH, itself an audited command, so it runs only when
  opened; Refresh sits in the body for the same reason). Its unreadable sentences
  name `./equin box enroll <name>` for a server no site deploys to, and the deploy /
  Verify connection for one that hosts a site.
- **The OS verdict takes the server's scope** (`BoxOsScope`: `hosts-site` | `no-site`,
  a required argument of `boxOsProblems`), read from the registry at each probe (does
  any deployment name the server now) and stored with the read, so the health row,
  its facts and the report agree; never guessed from what the probe found. A server
  whose sites were all removed is `no-site` too (nothing of converge's is kept up on
  it); a site added to an enrolled server is judged as one at its next probe. For `no-site`: no `caddy-behind` (a Caddy found
  there is its owner's); a pending reboot is judged by age alone (8 days attention,
  30 critical, as for any box with no scheduled window) and says "nothing of equin's
  reboots a server that hosts no site"; the facts say "Reboot window: None"; the
  `box-os-behind` report carries the scope (default `hosts-site` for older reports)
  and its remedies name no deploy and read the box with `./equin box run --server <id>`;
  the security-updates and lists-stale remedies say the owner's apt setup governs
  (enroll installs no update policy). Security updates, stale lists, unreadable
  updates and end of support are still judged as on any box.
- **Not confirmed on the machine** (it is not enrolled yet): what its probe actually
  reads — whether `apt list --upgradable` / `distro-info` / `update-success-stamp`
  answer there as on the Ubuntu server (a non-Ubuntu or desktop install may make
  `support` unknown or `lists-stale` fire), and whether its security updates are
  installed by an unattended-upgrades it runs (a machine without one would show
  `security-updates` attention after 2 days, which is then true but its remedy
  assumes unattended-upgrades).
