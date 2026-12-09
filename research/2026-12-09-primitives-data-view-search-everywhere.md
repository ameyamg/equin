# DataView: search everywhere, or in this view

## Context

Mail's search box searches inside the active view (`inbox AND <text>`) because
DataView ANDs the search (`lowerSearch`) into the view's filter
(`web/internal/live-source.tsx`). The user wants search to cover all mail by
default, with an option to restrict it to the current view, built as a
DataView option every live list can use.

## Design

- **The source declares what "everywhere" is** (`liveDataSource(c, {
  searchEverywhere: { where, label? } })`, `LiveDataSource.searchEverywhere`):
  the base filter a search runs over when it does not run in the view: Mail's
  `mailboxes hasNone [role:spam, role:trash]`. Views don't carry one (the
  Inbox's filter has no spam / trash rule), so the source does. A source
  without it searches in the view as today.
- **Scope is per-tab view state, beside the query** (`useViewEphemeral`:
  `searchScopeFor(viewId)` / `setSearchScope`, sessionStorage
  `${storageKey}:view-search-scope`), `"everywhere"` by default. Clearing the
  query puts it back to the default.
- **Lowering** (`live-source.tsx`): under a non-blank query and scope
  `everywhere`, `where = scope ∧ searchEverywhere.where ∧ search`. The view's
  filter and its fold are not applied. The view's sort, group-by and source
  scope stay.
- **UI**: a new toolbar part, `ToolbarParts.searchScope`, `null` unless the
  source declares `searchEverywhere` and a query is typed. It's a chip that
  toggles between "All mail" and "In: <view name>" (`DataViewSearchScopeChip`,
  read from the controls context). The default `PillsToolbar` draws it after
  the search; the compact fold puts it under the search. Mail draws it in its
  rules row, and while searching everywhere hides the view's rule chips
  (they don't apply).
- **Mail**: the threads source declares `searchEverywhere` (label "All mail"),
  and the placeholder becomes "Search mail".

## Verification

- A unit test of the lowering: everywhere drops the view filter, and "view"
  keeps it.
- A jsdom test: the chip toggles scope, and clearing the query resets it.
- `./equin build`. In Mail on the local provider, searching from the Inbox
  finds a Done thread, and "In: Inbox" narrows the results.
