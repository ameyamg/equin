# Main accepts changes only from your browser; agents ask, you approve with Touch ID

Status: **phase 1 landed (9f76986c9d); phase 2 built with the switch OFF**
(task-1795748981-5fs059, decisions D10 dec-1795714646-6ohv31 and D11
dec-1795750165-rya5g8). What is built and where it differs from this doc:
`plugins/auth/plugins/privileged-access/CLAUDE.md`. Differences: the
caller is read from the request (`writeCallerOf`), not a gateway stamp; a
plain click approves only before the first passkey exists; `unknown` callers
are refused like tools under enforce (none seen in phase 1). It is aligned
with the box-access design (D6, task-1795039269-s4k5vn,
`research/2026-11-25-global-box-investigation-access.md`): **this doc owns the shared
approval primitive**, and that doc owns everything on the server.

## The problem

On 2026-11-26 an agent's `./equin url` printed main's address instead of its build's. Its
plain `curl` then wrote to main (`POST /api/config-orphans/discard`) and removed one of
your config overrides. The agent restored it, and the URL bug is fixed (2c153fd3a5).

The gap behind it is still open. Main refuses a write only when the request **labels
itself** as an agent's. Only the agent browser sends that label. A request with no browser
behind it, such as `curl`, a script or the CLI, is taken for you (`gateway/principal.go`:
"no `Origin`, no `Sec-Fetch-Site`" = a local tool = the owner).

## The idea

**Main only accepts changes from your browser. Agents can read everything. When an agent
needs to change main, it asks, and you approve with Touch ID. That opens a window: it can
make all the changes it needs until it hands the window back, its session ends, or the
time runs out.**

| Who | Read main | Change main |
|---|---|---|
| Your browser (any browser, any profile, the menu bar panel, the extension panel) | yes | **yes, nothing to set up** |
| An agent's `curl`, scripts, the CLI | yes | **refused**, unless it holds an open window |
| The agent browser (`browser_*` tools, e2e scripts) | yes | refused (as today), unless it holds an open window |
| The agent channels: MCP tools, telemetry, compaction context, main's auto-build | n/a | yes (declared, see below) |

"Change" means a write: POST, PUT, PATCH or DELETE. Reads (GET, the live-updates socket,
`query_db`) are untouched. Agents keep full access to their own builds.

## Your flow

- **Install and every day:** nothing. No setup, no prompt, no cookie to earn.
- **When an agent asks:** a card in its conversation, plus the bell and the menu-bar panel:
  "*conv-…* wants to change main for up to 1 hour: *its reason*". **Approve** (Touch ID)
  or **Deny** (with a note). The first Approve creates your passkey with that same touch.
- **While a window is open:** the card lists each change the agent makes, live, and has a
  **Close now** button.
- **That is the only prompt you ever see.**

## How main tells your browser from everything else

A browser page sending a write always adds `Sec-Fetch-Site: same-origin`. The browser sets
that header itself, and a page's script can't change it. `curl`, scripts and the CLI don't
send it. The agent browser does send it, but our own harness already marks every agent
browser session as an agent's (`markAgentContext`, set once for the whole context, not per
script).

- **The gateway** already reads these headers for every request. It gains a second stamp
  next to the principal, `X-Equin-Caller: browser | tool`. A client-sent value is deleted,
  like the principal today. `browser` means `Sec-Fetch-Site: same-origin`, and `tool`
  means no `Sec-Fetch-Site` and no `Origin`. The principal itself is unchanged, so
  `/gateway/*` and the visitor rules work as before.
- **Main's backend** applies it in the one place every write route already goes through
  (`agentWriteGate`, `infra/endpoints/core/agent-write.ts`: raw write handlers don't
  type-check, `server-core/core/types.ts`). A write on main passes if:
  1. the caller is `browser` and the request isn't marked as the agent browser's; **or**
  2. its route is a declared agent channel; **or**
  3. it carries the token of an open window.

  Otherwise it is refused before it runs.

### The declared agent channels

Today's opt-out field, `agentWrite: "telemetry" | "agent-control"`, stays a closed list
where each entry states its reason. Two entries are added:

| Channel | Routes | Why it is safe |
|---|---|---|
| `telemetry` | reports, `logs/emit`, latency ledger, slow-ops, boot-profile, tab-memory (already declared) | observability only |
| `agent-control` | agent-write ledger revert (already declared) | undoes the agent's own writes |
| `agent-channel` (new) | `POST /api/mcp/:conversationId`, `POST /api/conversations/:id/compaction-context` | the agents' own API. Each MCP tool does its own checks |
| `build-control` (new) | `POST /api/build/restart-skip/adopt`, `POST /api/boot/gateway-report` | main's auto-build and the gateway's boot report. They change no user data |

The CLI otherwise writes nothing to main over HTTP: `push`, `test`, `await` and `check`
write files main picks up, and git. `./equin deploy` is refused if run from main's
checkout, which nobody does (deploys from the Deploy app in your browser still work). The
list was read from the code, so the rollout starts in watch mode to catch anything missed.

### The refusal an agent gets

`403 { reason: "main-write-refused", route, message }`. `fetchEndpoint` recognises it, so
no crash report is filed, as with today's refusal:

> main only accepts changes from the user's browser: POST /api/x was refused before it ran.
> Reproduce on your own build (`./equin url` prints it). If this change really must land on
> main, ask for write access with the MCP tool `request_main_write` (your reason); the user
> approves it with Touch ID.

## Windows: one approval, many changes

1. **Ask.** The agent calls `request_main_write({ reason, minutes? })` and ends its turn.
   The default is 60 minutes, and the most it can ask for is the cap (below).
2. **Approve.** You approve with Touch ID. Main opens a window for **that conversation
   only** and wakes the agent with a token.
3. **Use.** The agent sends the token as a header (`X-Equin-Grant`) on its writes from
   `curl`, a script or the agent browser. Main checks that it matches an open window. Every
   write made with it is logged against the window (route, time, status) and shows on the
   card.
4. **Close.** The window closes at the first of:
   - **the agent hands it back** with `release_main_write()`, which it is told to do as
     soon as it is done (the refusal message, the tool description and the grant's event
     turn all say so);
   - **its session ends** (it exits, or its task settles);
   - **the time runs out**;
   - **you click Close now.**

   A write with a closed window's token is refused with a message saying why.

- **Main stores only the token's sha256.** The token itself appears once, in the event turn
  that delivers it. It is bound to one conversation, so another agent that saw it in a
  transcript can't open a window for itself. But it isn't a password: a deliberate agent
  could reuse it from another process while the window is open. A short window plus the
  live log is the bound on that.
- **Extending:** when the time is nearly up, the agent asks again with a new reason, which
  means one more Touch ID.

## Approving without Touch ID (decided: option A)

Touch ID is what an agent can't fake. On a computer without it:

| Approval | Touch ID Mac | Without Touch ID |
|---|---|---|
| A main write window | Touch ID | **a plain click on Approve** |
| Anything on the equin.ai server (D6 tiers 2 and 3) | Touch ID | **your Mac password**, in the system's passkey dialog |

- **Why the server always needs a passkey:** the server checks the signature itself
  (openssl, D6), and a click can't produce a signature. Your Mac password is the system's
  own fallback for a passkey on a Mac without Touch ID.
- **The cost of the plain click, accepted:** on those computers, an agent that deliberately
  fakes a browser click could approve its own main window. It still can't approve
  anything on the server.

## What an agent on the same Mac could still do

Agents run as your macOS user, so nothing on this Mac is a wall. This turns accidents into
refusals and makes everything else deliberate:

| Attempt | Result |
|---|---|
| `curl`, a script or the CLI writing to main by mistake (the incident) | **refused** |
| An agent's own build, open in your browser, calling main | refused: it is another site (`<wt>.localhost`), and the gateway already marks it cross-site |
| The agent browser writing to main | refused (as today) |
| A `curl` that **deliberately fakes** `Sec-Fetch-Site: same-origin` | gets through. It's the same bar as an agent deliberately editing your config files (below) |
| Claude in Chrome (the extension driving your real Chrome) | gets through: it is your browser. Don't give it the `equin.localhost` site |
| Approving its own request on a **Touch ID** Mac | impossible: it needs your finger |
| Approving anything on the server | impossible without your finger or your Mac password |

## Writes that skip HTTP

These aren't gated, and can't be on this Mac. Any process running as you can make them:

- config files under `~/.equin/state/config/`;
- main's database, written directly (Postgres trusts local connections);
- the report outbox and test-run files (these are telemetry anyway).

The only real wall would be running main as a separate macOS user that agents can't act
as. That is a big change, so I list it as a possible later step, not part of this plan.

Also not covered in this phase: central's secret store (D6 seals the deploy key there), and
the gateway's stop/restart of main (it's recoverable, and main's auto-build uses it).

## The primitive: `privileged-access`

A new plugin, `plugins/auth/plugins/privileged-access`, shared with D6. It owns:

- **Approvers:** a table of WebAuthn passkeys with a role. A `primary` signs grants. A
  `recovery` passkey (D6's Proton Pass choice) can only sign `approvers.change`.
- **The ceremony:** WebAuthn on main's origin. The challenge is always
  `sha256(canonical statement)`. Without Touch ID, a main window is a plain click, recorded
  as such.
- **Grants:** `privileged_grants`, which moves through requested → approved / denied /
  expired → open → closed (`window`), or used (`once`). Each consumer declares its kind,
  its scope, its card, and what happens on approval and on close.
- **Surfacing:** the card, the bell and the menu-bar panel.
- **Audit:** `privileged_audit` records approvers added and removed, grant events, each
  write made under a window, and a sample of refused writes. It is complete, not
  tamper-proof: it lives in main's database (see above). The server keeps its own journald
  record (D6).

| Kind | Uses | Scope | Verified by |
|---|---|---|---|
| `main.write` | window | `{ conversationId, notAfter }` | main |
| `account.write` (D16 B, built) | window | `{ checkout, providerId, notAfter }` | main, asked by central per write |
| `box.window` (D6) | window | `{ server, tier, taskId, notAfter }` | the server itself |
| `approvers.change` | once | `{ add?: { credentialId, publicKey, role }, remove?: credentialId }` | main and the server |
| `deploy.secret-approve` (later) | once | `{ deploymentId, secret, fingerprint }` | main |

**Deploy-secret approvals should become a consumer, later.** Today their Approve is a plain
write. Their "fingerprint" is an HMAC of the secret's value, not biometrics, so nothing
there fits the primitive. Releasing a secret to a server deserves a Touch ID.

### The signed statement (exact, so the server can check it with openssl)

```json
{"expiresAt":"2026-11-27T15:40:00Z","grantId":"pgr-…","issuedAt":"2026-11-27T15:10:00Z",
 "kind":"box.window","origin":"http://equin.localhost:8700","reason":"…",
 "requestedBy":{"conversationId":"conv-…","taskId":"task-…"},"rpId":"equin.localhost",
 "scope":{…},"uses":"window","v":1}
```

- **Encoding:** RFC 8785 (JCS), narrowed: ASCII keys, sorted, no whitespace, UTF-8. Values
  are only objects, arrays, strings, booleans and integers within ±2^53. There are no
  floats and no `null` (an absent key instead). Times are UTC strings,
  `YYYY-MM-DDTHH:MM:SSZ`.
- **Challenge:** the raw SHA-256 of those bytes. `clientDataJSON.challenge` is its
  base64url.
- **A verifier checks:** the type is `webauthn.get`; the challenge matches; the origin
  matches; `rpIdHash == sha256(rpId)`; the UP and UV flags are set; the ES256 signature over
  `authenticatorData ‖ sha256(clientDataJSON)` verifies; the credential is in the approver
  list with the role this kind needs; `grantId` is unseen (it is the nonce); and now is
  before `expiresAt`.
- **`expiresAt` is always a concrete time.** "Until the session ends" is how the app shows
  it. Underneath, it is a hard cap plus an explicit **close** when the session ends. A close
  needs no signature, because it only removes power.
- **Caps:** 60 minutes by default for `main.write`, and at most 12 hours (D6's cap for
  `box.window`), renewable by a new grant.
- **One rpId** for both: `equin.localhost`, or `localhost` if Chrome refuses the subdomain.

### Shared with the box (agreed with the D6 agent)

- **This doc owns:** approvers, the ceremony, grants, surfacing, grant audit and recovery.
- **D6 owns:** the tiers, the server accounts, forced commands, converge and the server's
  journald.
- The server keeps its own copy of the approver list (`/etc/equin/approvers`, both roles,
  tagged). Converge writes it from main's table, and the server also applies signed
  `approvers.change` statements itself, so a lost Mac can be recovered without the old
  deploy key.

## Rollout, with no lockout possible

None of your browsers changes, so nothing can lock you out.

1. **Phase 1, watch mode.**
   - Ship the gateway's caller stamp, the channel declarations, and the gate in **report**
     mode: it accepts everything, and lists what it *would* refuse (route, caller) in
     Settings → *Privileged access*.
   - Run it a few days. Anything legitimate on the list gets declared.
2. **Phase 2, enforce plus windows.**
   - Ship the primitive (approvers, grants, card, `request_main_write` /
     `release_main_write`, close on session end).
   - Then switch the gate to **enforce** from the pane.
3. **Phase 3, the other consumers.**
   - `box.window` and the server-side `approvers.change` (D6's phase 2).
   - Then `deploy.secret-approve`.

**Rollback:** switch the pane back to report mode, or revert the commit (main auto-builds).

## Before enforcing: the `unknown` caller

A browser sends `Sec-Fetch-Site` only to a secure origin (HTTPS or
`localhost` / `*.localhost`). Main opened over plain HTTP under another name (a
LAN or Tailscale address, from a phone) sends `Origin` without it. The gate
lists such writes as `unknown`, not `tool`. Phase 2 must decide them before
enforcing: refusing `unknown` would lock that device out. Watch mode shows
whether any exist.

## Unverified until built

- Chrome accepts `equin.localhost` as a WebAuthn rpId.
- The menu bar's WKWebView sends `Sec-Fetch-Site` (WebKit has since Safari 16.4 / macOS
  13.3). If it doesn't, its writes show in the watch list, and the panel gets declared
  another way.
- Chrome on a Mac without Touch ID offers the Mac password for a passkey.

## Note 2026-12-08: `account.write` (D16 part B)

Built on this primitive: an agent asks `request_account_write({ provider,
reason, minutes })`; the user approves the `account.write` statement (scope
`{ checkout, providerId, notAfter }`) with the same passkey; no token is
minted. Central, before it hands a checkout an account's own token for a write
the request names, asks main, which allows only under an open window and logs
the write first. The checkout's app shows a banner while a window is open (a
live value read from main, re-pushed when main announces a change). Details:
`plugins/auth/plugins/privileged-access/CLAUDE.md`, "Account windows".
