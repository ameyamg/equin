# Background supervisors: send the listing notice when the edit is committed

## Context

The pane autosaves a role's name and description as they are typed (debounce 500 ms). Each save that changes
the listed text emits `backgroundSupervisorsListingChanged`. The notice job (`machine/internal/listing-notice.ts`)
waits for 5 s with no change (60 s at most), then sends every live agent the Background supervisors section again.
So every pause longer than 5 s sends a draft. In conv-1797528355-9ejgpv the user got 5 notices in 2.5 min while
writing one description, one of them cut off mid-sentence ("…preventing the app to be").

The trouble is that the event is read from the autosave stream, and an autosave is not a decision. A timer can't
tell "thinking" from "done". The user's choice (fix 1): notify only when the edit is committed.

## Design

The server no longer reads a name or description autosave as a listing change. A committed edit says so itself.

1. **Server, `handleUpdateBackgroundSupervisor`** (`server/internal/routes.ts`): emit the event only for a
   `listed` flip. Name and description writes no longer emit. Create, delete and list/unlist still emit: each is
   one atomic decision. `listingChanged` gets a `"membership"` part (listed flip) and the update route calls only
   that part.
2. **New endpoint `publishBackgroundSupervisorListing`** (`POST /api/background-supervisors/:id/publish-listing`,
   `core/internal/endpoints.ts`): the caller says "the edit to this role's listed text is done". It emits
   `backgroundSupervisorsListingChanged` when the role is listed. The job already sends only to agents whose
   rendered section changed (`onlyChanged: true`), so a commit that changed nothing sends nothing.
3. **Pane, `InlineTextField`** (`plugins/pane/web/components/inline-fields.tsx`): a required `onCommit` prop
   (`null` for a field whose commit means nothing, made explicit so a new listed-text field can't forget it).
   It runs once the edit ends: on blur (Escape/Enter blur too), after `field.flush()` resolved, and on unmount
   (pane closed while focused). It runs only if a save landed since the last commit (a ref set when `onSave`
   resolves). The role's name and description fields pass `() => publishListing(role.id)`.
4. **Job**: keep the settle key (it folds a name commit followed by a description commit into one notice) but
   lower `quietMs` to 1 s. The settle no longer stands in for "done typing". Update the doc comments to say the
   event now marks commits.

A draft kept across a reload (kept-state) resumes its save on the next mount. The following blur commits it.
A tab closed mid-edit without blur commits nothing. The agents keep the previous listing until their next spawn,
which is what happened before notices existed.

## Files

- `plugins/tasks/plugins/background-supervisors/server/internal/{routes,listing-changed}.ts`, `server/index.ts`
- `plugins/tasks/plugins/background-supervisors/core/internal/endpoints.ts`, `core/index.ts`
- `plugins/tasks/plugins/background-supervisors/plugins/pane/web/components/{inline-fields,role-detail}.tsx`
- `plugins/tasks/plugins/background-supervisors/machine/internal/listing-notice.ts` (+ its test)

## Verification

- `./equin test` on `listing-changed` / `listing-notice` tests.
- Build. In the worktree app, type into a listed role's description with long pauses: `supervisorRoles.listingChanged`
  trigger rows (query_db) appear only after blur, not per pause.
