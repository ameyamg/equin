# Agent access to a deployed site's box: read freely, change only with your approval

Status: **approved (D6, dec-1795635668-dbtes7). Tier 1 built; tiers 2 and 3 built
2026-12-08** (task-1796735675… attempt att-1796735675-8ebxcq), as described in
`plugins/apps/plugins/deploy/plugins/box-access/CLAUDE.md`. Differences from §3: a
window also names its `site` and is bound to the requesting conversation; the
signature is re-verified on every command, not only the first; tier 2 runs commands
as one account per site, `equin-site-<site>` (§3 had one `equin-site` per box,
which would have let a window signed for one site act as every site on the box),
which reaches only its own run user through `sudo -u svc-<site>`. The box-side
`approvers.change` (recovery without the deploy key) is built: main pushes each
signed change it applied through the tier-3 key and the box's gate verifies and
applies it (box-access CLAUDE.md, "Approver changes"); the first passkey still
reaches a box only by a deploy.

Approvals, approver registration and recovery are **not designed here**: they are the shared
`privileged-access` primitive, owned by
[`2026-11-27-global-main-write-gate-privileged-access.md`](2026-11-27-global-main-write-gate-privileged-access.md)
(task-1795748981-5fs059, which also backs main's write gate, D10). This doc is that
primitive's box-side consumer: grant kind `box.window`.

**Decided with the user:**
- three tiers: read-only, site, root (§1–§3);
- tiers 2 and 3 open only with the user's Touch ID, as a **window** that lasts until the task ends,
  not an approval per command (§3);
- the Caddy access log stays on, with masked IPs (§7);
- tier 1 reads every database table, PII included, and every query is audited;
- the deploy key is not made hardware-backed for now (§5.4).

**Open:** whether the Proton Pass recovery passkey is recovery-only (recommended) or may also
approve windows (§3).

## The problem, as it stands today

- **One key does everything.** The `deploy_servers` row for equin.ai
  (`srv-1784718612584-q17b8x`, 49.13.197.105) logs in as **`root`**. Its private key
  lives in central's secret store (`deploy-ssh` namespace, instance scope). Deploys,
  the health probe, the box link's tunnels, `host-query`, the table mirror and the
  site-reports import all use that same root key.
- **Any agent can read it.** In both investigations (task-1795027202-tomf07,
  task-1795038446-o1bisb) the agent wrote a scratch `boxlog.ts` that called
  `getServerSshPrivateKey(…)` with `centralSecretStoreFor(main)`. It then ran
  `sshRun({ user: "root", … })`: `journalctl -u equin@website -u caddy`, `ls
  /srv/equin/…`, and
  `sudo -u svc-website … pg_dump -h /proc/$MAINPID/root/tmp/sgs-* -U singularity -d website -t site_reports`.
  Every one of those ran as root. Nothing on the box tells an investigation from a
  deploy.
- **Why nothing on this computer stops it.** Agents run as the same macOS user as the
  app. The secrets API's caller header is a claim made by the caller, not proof of who
  it is (secrets CLAUDE.md, *Per-secret ACLs*), and "main is read-only for agents" is a
  header check that only guards against accidents. Any rule this computer applies to a
  determined same-user process can be bypassed. **So the real boundary has to be on the
  box.**
- **Visitor data is untrusted input.** Investigations read `site_reports`, site
  messages and logs. Visitors write all of these, so text in them can try to steer the
  agent (prompt injection). Today, an agent steered that way holds root.

Design goal: an investigating agent can look at **anything that is not a secret**
without asking. **Anything that changes the box** runs only after you approve that
exact operation. The box itself enforces both rules, whatever the agent does on this
computer.

## Overview

| Tier | Credential (on this computer) | Account on the box | Can do | Opens |
|---|---|---|---|---|
| **1. Read-only** | `inspect` key | `equin-inspect` | read logs, files, processes, every DB table | always, no approval |
| **2. Site** | `site` key | `equin-site` | everything the site's own user can: DB writes, app data and config, restart / stop the site's unit, its tools | a `box.window` grant you sign with Touch ID |
| **3. Root** | `root-op` key | `root` | anything | a `box.window` grant you sign with Touch ID |
| Deploy | `deploy` key (today's key) | `root`, unrestricted | deploy runs only | n/a (§5) |

All three tiers run **any** shell command. Nothing is checked command by command: the account's
permissions are the guard, and tiers 2 and 3 additionally need an open window. The box enforces
both (the tier-2 and tier-3 forced commands verify the window themselves), whatever the agent
does on this computer. Every command in every tier is logged on the box (§4).

```sh
./equin box run  [--site website] [--tier 1|2|3] '<any shell command>'
./equin box sql  [--site website] [--tier 1|2] 'select … / update …'   # psql, sugar over run
```

A tier-2 or tier-3 run with no open window fails with `no-window`, naming the MCP tool that asks
for one: `request_box_window({ site, tier, reason })`. The agent ends its turn and is woken when
you approve or deny.

---

## 1. How agents reach the box, and with what

- **A new key pair per server**, the `inspect` key. It is minted locally like today's
  key (`servers`' ssh-keygen path) and stored under a new secret namespace,
  `deploy-inspect`. Agents are *meant* to use it, so it does not need hiding: its power
  is bounded on the box.
- **Converge installs it** as the authorized key of a new system account,
  `equin-inspect`, on the line:

  ```
  restrict,command="/usr/local/lib/equin/inspect-shell" ssh-ed25519 AAAA… equin-inspect@<computer>
  ```

  - `restrict` disables port, agent and X11 forwarding and PTY allocation. So the key
    cannot open a tunnel to the gateway's loopback port, where a request with no
    forwarding headers counts as the **owner**.
  - The forced command runs the client's `$SSH_ORIGINAL_COMMAND` with `bash -c`, as
    `equin-inspect`. Before running it, it logs the command (§4), and it applies
    bounds: a 120 s timeout, 16 MB of output, `ulimit -f` 64 MB. With no command
    given, it refuses.
- **The transport is today's `infra/ssh` `sshRun`** (the OpenSSH binary) with the
  pinned host key. `./equin box run` resolves the site to its server, reads the
  inspect key and runs it. The command travels as `v1 <conversation-id> <base64
  command>`, so quoting cannot break it and the box can record who asked. A raw `ssh`
  with the key still lands in the same forced command and is logged as
  "unattributed".
- `--out <file>` writes the output to `$EQUIN_SCRATCH` for large dumps (whole log
  windows, a table export).

## 2. What "read" means, and how the box enforces it

**Definition.** A read is any command that changes nothing the site, Caddy, the
firewall, systemd or the database depend on, and reveals no credential. Scratch writes
go to the command's own private `/tmp` and `/var/tmp`, with bounds; every other path is
read-only to it (2026-12-08: each command runs in its own sandbox unit, see
box-access's CLAUDE.md — a command had written `/dev/shm`).

The account is the enforcement. Being honest is not required: the kernel and Postgres
refuse everything else.

| Wants to read | Granted by | Notes |
|---|---|---|
| journald (`equin@website`, caddy, sshd, kernel) | group `systemd-journal` | `journalctl -u … --since …` works as-is |
| `/var/log/*` (ufw.log, kern.log, auth.log) | group `adm` | the firewall log the first investigation used |
| the Caddy edge access log | a POSIX ACL `u:equin-inspect:r` on the file, plus a default ACL on its directory so rolled files inherit it | Caddy's TLS keys in `/var/lib/caddy` stay unreadable |
| the app's own logs (`<data>/logs/*.jsonl`) | an ACL `rX` on `data/logs` only | the rest of `data/` (Postgres files, sockets) stays `750 svc-website` |
| releases, unit files, the Caddyfile, `/etc` | world-readable already | |
| processes (`ps`, `top`, `ss -tln`, `free`, `df`, `systemctl status`) | default | other users' `/proc/<pid>/environ` and `fd` are denied by the kernel |
| **the database** | Postgres role `equin_inspect` (below) | |

**What stays denied.** This is the Unix default for a non-root account, re-checked by
converge on every run (§6):

- `/run/credentials/*` (decrypted deploy secrets) and
  `/var/lib/systemd/credential.secret`;
- the unit's EnvironmentFile (`0600 root:svc-website`), `/root`, `/etc/shadow`, the SSH
  host keys, Caddy's ACME keys;
- the account is not in `sudo`. A polkit rule returns `NO` for every action it asks
  for, so `systemctl restart`, `reboot` and `loginctl` are refused without a password
  prompt.

**No network for the account.** *(As built: the slice's `IPAddressDeny=any`.
An nftables `skuid` rule was planned, but it would have to coexist with ufw's
tables.)* The account's slice drop-in denies every IP packet to and from its
processes. Unix sockets (journald, the Postgres socket) are not IP, so they
still work. Without the network, the account cannot:

- reach the gateway's loopback port (owner powers: `/gateway/*` stop or restart,
  owner write endpoints);
- reach PgBouncer over TCP;
- send data anywhere else.

**The database: a read-only role, through one sudoers line.** *(As built. The
planned second socket and `peer` auth were dropped: it changes how the
production app itself authenticates, for no gain.)*

- The release cluster is `trust`-authenticated, and its socket is inside the
  unit's `PrivateTmp`. Only the run user (the same uid, through
  `/proc/<MainPID>/root`) or root reaches it.
- The inspect account gets exactly one command as the run user, through
  sudoers: `inspect-sql <composition>`, with the SQL on stdin.
  - It finds the running release's psql and the socket.
  - It creates the role `equin_inspect` once: `LOGIN`, member of
    `pg_read_all_data`, `default_transaction_read_only`,
    `statement_timeout 30s`, `CONNECTION LIMIT 2`, nothing else.
  - It runs the SQL with `psql -c` as that role.
- **No backslash.** `trust` would let psql reconnect as the superuser
  (`\c - <superuser>`). Every psql meta-command starts with a backslash, so
  SQL containing one is refused. A literal backslash is spelled `chr(92)`.
- SQL can raise its own timeout, so after each call the superuser terminates
  any `equin_inspect` backend older than 130 s.
- The converge self-test proves both: a `\c` reconnect is refused, and the
  session is neither privileged nor writable.

**Resource bounds.** The same slice drop-in sets `CPUQuota=50%`,
`MemoryMax=512M` and `TasksMax=64`. Each command also gets a 120 s timeout, a
16 MB stdout cap and `ulimit -f` 64 MB.

## 3. Tiers 2 and 3: windows you open with Touch ID

**The accounts.**
- **Tier 2, `equin-site`.** It logs in with the `site` key through the forced command
  `/usr/local/lib/equin/window-shell 2`, then runs the command as the composition's run user
  (`svc-website`), via one sudoers line: `equin-site ALL=(svc-website) NOPASSWD: ALL`, plus
  `systemctl restart|stop|start equin@website` as root. So it has the site's power, and nothing
  more:
  - writes to the database (the run user reaches the socket and maps to the app's role, §2);
  - edits the app's data and config tree;
  - restarts or stops the site.

  It still can't read `/run/credentials`, change sshd, the accounts, the firewall, Caddy or
  packages, or install approvers.
- **Tier 3, `root`.** It logs in with the `root-op` key through `window-shell 3`, which runs the
  command as root. That is anything at all.
- Both keys can be held by agents. Without an open window, the forced command refuses every
  command.

**Opening a window: a `box.window` grant** (shape and ceremony from the shared primitive):
- **Scope:** `{ server, tier, taskId }`.
- **Uses:** `"window"`.
- **`expiresAt`:** "until the task ends" is the UI default. The primitive turns it into a hard
  12 h cap, renewable by a new grant, plus an **unsigned close** that main sends the box when
  the task ends. Close only removes power, so it needs no signature.
- **How it reaches you:** the primitive surfaces the request:
  - a card in the asking conversation;
  - a bell notification, also shown in the menu-bar panel;
  - this site's **Agent access** tab in the Deploy app.

  You Approve with Touch ID, or Deny with a note.

  On a Mac without Touch ID, the passkey's user verification is the Mac password (the user's
  choice, D10). Main's own write window may be a plain click there, but a `box.window` always
  needs a passkey signature, because the box verifies it: UV must be set, whichever way the user
  verified.

**The box verifies the window itself.** The first command after approval carries the signed
assertion. `window-shell` checks it against the statement rules of the shared doc (*The signed
statement*: narrowed-JCS canonical JSON, challenge = sha256 of those bytes, UP and UV set, rpId
and origin), using `openssl dgst -verify` plus a small script. It checks:
1. the signing credential is a **primary** in `/etc/equin/approvers`;
2. `kind = box.window`;
3. `scope.server` is this box, and `scope.tier` is this account's tier;
4. it has not expired;
5. the `grantId` was never opened before.

It then records the window, root-owned, in `/var/lib/equin/windows/<grantId>` with its expiry.
Later commands name the `grantId`, and `window-shell` runs them while that window is open and
unexpired. An unsigned `close <grantId>` ends it early.

**Approvers on the box.** `/etc/equin/approvers` holds the primitive's credentials with their
role tags:
- a `primary` opens windows;
- a `recovery` approver may only sign `approvers.change` statements (add or remove a primary),
  which `window-shell` verifies with the same code and applies.

This lets recovery reach the box after the Mac is lost without the old deploy key. Converge also
writes the file from the primitive's registry, so both paths agree. Every approver change is
logged and shown loudly in the Agent access tab.

**Proton Pass (open).** The user keeps a recovery passkey in Proton Pass. Recommended: it is
`recovery` only. An unlocked Proton Pass in Chrome can sign without a fingerprint, and an agent
driving that Chrome could otherwise open a window. The alternative is that it may also open
windows, as a second primary.

**If the Mac is lost:**
- The site keeps running.
- Tiers 2 and 3 can't open: the primary was on that Mac.
- On a new Mac:
  1. Register a new Touch ID primary, signed by the Proton Pass recovery passkey, which also
     removes the old one.
  2. Mint new keys. The server page already has the flow for this.
- Hetzner's web console gives a root shell independent of all of this, and stays the last
  resort.

## 4. The audit trail

The box is the record, because it sees every command whichever way it arrived:

- `inspect-shell` and `window-shell` each write one journald entry per command
  (`SYSLOG_IDENTIFIER=equin-inspect` / `equin-window`). Each entry carries:
  - the command, its sha256, the conversation id (or `unattributed`) and the request id
    for an operation;
  - the start time and duration, the exit code, and the output size.
  - a run id (`INSPECT_RUN`, the shell's own process identity) shared by all the
    entries of one session, which is how they are paired.
- `inspect-sql` journals each query it receives on stdin, whole (at most 64 KB; larger
  is refused), before running it. It runs as the run user and finds its session's run
  in the process tree, so the command cannot skip it or attribute the query to another
  run. (Added 2026-12-06: until then a query sent on stdin was not recorded at all.)
- sshd's own entries (`Accepted publickey for equin-inspect … SHA256:<fp>`) are
  written by root and pin each session to its key.
- **Completeness, not unforgeability.** The inspect account is in no position to delete
  or edit journal entries. It could *add* fake ones with `logger`, but a real command
  never goes unrecorded. `window-shell`'s window records are root-owned and its entries carry `_UID=0`, which the account cannot
  forge. If you want every sub-process too, auditd's `execve` rule for the account's
  uid is the stronger option. I left it out because it adds a package and log volume.
- **Retention.** journald keeps entries for as long as its disk cap allows. The
  Agent access tab reads them back with the inspect key itself:
  `journalctl -t equin-inspect -t equin-window -o json --since …`. Each command is
  linked to its conversation. No local copy is needed, so there is no second log that
  could disagree with the box.
- **Windows** also keep their grant row in the shared primitive: request, approval (with the
  credential that signed it), close.

## 5. Keeping the deploy key inside deploy

The honest limit: on this computer, a process running as your user can read anything
your user can read. That includes central's encrypted blob, its `.key` fallback, and
the Keychain item, once bun has been allowed to use it. So this section **reduces how
easily** the key can be reached. It cannot make it impossible. The box-side design
above is what makes that acceptable: with §1–§4 in place, no investigation needs the
deploy key at all.

1. **No API hands out the key (rung 1 on this computer).**
   - `getServerSshPrivateKey` stops being exported from `servers/server`.
   - The `deploy-ssh` namespace is declared `sealed`. Central never returns a sealed
     value over `/api/secrets/get`. Instead it serves an **ssh-agent socket for one
     deploy run**: it opens when the run starts and closes when it ends, and the
     private key bytes never leave central.
   - `sshRun` takes `SSH_AUTH_SOCK` in place of a key file.
   - The only callers that open a run socket are the deploy orchestrator and
     `./equin deploy`.
   - The scratch-script path the two investigations used then has nothing to call.
2. **The other root-key consumers move off it.**
   - Health probes, box-link tunnels, `host-query`, the table-mirror pull and the
     site-reports import only need the gateway's loopback port.
   - They move to a fourth, **link** key:
     `restrict,port-forwarding,permitopen="127.0.0.1:<loopback>",command="/bin/false"`,
     on a non-root account.
   - The deploy key is then used *only* by deploy runs.
3. **A guard** (`guards/agent-policy`) refuses agent Bash and script runs that name
   `deploy-ssh`, `getServerSshPrivateKey`, or central's `/api/secrets/*` with a sealed
   namespace. Its message points at `./equin box`. Per the guard rule, its comment
   says: `Compensates for: same-user agents can reach central's store (task-…)`.
4. **Optional, strong:** make the deploy key a hardware-backed key that needs Touch ID
   on every use (Secure Enclave via an `sk-` key, or Secretive). Then even the deploy
   key can only act with your finger. The cost: automatic deploys, on push or on a
   schedule, would wait for a touch. I'd leave this for later unless you want it now.

## 6. Converge owns the box-side pieces

All box-side pieces are new idempotent steps in `converge-script.ts`, so every deploy
repairs drift:

- the `equin-inspect`, `equin-site` and `equin-link` accounts and their groups and ACLs;
- the forced-command scripts `inspect-shell` and `window-shell` (`put`, content-compared);
- the `authorized_keys` lines for `equin-inspect`, `equin-site`, root's `root-op` key and `equin-link`;
- the tier-2 sudoers line and `window-shell`;
- the slice drop-in (no IP, resource bounds) and the polkit rule;
- the one `inspect-sql` sudoers line;
- `/etc/equin/approvers`;
- the pg socket directory.

Nothing ships in the release: the read-only role is created by `inspect-sql` on first use.

**Checks after converge.** Converge then runs a self-test as `equin-inspect` and fails
the deploy if any of these does *not* fail:

- `cat /run/credentials/*`, `cat <envfile>`;
- `curl 127.0.0.1:<loopback>`;
- `psql -c 'create table x()'`, `psql -U singularity`;
- `systemctl restart equin@website`.

If any of these succeeds, the box is not as designed, and it says so loudly.

## 7. The Caddy access log: it is already on (decided: keep it, mask IPs)

- The decision said Caddy keeps no access log. That stopped being true on 2026-11-19
  (34baa6370f): every request is logged to a file with protocol, status, bytes,
  duration, URI and **the visitor's IP** (`client_ip`, the real visitor behind
  Cloudflare).
- Bounds: 100 MB rolls, 30 rolls, 14 days. Headers and TLS details are dropped.
- It exists because a dropped module fetch could otherwise only be guessed at. The
  first investigation needed exactly that.

Options:

- **A. Keep it, mask the IPs** (recommended). Caddy's `ip_mask` filter keeps
  `/24` (IPv4) and `/48` (IPv6) on `request>remote_ip` and `request>client_ip`. You
  keep everything an investigation uses (one visitor's request sequence, by time and
  network) without storing whole addresses. This matches the site analytics, which
  keep only the country.
- **B. Keep it as it is.** Full IPs for 14 days.
- **C. Turn it off.** Lost-fetch questions go back to being guesses.

With this design, agents can read the log (§2 ACL). That is part of what you decide
here.

## 8. Phasing (after approval)

1. **Tier 1.**
   - The inspect account, key and forced command.
   - The slice (no IP, bounds) and polkit rules.
   - `inspect-sql`, its sudoers line, and the read-only role.
   - `./equin box run|sql`, the journald audit, and the Agent access tab's read audit.
   - The converge self-test and the IP-masked access log.

   Verified on equin.ai by redoing the first investigation's reads through `./equin box`, plus
   the self-test.
2. **Tiers 2 and 3**, once the shared `privileged-access` primitive lands:
   - the `equin-site` and `root-op` accounts and keys;
   - `window-shell` and its verifier;
   - the `box.window` grant kind, `request_box_window`, and the approvers file.

   Verified with an approved window running a harmless command, then a denied, an expired, a
   replayed and a tampered grant, each refused by the box.
3. **Deploy key sealed:** the link key for the read-only consumers, the sealed namespace with
   the ssh-agent socket, and the guard.

Each phase is pushed on its own.

## Unverified until implementation

These are read from code, not checked on the box. I did not SSH in, since doing that
with the deploy key is what this design replaces. The implementation checks each one
through converge's own run:

- the `acl` package is present (Ubuntu server ships it);
- polkit's JS rules are supported (polkit ≥ 0.106; Ubuntu 24.04 has 124);
- Chrome accepts `equin.localhost` as a WebAuthn rpId (it is a secure context; if it
  does not, the rpId is `localhost`);
- Postgres accepts several `-k` directories with the current `SERVER_SETTINGS`.
