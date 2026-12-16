# One spacing system: the path to deleting the rail

2026-12-07, task-1796601568-etl7n6. Design and plan only: no code is pushed with this document. A spike was built and measured in a worktree and thrown away (section 4).

Asked by the user on decision D17 (dec-1796484489-grgkg6): "Let's do A now, but we should target a clean end state. The cleanest end state is one system. Feature code and primitives would both use surface parts only, and the rail would be deleted."

Follows [`2026-12-05-global-edge-spacing-census.md`](2026-12-05-global-edge-spacing-census.md) (the census, which recommended against this), [`2026-11-27-global-surface-parts.md`](2026-11-27-global-surface-parts.md) (the parts' design, "What happens to the rail") and [`rail/CLAUDE.md`](../plugins/primitives/plugins/css/plugins/rail/CLAUDE.md).

## Answer in short

- **It can be done, and lists are the cheap half.** A follower (`rail-follow`) and a table that bleeds read two numbers, "what is still owed" and "what was applied". The parts already carry both (`--part-owed`, `--part-out-edge`). The spike moved every follower (DataView's bands, DataTable's rows, the `Loading` skeleton, the sidebar's menus) and the table's bleed onto the parts' variables in 5 files and about 60 lines, and nothing moved: 586 followers and 10 bleeding tables on 26 screens pay exactly what the rail's formula gives at the same element, and the geometry check and the DataView compatibility script pass. It did not cover asymmetric regions: a table inside a control panel would have stopped bleeding (section 4).
- **Popovers, menus and dialogs are the expensive half, and the only one that moves pixels on purpose.** The rail pads a row host to the fill edge and gives text a second rail; the parts pad to text and let rows step out. That is a different model, not a rename. The text rail, `rail-rows`, `rail-band`, `rail-text-indent` and two of the four lints can only go when every overlay host stands on a panel part. The pilot running now (task-1796601557-bo8xit) is the first step of exactly that.
- **The protocol grows from three names to seven**, not to two as the 2026-11-27 design hoped: the control panel publishes a different inset on each side, so the distances need a start and an end.
- **Two of the three traps disappear by construction, one keeps a guard.** Nested followers (a payer clears the debt for its children) and a bleed inside a scroller (scrollers reset) cannot be written. A bleed under a padder is closed for every padding utility, and stays open for padding written in raw CSS inside a primitive: that needs a runtime guard, on every surface instead of the two hosts guarded today.
- **Ten tasks**, in an order where each ships alone. Seven are meant to move no pixel and say how that is measured. Three kinds of step can move pixels: overlay hosts (4 to 12px in the Places pilot), the places where a trap is live today (a count the second task measures), and the cleanups that close traps by construction.
- **Honest cost**: no user-visible gain. What it buys is one model to learn and document, 50 utilities, 10 variable names (4 are added), 4 lint rules, a guard and about 80 lint disables removed, and two silent bug classes that can no longer be written. The census's objection stands for the overlay half; for the list half the spike shows it was overestimated.

## How this was established

Read in full: the census, `rail/CLAUDE.md`, `surface-parts/CLAUDE.md`, `parts.css` (at `81364cde9c`, 1,002 lines; 488 since the frozen parts were deleted in `e7c733d847`, which this document is rebased on), the rail section of ui-kit's `app.css`, `data-table.css`, `use-rail-guard.ts`, and every line in `plugins/primitives` and `plugins/ui` that names a rail class or variable (one `rg` over the tree, tests, `e2e/`, `lint/` and generated files excluded).

Measured: the spike of section 4, on a build of this worktree against main at the same commit (`81364cde9c`), with the surface parts' own capture and diff scripts (`surface-shots.ts`, `surface-diff.ts`), the compatibility script (`surface-parts-compat.ts`), the `layout-geometry` check, and two probes run in the page.

Not done: no popover, menu, dialog or control panel was opened in the spike (the captures and the probe are of resting screens), so every statement here about a row host or an overlay is read from the stylesheet, not measured; the control panel's own classes were left on the rail; right-to-left was not looked at; counts of call sites are regex counts of opening tags, as in the census.

## 1. The target

### What a primitive reads: the edge protocol

A region is a surface's body. It has three edges: `edge` (its box), `fill` (where a row's fill starts) and `text` (where content starts). Anywhere below a region, a box needs to know where its own content edge stands relative to those three. That is the whole protocol, and it is the parts' existing variables completed:

| Variable | Means, at the box that reads it | In a `flow` / `page` body | In a `fill` body or a `Full` | Under a padder or a scroller | Outside every surface |
|---|---|---|---|---|---|
| `--part-out-edge-start` / `-end` | how far out the region's `edge` is from my content edge | the text distance | 0 | 0 | 0 |
| `--part-out-fill-start` / `-end` | how far out the `fill` edge is | the row pad | 0 | 0 | 0 |
| `--part-owed-start` / `-end` | how far in the `text` edge is: the inset nobody applied yet | 0 | the surface's text distance | unchanged (decision 3) | the chrome pad, from the app's surface (below) |
| `--part-end` | `open` (a pane body: content runs on) or `closed` (a card, a panel) | | | | |

All six lengths are registered (`@property`, inherited, initial 0), as the three existing ones are: a region computes its distance once, "no region" reads 0 without a fallback, and a read never needs the four-arm `var(a, var(b, var(c, d)))` chain every rail read carries today.

What changes from today's `--part-out-fill`, `--part-out-edge`, `--part-owed`:

- **A start and an end.** `cp-panel` publishes `panel pad + icon column` at the start and `panel pad + row pad` at the end, and `cp-group` moves the start alone. A `Separator bleed` or a placeholder dropped in a control panel must cancel a different amount on each side. One number per distance cannot describe that surface. A one-sided padder (`pl-*`) then resets its own side only, where today it resets both.
- **`--part-end`** replaces `--rail-edge` (one reader: a grid table drops the rule under its last row in a closed region).
- **The fill edge stays in the protocol.** Since the frozen content parts were deleted (`e7c733d847`) nothing reads `--part-out-fill`: its readers (`.part-at-fill`, `.part-row`, `.part-section-fold`) are gone, while it is still registered, set by every region, reset by every padding utility and `part-reset` (115 declarations), and required by the `padders-reset` check. It is kept on purpose, not deleted and re-added: the row of every menu, listbox and popover list is a box on `fill` with its content on `text`, and task 6 cannot be written without it (in a pane the fill distance is 0, which is why lists in panes do not need it; in a panel it is the 4px that makes a row a pill). Its first reader returns with task 6, and its start/end split is made in task 1 with the others. If the user stops overlays at the pilot (decision 1), it has no reader and is deleted with its 115 resets and its half of the check: that is the one case where its deletion is a step.
- **The block pair is not in the protocol.** `--rail-block-start` / `-end` exist for a padded scroller: its edge fade and its pinned header and footer must cross the scroller's own block padding. A surface part pads a region inside its scroller and holds its bars outside it, so there is nothing to cross: the overlay strips' readers (`my-overlay-header` / `-footer`, `OverlayPanel`'s pinned header and footer, `sheet-form`) go with task 6 and the scroller's edge fade with the last padded scroller (tasks 6 and 7). One reader is not of that kind: `menu-field` lifts a field by the region's block padding, inside a panel. It reads the surface's `--part-block-start`, which exists already as skin. Read from the stylesheet, not built.
- **`--pane-inset` stops being read by content.** It stays what the pane header pads by. The pane's root publishes `--part-owed` from it, as a `fill` body does today.

What a primitive writes is one of three placements, named once and exported from `surface-parts` for primitives and local parts (the lint keeps them out of linted feature code, where the part is the spelling):

| Placement | Does | Replaces |
|---|---|---|
| on `text` | pays what is owed (`padding-inline: owed`) and tells its children nothing is owed any more. In a region that paid, it does nothing | `rail-follow`, `rail-x-pane`, `rail-text-indent` |
| on `fill` | steps out to the fill edge and pads back: the box is on `fill`, its content on `text`. The class existed (`.part-at-fill`) and went with the frozen parts; task 6 brings it back with its first real user | a menu row's `px-row` inside a `rail-rows` host |
| on `edge` | steps out to the edge; with `pad`, pads back exactly what it stepped out by | `rail-bleed`, `Separator bleed`, DataTable's region bleed. `rail-band` is `edge` with `pad` and `text` together: it also pays what is owed (today's band lands on the pane edge in an unpaid body, a bleed lands on 0) |

Content that knows nothing lands on `text` by doing nothing, as today.

### What replaces each piece of the rail

**Variables** (10 names removed: the rail's nine and `--rail-row-pad`. Four are added: the parts' three become six and `--part-end`. `--pane-inset` stays as the pane header's inset and stops being a floor that content reads):

| Rail | After |
|---|---|
| `--rail-start` / `--rail-end` | `--part-out-edge-*`. Same number in a region; 0 under a padder, where the rail still carries the region's (trap 2) |
| `--rail-owed-start` / `-end`, and the `--pane-inset` and chrome-pad fallbacks of every follower | `--part-owed-*`, with no fallback at the reader |
| `--rail-text-start` / `-end`, `--rail-row-pad` | nothing. A region pads to `text`; a row steps out to `fill` |
| `--rail-block-start` / `-end` | nothing, except `menu-field`, which reads the surface's `--part-block-start` (above) |
| `--rail-edge` | `--part-end` |

**Utilities** (50):

| Rail | After | Sites in primitives today |
|---|---|---|
| `rail-<step>`, `rail-x-<step>`, `rail-y-<step>`, `rail-panel`, `rail-document` (32), `rail-x-pane` | no utility. A region is the body of a pane, panel or card part, and its distance is the surface's skin. A primitive that needs other distances declares a skin of an existing surface in `parts.css` with a token (as `Part.Panel skin="card"` does), never a class with a step in its name. A box that only pads, with nothing below it stepping out, is a plain padder | `OverlayPanel` and the hosts on it (6 steps), `DialogContent`, `Column inset`, `section-card`'s inspector chrome, `detail-sections`, `diff-view`, `log-channels`, `PaneChrome inset="document"` |
| `rail-owe-<step>` (10), `rail-owe-sidebar` | a `fill` body: it applies nothing and owes its text distance. The sidebar is a panel with `layout="fill"` and a sidebar skin | app-shell's sidebar |
| `rail-follow` | the `text` placement | 73 tokens: data-view 19, data-table 5, loading 2, the sidebar menu 1, the rest in exhibits and harness kits |
| `rail-x-pane` (as a reader) | the `text` placement (`PaneMessage` pays what the pane owes) | `PaneMessage` (108 call sites) |
| `rail-bleed`, `rail-band` | the `edge` placement with `pad`; a band adds the `text` placement. Without a text rail they differ only in an unpaid body | 32 + 8 tokens: menu separators, `Separator bleed`, the command palette's strips, `select`'s header, `Band`, overlay header and footer strips |
| `rail-band-region` | a strip's content box is a small region: it declares its own padding as the distance to its edge | `Band`, overlay strips, `sheet-form` |
| `rail-rows`, `rail-text-indent` | nothing, once no host is a row host (after task 6) | `OverlayPanel rows`, `DropdownMenuContent`, `Column inset`; `Placeholder`, `Loading`'s text variant |
| `scroll-edge-fade`'s reads, `my-overlay-header` / `-footer`, `menu-field`'s margins, the `cp-*` cancellers | read the protocol; the overlay ones go when header and footer are a panel's bars | ui-kit, control-panel |

**Lints and the guard:**

| Today | After | Why |
|---|---|---|
| `rail/no-unowned-overlay` (`padding="none"` on a host) | deleted, **by construction** | a host on a panel part has no `padding` prop. A child that is a complete surface (a control panel, a colour picker) is the panel's `layout="fill"` |
| `rail/no-panel-bleed` | deleted, **by construction** | there is no bleed class to put on a panel, and a panel part takes no `className` |
| `rail/no-pad-under-owner` | deleted, **by construction for the geometry** | a padder resets the step-out distances, so padding under an owner no longer makes anything overhang. The doubled inset itself is refused in feature code by `surface-parts/no-spacing-in-feature` |
| `rail/no-adhoc-band` (a border and a `px-*` on one element) | deleted | in feature code the spacing lint already refuses the `px-*` in a linted file. Its 65 feature disables (63 debt strips, 2 in a Places local part) stay until then: task-1796601579-lt81k3 found no conforming way to scope the rule to primitives. They go with the rule in task 10; the 6 `no-unowned-overlay` disables go with the hosts in task 6 |
| `useRailGuard` (2 call sites: `OverlayPanel`, `ControlPanel`) | a guard on every surface part, dev-only: each box placed on `fill` or `edge` must land on its region's fill or edge | `Compensates for:` the reset is a closed list of utilities and primitives, not a property of CSS (below) |
| `surface-parts:padders-reset` (check) | stays, extended to the `owed` pair if decision 3 is taken | it is what makes "closed for every utility" true |

### The three traps

| Trap | After | How |
|---|---|---|
| 1. Nested followers each pay | **gone by construction** | the `text` placement sets `--part-owed-*: 0` for its children (a child rule, the device `Part.Full` already uses, because an element cannot read a variable and redeclare it at once). A follower inside a follower pays 0. **Not built and not measured.** The rule must lose to a child that is itself a region: written unlayered in `parts.css` it would beat a layered `rail-owe-*` class on a direct child and force it to owe 0, so it goes in a layer under the utilities, at zero specificity, and its exhibit holds an owing region and a `Full` as direct children of a follower. It moves every nested follower that is live today: DataView is written to have none; elsewhere nobody has counted (task 2) |
| 1b. A follower inside a hand-padded box in an unpaid body (an `<Inset>` around a `Loading` in a `fill` pane) pays the pane edge on top of the box's padding | **gone by construction only if padders reset what is owed** (decision 3); otherwise the guard reports it | rollout batch 1 found one by eye. The rail never named this case |
| 2. A bleed under a padder that does not publish | **gone for every padding utility; guard for the rest** | every `@utility` that pads on the inline axis, and `part-reset` (scrollers, row layouts), resets the step-out distances (115 declarations in `app.css`); the `padders-reset` check refuses a new one that does not. Still open: padding written in raw CSS or a `style` object inside a primitive, an inline margin, a `max-width` column, a side border. Feature code cannot write those (lint); a primitive can |
| 3. A bleed inside a `ScrollArea` buys sideways scroll | **gone by construction, once no region class is written on a scroller** | a scroller resets the distances: nothing inside it steps out. Measured by the existing `nested-scroller` exhibit. During the path a rail class on a scroller must keep publishing through the reset (the Files case of section 4), which is this trap kept alive on purpose: it ends with tasks 7 and 9 |
| "Never bleed a panel itself" | **gone by construction** | above |

## 2. The path

Sizes: small is one push in under a day of agent work; medium is two or three pushes with before/after captures; large is a pilot and a rollout. "Reach" is where a mistake would show.

| # | Task | Size | Touches | Reach | Pixels | Verified by |
|---|---|---|---|---|---|---|
| 1 | **Complete the protocol and publish it from both sides.** Start/end pairs and `--part-end`; every rail region class also publishes the parts' variables, as a part region already publishes the rail's, `cp-panel` and `cp-group` included (each side its own number); the pane root and the app's surface publish what is owed; the `padders-reset` check learns that a region publishes instead of resetting. A check that the number of rail tokens in primitives only shrinks | medium | `app.css` (the 44 region utilities, the 115 resets, `cp-panel`, `cp-group`), `parts.css`, `pane-chrome`; 0 call sites | nothing reads the new names yet, except `Part.Full` (3 feature sites), which would start stepping out inside an old rail region | none intended | a parity exhibit under `layout-geometry`: in every region kind (each rail class, each part body, `fill`, `Full`, the sidebar, a control panel and a group in it, a rail class on a scroller) the parts' variables equal the rail's, side by side. Capture and diff of the screens of section 4 |
| 2 | **Measure where the two models disagree.** One dev-only probe, run over the app's screens by an e2e script, that lists: followers that resolve through the chrome-pad arm; followers under a padder in an unpaid body (trap 1b); bleeders with a padder between them and their region (trap 2 live); a follower inside a follower (trap 1 live); a bleed with content in an unpaid body; followers and loose children in a row host; a region class on a scroller; a theme scope inside a paid region; a `Part.Full` inside a rail region | small | a script and a probe; no product code | none | none | its own list. Each entry is fixed, or accepted as a move in the task that makes it |
| 3 | **Lists read the protocol.** The `text` placement; DataView's 19 follower sites, DataTable's rows, bleed, pill margins and closing rule (`--rail-edge`), `Loading`'s skeletons (not its text variant: after 6), the sidebar menu, the scroller's edge fade. DataView pays for the slots it hands to feature code (a custom toolbar, a `notice`), so feature code passes bare content | medium (the edit is small, the verification is the work) | data-view, data-table, loading, ui-kit sidebar, scroll: about 12 files | every DataView (109 `<DataView` sites in 101 files, more through wrappers), 21 `DataTable`, about 470 `Loading` | none, except the trap-2 sites of task 2's list (a table under a padder stops overhanging it) | the spike of section 4 repeated: compat script, `layout-geometry`, capture and diff. Then the child rule that closes trap 1, in a push of its own, with its exhibit; it moves the nested followers of task 2's list |
| 4 | **Bleeds and rules read the protocol.** The `edge` placement replaces `rail-bleed`: menu separators, `Separator bleed`, the command palette's strips, `select`'s header, dialog strips | small to medium | ui-kit, command-palette: about 8 files, 32 tokens | every menu and dialog that has a separator or a strip | none, except trap-2 sites. The messages of `spacing/no-adhoc-spacing` and `space-ramp/no-dead-spacing`, which tell authors to write `rail-bleed`, change here | an exhibit per host kind (a separator in a menu, in a popover, in a dialog, in a control panel) measured before and after; capture of the open hosts |
| 5 | **The control panel's own classes read the protocol.** `cp-row`, `cp-rule`, `cp-setting`, `cp-band` and `menu-field` read the pairs task 1 made `cp-panel` and `cp-group` publish | small to medium | `app.css`'s `cp-*` block; 0 call sites | 21 `<ControlPanel>` sites, about 360 member sites | none (the same arithmetic under new names) | the control panel's exhibits under `layout-geometry`; the guard, which it already wears |
| 6 | **Overlay hosts stand on a panel part.** The pilot (task-1796601557-bo8xit) on one host; then `PopoverContent`, `DropdownMenuContent`, `DialogContent`, sheets, `select`, the command palette. Rows step out to `fill`; header and footer become bars; `padding` and `rows` leave the hosts' API | large | ui-kit's hosts; 42 `padding` props and 6 `rows` in feature code | about 120 overlay sites in feature code | **yes**: 4 to 12px in the Places pilot (2026-11-27 doc, "As implemented: Places pilot"). By arithmetic, not measured here: a loose child of a row host moves one row pad (8px) onto `text` | the pilot's pairs, then pairs per host. The user decides from the pilot whether this goes on |
| 7 | **The remaining region openers in primitives.** `Column inset` and `Band`, `section-card`'s inspector chrome, `detail-sections`' stack, `diff-view`, `log-channels`, the sidebar (a `fill` panel, with a bar for the strips feature code hand-pays today), `PaneMessage`; after task 6, `Placeholder` and `Loading`'s text variant (`rail-text-indent` reads the text rail the row hosts publish) | medium, one primitive per push | 9 primitives | `PaneMessage` 108 sites, `Placeholder` about 230, 7 `SectionCard`, the sidebar of every app | none intended; `Column inset` is a row host (Places' sidebar is its one feature site) | an exhibit per primitive, measured before and after |
| 8 | **Old pane bodies are gone** (task-1796601547-5yoojc, running) | theirs | | | theirs | theirs. It removes `rail-document` and the last reader of `inset="content"`'s floor |
| 9 | **Feature code writes no rail class** (task-1796601579-lt81k3, waiting) | theirs | 45 tokens in 31 files at `e7c733d847` (its recount) | | some | theirs. What it cannot say with parts today is listed below, with the task of this plan that gives it a spelling |
| 10 | **Delete.** The rail plugin (variables, `railClass`, the guard, the lints, its four e2e scripts); the 50 utilities, their tailwind-merge groups and generated tables (`custom-utilities.generated.ts`, `space-ramp`'s `@ramp families` line, `ramp.generated.ts`, `ramp-verify.ts`); `popover-width.ts`'s padding-to-rail map and `MENU_SEPARATOR` if tasks 4 and 6 left them; the mirror in `parts.css`; the harness's rail oracle and kits; `scroll-fade-verify.ts`, `panel-inset-verify.ts`; the exhibits that write a rail class (placeholder, loading, column, section-card, control-panel); the `rail-*` arm of the feature lint; and every document that teaches it: 21 `.md` files name the rail (`rail`, `ui-kit/theme`, data-table, data-view, column, control-panel, pane, layout-harness, placeholder, density, `docs/plugins-details.md` among them) and the `css` skill | small to medium | | none | none | `rg` for a rail class or variable finds nothing; `layout-geometry`; capture and diff |

After task 3 two cleanups become possible. Each moves pixels where something is wrong today and nowhere else, and each is the user's choice:

- **A.** Padders reset what is owed (decision 3): closes trap 1b by construction.
- **B.** DataView's sticky toolbar goes on `edge` with `pad` instead of on `text`: in a paid region its mask then spans the surface, where today rows scrolling under it show in the gutter (found in step 1 of the parts, "A DataView on `text`").

### Order, and the work already running

- 1 before everything, and 1 includes the control panel's publication: without it a table inside a control panel stops bleeding when task 3 lands (section 4). 2 before 3 and 4 (it says which of their sites move). 3, 4 and 5 are then independent of each other. 6 before 7's row hosts, before `Placeholder` and `Loading`'s text variant, and before 10. 8 and 9 before 10.
- **Frozen-parts deletion (task-1796601536-kl2jy1)** landed while this was written (`e7c733d847`). It kept what tasks 1 to 4 stand on: `.part-at-edge`, `part-reset`, `--part-owed`, and the proofs of the mechanism (`traps`, `wrappers`, `nested-scroller`, `classic-scrollbar`, `virtual-rows`, `rail-on-edge`, the four `region-*`). It removed `.part-at-fill` and every reader of `--part-out-fill` (above), and its documents now teach "the rail is private to primitives": true for the length of this path, to be changed to "removed" by task 10.
- **Old pane bodies (5yoojc)**: independent of 1 to 7, required by 10. The theme token it adds for `inset="content"` becomes what the pane root publishes as owed.
- **The popover pilot (bo8xit)** is task 6's first step. For this plan it must end with rows that step out to `fill` in a body padded to `text`, not with a panel part that still publishes a text rail to its children, and it should list which children of the host read `--rail-text-*` or sit loose in a row host. If the user stops panels at the pilot, the rail cannot be deleted: popovers remain rail regions (decision 1).
- **Feature code's rail classes (lt81k3, running)**: required by 10. It is adding a shrink-only lint of its own (`rail/no-rail-in-feature`, with a debt list) in place of the `rail-*` arm of the spacing lint: that is the feature half of the ratchet, task 1's check is the primitives half. What it reported it cannot say with parts today, and what in this plan answers each:

| Its group | Sites | Answer |
|---|---|---|
| Strips inside the app sidebar that pay the sidebar's rail by hand (Pages' search and a nav row, the conversations sidebar's frame) | 3 | task 7: the sidebar is a `fill` panel, and the strip is one of its bars or a row its menu pays for |
| A strip in or beside a DataView that must pay the list's gutter: custom toolbars (Deploy's sessions, Mail's threads), a `notice` (the commit diff), strips above lists (Plugin Studio's compositions, Sonata's library) | about 9 | task 3: DataView pays for the slots it hands out. A strip above a list in a `fill` pane is a pane `toolbar` bar |
| A state in the list's place in a `fill` pane (four `rail-follow` wrappers it is moving to `PaneMessage`) | 4 | task 7 (`PaneMessage` is a `text` placement) |
| Feature code opening a region at a number that is not its surface's, so that followers inside pay 0 or tables bleed to it: Files' tree scroller, the running-agents band, Deploy's site card, Debug's boot summary, the Gantt's message, Settings' diff boxes, the recovery view, and others | about 15 | each is one of three things. A surface (`Part.Card` for the site card; a `flow` pane for the boot summary). A state (`PaneMessage`). Or a plain padder whose only reason to publish is that the `Loading` or `Placeholder` inside must not pay again: that is trap 1b, and it disappears only with decision 3. Until then these stay on that task's debt list |
| A shared separator that follows whatever host it is contributed into (`reorder`'s divider) | 1 | the exported `text` placement of task 3, in a local part |
| `rail-bleed` around tree rows in a section card (Plugin Studio) | 2 | a block on `fill`: needs the `fill` placement of task 6, or is a no-op (that task is measuring it) |

  So that task cannot reach zero before tasks 3, 6 and 7 and decision 3. It should not turn what is left into local parts that keep a rail class (a local part's file is exempt from the lint): those would block task 10 unseen. Its debt list is the right place for them.

## 3. Cost and risk

**The census's reasons against, and what the spike says of each.**

| Census | Now |
|---|---|
| "It rewrites DataView, DataTable, `Loading`, `Placeholder`" | Not a rewrite for followers and bleeds: the parts' variables are the rail's numbers under other names, which the census itself showed. The spike is 5 files and about 50 changed lines for the whole DataView family |
| "and every overlay host" | True. The hosts use the model the parts do not have (pad to `fill`, a second rail for text). This is task 6, large, and it moves pixels |
| "with a visual risk on every list and menu" | Lists: the risk is real but measurable to zero (section 4). Menus: real, and paid in task 6 |
| "for no user-visible gain" | True, and it stays true |

**What it buys.** One model in one document instead of two that publish each other. 50 utilities, 10 variable names (4 added), 4 lint rules, one guard, about 80 `eslint-disable` lines and 4 e2e scripts removed. Reads without fallback chains. Traps 1 and 3 unwritable, trap 2 unwritable through a utility. A guard on every surface instead of two hosts.

**What can go wrong.**

1. **Every list in every app** (task 3). One wrong default and every DataView row moves. Mitigation: the parity exhibit of task 1 before any reader changes, and the capture and diff, which found the one divergence of the spike on the first run.
2. **A rail class written on a scroller** (found by the spike, in Files: `rail-x-sm` on a `Scroll`). The scroller's `part-reset` and the region's publication are two declarations on one element, and stylesheet order picks the reset: the table inside stopped bleeding and its end columns moved 8px. Task 1 must make the publication win and measure that case. On a part it cannot happen: the region is a box inside the scroller.
3. **The floor outside every surface is live** (measured: Home's list and icon grid, 2 followers, pay the chrome pad because Home draws no pane). Task 1 must publish it from the app's surface. On `:root` alone it would be computed once and ignore an app theme's own chrome pad (the `inherited-theme-defaults-scoped` check refused exactly that in the spike); on every theme scope, a theme scope inside a paid region re-arms the debt. Task 2 counts those. The clean end is that Home's surface is a surface.
4. **Trap-2 sites change on purpose.** Where a table or a rule sits under a padder inside a paid region, it overhangs the padder today and will stop. Some of those overhangs look right by accident (a table reaching its card's edge through a small `Inset`). Count unknown until task 2.
5. **`Part.Full` inside an old rail region** (3 feature sites: Places twice, Debug's tests view) steps out by nothing today, because rail classes reset the parts' distances. Once they publish them it steps out to the region's edge. None of the three is inside a rail region as far as the source shows. Not checked in the spike: neither screen was among the captures. Task 2 lists them, task 1's capture must include them.
6. **The control panel's asymmetry** is why the protocol has pairs. If a second asymmetric surface appears, the pairs carry it; if the control panel's icon column were recast as a row-local lead cell, the pairs could be dropped. Not proposed: about 360 member sites for three names saved.
7. **Row hosts' loose children** move 8px in task 6 even if the host keeps its number: a custom block in a menu sits on the fill edge today and on `text` after. By arithmetic from the stylesheet; no menu was opened.
8. **The guard's coverage.** Until it is on every surface, raw CSS padding inside a primitive is the one place trap 2 can be written and not seen.
9. **Two systems run side by side for the length of the path.** Tasks 1 to 9 leave both alive, each publishing the other. The check of task 1 that rail tokens only shrink is what stops the path from stalling half-way with more duplication than today. If the user stops after the pilot, tasks 1 to 5 are still a net reduction (followers and bleeds on one protocol), and the rail remains as the overlay hosts' private model.

**The cheapest order that keeps every step shippable with no visual change** is the table's: publish from both sides (1), measure the disagreements (2), move readers one family at a time (3, 4, 5), then publishers one primitive at a time (7), and delete (10). Steps that cannot be made zero-change, and what moves:

| Step | What moves |
|---|---|
| 3 and 4, at the sites task 2 lists | a table or a rule under a padder stops overhanging it |
| 6 | overlay hosts: 4 to 12px at the hosts whose `padding` step is not the panel's (as in Places); 8px for loose children of row hosts (by arithmetic) |
| The trap-1 child rule (in task 3) | a follower inside a follower loses its second inset |
| Cleanup A | a skeleton or a list in a hand-padded box in a `fill` body loses its second inset |
| Cleanup B | the DataView toolbar's mask in a paid region widens to the surface's edge; its content does not move |

## 4. The proof: DataView on the parts' protocol

DataView is the primitive most tied to the rail: its container applies no inset and each band pays (the "inverted topology" for which `rail-follow` and `rail-owe-*` exist), and its table view cancels a region's inset and hands it back to its rows.

### On paper

Everything DataView and DataTable ask of the rail is one of two reads:

| What the code does | Rail read today | Protocol read |
|---|---|---|
| A band pays its inset: toolbar, section header, section body, group header, notices, footnote, hidden-rows and not-known tails, list captions, gallery header, table rows, group bands, footers (19 + 5 tokens) | `var(--rail-owed-start, var(--rail-start, var(--pane-inset, var(--chrome-pad-x))))` | `var(--part-owed)` |
| An outline row's pill and a soft table's box stand on the rail (a margin) | the same chain | `var(--part-owed)` |
| A nested section's indent starts from the rail | the same chain without the pane floor | `var(--part-owed)` |
| A grid table cancels what the region paid, so its rows span the region | `rail-start − owed` | `var(--part-out-edge)` |
| … and hands it back to its rows as owed | `--rail-owed-start: var(--rail-start)` on the grid | `--part-owed: out-edge + owed` on the grid, computed on the box above it (the `Part.Full` device), and `--part-out-edge: 0` |
| A soft table's rows owe nothing | `--rail-owed-start: 0px` | `--part-owed: 0px` |
| The closing rule under the last row | `--rail-edge` (`data-table.css`) | `--part-end`. Not in the spike |
| The scroller's edge fade under a list | `rail-start − owed` (`scroll.css`) | `var(--part-out-edge)`. Not in the spike |
| `Loading`'s text variant | `rail-text-indent` | nothing, after task 6. Not in the spike |

And the two reads give the same number in every state a DataView can be in:

| Where the DataView is | Rail: a follower pays / a table cancels | Protocol: `owed` / `out-edge` | Same |
|---|---|---|---|
| A pane's `fill` body (64 pane sites) | pane inset (16) / 0 | 16 / 0 | yes |
| A `flow` or `page` body, on `text` | 0 / the text distance | 0 / the text distance | yes |
| A `Full` in a `flow` body | the distance stepped out / 0 | the same / 0 | yes |
| A card's or a panel's `fill` body | the surface's text distance / 0 | the same / 0 | yes |
| A rail region that paid (`rail-lg`, a popover, a document pane, a section card's body) | 0 / the rail | 0 / the rail, **once the class publishes it** (task 1) | yes |
| A region that owes (the sidebar) | the rail / 0 | the rail / 0 | yes |
| No surface (Home) | the chrome pad / 0 | the chrome pad, **once the app's surface publishes it** / 0 | yes |
| Under a padding utility inside a paid region | 0 / the region's rail: the table overhangs the padder (trap 2) | 0 / 0: the table stays in the padder | **no, on purpose** |
| In a control panel | 0 / the panel's rail, each side its own | 0 / 0 in the spike, because `cp-panel` resets the parts' distances and publishes none: **the spike regresses it** (a grid table there stops bleeding). No control panel was opened, so no capture saw it. With the pairs published by task 1: the same | **no in the spike; yes after task 1** |
| A soft table, an outline table | rows owe 0 inside the box; the pill's margin is the chain | `--part-owed: 0` on the grid; `var(--part-owed)` | yes (both are among the 10 tables measured) |

### Measured

The spike (kept as a diff outside the repository, not pushed) changed five files:

- `app.css`: every rail region class also publishes the parts' variables (a paying class: `--part-out-edge` = its rail, `--part-owed: 0`; an owing class: `--part-out-edge: 0`, `--part-owed` = its rail), `rail-follow` became `padding-inline: var(--part-owed)` with no fallback, `cp-panel` says nothing is owed, and the theme scope roots publish the chrome pad as owed. 40 lines.
- `data-table.tsx`: the five constants of the table above. 17 lines.
- `nested-section-indent.tsx`, `pane-chrome.tsx` (the pane root publishes `--part-owed` from `--pane-inset`), and the exhibits' stage: 6 lines.

So after it every follower in data-view, data-table and `loading`, and the table's bleed and hand-back, read the parts' variables alone. Three rail reads of that family were left as they are and belong to task 3 or later (the last three rows of the first table above). The spike reads one value for both sides, so it says nothing about a region whose sides differ. `parts.css` was not touched: a part region already publishes all three.

| Measurement | Result |
|---|---|
| The rail's formula against the spike's value, at every element, in the page (data plays no part): each `rail-follow` box's padding against `var(--rail-owed-start, var(--rail-start, var(--pane-inset, var(--chrome-pad-x))))` resolved at that element; each bleeding table's margin against `rail-start − owed`; inside a bled grid, against the rail the grid hands back. 26 screens (the agent manager's lists and a task detail, Settings, eleven Debug screens, Events, Deploy, Files, Plugin Studio, Pages, Home, Prototypes, Sonata, Mail, Places, Chord) | 454 followers outside a table, 132 inside one, 10 tables: **0 differ**. (One more was reported and is a probe artefact: a menu inside a `display: none` box, where the probe measures 0.) |
| `surface-parts-compat.ts`: the real DataView (list and table) and a `Loading` skeleton in a bare pane body, a `fill` body, a `flow` body and a `Full` | 10 of 10 pass |
| `./equin check layout-geometry` (every geometry exhibit, the rail's child kit in every region kind, `rail-on-edge`, data-table's own) | passes |
| Capture and geometry diff of 21 screens, main against the spike | 13 screens: 0 boxes moved. 8 screens: boxes moved by whole rows or tree levels, on screens whose data differs between main and the worktree's database (a task filed on main after the fork: the Tasks pane's region is one 30px row shorter). Every move read is a whole row, a tree level, or a label whose text differs (a commit hash, a relative time); none is an inset. The first table of this section is the measurement that does not depend on data |

Three things the spike found, each in the plan above:

1. **Files moved 8px on the first run.** Its folder pane writes `rail-x-sm` on a scroller; the scroller's `part-reset` won over the class's new publication, the table stopped bleeding and its end columns moved. With the publication made to win on that element, Files is identical (second run). Risk 2.
2. **The build's checks refused the spike twice**, both correctly: `padders-reset` (a region class now publishes where the check demands a reset) and `inherited-theme-defaults-scoped` (the owed floor on `:root` alone). Task 1 and risk 3.
3. **The chrome-pad floor is live**: forcing the floor to a marker value in the page shows 2 followers on Home resolve through it, and none on the seven other screens probed. Risk 3.

### What the spike does not show

- Popovers, menus and dialogs were not opened. A DataView in a popover is the "rail region that paid" row of the table and is covered by the parity exhibit of task 1, not by this capture.
- The control panel's own classes stayed on the rail, and a list inside one is wrong in the spike (the state table). No region with two different sides was measured.
- 26 screens probed and 21 captured are a sample. Task 3 repeats the method on the screens every DataView reaches; the before/after tool of task-1795736664-c7hfpw exists for that.
- The spike keeps the rail's behaviour, traps included: it proves the rename, not the closures. Trap 1's child rule and decision 3 are measured in their own steps.

## Decisions for the user

1. **Overlay hosts.** The rail can only be deleted if every popover, menu, dialog and sheet host stands on a panel part (task 6), and that moves pixels (Places: 4 to 12px). (A, recommended) Decide from the pilot's pairs, as already planned, knowing that "stop at the pilot" also means "the rail stays for overlays". (B) Commit now to task 6 whatever the pilot shows, and treat its pairs as moves to accept or tune by token.
2. **Start now or after the cleanup.** (A, recommended) Tasks 1 and 2 now: they move nothing, they are needed whatever happens to overlays, and task 2's list replaces the unknowns of this plan with counts. Tasks 3 to 5 after the user has seen that list. (B) Nothing until the popover pilot has reported.
3. **Padders and what is owed** (cleanup A). (A, recommended) After task 3, padders reset what is owed, so a hand-padded box in a `fill` body is paid for once; the moves are the list of task 2 and come as pairs. (B) Keep today's behaviour: the trap stays writable and the guard reports it.
4. **The DataView toolbar's mask** (cleanup B). (A, recommended) Fix it after task 3. (B) Leave it.
5. **Start and end pairs.** (A, recommended) Seven names, the control panel untouched. (B) Three names, and the control panel's icon column is recast as a lead cell: a redesign of a primitive with 387 member sites.

## Review

An independent agent read the first draft against the stylesheets, the DataTable source and the spike's diff, and recounted a sample. It measured nothing in a page. Its findings, all applied above:

- **Wrong: "no line of data-view, data-table or `loading` reads a rail variable" after the spike.** Three reads were left (`--rail-edge` in `data-table.css`, `Loading`'s text variant, the scroller's edge fade). The claim is now "every follower and the table's bleed".
- **Wrong: the spike left the control panel alone.** `cp-panel` resets the parts' distances, so a grid table inside one stops bleeding in the spike, and no capture could see it. Task 1 now publishes the control panel's pairs, and the order says why.
- **Wrong order: `Placeholder` and `Loading`'s text variant** read the text rail row hosts publish, so they move after task 6, not in tasks 3 and 7.
- **Overstated: trap 1's child rule** (it must lose to a child that is a region: layer and specificity named, exhibit case added, live nested followers counted by task 2); **trap 3** (holds only once no region class sits on a scroller); **`rail-bleed` = `rail-band`** (they differ in an unpaid body: a band also pays what is owed); **the block pair has no reader** (`menu-field` is one).
- **Missing from task 10**: the generated tables, `space-ramp`'s rail families, two lint messages that tell authors to write `rail-bleed`, two more e2e scripts, exhibits that write rail classes, and 18 more documents.
- **Counts**: 10 variable names removed and 4 added, not 12 removed; 32 and 10 utilities in two rows; 109 `<DataView` sites, not 226 (the first count matched other tags); 21 control panels, not 46; three different screen counts made one (26 probed, 21 captured).
- **Stated as measured and not**: the 8px move of a row host's loose children (arithmetic), the Places figure (the Places pilot's, now cited), and the three `Part.Full` sites (not captured).

Not checked by the reviewer: the browser's cascade, `use-rail-guard.ts`, the census in full, which exhibits `e7c733d847` kept. Not checked by anyone: an open popover, menu, dialog or control panel under the protocol; right-to-left.

## 2026-12-08: task 1 built (task-1796732791-17ksk3)

The protocol exists and is published from both sides. No reader changed: primitives still read the rail.

**The variables, as built** (decision 5 = A, seven names): `--part-out-edge-start` / `-end`, `--part-out-fill-start` / `-end`, `--part-owed-start` / `-end` (registered, inherited, initial 0px; registered `<length>`s at first, syntax `*` since 2026-12-08 — see kind 4 below) and `--part-end` (`closed` | `open`, unregistered so that "nobody says" stays unset, as `--rail-edge`).

**Who publishes what:**

| Publisher | Where | What |
| --- | --- | --- |
| a part region (`flow`, `page`) | `parts.css` | out-edge = text distance, out-fill = row pad, owed 0, `--part-end: closed` (a pane body: `open`) |
| a `fill` body, a `Full`'s children | `parts.css` | out 0, owed = the surface's text distance, `--part-end` unset |
| 23 paying rail classes (`rail-<step>`, `rail-x-<step>`, `rail-panel`, `rail-document`, `rail-x-pane`), `rail-band-region` | `app.css` | out-edge = `var(--rail-start)` / `var(--rail-end)`, out-fill 0, owed 0, `--part-end` = their `--rail-edge` |
| 11 owing classes (`rail-owe-<step>`, `rail-owe-sidebar`) | `app.css` | out 0, owed = their rail |
| `cp-panel`; `cp-group[data-inline]` (start side only) | `app.css` | out-edge = its rail, each side its own; owed 0 |
| a grid table's rows; a soft table's grid | `data-table.tsx` (inline style, beside the rail's) | out-edge 0 and owed = what the table cancelled; soft: owed 0 |
| a pane root, `Part.Pane`'s box, an exhibit stage | `part-owed-floor` (`app.css`) | owed = the rail's follower chain: `rail-owed → rail → --pane-inset → chrome pad` |
| "outside every surface": `:root` and every `[data-theme-scope]` | `app.css`, base layer | the same chain (so a scope inside a paid region reads 0, not the chrome pad) |
| every padding utility, `part-reset`, a bar | `app.css`, `parts.css` | reset the out distances of the sides they pad (a one-sided padder: its own side); owed untouched |

In a rail region the fill distance is published as 0: a rail region's rows are boxes on its content edge. Task 6 decides the real number per host.

**Risks of the list above, as closed:**

- Risk 2 (a rail class on a scroller): `part-reset` is written at zero specificity (`:where(.part-reset)`), so a region class on the same element wins whatever the stylesheet order. Measured: Files' folder pane (`rail-x-sm` on a `Scroll`) is a region in both systems and nothing moved; the parity exhibit holds `Scroll className="rail-x-sm"` on both axes.
- `padders-reset` is now per side: each padded side declares `--part-out-fill-<side>: 0px` and `--part-out-edge-<side>: 0px` or `var(--rail-<side>)`.
- `inherited-theme-defaults-scoped`: the floor is declared on `:root, [data-theme-scope]`.
- A table in a control panel: `cp-panel` publishes each side; the parity exhibit holds a control panel and an inline group. No real control panel holding a grid table was found to open.
- Risk 5 (`Part.Full` in a rail region) is now real behaviour: a `Full` in a rail region steps out to the region's box edge, and a `Full` in a one-sided padder steps out on the side the padder did not pad. The `wrappers` exhibit states both. The three feature sites are in part regions (source), and the two that could be opened (Debug's tests view, Places' place list) did not move.

**The ratchet:** `rail:tokens-only-shrink` (`css/rail/check`) counts rail tokens (`rail-<name>` classes, `--rail-*` variables) in source against the merge-base and fails when the total grew (moving a use between files is free). `app.css` is left out whole, so a new rail READ written there (the control panel's rows, `menu-field`) passes: tasks 4 to 6 remove those by hand. The rail's own definition and tooling (the `rail` plugin, `app.css`, the parity exhibit) declare themselves exempt. Tests, e2e scripts, generated files and research are out of scope.

**Proofs:**

- Per kind of region: two geometry exhibits, `surface-parts/protocol-parity-rail` and `-surfaces` (`./equin check layout-geometry`). Each kind is measured four ways (rail owed, parts owed, rail step-out, parts step-out) and the four must coincide at both ends. Kinds: every paying class, every owing class, band region, a rail class on a scroller (both axes), nested regions, a region inside a follower inside an owing region, no surface, a bare pane, a pane inside a paid region, `Part.Pane` flow / page / fill (with a `Full`, with a toolbar), `Part.Panel` flow / fill, `Part.Card` flow / fill (with a `Full`), `cp-panel` with an inline `cp-group`, a one-sided padder.
- Every element of real screens: `surface-parts/e2e/edge-parity.ts` evaluates the rail's formulas in the browser at every element and compares with the parts' variables. 38 states (21 resting app screens, 5 exhibit stages, Places with a card open, and open: 2 menus, a control panel (DataView view settings), 3 popovers, the command palette dialog), 2,000 to 9,900 elements each: 0 unexpected disagreement.
- No pixel moved: `surface-parts/e2e/css-swap.ts` measures every element's box on one page of the build, replaces the build's stylesheets (`app.css`, `parts.css`) by main's, and measures again: same data, same DOM. 29 states (the same screens and open states): 0 element differs. The exhibits that state new behaviour differ, as they must (`wrappers`: 4 boxes; the two parity exhibits), which also shows the swap takes effect. A capture of main against the build (`surface-shots` + `surface-diff`) was run first and is not a proof: the two deploys hold different data.
- By eye: an independent agent opened the 32 screenshot pairs of the swap (64 images). 29 pairs: no element moved, resized, appeared or disappeared; differences are spinners, pulsing dots and photo decoding. One it flagged: 4 corner pixels of one progress bar on Debug's tests view. Reproduced, on a different bar each run, and also when the build's sheets are swapped for themselves: an artifact of re-inserting a stylesheet, not of this change. The `wrappers` and `parity-surfaces` pairs differ as stated; the `parity-rail` pair is identical to the eye because that fixture paints nothing (its boxes differ by number).
- `keyboard-scroll.ts` on the build: Tasks, Debug tests, Settings, Prototypes, Debug background pass; Files, Places, Deploy, Pages have no scroll room at this size; Sonata fails the same way on main (its body's focus is around the scroller).

**Where the two systems disagree, for task 2** (the probe lists these as "known" and fails on anything else):

1. The step-out distance under a padder that is no region (trap 2): parts 0, rail = the region's. 6 to 28 origins per screen, 72 to 1,400 elements under one.
2. A `Full`'s own box: the rail's variables change on the `Full`, the parts' on its children (the child-rule device).
3. The end side under a `Full`: it hands unmigrated followers one floor (`--pane-inset`, the start side's). Equal in every region a `Full` is used in today.
4. **New, not in the plan — gone since 2026-12-08:** a container-unit floor (Sonata's `fill` `contentInset`; a `page` column's step-out) was resolved once by the parts, at the region (a registered `<length>`); the rail's unregistered `--pane-inset` is resolved again at each reader, against the nearest size container. Under a nested container (Sonata's chord grid tiles: 539 elements) the rail's chain gives 16px where the pane's inset is 40px. No follower stands there today. A reader moved to the parts under a nested container in a `page` pane changes its inset: task 2 should count followers under a container inside a `page` pane. **2026-12-08 (report-1796597581-e8nnxm):** the six are now registered with syntax `*`, so they inherit the expression and every reader resolves it, as the rail does: resolved on the region, the value changed with every pixel of the pane's width and every frame of a resize restyled the whole pane (a 40 px width change of a Sonata window: 20–50 ms of forced layout, 12.7 ms after). The parts and the rail now agree under a nested container, both resolving against it; in a `page` pane the rail's `--rail-start` (written from `--part-out-edge-*` on the region) now carries the `cqi` expression too. Task 2's count of followers under a nested container still decides whether that matters.
5. Inside a part's bar (`toolbar`, `footer`): the bar paid its inset, so the parts say nothing is owed; the rail says nothing in a bar, so a rail follower there pays the pane's floor on top. Kept apart on purpose (a `Part.State` in a bar must stay where it is on main).
6. Inside a `rail-follow` band in an owing region, `rail-bleed` cancels the band's own padding through the rail, while the parts' out-edge is 0 (a follower is a padder). Covered by kind 1.

**Not covered:** right-to-left; a theme scope inside a paid region in an exhibit (the lint refuses a raw `data-theme-scope` there; the probe covers the 200+ real scope roots); Places' photo view (its `Full` is in a `Part.Panel` by source); popovers of the global action bar (their triggers were not clickable in the harness at 1400px); a grid table inside a real control panel; phone sheets; the website composition. `css-swap.ts` sees a stylesheet's effect only: the two script-side changes (the `part-owed-floor` class on pane roots, the table's extra inline custom properties) are identical on both sides of the swap, and set custom properties only.

**For task 2:** `edge-parity.ts` is the disagreement probe's first half: it takes the screens file of `surface-shots.ts` (now with `open`: selectors clicked, or `key:<combo>` pressed, before the measure) and writes origins with their reach per screen (`--out`). It classifies; it does not yet list the READERS under each origin (followers, bleeders, `Full`s), which is what says a pixel would move. `css-swap.ts --css-from <deploy>` is the no-move proof for any later step that changes stylesheets only; never pass the harness's own `--base` / `--url` to it.

## 2026-12-08: task 2 measured (task-1796732800-74ardf)

Measurement only: no app code changed. The probe is `surface-parts/e2e/rail-readers.ts`. Where task 1's `edge-parity.ts` compares the two systems' variables at every element, this one looks at the **readers**: each element that reads the rail today, with the number the rail gives it and the number the protocol gives the placement the plan replaces it with, on the same element of the same page. A reader whose two numbers differ is a box that moves when its task lands.

### Answer in short

- **Lists (task 3) move nothing as a rename** (its child rule moves one site, below). 20,809 list readers compared (followers, table rows, table bleeds, pill margins, sideways pins) on 533 states: 0 differ. No table bleeds under a padder, so the "trap-2 sites" the plan expected for task 3 do not exist on any screen opened.
- **Bleeds (task 4) move one site by 8px**, the control panel's rows (task 5) **one site by 8px**. 138 bleeds and 2,372 control panel rows compared.
- **Overlay hosts (task 6) are mostly not what the plan assumed.** Of about 285 distinct popups opened, 120 are control panels (which the plan leaves as they are), 113 are menus whose text already stands where a panel part would put it, and 8 are on a part. 6 hosts would move, by 2 or 8px. No loose block stands on a row host's fill edge, so the plan's "8px for loose children of row hosts" is 0 sites.
- **The closures move four sites**: one nested follower (Mail, 12px) and three followers under a padder (16, 8 and 8px). A fifth, DataView's own toolbar padder, is one decision 3 as written would break. Decision 4 widens the mask of 39 pinned DataView toolbars on 16 screens by 12 to 24px a side and moves no content.
- **Recommendation (a judgment, not a result): tasks 3, 4 and 5, then decide 6 again.** The numbers say tasks 3 to 5 are nearly a rename, and that task 6 is cheaper in pixels than the plan feared (6 hosts by 2 to 8px, against 4 to 12px and 8px for loose children). They say nothing new about task 6's real cost, which the plan already named: every menu, listbox and dialog host rebuilt on a part that must first move under ui-kit, for no visible gain. This departs from decision 1 (decide task 6 from the pilot's pairs): the pilot is still the way to decide it. Task 7 moves no reader measured here, but its `rail-text-indent` half comes after task 6.

### What was opened

One build of this worktree (`6bc48defaa`), 1400×900, light, default density except where an app's theme sets its own.

| | Count |
|---|---|
| States probed | 533 (1.98 million elements) |
| Resting screens | 67, in 20 apps: the agent manager (4), Settings (5), Plugin Studio (5), Files, Deploy (5), Events (3), Pages, Home, the menu-bar and browser-extension panels, Debug (31), Places, Prototypes, Sonata, Mail, Chord, Browser, Desktop, Isle, Keyboard Party |
| Detail panes (first row of a list clicked) | 28: a conversation, a task, a report, a build run, a job, a trace, a log channel, an exhibit, a deploy site and a deployment, an event source, a folder, a mail thread, a page, a composition, a plugin, a prototype, an account, a song |
| Open popups (every `aria-haspopup` trigger, one per label per screen, hovered then clicked) | 415 states, about 285 distinct popups: 113 dropdown menus, 120 control panel popovers, 8 popovers on a part, 9 other popovers, 3 listboxes, 10 dialogs (the command palette among them), the floating action bar in each app |
| Forced loading and error states (`force`, never `request`) | 18: reports, event sources, Settings' config, Prototypes, Places, Mail, Deploy, Chord, Debug's tests |
| Exhibits (kept out of every count below) | 5 in the run (67 + 28 + 415 + 18 + 5 = 533), and 3 probed apart as a positive control: the probe reports the known kinds there (a follower in a part's bar −16px, a bleed on a `Full`'s own box, a band in a row host −8px) |

The crawl clicks only popup triggers, sidebar entries and the first row of a list. Sidebars are capped (14 entries; Debug 45, of which 31 lead to a screen).

**Not opened:**

- Row context menus: a right click on the first row opened no menu on any screen. Submenus.
- The app launcher ("All apps", 62 attempts: it opens on a hover the harness could not hold), the Wish popover, the health report's popover, the task composer's launch options (Workspace, Supervisor, Preprompt, Auto-start), Prototypes' prototype options and scene picker.
- Popovers behind a state: an editor's pickers, a dialog opened by a button without `aria-haspopup` (confirmations), anything inside another popup. The popover pilot counted 18 `InlinePopover` sites with rows or an odd step from source; the crawl reached 5 of that kind.
- 10 forced states: the screen holds several reads of the key, or none (Tasks, all conversations, Sonata, Pages, Debug's background).
- Phone sheets, right-to-left, the website composition, any other window size or density.
- Screens reached only by a deep link, and sidebar entries past the cap.

### By plan task

| Task | Readers compared | Differ | Sites that move | By |
|---|---|---|---|---|
| 3 Lists | 18,557 followers, 1,725 inline reads (pills, soft boxes, section indents), 325 table bleeds, 202 sideways pins; `--rail-edge` against `--part-end` at every table grid; the scroller's edge fade (159, on the 117 resting, detail and forced states only: added after the review) | 0 | 0 | |
| 3, the trap-1 child rule | same followers | | 1 | 12px |
| 4 Bleeds and rules | 138 (`rail-bleed`: menu separators, strips) | 10 occurrences | 1 | 8px each side |
| 5 Control panel | 2,372 (`cp-row`, `cp-rule`, `cp-setting`, `cp-band`, `menu-field`) in 120 popovers | 1 (the palette was opened once) | 1 | 8px |
| 6 Overlay hosts | about 285 hosts | | 6 hosts; 1 header strip | 2 or 8px |
| 7 Region openers | 10 `rail-text-indent`, 2 `PaneMessage`, 38 region classes drawn at rest | 0 | 0 measured | |
| Decision 3 (padders reset what is owed) | | | 3, plus DataView's own padder | 8 to 16px |
| Decision 4 (the toolbar's mask) | every sticky follower | | 39 toolbars on 16 screens | the mask widens by 12, 16 or 24px on each side; no content moves |

### The disagreements, by task and app

| Task | App | Where | Primitive | Today → on the protocol | Why |
|---|---|---|---|---|---|
| 3 (child rule) | Mail | the thread list's custom toolbar: `mail-toolbar.tsx:55` wraps a `rail-follow` row in a `rail-follow` box | feature code in DataView's toolbar slot | the inner row pays 12px twice; with the child rule, once: −12px | trap 1 live. The plan's answer (DataView pays for the slots it hands out) removes both |
| 4 | Mail | the sidebar's tag tree: the rule above "New tag" (`tag-picker-panel.tsx:304`) | `Separator bleed` | cancels 8px on each side, from the sidebar's box edge; on the protocol 0: the rule stops at the sidebar's 8px rail on both sides | a bleed directly in an owing region: the rail cancels an inset nobody applied (the shape `rail/CLAUDE.md` calls "no answer"). Today it overhangs the content box by 8px |
| 5 | every app (one shared dialog) | the command palette's search field | `menu-field` inside the palette's `rail-bleed` strip | reads a rail of 16px, so its margin is 0; on the protocol the strip is a padder (0), so the field takes its `space-sm` margin: +8px on each side | the step-out distance under a bleed (task 1's kind 1). `menu-field` should read what the strip re-applied, or the strip should be a region |
| 6 | agent manager, Debug | Notifications popover (a row host with a `header` strip) | `OverlayPanel` header | the strip pads to the text rail, 12px; on the protocol it pads 4px + what is owed | a row host's text rail. On a panel part the header is a bar on `text` (12px): no move expected |
| 6 | Home | "Change category" popover | `InlinePopover padding="xs"` | 4px → the popover skin's 12px: +8px | a step that is not the theme's |
| 6 | Pages | "Add tag" popover | same | +8px | same |
| 6 | Prototypes | "App / other", "Edit tag" popovers | same | 4px → 6px (Prototypes' theme): +2px | same |
| 6 | Pages | 2 dropdown menus | `DropdownMenuContent` | rows' text at 12px → the menu skin's 14px under Pages' theme: +2px | Pages' theme sets a panel pad the menus do not read |

Everything else agrees. In particular:

- **Menus**: 108 of 113 dropdown menus have their rows' text at 12px, exactly the menu skin's text edge (4 + 8); Mail's 3 at 18px against 18px. A menu would move onto a panel part without moving a label.
- **Loose blocks in a row host** (the plan's risk 7): text outside every row and strip was measured in each of the 117 row hosts. 0 stand on the fill edge. One stands on `text`; the Notifications list's items stand at 40px by their own layout.
- **Control panels**: 2,371 of 2,372 rows read the same number from both systems, in 120 popovers of 15 apps. No grid table inside a real control panel was found.

### What the closures would move

| Closure | App | Where | Moves |
|---|---|---|---|
| Decision 3 | Debug | Profiling's memory summary: a table inside a `p-lg` box (`boot-section.tsx:241`) in a `fill` pane. Its 43 rows pay the pane's 16px inside the box's 16px | −16px |
| Decision 3 | Deploy | the sites sidebar: its two menus sit in a `p-sm` section (`sidebar-pane-section.tsx:46`) and pay the sidebar's 8px again; their loading skeleton too | −8px |
| Decision 3 | menu-bar panel | the reorder divider, in the panel's `p-sm` box | −8px |
| Decision 3, **not wanted** | Mail, Debug's events test | DataView wraps its toolbar in its own padder to leave room for the floating action bar (`data-view-toolbar.tsx:622`, `px-floating-bar-room` / `pr-`). If padders reset what is owed, the toolbar inside loses its 12px on the padded side | the padder must be a region, or exempt, before decision 3 lands |
| Decision 4 | 16 screens: the agent manager's Tasks and Supervisors, Settings' accounts, an account, theme customizer and privileged access, Deploy's five screens and a site's deployments, an event source, Debug's backup, a backup run, a report, tab memory | a DataView's pinned toolbar inside a region that paid (a `flow` pane: 27 at 16px, 6 at 24px, 3 at 12px; a card: 3 at 16px). 39 toolbars at rest | the toolbar's mask widens to the surface's edge by that distance on each side; its content does not move. (A first version of the probe could not see these and reported 0: found by the review, re-measured) |

Padding written outside a utility, which decision 3 does not reach and the guard would see: Prototypes' gallery, where `NestedSectionIndent` pads a section's body by 24px in a style object. It is the section's indent, on purpose: the guard needs to know it.

### The plan's other unknowns, counted

| Unknown | Count |
|---|---|
| Followers that resolve through the chrome-pad arm (risk 3, "Home only") | 4 screens, not 1: Home (2 followers), **Mail (every band of the thread list, about 25, and its loading skeleton)**, Debug's events test (2), the menu-bar panel (1). None of them draws a pane. Task 1's publication from the theme scope roots covers them: all agree |
| A bleed under a padder that is no region (trap 2 live) | 0 |
| A table under a padder in a paid region (risk 4) | 0 |
| A follower inside a follower (trap 1 live) | 1 (Mail, above) |
| A bleed in a follower band in an owing region (task 1's kind 6) | 0 |
| A bleed in a body where nothing is published and nothing paid (rail 0) | 0 on real screens. A bleed in an owing region is the Mail rule above, the only one; the probe compares a bleed's margin, not where its content lands |
| A follower under a nested size container in a `page` pane (task 1's kind 4) | 0 |
| A rail follower inside a part's bar (kind 5) | 0 |
| A `Part.Full` inside a rail region (risk 5) | 0 |
| A theme scope inside a paid region | 0 |
| A rail region class on a scroller | 4 at rest (Files' folder pane twice, two more), all agreeing |
| `Placeholder` or `Loading` text in a row host (`rail-text-indent` paying a row pad) | 0 of 10 |
| `PaneMessage` in a region that paid | 0 of 2 |

### What this means for each task

| Task | Verdict from the numbers |
|---|---|
| 3 | The readers can switch today with 0 measured moves. The child rule moves Mail's toolbar 12px; fix that site first (it is trap 1, wrong today) |
| 4 | Safe. Decide the Mail rule (a `Separator bleed` directly in the sidebar): either it is accepted as an 8px shorter rule, or the sidebar's owing region gives a bleed something to cancel |
| 5 | Safe. `menu-field` in the command palette is the one site: it reads the dialog's rail through a strip |
| 6 | 6 hosts move by 2 to 8px, which a token or a kept step would absorb. The cost is elsewhere: 113 menus and 3 listboxes need `Part.Panel` under ui-kit (the pilot's finding), 10 dialogs need a skin that does not exist, the floating action bar is an overlay panel of its own (2px rail) with no skin, and the 120 control panels stay on their own classes whatever happens. Nothing measured here argues for it |
| 7 | No reader moves. Not measured: the loose children of `Column inset` (Places' sidebar, a row host that is not an overlay) |

### Choice for the user

| Option | Does | Moves | Leaves |
|---|---|---|---|
| The whole plan | tasks 3 to 10 | 3 sites in tasks 3 to 5, 6 hosts in task 6, plus what the crawl could not open | nothing: the rail is deleted. Large: every menu, listbox and dialog host is rebuilt on a part that must first move under ui-kit |
| **Lists, rules and control panel (recommended)** | tasks 3, 4, 5; decision 3 after its sites are settled (3 that move, DataView's own padder); decision 4 as the plan has it (39 masks widen, no content moves) | 3 sites in tasks 3 to 5 (8 to 12px) and 3 under decision 3 (8 to 16px), each wrong or arguable today | the rail as the private model of overlay hosts, the sidebar and region openers: about 45 utilities and the text rail stay, with one reader family fewer |
| Lists only | task 3 | 1 site (Mail, 12px) | bleeds and the control panel on the rail |
| Stop | nothing more | nothing | both systems publishing each other, as after task 1 |

### Limits of the measurement

- **Agreement is partly by construction.** Since task 1 the rail's classes publish the protocol from the rail's own variables, and the floor is the rail's chain. "0 differ" proves a reader can switch now and land on the same pixel; it does not prove the numbers hold once tasks 7 and 10 change who publishes.
- Three rail reads in `app.css` have no reader kind: the block pair (`--rail-block-*`, read by the edge fade and the overlay strips), which the protocol does not carry.
- `menu-field` outside a control panel reads "no rail" as its own margin. The probe was corrected for that after the crawl; the 415 popup states were measured with the first version, the resting pass with the corrected one (same single site).
- The crawl clicks every sidebar entry. None is an action on the apps crawled; on an app where one is, the script would act.
- The probe compares numbers the browser computes for custom properties; it does not move a box. A reader that agrees still has to be captured before and after when its task lands (`css-swap.ts`).
- A reader is found by its class or its inline style. A rail read written some other way (a plugin stylesheet, a `calc` in a class with no rail name) is not seen; `rg` finds none outside `app.css`, `data-table.tsx`, `scroll.css`, `sheet-form.tsx` and `overlay-panel.tsx`, and the last two read the block pair only, which the protocol does not carry.
- "On the protocol" is the plan's placement as written: a follower reads `--part-owed-*` on itself; a bleed, a band and a control panel row read `--part-out-edge-*` from their parent. A task that chooses another read gets other numbers.
- A host's "would move" is its rail against the panel skin that exists today (popover or menu). A dialog has no skin to compare with.
- One window size, one colour scheme, the worktree's data. Counts of occurrences depend on how many rows a list holds; counts of sites do not.
- Popups are counted once per trigger label per screen; two different popups behind the same label on one screen are one.

Run it (an example: the full run was 20 app roots in two processes, and a states file for the forced states, the palette and the exhibits, in `surface-shots.ts`'s format, which is not in the repo):

```
./equin run plugins/primitives/plugins/css/plugins/surface-parts/e2e/rail-readers.ts \
  --crawl /agents,/settings,/debug --max-links 45 --out "$EQUIN_SCRATCH/readers.json"
```

## 2026-12-08: task 3 built (task-1796751638-i8v0w0)

### Answer in short

Lists, tables and skeletons no longer read the rail. The first push (12329f658d) moved no pixel on a real screen; rail tokens in source went from 193 to 138. A second push, after the user's go, closes trap 1 (a follower clears the debt for what is inside it) and moves three listed sites (below).

### What reads what now

| Reader | Before | Now |
|---|---|---|
| The `text` placement, `part-at-text` (new `@utility`, `px` merge group): DataView's bands, DataTable's rows, `Loading`'s rows and cards skeletons, the sidebar's menus | `rail-follow`: the four-arm chain `--rail-owed-*` → `--rail-start` → `--pane-inset` → `--chrome-pad-x` | `--part-owed-*` alone |
| DataTable's box (step out) | `--rail-start` − owed | `--part-out-edge-*` |
| DataTable's rows after the step out | `--rail-owed-*: var(--rail-start)` on the grid | the box computes `--dt-owed-*` = out-edge + owed, the grid declares `--part-owed-*: var(--dt-owed-*)` and out-edge 0 (an element cannot read and redeclare the same variable) |
| An outline pill's margin, a soft box's margin | the rail's chain | `--part-owed-*` |
| The closing rule under a grid table's last row | `--rail-edge` | `--part-end` |
| A box pinned beside a sideways-scrolling table (`scroll.css`) | `--rail-start` − owed | `--part-out-edge-*` |
| DataView's toolbar slot | each toolbar component wrote `rail-follow` | the band pays (`part-at-text` around the slot); a toolbar hands bare content. Deploy's sessions toolbar lost its rail class and its debt entry |

`rail-follow` still exists, as an alias with the same declarations, for the feature files that write it (debt). The lint refuses `part-at-*` in feature code.

### Proof

| What | Result |
|---|---|
| Stylesheet half (`css-swap.ts --css-from` main), 129 states, 475,570 elements | 0 moved. Two exceptions, neither a real screen: a chart in transition on Debug's profiling (0.02px), and the parity exhibit's follower in a part's bar (below) |
| `rail-readers.ts`, 459 states (popups included) | 17,799 followers, 372 edge fades, 216 scroll pins, 317 table bleeds, 1,189 table rows: 0 differ |
| DOM half (the toolbar band), `surface-shots.ts` before and after on one worktree, 145 states | 117 screens: 0 moved. 28 screens (Debug, Deploy, Plugins) differ by live data; a second capture of the same build differs the same way |
| After the rebase onto main's protocol change (03df160007: the six distances registered `*`, resolved by each reader): `rail-readers.ts`, 479 states | 15,247 followers, 191 scroll pins, 290 table bleeds: 0 differ on a real screen (3 probes differ in the parity exhibit: the follower in a bar, below) |
| `edge-parity.ts`, 129 states | no unexpected origin |
| `keyboard-scroll.ts`, 82 paths | 51 ok, 27 with nothing to scroll, 4 fail (`/agents`, a conversation, Debug's recovery and events test); the same 4 fail the same way on main |
| By eye, an independent agent: the 126 swap pairs by pixel compare, 40 before / after pairs looked at | no layout change |
| `rail:tokens-only-shrink` | 193 → 138 |

### What changed on purpose

- A follower inside a part's bar pays nothing: the bar paid. The rail's chain gave the pane's floor there (16px, twice). No real screen has one (task 2); the parity exhibit asserts it.

### Second push (2026-12-09, the user's D24 = A, dec-1796772405-tmbayi)

The moves the first push left out, landed together (the dev-only rail guard's nested-follower check is removed with them: that nesting is legal now):

- **The child rule**: `:where(.part-at-text, .rail-follow) > * { --part-owed-*: 0px }` (base layer, zero specificity: a box inside that says what it owes itself wins). Trap 1 is closed: a follower inside a follower pays nothing.
- **DataTable's frozen lead cell** reads `--dt-row-pad-start`, which the grid publishes (inside a row nothing is owed any more).
- **A nested section's guides** read `--part-owed-start`.
- **Mail's toolbar**: its inner column pays nothing and is the cards' own width (the body's measure less the rail on each side); its rail debt entry is deleted.

| Site | Moves | Verdict |
|---|---|---|
| Mail's thread-list toolbar, window narrower than the column | search box 12px wider on each side (wide window: 0) | neutral (ba-1796772085-9ry7vc) |
| Nested-section guides | start at the pane's inset, not the chrome pad: 44px on Prototypes (theme inset 56px), 4px in a default pane | better (ba-1796772501-x59vy9) |
| The commit diff's "Showing the first 2000 files" notice | loses its double inset, 16px | better, by arithmetic (not opened) |
| DataView's skeleton while its view configuration loads (a rows skeleton inside a band that paid) | loses its double inset, 12px in a default pane; it then matches the body's own skeleton | better, by arithmetic (a transient state, not captured; found by the diff review) |

Every other captured screen (145 states at 1400px, 6 at 760px): 0 moved, or live data. `sticky-scroll.ts` (frozen columns) passes on this build; it is flaky by state (three different one-off misses seen across builds, main's state included).

Left as it was:

- The chrome-pad floor stays (4 screens stand on it, Mail's whole list).
- DataView's floating-bar padder is untouched: a floating toolbar gets no band padding.

### Not covered

- 16 states the swap could not open: the global action bar's popups and a column header menu (click timeouts), five forced loading states. `rail-readers.ts` did open the action bar's popups.
- On the 28 screens whose data changes between captures, the DOM half is shown by the stylesheet half and the reader crawl only.
- A grid table inside a padder (`px-*`) inside a paid region: the rail said step out by the region's rail (its second trap), the protocol says 0, so rules and fills would stop at the padder. The crawl found no such table (317 bleeds, 0 differ); one on a screen it did not open would change.
- `surface-parts-compat.ts` (the DataView and `Loading` exhibit in a region) could not run: its table rows never appear, on main's build as well as this one.
- One window size, one colour scheme, Chromium.

### What tasks 4 and 5 must know

- Nested followers no longer each pay: inside a follower `--part-owed-*` is 0, so a reader placed in one that needs the follower's inset must be handed it (DataTable's `--dt-row-pad-start`).
- A nested section's guides read the protocol. No reader of task 3's families reads a rail variable.
- Bleeds, bands and the control panel still read the rail. DataTable's grid still publishes `--rail-owed-*` for them (it goes with task 10).
- `rail-follow` and `part-at-text` are the same declarations. A feature file that leaves `rail-follow` needs a surface, not the new class.
- A scroll pin reads out-edge on the pinned child itself, not on its parent. A `Part.Full` resets out-edge for its children only, so `parts.css` pins a `Full` at 0 itself.
- The parity exhibit's rail meter is now the rail's chain written inline (no class reads it any more).
- `css-swap.ts` takes `force` (a read put in its loading or failed state before the measure).
- `rail-readers.ts` finds a follower by either class name.

## 2026-12-09: task 4 built, first part (task-1796751709-9mcl38)

### Answer in short

A menu's separator and the strips of the command palette and of a listbox no longer read the rail. No pixel moved; rail tokens in source went from 137 to 128. One part is held for the user (D26): `Separator bleed` and the `rail-bleed` class itself, because moving them shortens one rule in Mail's sidebar by 8px.

### What reads what now

| Reader | Before | Now |
|---|---|---|
| The `edge` placement with its pad, `part-at-edge-pad` (new `@utility`, `px` merge group): a menu's separator (`MENU_SEPARATOR`), a listbox's sticky header strip (`select.tsx`), the command palette's two strips | `rail-bleed`: `--rail-start` / `-end` | `--part-out-edge-*` alone |
| The proofs exhibit's and the layout harness's bled rows | `rail-bleed` | `part-at-edge-pad` |
| `Separator bleed` (3 call sites: the action menu, the tag picker twice) and three feature files, four call sites (version history, quick find, the notifications panel twice) | `rail-bleed` | unchanged, held |
| `rail-band`, `rail-band-region` (an overlay's header and footer, `Band`) | the TEXT rail | unchanged: they go with tasks 6 and 7 |

`part-at-edge-pad` steps out by the distance, widens by it and pads it back, as one class. It says `inherit` for the four distances rather than resetting them: its content edge is where the region's was, so a field or a second bleed inside it reads the same numbers. `inherit` is also what keeps a reset worn by the same box (`part-reset` on a `Scroll` that bleeds) from being the value the box reads. `rail-bleed` differs in two ways: it resets out-edge to 0 for what is inside, and it reads the rail, which in an owing region or under a padder that is no region is a number nobody applied on its box.

The `padders-reset` check has a third answer for it: a box that steps out by `var(--part-out-edge-<side>)` and pads back exactly that, with one margin and one padding declaration, and says `inherit`.

### Proof

- `css-swap.ts` against main's stylesheet, same page: 145 resting and forced states, 129 same, 0 moved, 16 not opened; 136 popup states (menus, selects, the palette): 0 moved, about half not opened (guessed selectors, click timeouts). `--alias part-at-edge-pad=rail-bleed` (new) makes the base's sheet answer for the renamed class; without it every renamed element reads as moved.
- `rail-readers.ts`, 404 states with popups: 102 bleeds, 7 differ, all the Mail rule (held). Followers, edge fades, scroll pins, table bleeds and control-panel rows: 0 differ.
- The 145-state swap was re-run on the final build, rebased over main: 129 same, 0 moved.
- `edge-parity.ts`, 129 states: 0 unexpected origins. Its first run failed everywhere on `--part-owed-*` 0 under a follower, which task 3's second part made true on purpose; the script now lists that as a known kind.
- `keyboard-scroll.ts`, 81 paths: 44 pass, 31 have no scroll room, 6 fail on Ctrl+A or the conversation's scroll (`/agents`, `/agents/supervisors`, a conversation, Debug's recovery and events test, `/mail`). The two not on the known list (`/agents/supervisors`, `/mail`) fail the same way on main.
- An independent agent by eye on the screenshot pairs: no layout change. An independent review of the diff: no moving or behaviour finding (one loophole in the check's new answer, fixed).
- No behaviour change (focus, keys, scroll, Ctrl+A).

### Held: the one moving site

The rule above "New label" in Mail's sidebar tag tree (`Separator bleed`). The sidebar is an owing region (rail 8px, nothing applied), so `rail-bleed` steps out by 8px that nobody paid: the rule's box runs 0 to 206, its left 8px clipped. On the protocol it runs 8 to 198, the extent of the rows and of Compose: its right end is 8px shorter. ba-1796832886-ysmexu. Better in my reading; D26 is the user's.

After the go: `separator.tsx` writes `part-at-edge-pad`, and `rail-bleed` takes its declarations (an alias for the four debt files, as `rail-follow` is for `part-at-text`).

### Not covered

- The states the swap could not open (above). No listbox with a header strip was captured by the swap; `rail-readers.ts` measured the bleeds it met.
- One window size, one colour scheme, Chromium. No phone sheet.

### What task 5 must know

- `part-at-edge-pad` does not reset out-edge. Inside the palette's strip `menu-field` will read the dialog's 16px on the protocol, as it reads the rail's 16px today: task 2's predicted 8px move for task 5 is now 0. Re-measure it.
- `rail-bleed` no longer resets out-edge inside itself (second part): what is inside a bleed reads the region's distance under either name. Quick find's strip holds a `menu-field` too, beside the palette's.
- A box that reads a distance on itself and may also wear `part-reset` must say `inherit`, or it reads the reset.
- `css-swap.ts --alias new=old` for a renamed class. `rail-readers.ts` finds a bleed by either class name.
- The lints `rail/no-panel-bleed` and `rail/no-adhoc-band` and the rail guard know both names.

### Second part (2026-12-10, the user's D26 = A, dec-1796835802-nluv7z)

No bleed reads a rail variable any more. `Separator bleed` writes `part-at-edge-pad`; `rail-bleed` is its legacy name with the same declarations (the `inherit` lines included), kept for the three feature files that write it (four call sites, debt). Rail tokens in source: 128 to 127.

One site moved, as approved: the rule above "New label" in Mail's sidebar is 8px shorter at its right end and now spans the rows' extent (ba-1796832886-ysmexu).

Proof, on the build rebased over main:

- `css-swap.ts` against main's stylesheet, 129 states: 125 same, 4 moved, all four Mail states, each on that one separator.
- `rail-readers.ts`, 385 states with popups: 101 bleeds, 4 differ, all that separator. The notifications panel was opened by the crawl.
- By hand, old formula against the drawn margin: the notifications chip strip (12 and 12), quick find's strip (16 and 16), version history's header (16 and 16), the two rules of Places' tag sidebar (8 and 8): none moves.
- The case task 4's audit left open, the tag picker exhibit in a Prototypes canvas frame: every canvas and frame element reads a rail of 0 and an out-edge of 0, so a rule in a frame cannot move.
- An independent review of the diff, the first part's `inherit` lines and the `edge-parity.ts` kind included: no moving or behaviour finding; stale comments fixed, the `edge-parity.ts` kind narrowed (never a region) and `rail-bleed` taken off its list of boxes that reset. Left open: the `padders-reset` check's third answer judges one block, so a nested rule or a border in the same utility could move the content edge unseen (none does).

Not covered, beside the first part's list: the tag picker's popovers were not opened by hand (the crawl measures the bleeds it meets); the action menu's separator shows only when the Pages header overflows, which no state forced.

## 2026-12-10: task 5 built (task-1796751720-s6eyz3)

### Answer in short

The control panel's cancellers no longer read the rail's inline pair. No pixel moved on any screen opened. Rail tokens in `app.css` went from 722 to 703; the `rail:tokens-only-shrink` total stays 127, because that check leaves `app.css` out whole and every read removed here was in it. Decisions 3 and 4 are a separate push (below, when done).

### What reads what now

| Reader | Before | Now |
|---|---|---|
| `cp-row`, `cp-rule`, `cp-setting`: the margin that hangs the row's box back out, `--cp-panel-pad` short of the edge | `min(pad, --rail-start) − --rail-start`, each side | the same arithmetic on `--part-out-edge-*`, read on the row's own box |
| `menu-field` inside a control panel | the same | the same |
| `cp-band`'s rule (`::before`) | `inset-inline: −--rail-start / −--rail-end` | `−--part-out-edge-*`, read on the band |
| `menu-field` outside a control panel: its room at the sides | `max(0, sm − --rail-start)` for both sides, and no room where no rail is published | `max(0, sm − --part-out-edge-<side>)`, each side its own |
| `menu-field`'s room above itself | `--rail-block-start` | unchanged: the protocol has no block distance. It goes with the overlay hosts (task 6) |
| `cp-panel`, an inline `cp-group` | publish the rail and the protocol, pad by the rail | unchanged: they are publishers (tasks 7 and 10) |

Two things had to be built for it:

- **A row reads the distance on its own box, so it cannot reset it there.** Until now `cp-row`, `cp-rule` and `cp-setting` reset the step-out distances on themselves (they are padders). They now say `inherit`, and a child rule (`:where(.cp-row, .cp-rule, .cp-setting) > *`, base layer, zero specificity) resets the distances for what is inside. The `padders-reset` check has a fourth answer for that shape: a block that says `inherit` on a side it pads must be named in such a rule, written at the top level of the stylesheet.
- **A row inside a form's box.** `cp-form-box` is a padder, so a row inside it reads 0 and would stop hanging: found on two Settings config forms (conversation categories, code review: list items drawn as rows in a box), where the rows hung 8px each side because the rail carried the panel's number through the box (the rail's second trap, looking right by accident). The box now states that hang itself (`--cp-bleed-*` for the rows in it: the icon rail at the start, the row pad at the end). Same numbers, no rail.

### Proof

All on the final build, against main's stylesheet at `d85b30bb26`.

| What | Result |
|---|---|
| `css-swap.ts --css-from` main, resting, forced and exhibit states (every control panel exhibit, the palette, three config forms) | 149 states: 139 same, 0 moved, 10 not opened (forced reads that need a parameter) |
| `css-swap.ts`, popup states (one per trigger label per app, 54 screens) | 187 states: 163 same, 0 moved, 24 not opened (click timeouts; the global action bar's seven among them) |
| `rail-readers.ts`, 15 app roots with their popups (on the build before the form-box rule) | 496 states, 2,573 control panel readers: 0 differ. The global action bar's popups were opened here |
| Every Settings config form (122), each reader's drawn margin against the old formula evaluated at the same element, in the page | 321 readers, 21 of them rows in a form box: 0 differ. Before the form-box rule: 21 differed, on two forms |
| `edge-parity.ts` | 149 states, 0 unexpected origin. Known kind added: the child of a row |
| `keyboard-scroll.ts`, 85 paths | 51 pass, 29 have nothing to scroll, 5 fail (`/agents`, a conversation, Debug's recovery and events test, `/mail`): the same five as task 4, which fail the same way on main |
| By eye, an independent agent: 233 screenshot pairs by pixel compare, 43 looked at | no layout change. 160 identical; 73 differ by colour only (spinners, skeleton pulses, photos, a toast). Two it marked unsure, neither a move: a search field's corner pixels 1 to 5 levels darker on Tasks, and the edge pixels of dash glyphs on Settings' config list |
| Independent review of the diff | no moving site on the screens it read from source, except the form-box row (found by it, then measured and fixed); a loophole in the check's new answer (a scoped or nested child rule passed), fixed; stale comments, fixed |
| `layout-geometry`, `padders-reset`, `rail:tokens-only-shrink` | pass |

No behaviour change (focus, keys, scroll, Ctrl+A, typing in a search field): the change is stylesheet only.

### What changed on purpose, with no site today

Where the rail and the protocol disagree, these readers now follow the protocol. No screen opened holds one of these:

- A row, a rule, a setting or a band under a box that pads or resets without being a region (a `px-*` wrapper, a row `Stack`, a `Scroll`) inside a panel: it no longer hangs out by the panel's number. A form's box is the one such padder found, and it states the hang itself.
- A `menu-field` outside a control panel where nothing was applied (no region, an owing region like the sidebar, under a padder): it takes the whole `sm` room at each side, where it took none or the region's leftover. All 16 call sites sit in a region that paid, on equal sides.
- A direct child of a row that itself says `inherit` (a `part-at-edge-pad` placed as a cell) would read the region's distance. A row's direct children are the cells its component draws.

### Not covered

- The 34 states the swap could not open. The global action bar's popups are covered by the reader crawl only.
- The reader crawl did not reach Settings' config forms (which is how the form-box rows escaped it): the in-page comparison covered those. Other hosts of the form (an event source's settings, the add-source dialog, a proposal's review, Deploy's feed item editor, Keyboard Party's controls) were covered only where a state above opens them: the event source's settings and the field gallery exhibit were.
- The palette was captured with no command rows. A hovered row was not captured (a row's box is measured whether or not it is hovered).
- One window size, one colour scheme, Chromium. No phone sheet, no right-to-left.

### What is left before the rail can be deleted

Measured on this tree (`rail-tokens.ts`'s patterns, comments left out):

| Where | Tokens | What they are |
|---|---|---|
| Primitives' source (the check's count, less feature code) | about 82 | `parts.css` 30 (the parts publishing the rail for the readers below: goes when they do); overlay hosts 18 (`popover-width.ts`'s padding map, `overlay-panel.tsx`, `sheet-form.tsx`: task 6); region openers 14 in 11 files (`Column`, `Band`, `section-card`, `detail-sections`, `diff-view`, `log-channels`, the sidebar, `PaneMessage`, `Placeholder`, `Loading`: task 7); exhibits and the layout harness 18; `data-table.tsx` 2 (it still publishes `--rail-owed-*` for the bands) |
| Feature code | 37 in about 30 files | `rail-follow` 17, `rail-x-<step>` 12, `rail-bleed` 4, others 4 (task 9's debt list) |
| `app.css` | 703 | 48 publishing utilities (the 44 region classes, `cp-panel`, `cp-group`, the band region) and 7 that only read |

The 7 utilities in `app.css` that still read a rail variable without publishing one:

| Utility | Reads | Goes with |
|---|---|---|
| `rail-band` (an overlay's header and footer, `Band`) | the text rail and the rail | tasks 6 and 7 |
| `rail-text-indent` (`Placeholder`, `Loading`'s text variant) | the text rail | after task 6 |
| `scroll-edge-fade` | the block pair, and the inline pair for its strips' reach | tasks 6 and 7 (the last padded scroller) |
| `my-overlay-header`, `my-overlay-footer` | the block pair | task 6 |
| `menu-field` | `--rail-block-start` | task 6 |
| `part-owed-floor` | the rail's follower chain | task 10 |

So every remaining reader is either an overlay host's (the text rail, the block pair) or waits for one. Tasks 3, 4 and 5 took the readers that could move alone; what is left is task 6 (large: every popover, menu, listbox, dialog and sheet host on a panel part), then task 7's nine region openers, then task 9's 37 feature tokens, then the delete. Task 2 measured task 6's reach: about 285 popups, of which 120 are control panels (now off the rail's inline pair), 113 menus whose text already stands where a panel part would put it, and 6 hosts that would move by 2 or 8px.

## 2026-12-10: decisions 3 and 4 built, held for the go (task-1796751720-s6eyz3)

Built on top of task 5 (b79cb8ccce), not pushed: both move pixels in main apps.

**Decision 3, as built.** Every padding utility of `app.css` says
`--part-owed-<side>: 0px` on each side it pads; the `padders-reset` check
holds it (`paddersWithoutOwed`). Scrollers, clips and row stacks
(`part-reset`) do not: a DataView in a `Scroll` in a `fill` pane still pays.
Three utilities whose padding is room beside their content say `inherit`:
`pr-` / `px-floating-bar-room` (this is how DataView's own padder is handled:
it is exempt, said out loud, and its toolbar keeps its inset),
`clip-room-for-hit-areas`, `rail-text-indent`. The check accepts `inherit`
from any padder: a statement, not a proof.

**Decision 4, as built.** DataView's pinned band and its fade wear
`part-at-edge-pad`; the floating bar's room moved one box inside the band; a
band on the edge placement pins at the edge beside a sideways-scrolling table
(`scroll.css`).

| | measured on the build | moved |
| --- | --- | --- |
| Decision 3, css-swap against main's stylesheet, 149 resting states | 128 same, 11 moved, 10 not opened | Debug profiling's two tables (−16px), Debug events-test's toolbar in a padded card (−12px: a real padder above it, not DataView's own, which the plan had guessed), Deploy's sites sidebar menus (−8px, 6 states), the menu-bar panel's divider (8px longer at each end) |
| the same, 180 popup states | 132 same, 29 moved, 19 not opened | the same sites behind the popups, nothing else |
| Decision 4, each band with and without the class on the same page, 116 screens, 83 toolbars | 23 bands on 18 screens widen (17 by 16px, 4 by 24px, 2 by 12px on each side) | no other element moves. Fewer than the plan's 39: the states opened here hold fewer cards |
| edge-parity, 149 states | 0 unexpected (new known kind: what is owed under a padding utility) | |
| keyboard-scroll, 85 paths | 51 pass, 29 nothing to scroll, 5 fail as on main | |

**After the by-eye read (2026-12-10 and 11).** A second build kept both
sites where they are on main with an opt-out class (`part-owed-keep`: a
padded box saying the surface's inset is still owed inside it). The user then
asked what the Deploy prototype does (D27, proto-1793181461-uvir4e): its
sidebar has one inset and every line (nav item, heading, site row) is the
same full-width box: row box at 8, dot at 16, text at 32. That is the first
build's numbers exactly, so the "worse" read (row text at 32, nav labels at
40) is what the prototype draws. D27 = A (dec-1796920311-jinsz1): the sidebar
section does not keep; Deploy's rows move. The class stays on one site, as
debt: the companions' panel, whose divider has no prototype to follow and
would be 8px longer at each end (ba-1796919457-z87gkw). The spacing lint
refuses the class in feature code.

By eye (an independent agent, on the first build): the mask is visibly better where a card's
border showed beside the toolbar (a site's deployments) and invisible
elsewhere at rest; Debug's tables better; Deploy's sidebar rows worse for
their text (32px where the nav labels are at 40px; their highlight now
matches the nav rows'); the menu-bar divider slightly worse (it overshoots
the Wish box by about 4px where it sat 4px inside).

Not reached by decision 3, as the plan said: padding written outside a
utility (Prototypes' `NestedSectionIndent`), and a `Full`'s direct child
that wears a padding utility (the `Full`'s own rule wins).

Final build, rebased over main (2026-12-11; the review's fixes, the lint and
the class on the panel only): css-swap 149 resting states: 129 same, 10 moved
(Deploy's sidebar rows on 8 states, loading and error included; Debug
profiling; Debug events-test), 10 not opened; 180 popup states: 135 same, 28
moved (Deploy's sidebar behind 19 popups, Debug profiling behind 9), 17 not
opened. Pages' sidebar (the same section) and the menu-bar panel: same.
Toolbar probe: 84 toolbars, 23 bands on 18 screens widen (17 by 16px, 4 by
24px, 2 by 12px each side), no other element moves. edge-parity 149 states, 0
unexpected. keyboard-scroll as on main (the same 5 fail). Rail tokens
unchanged (`app.css` 703, the ratchet 127). An independent review of the
final diff: no behaviour finding; from it, the comment on why
`part-owed-keep` wins says the real reason (Tailwind emits a utility that
sets only custom properties after every padder; source order plays no part).
`css-swap.ts` now finds the parts' sheet by `.part-surface`: scroll's sheet
names `.part-at-edge-pad` since this change, and the old marker swapped the
wrong sheet.

Left before the rail can be deleted: unchanged by this (plan tasks 6 to 10;
sizes in the task 5 note above).

## 2026-12-14: task 6, first host family: menus and listboxes (task-1797255842-rg0hpz)

### Answer in short

`DropdownMenuContent` (its submenus, and the context menus built on it) and
`SelectContent` stand on a menu part and publish no rail. No pixel moved on
any screen opened. `padding` and `rows` do not exist on these two hosts any
more (a type error). Rail tokens counted by `rail:tokens-only-shrink`:
127 to 123.

### The panel part cannot be drawn from ui-kit: how that was settled

`surface-parts` imports ui-kit, so `Part.Panel` cannot be the box inside
`OverlayPanel`. The part is therefore a stylesheet contract in ui-kit's
`app.css` (`@utility part-menu`), and `OverlayPanel surface="menu" |
"listbox"` is its host. The props type has two arms: `surface` set (no
`padding`, no `rows`), or the rail arm (`padding`, `rows`) for the hosts not
done yet. The next families add arms the same way, or move hosts onto the
same arm.

### What reads what now

| Who | Reads |
| --- | --- |
| menu body (`part-menu`) | pads `--space-xs` on both axes; publishes out-edge = that pad, out-fill 0, owed 0, `--part-end: closed`; sets every `--rail-*` to `initial` |
| rows (`px-row`) | nothing: the row pad is their own |
| separators (`part-at-edge-pad`) | `--part-out-edge-*` |
| header and footer strips, the phone sheet's top strip (`part-at-edge-text`, new) | `--part-out-edge-*` to span the panel, plus `--part-text-indent-*` so their content lines up with the rows' text |
| edge fade, the pinned strips (`pin-overlay-top` / `-bottom`, `mt-overlay-edge`), `menu-field` | `--rail-block-*` first, then the menu's `--part-out-block-*` |
| `rail-text-indent` | `--rail-text-indent-*` first, then `--part-text-indent-*` |

Two variables are new and are the menu's only: `--part-out-block-start/-end`
(the body's block padding) and `--part-text-indent-start/-end` (how far the
rows' text stands inside the fill edge, `--pad-row-x`). Part regions reset
both (`parts.css`).

The body owes 0, not the row pad. A first version said owed = row pad: a
`rail-follow` child (the reorder divider in Files' right-click menu) then
came in 8px on each side. Followers in a menu stand on the fill edge, as on
the rail.

A listbox adds `part-listbox`, which sets the text indent to 0. On the rail a
Select never declared its rows (`rail-xs` without `rail-rows`), so its phone
sheet's header stands on the fill edge, 8px left of the options' text. Kept
as is; lining it up is a held move (below).

### Proof

`css-swap.ts` (same DOM, main's stylesheets swapped in; aliases
`part-menu=rail-xs`, for menus also `part-menu=rail-rows` and
`part-at-edge-text=rail-band`; listboxes without the `rail-rows` alias, or
the listbox difference above is hidden):

- 7 menu states and 6 listbox states written by hand (exhibits, Tasks view
  menu, Files right click, Desktop right click, conversation model menu,
  Pages' places menu with its submenu, the five task launch selects, the logs
  worktree select): 0 elements differ.
- the same on a touch phone (390 wide, `--touch`; a narrow window alone draws
  no sheet): 6 menus and 6 listboxes, 0 differ. The Tasks view menu could not
  be opened by the script on touch.
- a crawl of 15 app roots (`--crawl`: every trigger with a menu, right clicks
  on rows, the scrolled state of a long menu): 65 menu states, 1 listbox, 6
  on touch; 0 menu elements differ. Three `/debug/profiling` states report
  0.02px on flame-chart bars behind the menu (live content).
- `edge-parity.ts` 9 states, 0 unexpected origins. `rail-readers.ts` 9
  states, no rail reader inside a menu part (the script now fails when it
  finds one).
- by eye (an independent agent, 147 pairs by pixel diff, 114 looked at):
  nothing differs inside any popup. The sidebar's current row differs on 92
  pairs because main's stylesheet was newer than the branch's base, not from
  this change.
- an independent review of the diff against the merge-base: no pixel or
  behaviour change at today's call sites; its corners are listed below.

Behaviour (`ui-kit/e2e/menu-behaviour.ts`, new: one record of facts per menu
opened, run on the build and on main, records compared): 29 menus and
listboxes at 1400×900 and 26 in a 330px high window give the same record on
both sides. Covered: focus on open, ArrowDown / ArrowUp, End / Home (and the
scroll they cause), type-ahead, wheel scroll in a clamped menu, a press
inside (separator or label) does not close, Tab, Escape and where focus
returns, Enter on the already-chosen row (11 menus, the large window only:
main refuses writes), the hover submenu (ArrowRight opens it; ArrowLeft does
not close it and the pointer leaving does: the same on main).

### What moved

Nothing in the pushed part. Two moves were found and not taken:

1. A listbox's phone-sheet header 8px right, onto the options' text (drop
   `part-listbox`). One site has a header: the task Preprompt select.
2. Pages' two dropdown menus +2px if the menu part read `--panel-pad` like
   `Part.Panel` instead of `--space-xs`.

### Not opened

- No menu or listbox host holds a search field today (those are popovers and
  control panels: the next family), so "a search field keeps focus while the
  list scrolls" has no site here.
- Submenus opened by click (Image Studio's model menu, picker-pill, the
  window system menu). Only the hover submenu of the breadcrumb was reached.
- `CaretTriggerMenu` and `floating-surface` are not this family.
- `scroll-fade-verify.ts` fails 7 of 13 on this build. It drives Pages'
  block-actions panel, a popover (`rail-none`, not touched) that no longer
  scrolls at rest; css-swap of that open popover: 0 differ. The script cannot
  run on main (it writes), so its state on main is unknown.

### What the next host families must know

- `OverlayPanel` and `SheetTop` have two arms. The rail arm stays until the
  popover, dialog and caret hosts are done; then `padding`, `rows`,
  `POPOVER_PADDING`'s rail classes and the `--rail-block-*` halves of the
  fallback chains go.
- In a menu a `rail-band` / `Band` or a `[data-theme-scope]` lands on
  fallbacks (no site today). Children of a `part-at-edge-text` strip cannot
  bleed to the panel edge, and a `menu-field` in a menu header would get `sm`
  margins (the only header today is `ConfigMenuHeader`).
- `useRailGuard` stands down on the menu part: nothing checks a menu's
  children at run time.
- Selects never declared rows. Compare a listbox without the `rail-rows`
  alias.
- Popovers hold the search fields and the `InlinePopover` rows: the
  behaviour script has a `searchField` fact that no host has exercised yet.
- `--part-out-fill-*` is still read by nobody in a menu.

## 2026-12-14: task 6, second host family: popovers and the floating action bar (task-1797255854-rvnqd7)

### What was built

A popover's body is a LAYOUT chosen by what the content is, never a step.
`surface-parts` imports ui-kit, so, as for menus, the parts are stylesheet
contracts in ui-kit's `app.css` that `OverlayPanel surface` draws:

| layout (`PopoverBody`) | `OverlayPanel surface` | class | was |
| --- | --- | --- | --- |
| `flow` (default) | `popover` | `part-popover`: the theme's popover pad on every side | `padding="panel"` / no prop |
| `fill` | `bare` | `part-bare`: no inset | `padding="none"` |
| `rows` | `menu` | `part-menu` | `padding="xs"` + `rows` |
| `snug` | `listbox` | `part-menu part-listbox` (text indent 0) | `padding="xs"` without `rows` |
| (the pill floating action bar) | `capsule` | `part-capsule`: `2xs` | `FloatingAction pad="2xs"` |

Each pays its pad, says it as out-edge and `--part-out-block-*`, owes 0, is
`closed`, and sets every `--rail-*` to `initial`. Hosts on a layout:
`PopoverContent`, `HoverPopover`, `FloatingSurface`, `CaretTriggerMenu`
(always `rows`), `InlinePopover` with no `layout` / `rows` / `snug` (its
`flow` / `fill` still draw `Part.Panel`), `DatePickerPopover` (no `padding`
prop any more), `FloatingAction` (no `pad` prop: pill = capsule, else bare),
adaptive-bar's overflow panel (`surface="listbox"`). `padding="none" | "xs" |
"md" | "panel"` and `pad` no longer exist on them (type errors);
`POPOVER_PADDING` lost `xs`.

`part-at-edge-text` (the header / footer strips, a sheet's top strip) now
makes its children a region on the strip's own padding (out-edge = the
strip's pad, owed 0; it was 0): the bell popover's header holds a sideways
chip strip that steps out to the panel edge, which `rail-band-region` gave it
on the rail. `padders-reset` learned that answer. A theme scope inside a
panel on a part inherits what is owed (it fell on the chrome pad through the
floor chain: no site in a menu today, `options-pill` in a popover).

Probes: `css-swap.ts --triggers` (the crawl left `aria-haspopup="dialog"`
out); `edge-parity.ts` and `rail-readers.ts` treat every panel on a part as
they treated the menu part, and `rail-readers` no longer counts `rail-bleed`
(the protocol's `part-at-edge-pad` under its old name) as a rail reader; new
`ui-kit/e2e/popover-behaviour.ts`.

### Held: sites still on a `padding` step

`PopoverHeldPadding` (`2xs` | `sm` | `lg`, with `rows`) is a typed arm for
the sites no layout fits without moving pixels. They still pad with
`rail-<step>` and publish the rail. Not moved, not pushed; each needs a
decision (which layout, so how many px):

| site | step now | nearest layout | move |
| --- | --- | --- | --- |
| Settings scope tabs (`scope-tabs.tsx`) | 2xs + rows | rows | +2 |
| DataView collapsed view switcher | 2xs | rows / snug | +2 |
| row-actions' popup | 2xs | snug | +2 |
| conversation preprompt chip, status badge | sm | flow | +4 |
| Pages: date mention, inline math node and caret, appearance popover, link card (edit) | sm | flow | +4 |
| Pages: page-link block, prototype block; task decisions block | sm + rows | rows | −4 (and text indent) |
| Sonata track mixer (2 popovers) | sm | flow / rows | +4 / −4 |
| app launcher (`HoverPopover`) | sm | flow | +4 |
| website Improve panel | lg | flow | −12 |
| tooltip card (`TooltipCardContent`) | sm | not a popover host; its own decision | |

Also held, as a move of 8px on a phone sheet's header and on empty states:
making the tag pickers (`snug` today) `rows`.

### The UI-context chip

Not moved onto `InlinePopover layout="flow"` (the `Part.Panel`, whose body is
a click-focusable scroller): task-1796736900-5c9r5j is not started, and the
task said not to work around it. With no `layout` it stands on ui-kit's
`part-popover` (same pixels, no scroller added) and publishes no rail.

### What the dialog task (task-1797255862-cmxnir) must know

- `OverlayPanel`'s rail arm (`padding`, `rows`, `POPOVER_PADDING`: `none`,
  `2xs`, `sm`, `md`, `lg`, `panel`) is now used by: `DialogContent` (`lg`),
  `BottomSheet` (default `panel`; callers pass `lg` and `none`), the tooltip
  card (`sm`), the ui-kit rail exhibit (`md`, a rail fixture: goes with the
  rail) and the held popovers above. `SheetTop` keeps both arms for the same
  reason.
- A strip's children are a region now: a `part-at-edge-pad` child of a
  header reaches the panel edge. `menu-field` in a header reads the strip's
  pad as its room at the sides.
- `useRailGuard` stands down on every panel on a part: nothing checks a
  popover's children at run time any more (it did, in dev, on the rail).
- `rail/no-unowned-overlay` matches nothing on the popover hosts any more
  (`padding="none"` is a type error; `layout="fill"` is a layout and is not
  gated). Its six disables became comments; search-suggestions' debt
  (task-1794239361-kagy27) is now only a comment.
- Feature rail classes inside popovers stay as debt (entries retargeted to
  task-1797255882-t7oywu): the bell header's two `rail-bleed` chip strips (no
  part spells a sideways strip that runs edge to edge in a header) and the
  build popover's `rail-follow` strip (also drawn in the Builds pane). Both
  already read the protocol.
- css-swap cannot judge a box whose rule this change rewrote for the same
  class name (`.part-at-edge-text > *`): it reports the bell's chip strip as
  moved (clipped 12px each side under main's sheet). Compare two deploys for
  such a box.

### Proof (this build against main's stylesheets and main's deploy)

`rail:tokens-only-shrink`: 115 → 114 (`POPOVER_PADDING` lost `xs`; the rest
of the rail arm serves the dialog, the sheet and the held sites). `app.css`,
not counted, gains 27 `--rail-*: initial` declarations (three bodies).

- `css-swap.ts`, popovers actually opened, final build: 16 hand-written
  states of popovers a crawl cannot reach (Pages' tag picker, `/` `@` `[[`
  caret menus and link card; Home's Change category; a conversation's
  Artifacts, health report and bell; Prototypes' options, colour option and
  size chip; Image Studio's reference and cost popovers; the path bar's
  suggestions; the website's Learn menu), the adaptive-bar overflow panel at
  800px, a crawl of `aria-haspopup="dialog"` triggers on 7 apps (71 states)
  and the same on a 390px touch phone (38 states), 7 states of floating
  actions at rest, hovered and open. 0 elements differ, except one element in
  the 5 bell states: the header's chip strip, clipped 12px each side under
  main's sheet (the rule this change rewrote; see above). On main's own
  deploy the strip, its first chip, the title, the list and the first row sit
  at the same offsets in the panel as on the build (boxes read on both).
  A first build (before `snug`) was crawled wider: 117 popover states on 12
  apps and 202 menu / context-menu states on 15 apps, same result.
- On the first build: `edge-parity.ts`, 15 states: 0 unexpected.
  `rail-readers.ts`, the 15 states and a crawl of 166: no rail reader inside a panel on a part beside
  the bell's chip strip (a protocol reader under its old name; the script no
  longer counts it).
- By eye, an independent agent, 142 pairs (pixel diff, then a look at every
  difference): nothing differs inside a popover except the bell's strip clip;
  the rest is animation behind the popup or 1-6 anti-aliasing pixels. One
  pair (a Settings view menu) was shot with the page 6px apart; its second
  shot is identical.
- Behaviour, `popover-behaviour.ts` on build and main, 1400x900 and a 330px
  high window, 38 popovers opened on both: focus on open, a press on the
  padding and on plain text (stays open), typing in a search field (6), a
  nested popup opened and closed alone by Escape (13), wheel scroll (24 in the
  short window), Tab, Escape and focus return: the same records. End and
  Home flipped from run to run on both deploys until the script waited for
  the scroll to settle; then 20 popovers in the short window, two runs per
  deploy: the same on all four.
- An independent review of the diff against the merge-base: nothing blocking;
  its six should-fix items are applied or recorded here (the `snug` layout
  came from it and from the phone crawl).

### Not opened, not checked

- Mail's recipients suggestions (compose writes a draft), the url-paste caret
  menu (needs a paste), the conversation selection toolbar (no scripted
  selection), a DataView tags editor (no editable tags field found), the
  desktop shelf's peek, Sonata's scrubber preview, the app launcher's hover
  panel on a part (it is held), `TemplateChipBar` open beyond one click.
- The hand-written states were not run on the phone; the phone crawl opened
  38 popovers (one tag picker among them).
- `popover-behaviour.ts` drives click-opened `PopoverContent` hosts only: no
  caret surface, hover popover or floating action; kept scroll across a
  reload was not driven. It types only in search / filter fields.
- `edge-parity` does not measure inside a panel on a part (there is no rail
  there to compare with).
- `scroll-fade-verify.ts` was not run (it writes; it failed on a popover of
  the previous task's build already).

## 2026-12-15: task 6, third host family: dialogs, sheets, the command palette (task-1797255862-cmxnir)

Asked by the user (D17 one spacing system; D28 = A). After this change **no
floating panel publishes the rail**: every `OverlayPanel` body is a part.
This note replaces two sections of the note above where they disagree: "Held:
sites still on a `padding` step" (the sites are still held, but they are
parts now) and "What the dialog task must know" (the rail arm is gone).

### Hosts

| host | was | is |
| --- | --- | --- |
| `DialogContent` (and a dialog drawn as a phone sheet) | `rail-lg` | `OverlayPanel surface="dialog"`: `part-dialog`, the `lg` step on every side |
| `BottomSheet` | `padding` (`panel` default, `lg`, `none`) | `layout`: `flow` (`part-popover`), `fill` (`part-bare`), `dialog` (`part-dialog`); `padding` is a type error |
| `TooltipCardContent` | `rail-sm` | `surface="tooltip-card"`: `part-tooltip-card` |
| the 18 held popover sites (`PopoverHeldPadding` `2xs` / `sm` / `lg`, with `rows`) | `rail-<step>`, `rail-rows` | `part-held-<step>`, `part-held-rows`: same pixels, said through the edge protocol. Still held: each is a pixel move waiting for a decision (task-1797286574-ela8t0) |
| command palette, quick find, version history | hand-written strips (`border-b` + `rail-bleed` / `part-at-edge-pad` + `py-*`) | `DialogBar` (`edge`, `dense`, `row`), ui-kit `dialog.tsx` |

Each new part has the shape of `part-popover`: it pays its pad, publishes it
as out-edge and as the block distance, owes 0, is `closed`, says a text
indent (0; one row pad with `part-held-rows`) and sets every `--rail-*` to
`initial`. Header, footer and `SheetTop` strips are always `part-at-edge-text`.

Deleted: `OverlayPanel`'s rail arm, `POPOVER_PADDING`, `PopoverPadding`,
`useRailGuard` on the panel (it stays on `ControlPanel`), `SheetTop`'s
`surface` prop, the lint `rail/no-unowned-overlay` (its spelling is a type
error on every host) and the exhibit `ui-kit/overlay-panel-region` (a rail
region fixture with a bordered publisher: the layout harness loses its
padding-box origin case until task 10 decides what the harness's oracle is).
`rail/no-pad-under-owner` now skips a panel on `layout="fill"` /
`surface="bare"` (it skipped `padding="none"`, which no longer exists).
Two `rail/no-rail-in-feature` debt entries are gone (history, search).

### The block distance

`--part-out-block-start` / `-end` is now the protocol's block half and the
only block number read. Every publisher of `--rail-block-*` says it beside
its own (the 22 rail block utilities, `.part-region`, the popover skin's
scroller), and the 8 readers (`scroll-edge-fade` ×2, `my-overlay-header` /
`-footer`, `pin-overlay-top` / `-bottom`, `mt-overlay-edge`, `menu-field`)
read it alone. `--rail-block-*` has no reader left; it goes with the rail.

### `DialogBar`, and the one thing that moved on the way

The dialog's header and footer are NOT `OverlayPanel`'s sticky `header` /
`footer` strips: on those a strip sits about 16px higher and gains 4px
below, so it is a move, not done. `DialogBar` is the zero-move form: a child
of the panel that steps out to the panel edge and pads back.

A first build wrapped quick find's `Stack` in a `DialogBar`: the search field
moved 8px in on each side. `Stack` wears `part-reset`, so the `menu-field`
inside read an out-edge of 0 and added its own `sm` room (on main the
`Stack` itself wore `rail-bleed`, which beat its reset). css-swap cannot see
a DOM change; a box dump of the dialog on build and main did. Fix: `DialogBar
row` (the bar is the row). Lesson for the next tasks: a `Stack` between a
region and a protocol reader ends the protocol.

### Proof (final build, rebased; against main's stylesheets and main's deploy)

`rail:tokens-only-shrink`: 114 → 99 (`overlay-panel.tsx` 5, `popover-width.ts`
6, `sheet-form.tsx` 2, quick find 1, version history 1).

- `css-swap.ts` with `--alias part-dialog=rail-lg`, `part-tooltip-card=rail-sm`,
  `part-held-<step>=rail-<step>`, `part-held-rows=rail-rows`:
  - dialogs and sheets actually opened, final build: 31 states at 1400×900
    (20 dialogs: palette, quick find empty and typed, Pages trash, version
    history, Flashcards deck history, Prototypes make-latest, Deploy new
    site / remove site / delete server / add deployment, Events add and
    delete source, theme delete, Debug orphan discard and billing entry,
    desktop wallpaper, website tip, conversation rename, a dialog over a
    dialog; the card tooltip; two held popovers; three selects opened from
    inside a dialog) and 19 at 390×800 touch (dialogs as sheets, the phone
    action button's sheets, Sonata's Song sheet, Places' Tags sheet, a menu,
    a select and three popovers as sheets): 0 elements differ.
  - the block-distance change, first build: 138 resting screens, 161 popover
    states and 62 more popup states of the earlier tasks' lists, 7 menu and 6
    listbox states, the 17 hand-written popover states and the overflow
    panel (those 17 again on the final build): 0 differ, beside sub-pixel
    noise on live elements (0.06px on one Deploy title, 0.02px on
    /debug/profiling's flame bars, as in the menu task).
  - a crawl of `aria-haspopup="dialog"` triggers on 14 app roots, first
    build: 214 states at 1400×900, 68 on the phone. 2 not `same`: a toast
    that slid 52px while the Theme popover was measured (nothing in the
    popover moved; the same popover read `same` twice afterwards, with no
    toast on screen: not reproduced, not explained by this diff) and 0.02px
    on two SVG groups.
- Box dump of the dialog panel on build and main (every leaf, field, button
  and ruled box), 9 states: palette (empty, typed), quick find (empty,
  typed), Deploy new site, Events add source, conversation rename identical;
  version history and deck history differ only by their rows (the two
  databases hold different versions; the bar's lines are identical).
- `edge-parity.ts`, 22 dialog states: 0 unexpected but one, which main shows
  too (`--part-end` at a control panel's `cp-body` inside a `part-bare`
  popover: parts `closed`, rail unset; nothing reads `--rail-edge` there).
  `rail-readers.ts`, the same 22: no rail reader inside a panel.
- Behaviour, new `ui-kit/e2e/dialog-behaviour.ts`, build and main, at
  1400×900, 1400×330 and 390×800 touch (9 + 9 + 12 of its own states, then
  the 31 + 18 above): initial focus, the Tab ring (focus never left the
  popup), a press on the padding and on text, wheel and keyboard scroll (5
  dialogs scroll in the short window), typing and arrow keys in a search
  field, a popup opened from inside and closed alone by Escape, Escape and
  focus return, a press outside, and on the phone a 40px drag of the top
  strip (springs back) and a 70% drag (closes): the same records. Every
  difference is data (versions, worktree list, notification counts).
- An independent review of the diff against the merge-base: nothing
  blocking; its items are applied.
- By eye, an independent agent, 59 pairs of build and main screenshots (31
  at 1400×900, 19 on the phone, 9 of the box-dump states; pixel diff, then a
  look at every difference): no panel box, padding, hairline, close button,
  grabber, row or search field differs. What differs is data behind or in a
  panel, anti-aliasing on rounded corners, and one embedded image on the
  website tip sheet that is uniformly darker on main's phone shot (same
  box; cause not found, not seen on the desktop pair).

### Seen, the same on main (not this change)

- The command palette lists no command ("No commands found."), so its arrow
  keys had nothing to move over; typing lands in its field.
- In a short window PageDown / End / Home do not scroll a dialog after the
  wheel did.
- Events' add-source dialog is not closed by a press outside.

### Not opened, not checked

- Deploy rollback, maintenance and generate key; Files' confirm and conflict
  dialogs (need a real conflict); worktree cleanup; serve-composition; theme
  rename; the browser app's page dialog and file chooser; the website demo's
  dialogs. On the phone: Pages' quick find, trash and version history.
- A menu or popover opened from inside a dialog: three selects and one
  dialog over a dialog were; the data-view "View options" inside version
  history and trash was not (the click lands on the toolbar row).
- Enter was never pressed and no confirm clicked (the scripts write
  nothing); a flick on a sheet was not driven, only slow drags.
- No dialog, sheet, tooltip card or held popover holds a `Band`, a pane root
  or a `Column inset` today (searched in source, counted in the opened
  panels). One would land on the fallbacks now (a `Band` in a `fill` sheet
  would pad the chrome pad where it padded 0): task 7's readers.
- `edge-parity` and `rail-readers` do not take `hover:` / right-click steps:
  9 of the 31 states did not open in them.
- The larger popup list of the earlier tasks (681 states) was cut at 62.

### What still reads or publishes the rail

Publishers: the rail utilities themselves (`rail-<step>`, `rail-x-`,
`rail-y-`, `rail-owe-`, `rail-panel`, `rail-document`, `rail-x-pane`,
`rail-rows`, `rail-band-region`), `cp-panel` (its text rail), the surface
parts' mirror in `parts.css`. No overlay host.

Readers, all in `app.css` unless said:
- `rail-band` (`Band`): margins, width and padding from `--rail-start` /
  `--rail-text-*`; `rail-band-region`; `rail-text-indent` (`Placeholder`,
  loading and empty states; it already falls to `--part-text-indent-*`).
- `part-owed-floor` and the theme-scope floor: `--rail-owed-*`, `--rail-start`.
- `cp-panel`'s own padding and the sidebar's region (`--rail-start`).
- every rail region class, which derives the protocol's numbers from its own
  rail variable.
- `data-table.tsx` (2 reads), `parts.css` (1), the layout harness's rail
  oracle, `protocol-parity.tsx`, the padders check.
- `useRailGuard`: `ControlPanel` only.
- Feature code: 24 debt entries of `rail/no-rail-in-feature`, among them the
  bell header's chip strips and the build popover's strip.
- `PopoverHeldPadding` itself: not a rail token any more, but 18 sites of a
  step no layout has.

## 2026-12-15: task 7, first push: the readers of the text rail (`Placeholder`, `Loading`'s text, `Band`) (task-1797255872-td83zx)

Task 7 is pushed one family at a time; each push appends a section here.
`rail:tokens-only-shrink` at the start of the task: 99.

### What changed

- **Every region says the text indent.** `--part-text-indent-start` / `-end`
  (unregistered, so it inherits) was said by the panel parts only. Every rail
  region class now says it as its own `--rail-row-pad` (non-inherited: one row
  pad with `rail-rows` on the same element, else 0), `cp-panel` and
  `.part-region` say 0. A `fill` body, a `Full` and the panel parts already
  did. So a nested region that is no row host says 0 again, as the text rail
  did.
- **`part-at-row-text`** (new `@utility`, `app.css`) replaces
  `rail-text-indent`: `padding-inline: --part-text-indent-*`, the distances
  reset as a padder's, what is owed inherited (its padding is room beside the
  text, not the inset). `Placeholder` (2 sites) and `Loading`'s text wear it.
- **`Band` wears `part-at-edge-text`**, the strip placement of the menus'
  and popovers' strips; `rail-band` and `rail-band-region` are deleted.
  `part-at-edge-text` now also pays what is owed (`inherit` on itself, added
  to its pad), which is 0 at every one of its earlier users (a panel part
  says owed 0; the bell's chip strip is a child of the strip) and the pane's
  inset for a band in a `fill` body.
- **Nothing reads `--rail-text-*` / `--rail-row-pad` any more** except the
  rail classes themselves (to say the indent). They are still published and
  exported (`RAIL_TEXT_START_VAR`, `RAIL_TEXT_END_VAR`): the deletion task
  removes them, and must then say the indent in `rail-rows`' replacement.

### Where a `Band` lands differently, with no site today

Found by reading the CSS (independent review), not on a screen: the one
feature `Band` is Pages' trashed-page banner (a `fill` pane; measured equal).

- in an owing region (the sidebar): text at the step, the hairline no longer
  overhanging (it was flush on the box with the rule overhanging);
- under a padding utility or inside a `part-at-text` box, in a `fill` body:
  no second inset (it paid the pane's inset on top);
- inside a part's bar: 0 where it paid the pane floor;
- in a menu or popover panel: out to the panel's edge, back by pad + row pad
  (it fell on the fallbacks);
- in a `Full` under an asymmetric region: each side its own owed.

### Proof (this build against main's stylesheets and main's deploy)

- `css-swap` on 114 resting states (101 screens of 17 apps, a page, the
  trashed page, 10 exhibits; `--alias part-at-row-text=rail-text-indent`):
  112 with 0 elements differing. The two others are the `Band` cases, which
  the swap cannot judge (main's sheet has `part-at-edge-text` without what
  this push adds): a box dump of the trashed-page banner and of the exhibits
  `column/band`, `column/inset-region`, `placeholder/hosts`,
  `placeholder/error-in-icon-rail`, `loading/in-icon-rail` (every element's
  box, padding and margins, build against main's deploy) is identical.
- `edge-parity`, 49 states: 47 with no unexpected origin; Projects (2 lines)
  is the same on main, the `placeholder/hosts` exhibit has 3 lines where main
  has 7 (a `part-menu` written by the exhibit).
- `keyboard-scroll` on 7 paths at 420px: the same records on build and main
  (4 of the 7 fail on both: no scroll room, or Ctrl+A outside the body on the
  trashed page).
- By eye (independent agent, 114 pairs): 89 byte-identical; in the 25 others
  only spinners, shimmer, live data and edge-pixel noise, and the `Band`
  exhibit under main's sheet.
- Screens that proved little (the same on both sides): the task detail and
  Image Studio paths were "This page doesn't exist", Plugins and Projects
  nearly empty.
- `rail:tokens-only-shrink`: 99 to 94.

### Left in the probes

`rail-readers.ts` still carries its `band` and `text-indent` reader kinds;
they match nothing now. It goes with the rail.

## 2026-12-15: task 7, second push: the region openers (`Column inset`, the inspector section card, the detail stack, diff-view, log-channels) (task-1797255872-td83zx)

### What changed

Three stylesheet parts in `app.css`, each what a rail class was on its
primitive (same padding, same protocol numbers), each setting every `--rail-*`
to `initial` like the panel parts of task 6:

| primitive | was | is |
| --- | --- | --- |
| `Column inset` (header, body scroller, footer) | `railClass({ x })` + `rail-rows` + `py-<step>` | `part-column`: `sm` on every side, text indent one row pad; like the old trio it does not say the block distance. `inset` is a flag (only `sm` was ever used: Places' tag sidebar) |
| section card, `inspector` chrome, body | `rail-x-lg pb-lg` | `part-inspector pb-lg` |
| `detail-sections`' stack | `railClass({ rail: inset })` | `part-detail-stack` (`lg`) or `part-bare` (`none`); `inset` is `"none" \| "lg"` |
| diff-view's state (`DiffMessage`) | `rail-x-md` | `px-md` (nothing inside steps out) |
| log-channels' folding body | `rail-x-sm pb-sm` | `px-sm pb-sm` |

A theme scope root inside one of the parts inherits what is owed (the rule
beside `[data-overlay-panel] [data-theme-scope]`): Places' column holds one.

**The layout harness reads the protocol.** `railAlignment` measured children
against `--rail-start`; it reads `--part-out-edge-start` / `-end` now (the
invariant keeps its name), `railOverride` / `railOwedOverride` write the
protocol's variables, and the owed falsification hands down
`var(--part-out-edge-start)`. The distances are registered, so "unpublished"
no longer exists: a padder that says nothing reads 0 and fails on the
distance. The oracle's `null` branch is dead code now.

### Corners, with no site today (independent review, by reading)

- A pane root, `Part.Pane` box or exhibit stage (`part-owed-floor`) directly
  inside `part-column` or `part-inspector` owes the pane's inset where it owed
  0: the floor is a utility and reads the rail, which is `initial` there. The
  floating panels of task 6 have the same gap. Task 10 (the floors) closes
  it; none is rendered there today (Places' sidebar, Sonata's inspector).
- A theme scope root in a DataTable cell under one of the parts reads 0 where
  it read the region's inset (`data-table.tsx` hands `--rail-owed-*` from
  `--rail-start`, unset there).
- `px-md` / `px-sm` do not reset the text indent: a diff state or a log body
  under a row host (`part-column`, a menu) would indent its `Placeholder` by
  the row pad. Neither sits under one.

### Proof (this build against main's stylesheets and main's deploy)

- `css-swap`, the same 114 resting states
  (`--alias part-inspector=rail-x-lg --alias part-detail-stack=rail-lg`):
  111 with 0 elements differing; `agents/stats` 4 elements by 0.02 to 0.08px;
  Places and the `column/inset-region` exhibit differ because main's sheet
  has no `part-column` (the alias cannot stand for three classes).
- Box dump (every element's box, padding, margins) of the moved regions on
  build and on main's deploy: identical for the exhibits `column/inset-region`,
  `column/band`, `section-card/region`, `section-card/inspector-region`, for
  Places' sidebar (352 elements), Plugin Studio's plugin view (the `lg`
  stack), the theme customizer (1311), an Events source and a composition
  (bare stacks). A build-run page differs by its data.
- `edge-parity`, 56 states: 54 clean, the two others as on main (Projects;
  the `placeholder/hosts` exhibit).
- `rail-readers`, 67 states (Places, Plugin Studio, Settings, Events,
  Sonata and their popups): no rail reader in a part; one bleed differs, the
  control-panel toolbar strip seen on main before this task.
- `layout-geometry` green with the harness on the protocol; the oracle's
  tests updated.
- By eye (independent agent, the 114 pairs): 82 byte-identical; no layout
  difference in the others (spinners, shimmer, a toast, edge pixels), beside
  the two column cases under main's sheet.
- Behaviour: no DOM change beside class names and no scroller added or
  removed. `keyboard-scroll` on 7 paths at 420px (Tasks, Settings config and
  theme customizer, the plugin view, Places, an Events source, the exhibits):
  the same records on build and main (Places and the Events source have no
  scroll room on either).
- `rail:tokens-only-shrink`: 94 to 79.

### Not opened

No real screen with an open inspector section card (Sonata's song view), a
diff state or an open log channel was in the set: the first is covered by
its exhibit, the two others by reading (their content is a `Placeholder` or
a bordered scroller; nothing steps out). Many detail cards in the set were
collapsed.

## 2026-12-15: task 7, third push: the sidebar's region and its strips (task-1797255872-td83zx)

### What changed

- **The app shell's sidebar region is `part-sidebar`** (ui-kit's `app.css`),
  where it was `rail-owe-sidebar`: out 0, owed = `--sidebar-rail`,
  `--part-end: closed`, text indent 0, every `--rail-*` set to `initial`. It
  pads nothing, as before. A theme scope root inside it inherits what is
  owed. `rail-owe-sidebar` has no live user left (a fixture of the parity
  exhibit).
- **`SidebarStrip`** (`app-shell`): the strip an app writes straight into
  the sidebar (`part-at-text`, with `lead`: `none` | `item` | `group` for the
  room above it). The three feature sites that wrote `rail-follow` there use
  it: Pages' loose row and its search field, the agents sidebar's switcher
  strip (one wrapper box more around its `Line`). Their
  `rail/no-rail-in-feature` debt entries are deleted (Pages' whole entry, the
  conversations one narrowed), and the two Pages files leave the spacing debt
  entry.

### `PaneMessage`: held here, pushed on 2026-12-16 (see the next note)

### Corners, with no site today (independent review, by reading)

- A pane root, a `Part.Pane` or an exhibit stage rendered inside the
  sidebar (`part-owed-floor`) would owe the pane's inset where it owed the
  sidebar's (the same corner as under `part-column`).
- A theme scope root in a table cell inside the sidebar inherits 0 where the
  floor gave the sidebar's inset.

### Proof (this build against main's stylesheets and main's deploy)

- `css-swap` (`--alias part-sidebar=rail-owe-sidebar`) on the same 114
  resting states: 114 with 0 elements differing.
- Box dumps of the sidebar on build and main: identical on Deploy, Settings,
  Debug, Events, Plugins and Jukebox; Agents, Pages and Mail differ by their
  data only; Files by 0.1px of one width. The agents switcher strip:
  identical but for the added wrapper. Deploy's sidebar keeps its
  prototype's numbers (proto-1793181461-uvir4e): section box at 8, text at
  32, the same as main.
- `edge-parity`, 56 states: 54 clean, the two others as on main.
- `rail-readers`, 116 states (Agents, Pages, Deploy, Settings, Mail, Files,
  Events, Jukebox and their popups): no reader in the sidebar differs; one
  bleed differs, the control-panel toolbar strip known from main.
- Behaviour: one wrapper box added (the agents switcher strip), no scroller
  added or removed. `keyboard-scroll` on 7 paths at 420px (Tasks, Pages,
  Deploy, Settings config, Mail, Files, Events): the same records on build
  and main (Mail fails its Ctrl+A scope on both).
- By eye (independent agent, the 114 pairs): 88 byte-identical; the others
  are spinners, shimmer, live data and edge-pixel noise; nothing in a
  sidebar.
- Independent review of the diff: nothing blocking; wording fixes applied.
- `rail:tokens-only-shrink`: 79 to 75.

### Not done in task 7, for the deletion task

- **Feature rail classes** (about 30 sites in about 21 files, each under a
  `rail/no-rail-in-feature` debt entry): `rail-follow` strips (build popover,
  deployment chain, commit diff view, the reorder divider box, submit bar,
  task decisions panel, compositions list, Sonata's song library),
  `rail-bleed` (notifications panel, 2), and regions at their own distance
  (`rail-x-xs` app grid, `rail-document` boot summary, `rail-x-lg` Gantt
  message and recovery view, `rail-x-md` deployment chain and the invalid /
  conflict diffs, `rail-sm rail-rows` attempt pane, `rail-x-sm` file
  browser, `rail-x-none` section pane, `rail-md` site card, `rail-x-smd`
  shell output section). Only the three sidebar strips got a spelling.
- **The floors** (`part-owed-floor`, the theme scope floor) still read the
  rail's chain; `parts.css` still mirrors the rail from a part region;
  `data-table.tsx` still publishes `--rail-owed-*`; `cp-panel` and
  `useRailGuard` (task 10 in the table above).

## 2026-12-16: task 7, fourth push: `PaneMessage` (task-1797255872-td83zx; D32 = A, dec-1797306478-ejdmv2)

`PaneMessage` wears `part-at-text` (the `text` placement) where it wore
`rail-x-pane`: it pays what the pane's body still owes and opens no region.

- **Moved, approved (D32):** the agent detail page (`agent-detail.tsx`, a
  `page` pane, the two state arms that stand beside content with no
  stand-in): "Loading…" and "This agent no longer exists." go 16px left, from
  40px to 24px off the pane edge, onto the column's text edge, where the
  page's error arm already stood. The second text shows only when an agent is
  deleted while its page is open (a missing id by URL shows the router's
  not-found state); not captured.
- **Nothing else moved.** Independent review, every site read: 114
  occurrences in 50 files; about 57 in a `Part.StandIn`, the others directly
  in a `fill` body (through wrappers that leave what is owed alone), where
  `--part-owed-*` is the expression `rail-x-pane` paid. Box dumps of the
  messages on 25 missing-entity routes: identical on build and main.
- `rail:tokens-only-shrink`: 75 to 74.

### What still names the rail, for task-1797255882-t7oywu

- **Primitives' source**: no region opener and no reader of task 7 is left.
  What remains: `parts.css` (a part region mirrors the rail, 30 tokens);
  `data-table.tsx` (publishes `--rail-owed-*`); the control panel (`cp-panel`,
  `cp-group` and `useRailGuard`); the floors in `app.css` (`part-owed-floor`,
  the `:root, [data-theme-scope]` floor: they read `--rail-owed`, then
  `--rail-start`, then `--pane-inset`, then `--chrome-pad-x`); `railClass()`
  and the rail plugin itself (lints, check, guard).
- **Fixtures and probes**: the column, placeholder and loading exhibits and
  `protocol-parity.tsx` (the only users of `rail-owe-*`, `rail-owe-sidebar`
  and `rail-x-pane` now); `rail-readers.ts` (dead kinds: `band`,
  `text-indent`, `pane-message`) and `edge-parity.ts`; the layout harness's
  names (`railAlignment`, `railOverride`) and the oracle's dead `null` branch.
- **Feature code**: the list in the note above (about 30 sites in about 21
  files, each under a `rail/no-rail-in-feature` debt entry).
- **`app.css`**: every `rail-*` utility and `--rail-*` variable. With no
  reader: `--rail-text-*`, `--rail-row-pad` (beside the classes that say the
  text indent from it), `rail-owe-*`, `rail-owe-sidebar`, `rail-x-pane`. The
  parts added in task 7 (`part-column`, `part-inspector`,
  `part-detail-stack`, `part-sidebar`) set every `--rail-*` to `initial`:
  those lines go with the rail.
- **Docs**: `css/rail/CLAUDE.md`, `surface-parts/CLAUDE.md` (the protocol
  tables' rail rows, "The parts sit on the rail"), the `css` skill, `parts.css`'s
  header comment, this plan.

## 2026-12-15: the held popover sites leave the padding step (task-1797286574-ela8t0), built, held for the go

### Answer in short

No popover host takes a `padding` step any more: `PopoverHeldPadding`, `POPOVER_HELD_PART` and the `part-held-*` classes (where the dialog task, dcef0c2aec, had parked the held sites at the same pixels) are deleted, and `PopoverBody` is `{ layout? }`. All 18 held sites and the three tag pickers stand on a layout; the tooltip card stands on a part of its own. Every opened panel measures `publishesRail: false`. Nothing is pushed: every site but the tooltip card moves, so the list went to the supervisor for a go per site.

### What each site became

| site | was | is | moves |
|---|---|---|---|
| Settings scope tabs "+ App" | `2xs` + rows | `rows` | +2px |
| DataView collapsed view switcher | `2xs` | `rows` | +2px |
| row-actions folded popup | `2xs` | `snug` (touch sheet: `rows`) | +2px |
| preprompt chip, failed-to-start chip, Pages date mention, inline math (node, caret), appearance popover, link card in edit mode, app launcher, Sonata track colour | `sm` | `flow` | +4px |
| Pages page-link and prototype blocks, task decisions block | `sm` + rows | `rows` | −4px on the rows; the search field keeps 8px (`menu-field` tops its room up to `sm`) |
| Sonata track instrument | `sm` | `rows` | same as above |
| website Wish panel | `lg` | `flow` | −4px (the task said −12: `rail-lg` is 16px there, flow 12px) |
| tag pickers (Pages, field, tag-tree) | `snug` | `rows` | 0 on desktop; the phone sheet's top strip moves in 8px (Pages, tag-tree) or 14px (field) |
| tooltip card | `sm` | `part-tooltip-card` on its own token | 0 |

### The tooltip card is not a popover

`TooltipCardContent` draws `OverlayPanel surface="tooltip-card"` (`part-tooltip-card`, made by the dialog task at the `sm` step). This task makes its inset `--tooltip-card-pad`, a new token of the overlay group (`tooltipCardPad`, default `var(--space-sm)`): it belongs with the tooltip family's other tokens (`p-tooltip`, `tooltip-offset`), not with the popover inset, so a theme that widens popovers does not widen hover cards. Putting it on `flow` instead would be +4px.

### Proof

- New `ui-kit/e2e/popup-shots.ts`: opens a state list (click, hover, right-click, key, type, tap steps), writes a picture and the panel's classes, padding and boxes; `--wear` re-dresses the panel with another class list on the same page; `--compare` diffs two runs.
- 30 states opened on the build. "Before" is main's class list worn on the build; on the 16 states main can open (the others live on a probe page of the worktree database) real main and the worn before agree on padding, panel size and every box.
- Alternatives measured the same way: `capsule` on row-actions (= main's pixels), `flow` on the view switcher, the Sonata instrument picker and the tooltip card, `snug` against `rows` on 9 states (no box moves on desktop).
- Behaviour (`popover-behaviour.ts`, build against main): identical records for the website Wish panel, the preprompt chip and Settings "+ App" (and 13 untouched popovers on the same screens).
- An independent by-eye agent on the 30 pairs: the form popovers at 12px read better; the search-plus-rows pickers read worse (field at 8px, row pills at 4px, no dividing rule, unlike the tag picker).
- Tests of ui-kit, overlay, row-actions and the tag picker: 51 files pass.

### Prototypes (D27)

Website Wish: 18px (main's side). App launcher: 8, 8 and 5px in three prototypes (main's side). Sonata instrument: panel 6px (between). Sonata colour: 4px and 14px (they disagree). DataView view switcher: 5px (the build's side). Tag picker: list 4px, no phone form drawn. Hover card: 10/12px and 8px. No prototype shows the other popovers.

### Not opened, not checked

- The failed-to-start chip (no conversation in that state): +4px by arithmetic.
- One hover card only (agent header "Pushed"), of the many `TooltipCardContent` sites.
- Behaviour of hover-opened sites (launcher, row actions) and of Sonata's two popovers is not recorded by the script; they were opened by the capture runs only.
- `popup-shots.ts` was written after the build, so no build's checks have covered it yet.

### Variants built for the decisions (same day, same task; the build now holds these)

- **Search-plus-rows pickers** (page-link, prototype, task decisions, Sonata instrument): the search field is the popover's `header` on `layout="rows"`. It stays while the list scrolls, stands on the rows' text edge (12px), and the header strip's rule spans the panel under it. A hand-placed `<Separator>` in the body is refused by `control-panel/no-adhoc-panel-body`; the header is the sanctioned shape. Panel +5px taller than main. By eye: better than main and than rows without the rule; one flaw, the strip leaves 12px above the field and 8px under it (the shared strip's geometry, not these sites').
- **App launcher** on `snug`: 4px, panel 8px shorter than main. By eye: about the same as main, better than `flow`; the bottom rule stops 4px short of each edge.
- **Website Wish panel**: `equinTheme` (the theme the site's popups wear) sets `popoverPad: 1rem`. The panel measures 16px, as on main: no box moves. The app chrome's popups wear `fixed:chrome` and keep 12px; across the site's 11 pages no other loose popover opens inside the site's scope (Learn is `snug`, Tips' sort is a menu, the demo and the media player wear their own themes, the story's images open the image viewer).

### As decided and pushed (2026-12-16; D29 dec-1797290940-qzva1y, D30 dec-1797292984-x69aw1, D31 dec-1797292991-5ikuce)

The user looked at the pairs and preferred main's look on several: the odd steps were mostly deliberate looks the layouts could not say, a gap in the layouts. This section replaces the table and the variants above where they disagree.

Two layouts were added (`PopoverLayout`), each a stylesheet part with no rail:

- `picker` (`part-picker`): a picker's own controls on one edge (a search field and the rows it filters, a row of swatches); the theme's `popoverPickerPad` (density group, default `sm`) on every side, text indent one row pad, the field scrolling with the list. What `sm` (+ rows) was.
- `capsule` (`part-capsule`, the floating action bar's): a tight `2xs` shell around controls that carry their own rounded ends.

| site | is | against main |
|---|---|---|
| Pages page-link, prototype, task decisions pickers; Sonata track instrument and track colour | `picker` | no move |
| DataView collapsed view switcher, row-actions folded popup | `capsule` | no move |
| website Wish panel | `flow`, the site's theme sets `popoverPad` 16px | no move |
| tooltip card | `part-tooltip-card` on `tooltipCardPad` | no move |
| preprompt chip, failed-to-start chip, Pages date mention, inline math (node, caret), appearance popover, link card in edit mode, app launcher (D31 = B) | `flow` | +4px |
| Settings scope tabs "+ App" | `rows` | +2px |
| tag pickers | `rows` | the phone sheet's grabber strip box only |

Not built in the end: the pinned-header pickers, the launcher on `snug`, row actions on `snug`, the view switcher and Sonata's instrument picker on `rows`, Sonata's colour on `flow`.

Other search-plus-rows popovers, already on a layout and not touched: the tag pickers (`rows`, a rule under the field), DataView's field and chip filters (control-panel bodies, `flow`), Plugin Studio's entry editor (`flow`). The tag picker is the nearest in shape to `picker`; it differs by its rule and its 4px rows.

## 2026-12-16: task 9: feature code writes no rail class; the floors and DataTable leave the rail (task-1797255882-t7oywu, first push)

### Answer in short

No feature file writes a `rail-*` class, and the 15 `rail/no-rail-in-feature` debt entries are gone (the two sanctioned ones, `plugins/primitives` and `plugins/ui`, leave with the rule). The floors of a pane root and of a theme scope, and DataTable's grid, no longer read or write a rail variable. No box moved. The rail's own code (plugin, utilities, mirror, lints, docs) is untouched by this push: that is task 10.

### What each site became

| was | sites | is |
|---|---|---|
| `rail-follow` | 13 (reorder divider, build popover, commit diff notice, deployment chain ×4, decisions submit bar and closed row, Sonata song library, Plugin Studio compositions ×3) | `part-at-text` (same declarations) |
| `rail-bleed` | 2 (notifications panel chip strips) | `part-at-edge-pad` (same declarations) |
| `rail-x-md` / `-lg` / `-smd` around a loading, empty or error text | 9 (config diffs ×2, `ChainMessage`, Gantt message, recovery view ×3, shell output) | `px-md` / `px-lg` / `px-smd`: nothing below reads a region |
| `rail-x-none` on Sonata's section dock | 1 | `[&>[role=separator]]:px-none` on the same box |
| a rail region around a list, a table or a row host | 6 | the `part-inset-*` family, below |

### A missing shape: `part-inset-*`

Six boxes pad themselves and hold something that reads the region (a DataView, a table, a row host): the conversation's running-agents band (`2xs`), the menu-bar app grid (`xs`), the file browser (`sm`), Deploy's site card (`md` on every side), the attempt pane (`sm` plus the rows' text indent) and the boot profile summary (the document pads). No surface part has their shape, so the stylesheet gains six utilities that say exactly what the rail class said, through the edge protocol only (`part-inset-x-2xs`, `-x-xs`, `-x-sm`, `part-inset-md`, `part-inset-rows-sm`, `part-inset-document`). They are debt, not vocabulary: `surface-parts/no-spacing-in-feature` refuses `part-inset-*` like `part-at-*`, every site sits under a spacing debt entry or a declared local part (two new local parts in Debug: `GanttMessage`, `BootSummary`), and each site wants a real surface.

### The floors

- `part-owed-floor` (a pane's root, `Part.Pane`'s box) owes its own inset: `var(--pane-inset, var(--chrome-pad-x))`. The rail arm in front (`--rail-owed-start`, `--rail-start`) is gone.
- `:root, [data-theme-scope]` owes the chrome pad; a scope inside a surface (a floor, a part surface, an overlay panel, a control panel, a stylesheet part, a `part-inset-*` box) inherits what its surface owes.
- DataTable's grid no longer publishes `--rail-owed-*`.

Behaviour that changed by construction, with no site found: a pane root nested inside a paid region, a control panel or a table row now owes its own inset (was 0); a theme scope under a plain padder inside an unpaid body inherits 0 (was the pane inset). A census of main (114 resting states: 247 floors, 1063 scopes) found no floor or scope that read the rail arm.

### Proof

- `css-swap.ts`, the build under main's stylesheets (aliases for the six renamed regions): 114 resting states at desktop width, 113 same; the one "moved" is a slow-operation toast that appeared between the two reads (it also differs with nothing changed). The same 114 at phone width (390×800, touch): 114 same.
- Popups by crawl over 17 apps: menus 75 same; popovers and dialogs 319 same; phone 52 same. Every "moved" is one of two things: Debug's profiling page (live, 3898 boxes differ with nothing changed) and Sonata's song page, where main's stylesheet does not hold the new `[&>[role=separator]]:px-none` class, so the swap cannot judge it (8 boxes, the dock's separators).
- The website's 11 pages (`/about/…`, the demo's embedded apps included), desktop and phone width: 22 same.
- An independent by-eye agent on the 32 screenshot pairs of the box dumps (27 desktop, 5 phone): no spacing moved.
- Box dumps on build and main by an independent agent, for what the swap cannot see: 22 touched sites (Sonata's dock included: 54 boxes identical; phone width for the popovers and the menu-bar panel): identical apart from data.
- `keyboard-scroll.ts` on 114 paths at 420px: the same records on build and main (81 pass on the build, 80 on main: Chord has nothing to scroll on main's data).
- Independent review of the diff, every call site classified: identical by reading. Its one "moves" claim (Debug's exhibit viewer under the new scope floor) is not borne out: the exhibit states read 0 differences in the swap.
- Build green. `rail:tokens-only-shrink` passes.

### Not opened, not checked

Neither deploy was in these states: the deployment chain's `OffChain`, `PinList`, `ChainMessage` and cut-off states; the bell's state chips; the attempt pane's "No attempts."; the Gantt's empty state; the recovery view's empty state; Sonata's empty library; a live background shell's loading output; Settings' invalid and conflict config diffs; the conversation's running-agents band (open on main only). No test asserts the new floor (the parity exhibit's `pane-in-paid` case was removed with the rail arm it tested).

## 2026-12-16: task 10: the rail is deleted. This plan is closed (task-1797255882-t7oywu, second push)

### Answer in short

There is one spacing system. No rail class, no rail variable, no rail plugin, no rail lint, no document that teaches it. `rg` for a rail class or variable over `plugins`, `docs` and `.claude` finds one unrelated name (`--rail-glow`, a prototype of the website demo's sample data). No box moved.

### Deleted

- **The plugin** `primitives/css/rail`, 26 files: the variable names and `railClass()` (no caller left), the dev guard `useRailGuard` (its one user, the control panel, drops it), four lints (`rail/no-rail-in-feature`, `rail/no-adhoc-band`, `rail/no-pad-under-owner`, `rail/no-panel-bleed`), the `rail:tokens-only-shrink` check, four e2e scripts.
- **The stylesheet**: the 47 `rail-*` utilities with their section, `@property --rail-row-pad`, the `@ramp families` line and so 4 of the 14 generated ramp families, every `--rail-*` declaration (11 `initial` blocks on the stylesheet parts, the control panel's publication). `app.css` is 318 lines shorter. In `parts.css`: the 30 mirror declarations of a part region.
- **Around it**: 67 per-site `rail/no-adhoc-band` disables in 55 files; the last 3 exemption entries (the two sanctioned `rail/no-rail-in-feature` entries and `app.css`'s for the token count) and the parity exhibit's; the probes `rail-readers.ts`, `edge-parity.ts` and `panel-inset-verify.ts`; the parity exhibit (`protocol-parity`); the rail arm of `surface-parts:padders-reset` and of the debt ratchet; the lint message's rail sentence.

### Renamed or rewritten, same behaviour

- The control panel pays a private pair, `--cp-inset-start` / `--cp-inset-end` (what `--rail-start` / `--rail-end` were on `cp-panel` and `cp-group`), and says it through the edge protocol as before. Nothing outside `cp-*` read the old pair.
- The merge groups `sg-rail` / `sg-rail-x` are `sg-part` / `sg-part-x` (same members, same excludes); `sg-rail-y` had only rail classes.
- The layout harness: `railAlignment` → `edgeAlignment`, `railOverride` → `edgeOverride`, `railOwedOverride` → `owedOverride`, the marker `data-geo-edge`; the oracle's "unpublished" branch is gone (the protocol's variables are registered, so the read always has a value; the probe throws if the registration is missing from the page).
- Exhibit fixtures that wore a rail class wear the part class with the same declarations: `rail-md` → `part-inset-md`, `rail-xs rail-rows` → `part-menu`, `rail-xs` → `part-menu part-listbox`. One duplicate box of `placeholder/hosts` is removed. The exhibit `surface-parts/rail-on-edge` is `surface-parts/placements-on-edge`.
- `surface-parts:padders-reset` accepts a region that pads one side by its longhand (`cp-group`), under the same to-the-letter rule as the pair.

### What the docs say now

24 documents and the `css` skill were rewritten in present terms. A surface (a pane layout, `Part.Panel`, `Part.Card`, a floating panel's body, a region class, the control panel) pads and says what it did through inherited variables: `--part-out-edge-*` (what was applied: what a bleed steps out by), `--part-owed-*` (what a follower still pays), `--part-out-block-*`, `--part-text-indent-*`, `--part-end`. A padding utility resets them, so a plain padder is no region. The floors: `part-owed-floor` owes the pane's inset, a theme scope outside every surface owes the chrome pad, a scope inside one inherits. Primitives stand on an edge through four placements (`part-at-text`, `part-at-edge-pad`, `part-at-edge-text`, `part-at-row-text`). Feature code states no inset: the lint refuses placements and `part-inset-*` there.

### Proof

- `css-swap.ts`, the build under main's stylesheets: 125 resting states (the 114 of task 9 and the website's 11 pages) at desktop and at phone width; popups by crawl over 17 apps (76 menus, 325 popovers and dialogs, 63 at phone width). Differences: Debug's profiling page (live: thousands of boxes differ with nothing changed) and 0.02px on one title.
- `keyboard-scroll.ts`, 114 paths at 420px: the same records as before the deletion.
- Independent review of the diff: no computed value changes; every removed disable and class searched for; fixtures' declarations compared pair by pair.
- Independent by-eye pass on control panels, menus, dialogs and the changed exhibits, build against main.
- Build green (all checks, `layout-geometry` included); tests of the touched plugins pass.

### What still says "rail", and why

- **Not the rail**: the sidebar's icon rail (`rail:` variant, `nav-rail`, `railCellProps`, `--sidebar-rail`, `rail-cell-fault`), the app rail, the outline rail, the control panel's icon and text rails (`--cp-rail-icon`), Sonata's scrubber, the editor's block rail, setup steps, timelines.
- **This plan and the research docs** before it: history.
- **`part-owed-keep`** (the menu-bar panel's stack, D27): not part of the rail, left as it is.

### Left open

- `part-inset-*` (six classes, six feature sites, and now three exhibit fixtures): a missing shape kept as debt; each site wants a real surface.
- No test asserts the floors (`part-owed-floor`, the scope floor and its inherit rule).
- The dev guard that named a child padding on top of the control panel's inset is gone with `useRailGuard`; nothing replaces it.
- A rule under a follower: a theme scope that is a direct child of a `part-at-text` box inherits what the follower's parent owes (the scope's inherit rule outweighs the follower's child rule). No site.
