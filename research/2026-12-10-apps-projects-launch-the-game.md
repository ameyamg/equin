# A registered project is an app only when it has something to play

## Context

Every repository in Settings → Config → projects is a member of the `project`
app family (`projects/family/machine/internal/family.ts` `memberOf`: "always a
member"). The "game" repository has no `app` block, yet shows on Home with the
default icon, and its tile opens the project page (Repository / Runs / Tasks /
Commands) with nothing to play. User decisions (task-1796870872-3mjyx1):

1. A project is an app only once its manifest declares an `app` block.
2. The project page (an inspection surface) moves to the Debug app.
3. Clicking the app's tile launches the game.

## Design

### Launch: a new browser tab on the content origin (not in-surface)

A threaded Godot export needs `SharedArrayBuffer`, i.e. a cross-origin isolated
document. An iframe inside equin is isolated only if equin's own top document
is (COOP/COEP on every app page — would break every cross-origin embed equin
draws). So the game can only run top-level: the tile opens
`project-<id>.content.localhost/.../index.html` in a new browser tab, exactly
what Play does today. Not a UX trade-off the user has to pick: in-surface does
not work for the target exports.

### apps-core: a member may open content instead of a tab

- `AppFamilyMember` (core) gains `opensContent?: true` — "picking it opens its
  family's content page for it in a new browser tab instead of its tab". The
  server half decides per member (it knows whether the export is built).
- `AppFamilyContribution` (web) gains `contentPage?: (key) => ContentPath`.
  `memberEntries` resolves it onto the entry: `AppEntry.opensContent?:
  ContentPath`. A member flagged `opensContent` in a family without
  `contentPage` throws (loud).
- `apps-core/tabs` exports `useAppContentLaunch()`: `(entry) => string | null`,
  the absolute URL (`contentUrlOver(useTransport(), entry.opensContent)`) or
  null (not a content app, or the content host is unreachable here — then the
  tab is the fallback and its page says why). `useActivateApp` uses it: a
  content app's activation is `{ open: openInBrowserTab(url), href: url }`.
  Rail, Home, launcher, apps sheet and Isle all go through `useActivateApp`;
  the menu-bar grid (which opens tiles through the native helper's `openUrl`)
  uses `useAppContentLaunch` for the same answer.
- The member keeps its tab app (component): its URL still resolves (typed URL,
  a not-built app, a host without the content host).

### projects

- `memberOf` returns no member when the manifest is not `ok` or has no `app`
  block; `opensContent` when the export's `index.html` exists (the watcher
  already notifies on it).
- The Play endpoint (`getProjectPlayFile`, `projectPlayDocument`) moves from
  `play/core` to `shell/core` (the shell declares the family's `contentPage`;
  `play/web` imports shell → importing play from shell would be a cycle).
- The member's own page (the shell's `ProjectsLayout`) becomes the app's
  launch page: name, the Web export card (Play / Build, i.e. the `play`
  section) — what a not-built app shows when launched: "not built yet" with
  Build, and a link to the project's page in Debug.
- The project page moves to Debug: `Debug → Projects` (a DataView of every
  registered project, app or not) and `Debug → Projects → <id>` rendering the
  `Projects.Section` stack (Web export, Repository, Runs, Tasks, Commands).
  New sub-plugin `projects/debug-page` (web): the two panes + sidebar entry.
  The `play` section stays a section (also shown on the debug page).

## Files

- `plugins/apps-core/core/app-family.ts`, `core/app-entry.ts`,
  `web/slots.ts`, `web/internal/app-families.tsx`,
  `plugins/tabs/web/internal/use-activate-app.ts`, tabs barrel, CLAUDE.md.
- `plugins/companions/plugins/menu-bar/plugins/app-grid/web/components/app-grid.tsx`.
- `plugins/apps/plugins/projects/plugins/{family,shell,play}`, new
  `plugins/debug-page`, `projects/CLAUDE.md`.

## Verification

- Unit: `memberEntries` (content member resolves the path; flag without
  `contentPage` throws); `memberOf` (no app → no member).
- Build, then on the worktree build: a throwaway repo registered with an `app`
  block + built export (tile opens the game URL in a new tab), one with `app`
  but no export (tile opens the launch page with Build + Debug link), one with
  no `app` (no tile; listed in Debug → Projects).
