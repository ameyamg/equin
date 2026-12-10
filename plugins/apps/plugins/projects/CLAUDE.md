# projects

A repository registered in Settings → Config → projects (the Workspace
pill's Add a repository…) is a workspace agents work in. It is also an
**app** once its manifest declares an `app` block: a member of the `project`
app family (`apps-core`'s `Apps.AppFamily`), at `/projects/<id>`, with id
`project.<id>`, in the rail, Home, Isle, the launcher and the menu-bar grid.
Without an `app` block it has no tile anywhere apps are listed. The host app
(`/projects`, unlisted) owns the one component every member renders, so a
project needs no code in equin.

## Picking the app launches the game

Once the export's `index.html` is built, the member is `opensContent`: its
tile (every list — the rail, Home, the launcher and the apps sheet through
`useActivateApp`; Isle (no walk-in) and the menu-bar grid (through its
helper's browser; no Dock pin) through `useAppContentLaunch`; the desktop's
launcher and shelf through `useOpenAppContent`) opens the export top-level in a **new browser tab** on
its content origin (below), not in an equin tab. Not in-surface on purpose: a
threaded export needs `SharedArrayBuffer`, i.e. a cross-origin isolated
document, and a frame inside equin is isolated only if equin's own page is
(COOP/COEP on every app page, which would break every cross-origin embed
equin draws).

While it cannot open the game — the export not built yet, or no content host
on this page — the tile opens the app's own page: its name, the
`Projects.AppSection` cards (the Web export card: Play disabled, saying the
export is not built, and Build when the app names a build command) and a
link to the project's page in Debug.

## Always the latest build: auto-build

Every advance of a project's `main` builds its app there
([`auto-build`](plugins/auto-build/CLAUDE.md), main's backend only), as
equin's own main is rebuilt: the tile always opens the latest game, with no
Build pressed. A failed build is not retried at that commit; the next land
or a person's Build is the next attempt.

## The project's page: Debug → Projects

Debug → Projects lists every registered repository (an app or a workspace
only); a row opens the project's page (`debug/project/<id>`), the stack of
`Projects.Section` cards below.

## What a repository declares

`.equin/project.json` at the repository's root — ONE manifest, one schema
(`ProjectAppManifestSchema` / `parseProjectFile`, project-runs core), read
here through the runner's own `readProjectFile`, so the app and the runner
never disagree. Its `app` block:

```json
{
  "commands": { "check": ["scripts/check.sh"], "build": { "argv": ["scripts/export_web.sh"], "units": 2, "timeoutMinutes": 30 } },
  "app": { "name": "Game", "icon": "stadia_controller", "dir": "build/web", "build": "build" }
}
```

- `name` / `icon` (a Material Symbols name; unknown → the default glyph,
  said on the page) — the app's rail and gallery look. Omitted: the
  project's configured name and `deployed-code`.
- `dir` — the web export Play serves, relative to the repository's checkout.
- `build` — the NAME of a declared command (refused when `commands` has no
  such entry): Build runs it through the project runner like any other
  command — granted, recorded, listed under Runs.

Edits to the manifest, to the export's `index.html` and (for a project's
page) to `main`'s ref are watched: whether it is an app, its name, icon,
whether its tile opens the game, its Play state and head follow without a
reload.

## The project's page's cards

A stack of `Projects.Section` cards, each its own sub-plugin:

- **Web export** (`play`) — Play, and Build when the app names a build
  command.
- **Repository** (`overview`) — `main`'s tip, the supervisor role working
  in the repository (the topmost role whose own workspace it is — the one
  its failures on main are sent to), and what the manifest lacks.
- **Builds** (`runs`) — the app's builds on main (a person's Build and the
  auto-build), live: the shared `RunsDataView` on its own surface
  (`projects.runs`), pinned to a view whose `project.projectId` rule is
  `locked`. The runs surface lists only a project's builds on main; a land's
  or an agent's check shows in its conversation's op status, as
  `./equin check` does.
- **Tasks** (`tasks`) — the open tasks whose STATED workspace is the
  repository (`tasks_ext_workspace.project`, launch-option core), newest
  first. A task inheriting its tree's repository with no row of its own
  (an adopted one) is reached through its tree.
- **Commands** (`commands`) — the declared commands, each with Run (a
  person's Run on main, `POST /api/projects/:project/commands/:command/run`).

## Play

`GET /api/projects/:project/play/:file` serves the export's files on the
content host, at an origin of the project's own
(`project-<id>.content.localhost`, the endpoint's `itemPrefix`), with
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` (the endpoint lives in
`shell/core`: the family declares it as its `contentPage`). Opened top-level (a new tab),
the page is cross-origin isolated, so a threaded export (Godot with thread
support) gets `SharedArrayBuffer` without a service worker. The export is
flat (one path segment per file), as a Godot web export is.

## Adding to a project's page

Contribute a `Projects.Section` (`shell/web`) for its page in Debug, a
`Projects.AppSection` for the app's own page; either is given the registered
project's view. Their order is the slot's layout
(`config/apps/projects/shell/section.jsonc`).

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Projects — a registered external project (a repository equin hosts, Settings → Config → projects) whose .equin/project.json declares an `app` block is its own app: in the rail, Home, Isle and the launcher, its tile opening the game itself (its web export on the content host, top-level in a new browser tab, cross-origin isolated) once built, else its own page (Play / Build, a link to Debug). Debug → Projects lists every registered repository, each with its page: its web export, its repository (main's tip, its supervisor role), its runs, its open tasks and its declared commands, each with Run.
- Sub-plugins:
  - **`auto-build`** — Builds a registered project's app on every advance of its main, as equin's own main is: on the host's main backend, each project whose .equin/project.json names an app.build command is built…
  - **`commands`** — The Commands card of a project's app: the commands its .equin/project.json declares (name, command line, CPU units and timeout), each with Run — the command on the project's main through the project…
  - **`family`** — The registered projects as an app family (Apps.AppFamily 'project', hosted by the unlisted /projects app): a project in Settings → Config → projects is a member only once its .equin/project.json…
  - **`overview`** — The Repository card of a project's app: the tip of its main (commit, subject, when), the supervisor role working in it — the topmost role whose own workspace is the repository, the one its failures…
  - **`play`** — The Play card of a project's app page and of its page in Debug → Projects: opens the project's web export (its manifest's app.dir) top-level in a new browser tab on its own content origin…
  - **`runs`** — The Builds card of a project's page: its app's builds on main (a person's Build, main's auto-build — the runs surface lists only those; a land's or an agent's check shows in its conversation's op…
  - **`shell`** [exempt] — The projects' app shell: the unlisted /projects host app and the 'project' app family (Apps.AppFamily) — every registered project whose manifest declares an `app` block is its own app at…
  - **`tasks`** — The Tasks card of a project's app: the open tasks (not done, not dropped) whose stated workspace is the project's repository — read live off the task tree through the exposed…

<!-- AUTOGENERATED:END -->
