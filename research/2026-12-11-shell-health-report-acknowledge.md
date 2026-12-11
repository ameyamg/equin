# Health report: acknowledging a row

Task: task-1796952541-drjyu5. Asked by the user.

## Context

The Billing health row stayed amber all month: "Near its limit: Place Photos".
That was the forecast at the time (363 of 950 calls on Dec 10, on pace for
about 1,125), and the Places budget is self-capped, so there is nothing to
pay and nothing to do. Once the user has seen it, a dot that stays amber
desensitises them and hides the next real problem.

What the user asked for: the row raises amber when the issue appears, as it
does today. The row has an **Acknowledge** button. After a click, the global
dot goes green again, and the row stays visible (not tucked behind the
chevron) for as long as the issue lasts. Billing is never `critical`.

## Design

### health-report (generic)

- `HealthStatus` `attention` gains `acknowledge?: string`: the identity of
  this condition. With it set, the row draws an **Acknowledge** button.
  `critical` cannot carry it (by type).
- Acknowledgements are persisted per row: one row per row id (a status row's
  id, or `${setId}/${key}` for a set item), with the key acknowledged and when.
  This mirrors `hints`' `hint_seen`: an entity, a `liveCollection` preloaded at
  boot, and two endpoints (acknowledge = upsert, un-acknowledge = delete). It
  is not config, because config forks per worktree.
- The probes read the acknowledgements once (`StatusProbes`) and publish the
  **effective** status:
  - an `attention` whose `acknowledge` equals the stored key is published as
    `info` with `acknowledged: key`. The row is grey: it is not counted, and
    it stands out (`standsOut`), so it stays in the visible list. Merge,
    verdict and placement need no change.
  - while the acknowledgements are loading, an ackable attention is published
    as `unknown` (not known yet), never as amber that flips to grey.
  - a different key (the condition changed: warn → limit, another meter, a
    new period) does not match, so the row is amber again. A stale stored key
    is harmless; the next Acknowledge overwrites it.
- The row draws **Acknowledge** on an ackable attention and **Undo** (back to
  amber) on an acknowledged info, after its `actions`.
- `acknowledged` on `info` is set by the report only. It is documented as
  such in `types.ts` and CLAUDE.md.

### debug/billing

- The health row is never `critical`: `limit` is `attention` too.
- Each meter that needs a look contributes a condition key,
  `<meter id>:<status>:<epoch>`. The epoch is the quota's `resetsAt` (or the
  plan's carried limit's), the `unconfirmedSince` of a lapsed value, and
  empty for `missing`. The row's key is the sorted join of these. So pace
  flicker inside one period keeps the acknowledgement, and a new month, a
  worse level or another meter re-raises amber.
- "The meters failed to load" stays un-acknowledgeable: it is a breakage,
  not a condition.

## Files

- `plugins/shell/plugins/health-report/core/types.ts`: the `acknowledge` /
  `acknowledged` fields.
- `…/health-report/core/acknowledgements.ts` (new): the entity ref,
  `healthAcknowledgements` live collection, endpoints, and the pure
  `effectiveStatus(status, stored | "loading")` (bun-tested).
- `…/health-report/server/` (new): the entity table, `serveCollection`, routes.
- `…/health-report/web/components/status-probes.tsx`: read the acks and
  publish the effective status (status rows and set items).
- `…/health-report/web/internal/store.ts`: `sameStatus` compares the ack
  fields.
- `…/health-report/web/components/health-row.tsx`: Acknowledge / Undo.
- `…/health-report/CLAUDE.md`: document the fields.
- `plugins/debug/plugins/billing/web/internal/health.ts` and `present.ts`:
  never critical, plus the condition key.

## Verification

- `./equin test` on health-report core (`effectiveStatus`, merge
  unaffected), the web suite (an acknowledged row is grey and listed), and
  billing's `present.test.ts` (the key).
- `./equin build`, then on the build: the Billing row is amber with
  Acknowledge; a click turns the dot green and leaves the row grey and
  visible; Undo brings amber back.
