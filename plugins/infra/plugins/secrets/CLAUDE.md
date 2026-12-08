# Secrets

Encrypted-at-rest key-value primitive. Consumers: `auth` (OAuth tokens / API keys) and `config` (fields declared with `secret: true`).

## Topology

- **Storage lives on the central runtime.** `~/.equin/state/secrets/secrets.json.enc` (AES-256-GCM) is read and written by the singleton `central` backend (gateway-supervised, headless). Worktree backends never touch the file.
- **OS keychain for the master key, file fallback; the file on Linux.** macOS / Windows: `@napi-rs/keyring` (Keychain / Credential Manager), falling back to `~/.equin/state/secrets/.key` (mode 0600) when the native module is missing or fails at runtime. Linux: that file only, by design — the keyring's Linux backends are the Secret Service (absent or locked on a headless server) and the kernel keyring (gone at reboot), so the key would differ between boots. Either way the key is cached in-memory after first read.
- **The key source is sticky.** A keychain with no entry defers to a `.key` an earlier fallback wrote, and no path mints a new key while `secrets.json.enc` exists — it throws `SecretsKeychainLockedError` instead, since a fresh key could never read that blob and the next write would replace every secret.
- **Worktrees call central over HTTP via the gateway.** `getSecret`/`setSecret`/`deleteSecret`/`hasSecret`/`getSecretMetadata`/`listKeysInNamespace` (`server/`) go through the `SecretStore` host service (`secrets.store`); its one provider is the `machine/` half (`centralSecretStore`), which POSTs JSON to `http://localhost:<port>/api/secrets/*`. No browser host provides it, so — portability rule 3 (`boundaries/core`) — `infra/secrets/server` and every server barrel loading it are not portable and never boot in a browser host (where `localhost:<port>` would be the visitor's own machine). A process that runs this code without booting a graph (the agent process, `./equin deploy`) names the provider itself: `provideHostServicesUnbooted([SecretStore.provide(centralSecretStore)])`, `centralSecretStore` from `infra/secrets/cli` (a `bin/` cannot import `machine/`). The gateway routes those prefixes to `central` regardless of host (see `~/.equin/state/gateway/central-routes.json`). The previous unix-socket RPC and `~/.equin/secrets.sock` are gone.
- **Boot is in central's `onReady`.** Central's plugin definition (`plugins/infra/plugins/secrets/central/index.ts`) loads the keychain, hydrates the encrypted blob, and runs the legacy `~/.equin/state/auth/tokens.json.enc` migration before the HTTP handlers are reachable. The server-side `ready` promise resolves immediately — there's nothing to wait for in-process.

## Namespaces and scopes

Secrets are addressed by `{ namespace, key }`, where `namespace` is a declared `SecretNamespace` — `defineSecretNamespace(id, { scope, worktrees })` (`core/`), spelled once by the plugin owning it. A ref naming an undeclared namespace does not compile; one id declared with two scopes (or two worktree accesses) throws. `worktrees` is required: see [Worktree access](#worktree-access).

- **`scope: "machine"`** — the user's credential, one value for every namespace on the computer (sign in once, every worktree works): `auth-tokens` (auth's `TokenStoreBlob`, keyed `blob-v1`), `claude-accounts` (per account id), `config-fields` (per config full-key, `fields/secret/config`'s `CONFIG_FIELD_SECRETS`).
- **`scope: "instance"`** — the value belongs to the instance writing it, like its DB rows (a worktree gets a fork of main's DB, not main's DB): `deploy-secrets`, `deploy-ssh`, `deploy-secret-grants`. Central keeps a **base layer** (main's) and one **overlay per caller namespace**:
  - main (`MAIN_WORKTREE_NAME` exactly — `promo-film.<main checkout>` is not main) reads and writes the base;
  - any other namespace reads its overlay, falling through to the base, and writes / deletes only its overlay (a delete is a tombstone, so main's value does not reappear). A seed or a worktree testing Set value gets its own copy and never touches main's;
  - a caller that names no namespace reads the base, and its write is refused — 403 over HTTP (`InstanceWriteRefusedError` in central).

The scope travels on every request body, read off the ref's `SecretNamespace`. The caller's namespace rides in `SECRETS_CALLER_HEADER` (`core/`): `centralSecretStore` stamps `runtimeNamespace()` per call (none when the process declared none — the agent process, a test preload without one); a CLI that acts for a checkout uses `centralSecretStoreFor(ns)` (`./equin deploy` opens its checkout's `deploy-ssh` agent run). The header is the caller's own claim — an accident guard against our own code, not authentication (single-instance ADR).

Central's in-process API (`central/`: auth, `fields/secret/config`'s central half) takes machine namespaces only and throws on an instance one: central serves every namespace and runs as none.

A backend built before scopes existed sends no `scope`; central resolves it from a closed record of the three pre-scope instance namespaces (`central/internal/legacy-scope.ts`) — never as `machine`.

Overlays of removed worktrees are not reclaimed yet (entries are tiny and bounded by namespaces).

## Worktree access

Only main is handed main's values unless the namespace says otherwise. Every namespace declares `worktrees: SecretWorktreeAccess` — what a caller that is **not main** gets: an agent worktree's backend, a composition namespace (`promo-film.<main checkout>` included), a CLI acting for a worktree checkout, a process that names no namespace (the agent process). Main is `MAIN_WORKTREE_NAME` exactly, or central's own in-process callers; a missing claim is not main.

- **`readable`** — it reads main's value. For what cannot act on the outside world, or whose power is bounded elsewhere. Shared both ways: a `machine` one is written from any checkout, as before (a Claude account added in a worktree's Settings).
- **`main-only`** — a read of a value only main's layer holds is refused: 403 over HTTP, `SecretsRefusedError` in the client, central's message naming the namespace, the declared `why`, and the coming opt-in. An `instance` namespace keeps the caller's own overlay (what it set, it reads back; its first write's `changed` is judged against its own layer, so history never tells it whether it guessed main's value). A `machine` namespace has no layer of its own: its non-main writes are refused too. `has` / `meta` / `list` still answer — set or not, never the value — so a UI can say "set on main".

| namespace | scope | worktrees | what |
|---|---|---|---|
| `auth-tokens` | machine | main-only | every account's stored tokens; checkouts get central's narrowed tokens (`auth`'s checkoutAccess) |
| `config-fields` | machine | main-only | secret config fields: OAuth client secrets, Apple signing / App Store Connect keys |
| `deploy-ssh` | instance | main-only, **sealed** | each server's deploy (root) key — never read, only used through an agent run (below) |
| `deploy-secrets` | instance | main-only | what main deploys to its sites (the Resend key, …) |
| `deploy-secret-grants` | instance | main-only | the fingerprint HMAC key (with the DB's fingerprints it would confirm a guess) |
| `site-feeds` | instance | main-only | syndication webhooks / tokens that post publicly |
| `deploy-link` | instance | main-only | each server's link key: forwards to the box gateway's loopback ports only, where an unforwarded request is the owner (the box link, host-query; `deploy/box-link/link-key`) |
| `deploy-inspect` | machine | readable | the box's inspect key: read-only, audited (`./equin box`) |
| `deploy-site` | machine | readable | the box's tier-2 key: runs only inside a window the user signed (`./equin box run --tier 2`) |
| `deploy-root-op` | machine | readable | the box's tier-3 key: runs only inside a window the user signed (`./equin box run --tier 3`) |
| `claude-accounts` | machine | readable | the added Claude accounts' API keys every agent runs on |

What breaks for a worktree: `./equin deploy` (the deploy key), the Deploy app's SSH checks and box reads (refused with the reason), the Deploy app's Secrets section and syndication, and saving a secret config field. `./equin box` works from every checkout, as that checkout (it never claims main).

The declaration rides on every request (`worktrees`, beside `scope`), like the scope: central judges by the namespace's declaration and the caller's claim (`SECRETS_CALLER_HEADER`). The claim is the caller's own — an accident guard against our own code in a worktree, not authentication. The declaration is checked against central's (main's) closed record of the namespaces that were `main-only` when access was introduced (`central/internal/legacy-scope.ts`): a `readable` claim for one is a 400, so a checkout editing its own declaration past a refusal gets nothing. A request with no declaration (a build from before) is told a main-only value is unset (never refused — its config loader would fail its boot) and its machine writes are refused, except the closed record of the two pre-declaration `readable` namespaces.

A refused read in a checkout: the config-fields loader logs it and shows the field set with an empty value; a release builds unsigned (logged). Everything else surfaces central's message. Only a 403 worded by the store (`Secrets: …`) becomes `SecretsRefusedError`.

## Sealed namespaces: an ssh-agent per run, never the bytes

A namespace whose values are SSH private keys can be **sealed**:
`defineSecretNamespace(id, { …, sealed: "ssh-key" })`. Central never returns a
sealed value over `/api/secrets/get` — to any caller, main and central's own
in-process callers included (403, `SealedReadRefusedError`, a
`SecretsRefusedError` in the client). Writes, `has`, `meta` and `list` keep
working. Today: `deploy-ssh` only, the deploy (root) key. Why: research/2026-11-25-global-box-investigation-access.md §5 —
the read API was how every reader of the box (and an agent's scratch script)
came to hold root on it.

- **Central judges by its own closed record**, `SEALED_SECRET_NAMESPACE_IDS`
  (`core/`), never by the request: a checkout re-declaring the namespace
  unsealed gets the same refusal. `defineSecretNamespace` throws at load on a
  declaration that disagrees with the record, and on a sealed namespace that
  is not `main-only`. Adding one is a reviewed edit of that list (the
  agent-policy guard reads it too).
- **A sealed read is a type error.** Refs are `SecretRef<Seal>`; `getSecret`
  (server and central) takes a `ReadableSecretRef` (`SecretRef<null>`), so a
  sealed ref does not compile there. Writes, `has`, metadata and listing take
  any `SecretRef`.
- **Using the key: `withSecretAgent(ref, { purpose, ttlMs }, fn)`** (server
  barrel). It asks central to open an **agent run** (`POST
  /api/secrets/agent/open`): central reads the value with the same layering
  as a read (main for main's layer; any other caller ONLY its own overlay's,
  whatever the declared access — never main's), makes a 0700 dir under
  `services/secret-agents/<runId>`, starts `ssh-agent -a <dir>/a.sock -t
  <ttl>`, adds the key over `ssh-add -`'s stdin (a pipe — never a file, never
  HTTP), and answers the socket path, the key's public line (`ssh-add -L`),
  the agent's pid and the expiry. `fn` gets `{ socketPath, publicKey }` — the
  `agent` arm of infra/ssh's `SshCredential`. The run is closed (`POST
  /api/secrets/agent/close`, only by the caller claim that opened it) when
  `fn` settles; `unset` when the caller's view holds no value.
- **Bounded.** `ttlMs` is required and capped at `SECRET_AGENT_MAX_TTL_MS`
  (2 h). The agent's own `-t` drops the key at the ttl even if central dies;
  central's timer ends the run then (wall time: it is an expiry). A process
  that exits mid-run (a CLI refusal's `process.exit`) skips its `finally`, so
  `withSecretAgent` also SIGTERMs the agent from an `exit` hook (only before
  the expiry — later the pid may be another process's). Central's boot sweeps
  every run dir a previous central left, killing an agent whose pid still names
  `ssh-agent`.
- **Audited.** One JSONL line per open (`caller` — the caller header —,
  `purpose`, namespace, key, expiry) and per end (`closed` / `expired` /
  `swept`) in `logs/secret-agents/agent-runs.jsonl` (a file sink). Never a
  value.
- **The honest limit.** A process running as the user can still read
  central's encrypted blob and its key (keychain or `.key`). Sealing removes
  the API that handed the key out; it does not make the key unreachable.
- `ssh-add` is the one raw `Bun.spawn` here (`exempt/index.ts`):
  `spawnCaptured` delivers stdin through a temp file, which would put the key
  on disk.

## Write history

Every entry (base and overlay) keeps its last 20 writes, `{ at, op: "set" | "delete", by: <caller namespace> | null, changed }` (`changed`: the value differs from the one the caller saw before). Never a value or a digest. `getSecretMetadata` returns `{ set, updatedAt?, history }`; the Deploy app's Secrets section shows each row's last write from it.

The blob is `{ version: 2, namespaces /* base */, overlays: { [caller]: { [ns]: { [key]: entry } } } }`; a v1 blob (no history, no overlays) upgrades in place on load (`central/internal/layers.ts`, the pure layering / history / upgrade logic, tested without a keychain or a file).

## No `web/`

The secrets plugin has no frontend. Plaintext secret values must never flow to a browser. UIs that need to show "is this secret set?" consume the `config-fields` metadata through the config plugin's `configSecretsResource`, which only broadcasts `{ set: boolean }`.

## Migration from pre-secrets auth

On central's first boot after upgrade, `migrateLegacyAuthTokens` decrypts `~/.equin/state/auth/tokens.json.enc` with its own `.key`, writes the blob under `auth-tokens/blob-v1`, and renames both legacy files to `.migrated-<timestamp>`. Idempotent — subsequent boots see the secret already present and no-op.

## Explicit deferrals

- **Hardware-backed keys** (Secure Enclave / TPM). Overkill for a dev tool.
- **Key rotation.** No `rotateKey()` yet; the blob version byte in `crypto.ts` gives us a hook if we need it.
- **Per-secret ACLs.** Beyond each namespace's worktree access (above, a guard against our own code by the caller's claim), HTTP access is gated by the localhost trust boundary — same threat model as every other dev tool, and unchanged from when the unix socket gated reads with 0600 file permissions.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The secrets API every backend calls (getSecret / setSecret / deleteSecret / hasSecret / getSecretMetadata / listKeysInNamespace, and withSecretAgent — a sealed SSH key used through an ssh-agent run central opens, never read as bytes), through the SecretStore host service (secrets.store) — provided on the computer by the machine half, a client of central's store. No browser host provides it, so nothing that reads secrets runs in one. Encrypted key-value primitive. AES-256-GCM blob at ~/.equin/state/secrets/secrets.json.enc with the master key in the OS keychain (fallback to the .key beside it). Hosted on the central runtime; consumers (auth, config) call /api/secrets/* via the gateway.
- Load-bearing: yes
- Server:
  - Contributes: `host-service:secrets.store` "secrets.store"
  - Exports (types):
    - `ReadableSecretRef`
    - `SealedSecretRef`
    - `SecretAgent`
    - `SecretAgentGrant`
    - `SecretMetadata`
    - `SecretRef`
    - `SecretStoreImpl`
  - Exports (values):
    - `deleteSecret`
    - `getSecret`
    - `getSecretMetadata`
    - `hasSecret`
    - `listKeysInNamespace`
    - `ready`
    - `SecretsError`
    - `SecretsKeychainLockedError`
    - `SecretsMainOfflineError`
    - `SecretStore`
    - `setSecret`
    - `withSecretAgent`
- Machine:
  - Uses: `infra/launcher/gateway-port.resolveGatewayOrigin`
  - Exports (values):
    - `centralSecretStore`
    - `centralSecretStoreFor`
- Core:
  - Uses:
    - `infra/endpoints.defineEndpoint`
    - `infra/namespace.isNamespace`
    - `packages/list-bound.cappedList`
  - Exports (types):
    - `ReadableSecretRef`
    - `SealedSecretRef`
    - `SecretMetadata`
    - `SecretNamespace`
    - `SecretRef`
    - `SecretScope`
    - `SecretSeal`
    - `SecretWorktreeAccess`
    - `SecretWrite`
  - Exports (values):
    - `defineSecretNamespace`
    - `isKnownMainOnlySecretNamespace`
    - `isSealedSecretNamespace`
    - `KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS`
    - `SEALED_SECRET_NAMESPACE_IDS`
    - `SECRET_AGENT_MAX_TTL_MS`
    - `SECRET_HISTORY_LIMIT`
    - `SECRET_WORKTREE_ACCESS_KINDS`
    - `SecretAgentRunIdSchema`
    - `SECRETS_CALLER_HEADER`
    - `secretsAgentClose`
    - `secretsAgentOpen`
    - `secretsDelete`
    - `SecretsError`
    - `secretsGet`
    - `secretsHas`
    - `SecretsKeychainLockedError`
    - `secretsList`
    - `SecretsMainOfflineError`
    - `secretsMeta`
    - `SecretsRefusedError`
    - `secretsSet`
    - `SecretWriteSchema`
- Cross-plugin:
  - Imported by:
    - `apps/deploy/box-access`
    - `apps/deploy/box-link/link-key`
    - `apps/deploy/deploy-secrets/approvals`
    - `apps/deploy/health`
    - `apps/deploy/servers`
    - `apps/deploy/site-feeds/syndication`
    - `auth`
    - `auth/apple-signing`
    - `backup/sources/platform`
    - `backup/sources/secrets`
    - `fields/secret/config`
    - `framework/cli/box`
    - `framework/cli/deploy`
    - `infra/claude-cli/accounts`
- Exemptions:
  - Exempts itself from:
    - `paths:no-hardcoded-paths` — `central/index.ts` (sanctioned)
    - `spawn-safety/no-raw-bun-spawn` — `central/internal/agent-runs.ts` (sanctioned)
- Central:
  - Exports (types):
    - `SecretMetadata`
    - `SecretRef`
  - Exports (values):
    - `deleteSecret`
    - `getSecret`
    - `getSecretMetadata`
    - `hasSecret`
    - `listKeysInNamespace`
    - `ready`
    - `SecretsError`
    - `SecretsKeychainLockedError`
    - `setSecret`
  - Routes:
    - `POST /api/secrets/get`
    - `POST /api/secrets/set`
    - `POST /api/secrets/delete`
    - `POST /api/secrets/has`
    - `POST /api/secrets/meta`
    - `POST /api/secrets/list`
    - `POST /api/secrets/agent/open`
    - `POST /api/secrets/agent/close`
- Cli:
  - Exports (values):
    - `centralSecretStore`
    - `centralSecretStoreFor`

<!-- AUTOGENERATED:END -->
