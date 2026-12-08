# Surface parts: feature code writes no spacing

Status: step 1 is built and on main (task-1795993089-bc3gol): the parts, the reset, the measured proofs, the recipes and the lint exist. Step 2, the Places pilot, is done ("As implemented: Places pilot"). "As implemented: step 1" below is the record of what was built and measured, and it corrects several claims of the design sections, which are kept as written. An independent review of a first draft found five blockers; this version is the design after them ("Review findings" at the end). Open decisions close the doc. The list was recut on 2026-11-30 after twenty real panes rejected four of its cuts: "Revision: 2026-11-30" is the current list, its measurements and its score on forty panes.

**In short.** A closed list of surfaces and parts, none of which can state an inset, covers the app's screens well by archetype (94%, an upper bound) and a held-out quarter of the prototypes badly (43% for the frozen list). Two ways of producing the edges were built and measured; the one the brief describes loses, and the recommendation is the rail reduced to two variables and a reset. Nothing here asks for a visual decision yet.

**Assessment, 2026-12-01:** which parts are worth keeping after the three tests (the twenty panes, the recut, the Places pilot), and what the Tasks pilot should be judged on: [`2026-12-01-global-surface-parts-keep-or-cut.md`](2026-12-01-global-surface-parts-keep-or-cut.md). A recommendation awaiting the user's decision; nothing below is changed by it.

Supersedes the direction of [`2026-11-09-global-surface-owned-inset.md`](2026-11-09-global-surface-owned-inset.md) (its slices 1-3 stay on main and are absorbed, see "Migration"). Companion: [`2026-11-27-global-prototype-fidelity-eval-harness.md`](2026-11-27-global-prototype-fidelity-eval-harness.md), which can measure whether this change helps agents.

## Context

Feature code decides its own spacing. Counted on main today (`.tsx` under `plugins/`, outside `plugins/primitives` and `plugins/ui`):

| | Count |
|---|---|
| Lines with a padding class, `<Inset>` or `insetClass()` | 932 (822 outside Debug); padding classes alone are in 340 files |
| Margin classes | 49 (27 `mx-auto`) |
| `<Inset>` | 191 in 115 files |
| `rail/*` lint disables | 85 (76 in feature files; 73 are `no-adhoc-band`) |
| `rail-follow` / `rail-bleed` in feature code | 29 / 8 matches, about 25 / 6 outside comments (the task's 78 / 23 include primitives) |
| Other region openers in feature code (`rail-lg`, `rail-x-*`, …) | 35 |
| `gap` props / `gap-*` classes | 2076 / 348 |

The rail that is meant to prevent misplacement is a protocol carried through DOM ancestry: 10 variables, 50 utilities, 4 lint rules and a runtime guard that only a few primitives attach. Its own doc lists three silent traps. The 2026-11-09 work on it needed 3-4 review rounds per slice.

**Why the earlier fix did not hold.** Slices 1-3 kept the API (any element takes `className`, any class may pad, `Inset` pads without saying so) and added guards shaped like the incidents (`rail/no-adhoc-band`, `no-unowned-overlay`, `no-pad-under-owner`, each same-file only). The next spelling still compiles. This design changes the API: a part has no way to state an inset.

## Evidence

Three sources. Method and caveats are stated with each number.

### 1. The app: what the 822 hand-padded sites do

A rule-based classifier over every non-Debug site, checked by reading about 110 sites in context; counts are ±15%.

| Role of the padded box | Sites | Becomes |
|---|---|---|
| Section / panel / popover body inset | 92 | Section, Panel body |
| Card or boxed surface body | 71 | Card |
| State stand-in (empty, loading, error) wrapped because its host pays nothing | 59 | State |
| Transcript tool-card body | 53 | Card (collapsible) |
| Column gutter, text-edge alignment | 43 | nothing: content lands on `text` |
| Header / toolbar strip (`border-b` + pad) | 39 + 19 | surface `header` / `toolbar` slots |
| Pane body inset | 38 | Pane body |
| Ruled row, key/value list | 27 | Facts |
| Callout | 16 | Callout |
| Footer / action strip | 16 | surface `footer` slot |
| Reading column (`mx-auto max-w-*` + gutters) | 16 | Pane `layout="reading"` |
| **Subtotal: a part owns it** | **489 (59%)** | |
| Table cells (3 files hand-roll `<table>`) | 64 | `DataTable` adoption |
| Multi-line or bordered option rows | 44 | `Row` |
| Pills, media tags | 42 | `Badge` |
| Code / kbd boxes, input-likes | 20 | existing leaves |
| **Subtotal: a leaf primitive owns it** | **170 (21%)** | |
| Page editor block gutter (`px-md py-xs` per block type) | 65 (8%) | one declared local part in `page` |
| Vertical rhythm only (`pt/pb/py`) | 76 (9%) | body and section rhythm tokens; about 15 optical nudges remain |
| Indent (`pl/pr` only) | 22 (3%) | not in v1 (watch list) |

The classifier's own estimate of true one-offs across those groups: 60-70 sites (8%): mockup geometry in px (desktop shelf, home), canvas-anchored chrome (map, Sonata roll), editor internals, boot screen.

The 48 non-Debug feature disables were all read: 36 are a header or footer bar of a pane, panel or card that owns no inset (26 header, 10 footer), 6 are ruled list rows, 6 are overlays.

### 2. The prototypes: which structures recur

208 prototypes on this host. Split before any was opened: sorted by id, every fourth is held out (`ls -d ~/.equin/apps/prototypes/proto-* | sort | awk 'NR%4==0'`): 156 design, 52 held out. There is no "approved" marker (the `done` flag reads as "handled"), so all 156 were in scope. All 156 were read for structure and layout rules; 9 closely. Counts are regex-based, ±10%.

| Structure | Prototypes (of 156) |
|---|---|
| Bar with a full-width hairline (header, toolbar, column head) | 82 |
| Rounded hover row (nav, menu, tree, list): fill inset from the edge | 80 |
| Card; with head strip 13, foot 4 | 79 |
| Section (label, count, actions; flat, accordion or ruled) | 69 |
| Empty state | 61 |
| Centred max-width column | 52 |
| Footer strip | 45 |
| Horizontal scroll strip (chips, tabs, thumbnails, code) | 44 |
| Hairline row with its own gutter (tables, records) | 41 |
| Popover 40, menu 35 (search first in 8), sheet 14, dialog 10, drawer 3 | one anatomy: head, search, rows, foot |
| Key/value list | about 25 |
| Banner / callout | 14 |

What the prototypes do when something must be wider than the padding around it: 23 use a negative margin. 14 are a **hover-bleed row** (`margin: 0 -N; padding: … N`: the fill is wider than the text column), 4 a full-width divider, 8 a bleeding media block, table or scroller. So the prototypes themselves show three edges: where the surface ends, where a fill starts, where text starts.

Variation a skin absorbs: bar height (44 dominant), paddings, row height, radius, inset-rounded or edge-to-edge fill. Variation that is structure: 11 header shapes, the commonest being a single line with trailing actions (55), stacked bars (12), tabs glued to the hairline (12), a hero image header (6).

### 3. Established design systems (prior for anatomy and names)

- Radix / shadcn: compounds with named parts (`Card` + `CardHeader` / `Content` / `Footer`; `Dialog`, `Command` with `Input` / `List` / `Group` / `Item` / `Separator` / `Empty`). The searchable menu here is `Command`'s anatomy. Their parts take `className`, which is the hole this design closes.
- Material 3: lists define leading / headline / supporting / trailing; canonical layouts (list-detail, feed, supporting pane) are recipes over a pane model, not components.
- Apple HIG: content keeps to layout margins and a readable-content guide while backgrounds extend edge to edge: two lines, with full-bleed as a placement.

The names below follow these where the app has no better word.

## The design

### Terms

- **Surface**: a box that holds content and has edges of its own: a pane, a panel (popover, menu, dialog, sidebar), a card.
- **Region**: one scrolling or fixed area of a surface (its body, or one of its bars).
- **Bar**: a single-line region at the top or bottom of a surface (header, toolbar, footer).
- **Part**: a named component that goes inside a region and has a fixed place in it.
- **Skin**: the token values an app theme gives a surface kind (its distances, heights, radius).

### Three edges per region

| Edge | Is |
|---|---|
| `edge` | the region's box edge |
| `fill` | where a row's hover or selected fill starts |
| `text` | where text and ordinary content start |

A part sits on one of them. Content the system does not know (a bare input, a paragraph, a custom component) starts on `text` by doing nothing. "Full width" is the `edge` placement, offered by a part; feature code never asks for it with a class.

The two distances (`edge → fill`, `fill → text`) are skin. A menu today is 4px + 8px; a pane is 0 + 16px (`documentPadX`). Whether a row's fill is an inset pill or runs edge to edge is the first distance being 4px or 0. The reading column is the same model with a centred `text` column of at most the measure and `edge` still the pane's edge, the case slice 2 could not solve.

The held-out test found three edges are one short where rows have a lead cell (content under a row aligns on its label). v1.1 adds a row-local `label` edge. The exhibit implements three.

### Two mechanisms, measured

The parts API does not depend on how the edges are produced. I built two mechanisms behind the same `Panel` and measured both with the same assertions (`surface-parts/traps`, `…/traps-pad`, `…/wrappers`, `…/wrappers-pad`; distances in px from the panel's edge).

- **Lines** (what the brief describes: nothing cancels a parent's padding). The region is a grid with named column lines; a part is placed on a line; a grouping part is a subgrid.
- **Pad and step out.** The region pads to `text`. A part on `fill` or `edge` steps out by the region's own distance (two variables the region declares). Every box that pads or scrolls without being a region resets those variables to 0, so a part can only step out of the region that declared them.

| Case | Lines | Pad and step out |
|---|---|---|
| Three Sections deep: label, state, row | on `text` / `fill` | on `text` / `fill` |
| Rule, full block, row in a both-axis scroller | reach their edges, stop there | same |
| Inside a `display: contents` wrapper (slot-render wraps every contribution in one) | **text at 0px, squeezed into the 4px first track; row label at 4px** | correct |
| Inside a plain wrapper box (a `Stack`, a component's own root) | **row fill stops 8px short; row label lands mid-row (131px)** | correct |
| Inside a padder that is no part (`Inset`) | nothing leaves the padder, **but the row is not drawn at all** (seen in the screenshot; its box collapses) | **row steps 8px out of the padder**, unless the padder resets (then correct) |
| A bare string as a child | wrong track unless the part boxes it (it does) | correct |
| Below Chrome 117 (no subgrid; the floor is 111) | every grouping part behaves as "plain wrapper" above | correct |

**The evidence disagrees with the brief here.** "Nothing cancels a parent's padding" is the cleaner idea, and it fails in ordinary code: wrappers between a region and a part are everywhere (every slot contribution, every component with a root element). The second mechanism fails in one place only, and that place can be closed at the top rung: all 80 inline padding utilities are declared in `app.css`, so each can carry the reset. Then a padder that does not reset has no spelling short of raw CSS.

**Recommended: pad and step out, with the reset inside every inline padding utility and every scroller primitive.** It is the rail reduced to what holds: one kind of payer (surfaces), two variables instead of ten, no followers, no applied / owed accounting, no text rail.

Not measured, and required before a pilot: a nested scroller that is not a region (`Scroll`, base-ui `ScrollArea`); wide content inside a `Full`; a classic (non-overlay) scrollbar; sticky children; virtualized rows; right-to-left.

### The parts (closed list, v1: frozen before the held-out test)

The held-out test changed this list; see "Coverage of the held-out prototypes" for v1.1.

Surfaces own their edges and bars. Their regions are slots (props), so feature code never renders a region it could misplace.

| Surface | Slots | Evidence |
|---|---|---|
| **Pane** | `header` (exists: title and actions from `Pane.define`), `toolbar` (0..n bars), `lead` (one edge-to-edge block: hero, banner), body, `footer`. Body `layout`: `flow` \| `reading` \| `fill` | 82 bar prototypes; 58 strip sites; 107 panes |
| **Panel** | `header`, `search`, body, `footer`. One anatomy for popover, menu, dialog, sheet, drawer, sidebar, floating panel; the host changes skin and position only | popover 40, menu 35, sheet 14, dialog 10; 12 `padding="none"` disables |
| **Card** | `header` (title, actions, collapsible), `media`, body, `footer` | 79 prototypes; 71 + 53 sites |

Content parts go in any body, at any depth.

| Part | Sits on | Props | Evidence |
|---|---|---|---|
| **Section** | label on `text`; adds no inset | label, count, actions, collapsible | 69 prototypes; 92 sites |
| **Row** (in **Rows**) | box on `fill`, content on `text` | icon, hint, trailing, selected, onSelect | 80 prototypes |
| **Facts** | label and value on `text`, optional rules on `edge` | items, ruled | about 25 prototypes; 27 sites |
| **Rule** | `edge` | none | full-width dividers; 73 band disables |
| **Full** | `edge` | none | 8 bleeding media / table prototypes |
| **Strip** | box on `edge`, content starts on `text`, scrolls sideways | none | 44 prototypes |
| **State** | `text`, or centred | tone, centred | 61 prototypes; 59 sites |
| **Callout** | `text` | tone, actions | 14 prototypes; 16 sites |

**Size.** v1: 11 parts, 30 props beside `children` (Pane 4 new: `toolbar`, `lead`, `footer`, `layout`; Panel 3; Card 5: title, actions, collapsible, `media`, `footer`; Section 4; Row 5; Facts 2; Rule, Full, Strip 0; State 2; Callout 2; the table above lists them). v1.1: 14 parts, about 38 props. None is a spacing prop or `className`. Row is the one part the held-out test showed to be cut wrong (five variants asked of it); v1.1 splits it.

Record lists stay `DataView` / `DataTable`: they sit on `edge` and their cells keep the `text` gutter.

### Page archetypes are recipes, not components

This is where the evidence disagrees with the brief. The app's 107 non-Debug panes and the prototypes' archetypes all reduce to a body `layout` plus parts:

| Archetype | Panes | Recipe |
|---|---|---|
| Record list | 31 | Pane `fill` + DataView |
| Detail | 27 | Pane `flow` + Sections (+ Facts) |
| Canvas | 20 | Pane `fill` + the canvas; floating Panels |
| Reading column | 10 | Pane `reading` |
| Dashboard 5, card grid 4 | 9 | Pane `flow` + `Grid` of Cards |
| Chat 2, form 2 | 4 | Pane `reading` + `footer` composer; Pane `flow` + control panel |
| Hero / landing | 5 | not covered: marketing bands stay local to the website |

Nine archetype components would add nine names and no behaviour. Each archetype is instead one exhibit (an executable recipe an agent copies) and one paragraph in the css skill.

### Three layers

1. **Anatomy**: the parts above. Shared, in `primitives/css/surface-parts` (Pane's slots in `primitives/pane`).
2. **Skin**: tokens per surface kind in the density group, overridden per app theme. Most exist today and keep their values: `documentPadX`, `popoverPad`, `panelPad`, `padRowX`, `padCard`, `sidebarRail`.
3. **Declared local parts**: a component an app (or umbrella) writes for a shape the list lacks. Its file is listed in the plugin's own `exempt/index.ts` (`kind: "sanctioned"`, reason `local part: <name>`), the existing mechanism, so `./equin exempt list` is the census. The page editor's `Block` is the first.

**Promotion rule.** A shape in one app is a local part. The same shape declared in two apps is reported as a candidate by a check; at three it must be promoted or merged into an existing part.

Prototypes stay free: nothing here constrains them.

### Enforcement

**This departs from the brief in one place: `gap` stays for now.** Gap is 2076 props, has one owner by construction (the container) and was never the source of a misplacement. Parts own the rhythm between blocks, which removes most vertical `Stack`s in bodies. The pilot counts what is left before deciding.

| Rung | What it covers |
|---|---|
| 1. Inexpressible | Parts take no `className` and no padding prop. Surface regions are slots, so feature code never renders a region. Panel hosts lose `padding` and `rows`; `PaneChrome` loses `inset`. Every inline padding utility resets the step-out distances. |
| 2. Type error | Slot and layout combinations that make no sense. |
| 3. Lint | `surface-parts/no-spacing-in-feature`: outside `plugins/primitives` and `plugins/ui`, no padding or margin class, no `rail-*`, no `<Inset>`, no `insetClass()`, no `padding` / `margin` in a `style` object, no padding in a plugin's own `.css` file. `No flaw:` a host element's `className` is a string TSX cannot type. |
| 4. Runtime | The layout harness's region kit, extended with the wrapper cases above, runs in every region of every surface. |

**Rung 1 covers the parts only.** `<div className="px-md">` still compiles in feature code; what refuses it is the lint, a guard. That is the honest ceiling while feature code can write host elements.

What the lint needs to be worth having:

- **Debt that only shrinks.** Unmigrated plugins carry debt entries in their own `exempt/index.ts` (the existing mechanism), generated once: 340 files hold padding classes, about 420 once `<Inset>`, margins (49 uses) and rail classes are included. A check refuses a debt entry for this rule that the merge base does not have.
- **A census that is not buried.** There are already 430 `sanctioned` entries in the repo. Local parts need a kind of their own (`local-part`), not a reason prefix.
- **Slot contributions.** A contribution is feature code and is linted where it is written; the lint does not need to see where it lands.

The 2026-11-09 doc rejected a blanket ban for three reasons. Each is answered: the exempt files are a debt list that burns down by app (the ban means something only in migrated apps); `no-adhoc-spacing`'s message stops pointing at `<Inset>`; and there is no pad prop left to push people towards.

### What happens to the rail

It becomes a private detail of primitives, then shrinks to the recommended mechanism. It is not removed outright: the measurement above says stepping out of a padded region is the mechanism that survives real code, and that is the rail's core.

1. **Private at once.** The lint bans `rail-*` in feature code (about 70 uses become debt entries).
2. **Compatible while both exist.** A region under the recommended mechanism is, in today's terms, a paid region (`rail-<step>`: rail = the `text` distance, owed 0), so an unmigrated child behaves as it does in a document pane today: a `rail-follow` band adds nothing, a `rail-bleed` reaches the edge. A `Full` must republish (rail 0, owed = the `text` distance) so a DataView placed on `edge` keeps its gutter. **Unproven**: this needs an exhibit holding an unmigrated DataView and a `Loading` skeleton on both placements before the pilot.
3. **Reduced.** Once `data-view`, `data-table`, `Loading`, `Separator`, `menu-field`, `Placeholder` and `control-panel` use the parts' placements: delete followers (`rail-follow`, `rail-owe-*`), the owed and text-rail variables, `rail-band*`, `rail-text-indent`, the four lint rules and `useRailGuard`. What remains is two variables and the reset.

## The tests

### Coverage of the app

- **By screen:** 101 of 107 non-Debug panes (94%) match a recipe above. Leftovers: 5 hero / landing panes (website landing and download, Pages root, Home new-app, agent-manager welcome) and the Events root. **This is an upper bound**: it was judged from pane names and file signals, not from reading each body, and the held-out prototypes below show that misses appear at body level (a row that expands, a stacked footer), not at archetype level. Only a pilot gives the real number.
- **By site:** 59% of the 822 sites are owned by a part and 21% by an existing leaf primitive, so 80% with no escape. Another 9% is vertical rhythm, which the parts should absorb but which is not resolved until the gap decision. 8% need one declared local part (`Block`). The rest are indents and one-offs. All classifier figures, ±15%.

### Coverage of the held-out prototypes

Scored by a separate agent that saw only the frozen v1 list above and the 52 held-out prototypes, asked to find what does not fit. It read layout rules for all 52 and about 20 files closely; counts marked ~ are its estimates.

| | Result |
|---|---|
| In scope | 42 of 52 (out: 3 canvases, 2 screenshot galleries, 5 marketing / print pages) |
| Fully expressible with v1 | **18 of 42 (43%)** |
| Expressible only by adding a variant to a part | 7 more (60% cumulative) |
| Needs a local part | 17 |
| Distinct structures that map to a part without bending it | ~31 of ~48 (65%) |

**v1 fails the bar proposed below (80%).** What missed, by recurrence:

| Misfit | Prototypes | Reading |
|---|---|---|
| Meter, KPI, sparkline, chart inside a row or tile | 7 | Mostly an artefact: `Meter` exists and was missing from the leaf list given to the scorer. Charts are leaves, not spacing parts |
| Timeline / stepper with a node rail | 7 | Missing part (`setup-steps` covers steps only) |
| Footer made of several stacked strips (tray above a composer) | 4 | Pane `footer` must be 0..n like `toolbar` |
| Row that expands into a body aligned on its **label** | 4 | Missing part, and a missing line (below). The app shows it too: the 22 "indent" sites |
| Handle or gutter hung outside `text` | 4 | A placement between `fill` and `text` in a reading layout |
| Multi-line page header 4, header floating over the body 4 | 8 | Pane header variants; `PaneChrome` already has the floating one |
| Bordered multi-line option rows | 3 | Missing part. The app has 44 such sites, filed above under leaves |
| Tabs or a toolbar in a Panel | 3 | Panel needs `toolbar` like Pane; `search` is one kind of toolbar |
| Pane `lead` | 0-1 uses | Not earned: remove |

Row was the suspect cut: it needed five variants (expandable, depth, bordered option, inline meter, drag gutter).

**The edges.** The 13 hover-fill bleeds and the 4 edge bleeds in the held-out set all map to `fill` and `edge`. Three things do not:

- **A fourth line.** Content under a row aligns on the row's label, past its icon column (3 prototypes; the control-panel studies name the rail themselves: `--cp-rail-icon`, `--cp-rail-text`). `text` is not enough where rows have a lead cell.
- **Depth** (tree indent, nested blocks) is data per instance, not a token.
- **The `fill` distance varies inside one surface** in 3 prototypes (5, 6, 10px). A skin makes it one value per surface; that normalises what the prototype drew.

Vertical overlaps (a head pulled 18px over a hero) are not edges at all and stay inside the part that draws them.

#### v1.1, changed by this test and not validated by it

| Change | Why |
|---|---|
| Every surface has the same bars: `header`, `toolbar` (0..n), body, `footer` (0..n). Panel's `search` is a toolbar; Pane's `lead` is removed | Footer stacks 4, Panel toolbars 3, `lead` unused |
| A fourth, row-local line `label`: a Rows group whose rows have a lead cell gives its children the line after that cell | The expandable-row misfits |
| New part **Disclosure**: a row that opens a body on `label` | 4 held-out; 22 app sites |
| New part **Option**: a bordered, multi-line choice row | 3 held-out; 44 app sites |
| New part **Timeline** (steps or events on a node rail) | 7 held-out; 6 design-set prototypes |
| Row keeps lead / label / hint / trailing; `depth` stays with the tree primitive | Row's five variants |

That is 14 parts. Rescoring the same 42 by hand gives about 23 fully expressible (55%), but the set is now spent: this number is in-sample. The next test needs prototypes nobody has looked at, which means the ones made after today.

**Two readings of 43%, and I cannot choose between them from this data.**

- *The cut is wrong.* Row needed five variants, an edge was missing, Panel lacked a toolbar. A better list would score much higher.
- *Prototypes outrun any closed list.* A third of the misses are components being explored for the first time (timelines, query builders, steppers); prototypes are free by decision.

The app figure does not settle it: 94% is judged from pane names and is an upper bound, while 43% is measured from bodies. They are not comparable.

**What I would require before trusting v1.1:**

1. v1.1 frozen in this doc (done above) and the `label` edge built in the exhibit (not done).
2. A blind score on prototypes made after 2026-11-27, by an agent given the full leaf list (`Meter`, `setup-steps`, charts).
3. Twenty real app panes read in full and scored at body level, to replace the 94%.
4. A kill number, fixed now: if v1.1 fully expresses fewer than 60% of the new prototypes, or fewer than 80% of the twenty panes, the list is recut before any app migrates.

### Trap list

`plugins/primitives/plugins/css/plugins/surface-parts` holds a working `Panel` (the searchable menu family) and five exhibits measured by `./equin check layout-geometry`: `menu`, `traps`, `traps-pad`, `wrappers`, `wrappers-pad`.

The traps exhibits write each of the rail doc's three traps the way it was hit. What is measured, for both mechanisms, at 262px and 360px:

| Trap (rail/CLAUDE.md) | Attempt | Measured |
|---|---|---|
| Nested followers each pay | A label, a State and a Row three Sections deep | Label, state and row text at 12px; row box at 4px. No inset accumulates |
| A bleed under a box that pads without publishing overhangs it | A Rule and a Row inside an `Inset` | Lines: both boxes start at the padder's content edge (and the row collapses, see above). Pad: the same **only when the padder resets**; under today's `Inset` the row steps 8px out (`wrappers-pad`, recorded as a known miss) |
| A bleed inside a both-axis scroller buys sideways scroll | The body scrolls on both axes; a Full, a Rule and a Row | Left edges at 0 / 0 / 4px; the Full and the Rule end at the panel's right edge; nothing leaves the panel |

The check has teeth: giving a Section an 8px inline padding (a group that pays, the old shape) fails `traps`.

**What this does and does not prove.**

- Trap 1 cannot be written with parts under either mechanism: no part that groups pays.
- Trap 2 is closed under the recommended mechanism only once the padding utilities carry the reset. That is designed, not built; the exhibit shows both states.
- Trap 3 is shown for a region that is its own scroller, with overlay scrollbars and content narrower than the region. A nested scroller that is not a region has to reset as well, and is not measured. Wide content in a `Full` scrolls the region sideways by design; the rules then end at the viewport width.
- One family, element children, two widths. Pane and Card are designed, not built.
- Left edges are distances from a probe at the panel's edge; right edges use `pinnedRight` at the widest width. The harness has no edge-to-edge invariant.
- The header, body and footer are three regions with equal distances. They agree on the left; with a classic scrollbar the body's right edges move in by its width and the bars' do not.

Screenshots caught what the geometry check could not, twice: the first build drew a body of zero height, and under lines a row inside an `Inset` is not drawn (every measured x was still right). Geometry assertions here are about x only; each exhibit was also looked at (`exhibit-shot.ts --id surface-parts/<name>`).

### What to count after the pilot

| Count | Reads as |
|---|---|
| Local parts declared in the app | More than 4, or two alike: a part is missing |
| `Full` uses per surface | More than 2: a part is missing |
| Props or variants added to a part during the pilot | More than one on any part: wrong cut |
| Lint exemptions left in the app | Target 0; each one listed with its reason |
| Parts found stepping out of a box that did not reset | Any: a padder or scroller escaped the reset |
| `Stack gap` uses left, and distinct steps per part | Decides whether gap joins the ban |
| Review rounds per screen | Was 3-4; target 1 |
| Screens neutral / improved / worse | The user's call, from before/after pairs |
| Fidelity eval, arm A against B | Once that harness exists |

## As implemented: step 1 (2026-11-30, task-1795993089-bc3gol)

"Build the parts, change no app." What exists, what each proof measured, and what did not come out as designed. Where this section and the sections above disagree, this one is what is on main.

### What was built

| Piece | Where | Notes |
|---|---|---|
| The mechanism: pad and step out | `primitives/css/surface-parts/web/internal/parts.css` | The lines mechanism and its comparison exhibits are deleted; the measurements above are the record |
| The reset | `ui-kit/web/theme/app.css`: the 111 `@utility` blocks that pad on the inline axis by more than zero (the ramp, the role paddings, every `rail-*`, `cp-*`, `menu-field`) declare `--part-out-fill: 0px; --part-out-edge: 0px`, in the block that pads. `part-reset` on scrollers and clips (`Scroll`, `Clip` x / both, `ScrollArea`'s viewport, `OverlayPanel`'s scrolling body, the sidebar's content) and on layout primitives whose cells do not span them (a row `Stack`, so `Cluster` and `Inline`; `Line`; `Grid`; `Center`) | The doc counted 80 utilities; a scan of declarations finds 115, four of them zero padders (`p-none`, …) that reset nothing. A one-sided padder resets both sides. The check `surface-parts:padders-reset` fails on a padding block without the reset |
| Surfaces | `Part.Pane` (toolbar 0..n, footer 0..n, layout `flow` / `reading` / `fill`), `Part.Panel` (header, toolbar 0..n, footer 0..n), `Part.Card` (title, actions, collapsible, media, toolbar, footer) | v1.1's "same bars on every surface". `lead` and `search` are gone |
| Content parts | `Part.Section`, `Rows` / `Row`, `Disclosure`, `Facts`, `Rule`, `Full`, `Strip`, `State`, `Callout`, `Option`, `Timeline` | v1.1's list. 15 exported members, 37 props beside `children`, none a spacing prop or `className` |
| The `label` edge | `Rows lead`, `Disclosure`, `Timeline` publish it; `surface-parts/label-edge` measures it | Requirement 1 of "What I would require" |
| Proof exhibits | 15 under `surface-parts/` (below) plus `exhibits/in-surface-parts` (in `plugin-meta/exhibits`) | |
| Recipe exhibits | `surface-parts/recipe-detail`, `-canvas`, `-reading`, `-card-grid`, `-chat`, `-form`; `exhibits/recipe-record-list` | Chat and form are two exhibits. The record list needs the live app, so it lives with a real DataView: the list of exhibits |
| Harness | A vertical invariant `topPack` (a pinned box is asserted against the bar above it); the measurer page now seeds `--document-pad-*`, `--pad-card`, `--measure-reading` | |
| The lint | `surface-parts/no-spacing-in-feature`, its stylesheet half `surface-parts:no-spacing-in-feature-css`, the `local-part` exemption kind, 63 generated debt entries, `surface-parts:debt-only-shrinks` | "The lint" below |

### Departures from the design above

- **One namespace, `Part`.** `Row`, `Card`, `Section` and `Surface` already name other primitives; `Part.Row` cannot be auto-imported by mistake for `css/row`'s `Row`.
- **Pane's slots live in `surface-parts`, not in `primitives/pane`.** `Part.Pane` is the child of a `PaneChrome` left at its default inset. `PaneChrome` is untouched; whether its `inset` prop goes and `Part.Pane` moves in is the Tasks pilot's call.
- **A pane and a panel scroll their body, not themselves.** The first build pinned the bars as sticky children of the pane's scroller. A plain `<Sticky>` child of the body then pinned under the toolbar, at an offset only JavaScript could know. Now the bars are fixed around a `Scroll` and a sticky child pins directly under them. The cost: `Part.Pane`'s scroller is nested inside `PaneChrome`'s `PaneScroll`, which then never scrolls. Open question 1 below.
- **Three registered lengths, two of them reset.** `--part-out-fill` and `--part-out-edge` are `@property` lengths (inherited, initial 0), so the reading layout can state its distance in container units once, on the region, and "no region" reads as 0 with no fallback. A third, `--part-owed`, carries what a follower still owes through a `fill` body and a Full; padders do not reset it.
- **A Full does not publish "rail 0, owed = the text distance".** It sets every rail variable to `initial` and `--pane-inset` to the distance it stepped out by: the exact state of a pane body today, which the DataView is known to work in. Publishing rail 0 / owed X made `rail-band` and `rail-text-indent` inside a follower pay twice; publishing in the owe topology (rail X, owed X) made a direct `rail-bleed` child overhang the Full.
- **Bars reserve the body's scrollbar gutter** (`scrollbar-gutter: stable` on both). This is the answer to "with a classic scrollbar the body's right edges move in and the bars' do not". A `fill` pane reserves none, in the body or the bars: a canvas never scrolls, and a pane today reserves none.
- **The reset is wider than "padders and scrollers".** The claim above, that a part can only step out of the region that declared the distances, was false as first built: a part in a row's cell or a grid's cell stepped out over its neighbours. The row and grid primitives now reset too. What still does not reset is listed under "What does not hold".
- **Actions go through `RowActions`** (`pin={null} alwaysVisible`): the existing `row-actions/no-raw-actions-slot` rule requires it of any `actions` prop.

### What each proof measured

All under `./equin check layout-geometry` unless said otherwise. Distances are px from the surface's edge at the default density: panel 4 / 12, pane 0 / 16, card 4 / 12.

| Claim | Exhibit | Result |
|---|---|---|
| The rail's three traps | `traps` | Hold, start and end edges. Under an `Inset`, a Rule and a Row start and end at its content edges with no hand-added class |
| Wrappers and padders between a region and a part | `wrappers` | All 19 assertions hold, no known misses: `display: contents`, a plain `Stack`, `Inset`, a start-only `pl-lg`, an old `rail-md` region, a `rail-follow` band, a row `Stack`'s cell, a `Grid`'s cell |
| The `label` edge | `label-edge` | Rows with and without an icon share one label edge; a Disclosure's body and a Rule inside it start on its label; a Timeline item's body starts under its title |
| A nested scroller that is not a region | `nested-scroller` | `Scroll` y, `Scroll` both and base-ui `ScrollArea`: a Row and a Rule start at the scroller's content edge and end at its end edge. No clipping, no sideways scroll |
| Wide content in a Full | `wide-full` | The Full's box and the Rule after it end on the surface's edge, in a panel and in a pane. The wide content overflows the Full: the panel body scrolls sideways, the pane body cuts it |
| A classic scrollbar | `classic-scrollbar` | With a 12px page-drawn scrollbar the body's edge is 12px in, and the bars' content ends where the body's text ends, in a scrolling panel and in a short one |
| Sticky children | `sticky`, `sticky-text` | A plain `<Sticky>` pins directly under one toolbar (36px) and under two (72px) with the body scrolled to its end, on `text`. Edge to edge only through the old `rail-bleed` |
| Virtualized rows | `virtual-rows`, `virtual-rows-scrolled` | 400 rows in `VirtualRows`: fill at 0, text at 16, row box to the far edge, at the top and scrolled to the end |
| Rail compatibility, on `text` | `region-pane-flow`, `region-pane-reading`, `region-panel`, `region-card` | The harness's own child kit (bare input, button, text, a `display: contents` wrapper, a `rail-follow` follower, a `rail-bleed` row) lands on the published rail in each body; both of the harness's falsifications bite |
| Rail compatibility, on `edge` | `rail-on-edge` | In a Full and in a `fill` body a follower's content is on `text` (16), a bleed cancels nothing, loose content is on `edge`. A Full under a padder owes nothing; a Full in a `fill` body keeps the pane's inset; a Full in a card puts a follower back on the card's text edge |
| The real DataView and `Loading` | `exhibits/in-surface-parts`, measured by `plugin-meta/exhibits/e2e/surface-parts-compat.ts` on a build | List and table views: the row's text, the skeleton's label and the row's end are at the same distance from the pane's edge as in a bare pane body, in `fill`, on `text` and in a Full (within 0.5px) |
| Recipes | six `recipe-*` exhibits | Each asserts its own edges (a Facts list on `text`, a canvas filling the pane's width and height, a Rule and a Full reaching the edge of a reading pane, a card's media / rule / row / text at +1 / +1 / +5 / +13px) |

**The proofs have teeth.** With the utilities' reset, the stable gutter and the Full's owed distance disabled together, `traps` (4 assertions), `wrappers` (10), `nested-scroller` (24), `classic-scrollbar` (16) and `rail-on-edge` (12) fail. That run was by hand and predates the review fixes; the suite carries no such falsification of its own.

**No app pixel changed.** The app.css edit adds two custom properties per utility and nothing reads them outside a part; `part-reset` declares the same two. Home, Settings and the Agent Manager were captured on main and on the final build at 1400x900 and are identical apart from live counts (ba-1795998714-xel5ni, ba-1795998721-kbdewc, ba-1795998731-352k3n).

### What the proofs found

- **A row that is a `<button>` shrank to its label** wherever its parent was not a stretching flex column (a plain block wrapper, a windowed row's positioned box). The row now states its width.
- **A real DataView cannot run in the bare measurer page** (its view types are slot contributions, its views a config). The rail classes it is built from are measured there; the component itself is an app exhibit measured by an e2e script. That script runs on a build, not under `layout-geometry`. The exhibit reuses an existing DataView (Debug's list of exhibits): a DataView of its own would have added two entries to Settings → Config, a change to a main app.
- **The measurer page lacked tokens** the parts read (`--document-pad-x`, `--pad-card`, every colour). A `border: 1px solid var(--border)` vanished with the missing colour and took its 1px along, so every hairline now states width and style apart from colour.
- **A DataView on `text` has a toolbar band as wide as the text column.** Its sticky mask stops at `text`, so rows scrolling under it show in the gutter. A DataView belongs in a `fill` body or a Full; nothing refuses the other placement.

### What does not hold, or is not closed

1. **No part pins.** A sticky band that masks edge to edge is in no part. Three of the twenty panes below need one.
2. **The reset has holes.** A part still steps out of the wrong box under padding written in raw CSS (a plugin's own `.css`, a `style` object, a primitive's internal class), under an inline margin, inside a `max-width` column, and beside a side border. The lint refuses the first, the second and margins in feature code; nothing measures a part overhanging a primitive's own box at runtime. This is the mechanism's real boundary: "every box whose content edge is not the region's must reset", held by a closed set of utilities and primitives, not by construction.
3. **A Row under a padder has no inline padding**: its text stays level with the loose text beside it and its hover fill hugs the text.
4. **A pane body cuts wide content in a Full** (`overflow-x: hidden`). A wide table has to go through `data-table`'s own sideways path.
5. **`reading` makes the body's scroller an inline-size container**, which is also the containing block of an un-portaled `position: fixed` descendant.
6. **Right-to-left is not measured.** The mechanism uses logical properties throughout; the exhibits are left-to-right only.
7. **Vertical rhythm is a skin value per surface** (`--part-gap`: pane `md`, card `sm`, panel 0). In a panel a Timeline directly after a Rule has no space above it. This is the latent "rhythm between sections" question.

### The lint

Built as the "Enforcement" section describes, with these specifics.

- **`surface-parts/no-spacing-in-feature`** (ESLint, a class rule): a padding class of any value, a margin class (`mx-auto` and the `my-flow-*` roles included), `space-x/y-*`, `rail-*`, `<Inset>`, `insetClass()` / `railClass()`, a `padding*` / `margin*` key in a `style` object. `gap` stays.
- **`surface-parts:no-spacing-in-feature-css`** (a check): a plugin's own `.css` declares no padding or margin.
- **Scope is inverted**: `plugins/primitives` and `plugins/ui` exempt themselves in their own `exempt/index.ts`. The rule names no consumer.
- **`kind: "local-part"`** is a third exemption kind in `tooling/exempt`, carrying the part's name (`part`). `./equin exempt list --local-parts` is the census the promotion rule reads. None is declared yet.
- **Debt is per app, not per file.** 452 `.tsx` files and 55 stylesheets violate today (the doc estimated about 420 files). One `kind: "debt"` entry per unit covers the unit's whole directory: 63 units (a top-level plugin, or a direct child of the `apps`, `infra`, `framework`, `network`, `integrations`, `media`, `music`, `companions`, `plugin-meta`, `fields` and `layouts` umbrellas), all naming task-1795999952-4462c1. Per-file entries would have blocked every new file in an unmigrated app while the parts are not yet piloted; per-app entries make the ban mean something exactly where an app has been migrated.
- **`surface-parts:debt-only-shrinks`** evaluates every manifest as it was at the merge base with `main` and refuses a `debt` or `sanctioned` entry for these rules that covers something no entry covered there. So an entry may be narrowed (`"."` replaced by the children still unmigrated), moved into a child plugin's manifest, or deleted; never added or widened. A `local-part` is not held, and cannot be abused as a blanket: the manifest schema refuses one that names a directory, and a rule declared sanctioned-only refuses the kind.

What the lint does not close (found by the review of this push):

- **Spellings the rule does not see**: a class that pads without a padding name (the control panel's `cp-*`, `menu-field`, used in feature code today); a spacing prop of a primitive (`<Card padding>`, `<PopoverContent padding>`, `<PaneChrome inset>`); a `style` object not written inline; a class built from a template; `@apply` in a stylesheet. The first two are the real ones: they go when their primitives move onto parts.
- **A per-site `eslint-disable`** of the rule is counted nowhere.
- **A migrated app can keep its entry**: a directory exemption of a lint rule is never reported unused, so "a migration deletes its app's entry" is discipline for the lint half (the stylesheet half is enforced by the check runner).
- **`./equin plugin move` of an app** changes its entry's target, which the ratchet reads as new.
- **A fork merging upstream** is measured against the fork's own `main`, so the merge that brings these entries in is refused there until the fork's `main` has them.

**The consequence to know:** a brand-new app or top-level plugin has no debt entry, so it is linted from its first file and must be built from parts or declare local parts, before the pilots have run.

### Review of the implementation

An independent agent reviewed the first push's diff. What it found and what changed:

| Finding | Change |
|---|---|
| A part stepped out of a row cell, a grid cell, a margin, a `max-width` column: the reset covered padding only | Row `Stack`, `Line`, `Grid` and `Center` reset; two exhibit cases added; the remaining holes are stated, not hidden |
| Zero padders (`p-none`) reset although they inset nothing | They no longer reset; the check ignores them and requires the reset in the block that pads |
| `fill` gave its child an indefinite height, so a tall child grew the region instead of scrolling itself | The region is exactly the scroller's height; the canvas recipe asserts the bottom edge |
| A folding Section clipped its stepped-out rows during the fold | The moving box spans edge to edge |
| Row fills painted `--accent`; radii read `@theme` bridges; the panel skin ignored `--panel-pad` | `--hover-fill` / `--selected-fill`, `var(--radius)`, `--panel-pad` |
| Descendant selectors leaked into nested surfaces | Child chains and a `data-surface` mark |
| Every selectable Row announced as a toggle | Rows use `aria-current`; an Option is a radio |
| Several proofs asserted less than their comments said | Trap 2 and 3 assert end edges; comments corrected where the assertion is weaker |
| Two exhibit DataViews would have appeared in Settings → Config | Removed; the exhibit reuses Debug's list of exhibits |

Not acted on, and still true: `scroll-area.tsx` and `sidebar.tsx` are shadcn-generated files edited by hand; every `Part.Pane` and `Part.Panel` shares one `Scroll` call site, so two in one keep scope stop keeping their scroll offset; a folding Card's toolbar disappears without motion; the reading column's centring is asserted only through the harness kit at 1100px; the "today" stage of the DataView exhibit is a box publishing `--pane-inset`, not a real `PaneChrome` (an `inset="content"` pane is not represented); no exhibit runs inside a real `PaneChrome`; the compat script measures one width after a fixed wait.

### Open questions for the pilots

1. Should `Part.Pane` replace `PaneScroll` rather than nest a scroller inside it (kept scroll offset, floating headers, `VirtualRows`' scroll parent)?
2. Which part pins (a sticky band on `edge`)?
3. The header, bar and Card cuts the twenty panes reject: a header with a second line, a bar that wraps, a footer holding a composer, a Card level and a Card body layout.
4. Rhythm: one `--part-gap` per surface, or a token per part pair?
5. A Row under a padder: no inline padding (today), or pad by the row pad and accept text out of line with its neighbours?
6. Close the reset's holes (a dev-time guard that measures a part against its box, as `useRailGuard` does), or accept them once the lint has removed raw padding from feature code?
7. Classic scrollbars: a permanently reserved gutter in every panel and non-`fill` pane is new behaviour for users who have them. Keep, or reserve only while scrolling?
8. `Part.*` as the public spelling.

### Twenty panes, read in full

Requirement 3 of "What I would require". A separate agent listed every `Pane.define` call site outside Debug, primitives and ui (102), sorted them by path and took every fifth (20, no substitution). Each pane was read down to its leaves and scored against the frozen v1.1 list.

| | Panes | Share |
|---|---|---|
| Fully expressible | 5 | **25%** |
| Expressible only if a part gains a variant | 10 | 50% |
| Needs a local part | 5 | 25% |

**This replaces the 94%.** It fails the 80% kill number set above by a wide margin. The user has since decided there is no coverage bar and that local parts are a normal path, so the number does not stop the pilots; it does say the list is not close to describing the app.

- Four of the five full panes are a header over one DataView. The fifth (Stats) is a dashboard whose 59 hand-written table cells are leaf work.
- No detail, reading, chat or canvas pane was fully expressible.
- One sampled pane (a backup run) belongs to the Debug app though it lives outside `plugins/debug`; without it the split is 5 / 9 / 5 of 19.
- Home was counted as a card grid in the 94%; its body is a hero.

Sample: deploy replay, deploy servers, events source run, file preview, home root, pages tree, plugin-studio compositions and explorer, sonata song peek, website guide and vision, backup run, config detail, all conversations, shell output, conversation, plugin view, stats, decision detail, supervisors spend.

| Misfit | Panes | Reads as |
|---|---|---|
| A header that is not "title + actions": a subtitle or meta line, a page heading in the body, or no header | 7 | Wrong cut of `header`, on Pane and Card. The held-out test found it ("multi-line page header") and v1.1 did not act on it |
| Vertical rhythm no part owns | 7 | Missing rhythm tokens (open above) |
| A bar that wraps, has several lines, is sticky in the body, or is a footer holding cards and an editor | 6 | "Single-line bar" is too narrow; bars do not follow `reading` |
| Floating chrome over the body that is not a Panel: jump button, toasts, scrim, capsule | 4 | Missing: a body overlay slot |
| Card: nesting and level, a body with no inset and bounded scroll, a toned card holding a DataView, placement on `fill` | 4 | Wrong cut of Card; Card has no body layout |
| Alignment on a label outside Rows: a Callout body past its icon, headed lists, guide-rule groups | 4 | `label` exists only inside Rows, Disclosure and Timeline |
| Widths in `reading` that are neither `text` nor `edge`: a column-wide rule, a bleed past the column, a second measure | 4 | Missing edge: the reading column's own boundary |
| A header floating over the body | 3 | `PaneChrome` has `floatingHeader`; the parts dropped it |
| A sticky element against region padding | 3 | Measured here; no part pins |
| One body with two regions, or a layout that changes with state | 2 | Missing: a split body, a layout per state |
| One render slot spanning toolbar, body and footer | 1 | Missing placement for slot items (the app-shell sidebar has the same shape) |
| Timeline items that expand; a Section hint; a body exposing its scroller to follow the bottom | 1 each | Variants and an API gap |
| Hand-written tables and trees, a fake search field, a chart slot with no actions | 4 | Leaf work |
| Device frame, canvas geometry, the website band, the vision scroll scene, a chart bleed | 5 | One-offs or local parts |

Of the 209 places those twenty panes state spacing: a part owns 79 (38%) as the list stands and 15 more (7%) with a variant; a leaf owns 74 (35%, 59 of them the Stats table cells); nothing owns 39 (19%). Counts are by hand, ±10%.

Requirement 2 (a blind score on prototypes made after 2026-11-27) was not run: there is no coverage bar for prototypes any more.

## Revision: 2026-11-30 (task-1796053624-5q9788)

The twenty panes above rejected four cuts: the header, the bars (and what pins), Card, and vertical rhythm. This section is the recut, built in `surface-parts` before the Tasks pilot, and its score on the same twenty panes and on twenty more that nobody had read. Where it disagrees with "As implemented: step 1", this section is what is on main.

### What the twenty panes showed, concretely

A second reading of the same panes kept the shape behind each misfit row (the first kept only the row).

| Cut | Shapes seen (panes) |
|---|---|
| Header | Chrome title only: 7. Chrome title plus a heading in the body: 6, each a title line and one to three more lines (a description and a badge; a badge and a caption; command, description and path; a wrapping run of chips with actions). A title row with a value at its end: 1. Two-line chrome header: 1. No `PaneChrome`: 2. Floating over the body: 3 |
| Bars | A strip of several lines or one that wraps: 4. A hand-written fixed strip with a rule: 3. A footer holding cards and an editor in the reading column: 1. An in-flow row of controls that scrolls away: 4 |
| What pins | A band that must mask edge to edge: the DataView's own (4), a mask cut short by a centred column (2), a band whose scroller's padding showed above it (1) |
| Card | A box nested in a card: 5 (three levels deep in one). A body with no inset: 2. A bounded scroll in a card or box: 5, from 180px to 32rem. A header with a summary at its end: 3. A one-line card with no body: 2 |
| Rhythm | Every step of the ramp is in use. Each role (pane top, section to section, label to content, item to item) spans three to five steps across panes, and none maps to one step. Inside one pane the roles are ordered: section > sub-group > label to content > item. Five panes state rhythm in raw px |

Two readings follow. A header with more lines is the same anatomy with a second line, not a set of variants. And rhythm is not a per-pair fact of the app: the same pair is `sm` in one pane and `xl` in the next, so a token per pair would only move the hand-picking into tokens; what is stable is the order of the roles.

### The revised list

18 members (was 15): `Head`, `Group` and `Pinned` are new. Props beside `children`: 50 (was 37). None is a spacing prop or `className`.

| Cut | Was | Is | Why this and not a variant |
|---|---|---|---|
| **Head** | Card: `title`, `actions`. Section: `label`, `count`, `actions`. Panel: a free `header` node. No heading in a body | One anatomy wherever there is a title: a lead `icon`, the title, a muted `hint` and `actions` at the end of the line, then `meta`: lines under the title line. `Part.Head` (new) is that anatomy as a body part; `Part.Card` takes the same five; `Part.Section` gains `hint`. In a `Head` the lead is as wide as what it holds and the title and meta lines start on one edge beside it | The six body headings, the three card summaries and the Section hint are one shape. A page heading is a body part because the pane header is `PaneChrome`'s one slot and stays so |
| **Bars** | One line, clipped; did not follow `reading` | A strip that does not scroll, content on `text`, hairline on `edge`, in every layout: in a `reading` or `wide` pane the bars keep to the column. Loose content wraps. A block part placed in a bar takes a whole line, so one bar is a multi-line header (`toolbar={<Part.Head … />}`) or a card over a composer. A text field in a bar takes the line's spare room. A bar whose content rendered no DOM is not drawn. No new prop | "Single line" was the wrong definition: what a bar is, is that it does not scroll. Wrapping and stacking are how any line box behaves, so they need no prop |
| **What pins** | Nothing; `rail-bleed` on a `Sticky` | `Part.Pinned`: its box on `edge` and padded back, masking with `--chrome-mask`, pinned at the top of the nearest body. No props | One part, because a band that pins inside the body and a bar are different things: a bar never scrolls, a pinned band scrolls into place. It needs no offset: a body is its own scroller, and the region is a box inside it |
| **Card** | No body layout, no level, always a body | `layout`: `flow` \| `fill` (the pane's words: `fill` pays no inset, for a table, a DataView, code, a tree; a follower band inside pays the card's text distance). `maxHeight`: `sm` \| `md` \| `lg` (12 / 24 / 32rem): the body scrolls inside the card, between its bars, and a `Pinned` pins in it. No children: a one-line card. A card in a card is a well (the level is the nesting; wells and cards alternate). `collapsible` also takes a held `{ open, onOpenChange }` | Level as a prop would be a value feature code picks per site; nesting already says it. `fill` and `maxHeight` are the two body facts the panes stated; a free height would be a spacing prop by another name, so it is three steps |
| **Rhythm** | `--part-gap` per surface; `space-xs` written into four parts | Two steps per surface, both skin: `--part-gap` between the blocks of a body (pane `md`, card `sm`, panel 0) and `--part-gap-tight` inside a group (`xs`): a Section's label and content, the blocks of a Section, a Group or a Disclosure body, a head's lines. `Part.Group` (new, no props) is the unlabelled group. No part states another vertical distance and none takes one as a prop | The roles are ordered inside a pane and unordered across panes, so two ordered steps owned by containers express what is stable. "Closer than" is said with structure (Section, Group), not a number |

Also changed, each from a misfit row or from the scoring below:

| Change | From |
|---|---|
| `Part.Pane overlay`: a layer over the body, between the bars, that does not scroll; pieces are placed with `<Pin>` | Floating chrome that is not a Panel: 4 panes |
| `Part.Pane layout="wide"`: the reading layout at a wide measure (56rem) | A centred column that is not the reading measure: 4 of the first twenty, 3 of the second. Three apps, so promoted by the doc's own rule |
| `Part.Callout icon` (the body is a cell past it); its actions wrap and drop under the text | A callout body past its icon; banners with four or five buttons |
| `Part.State` pads by what the surface did not pay (`--part-owed`), so it stands on `text` in a `fill` body or a Full | Panes that would have switched `layout` per state: 4 of the second twenty |

### Position on the other misfits

| Misfit | Position |
|---|---|
| A header floating over the body (3) | Stays `PaneChrome`'s (`floatingHeader`, `header="card"`). Not a part: it is the pane header, which the parts do not own. A body under one cannot be a `Part.Pane` until question 1 is built |
| Alignment on a label outside Rows (4) | Fixed where it is a head or a callout (the lead is a cell). A static block indented under a label (2 panes) stays open: only `Disclosure` gives the `label` edge, and it folds |
| Widths in `reading` that are neither `text` nor `edge` (4) | `wide` covers the second measure. A column-wide rule is a `Separator` in the body (it lands on `text`). A bleed past the column and a third measure are local |
| One body with two regions (2) | Later. A canvas over a docked, bounded tray was seen once more in the re-score; two sightings in one app |
| A layout per state (2) | `layout` is a prop and may follow state; `State` no longer forces it |
| One render slot spanning toolbar, body and footer (1) | Later, with the sidebar. A slot-fed bar works now (a block inside a slot item's box still takes a line) |
| A toned card holding a DataView (1) | Not built. One sighting; a Callout holds blocks |
| Timeline items that expand (1), a body exposing its scroller (2) | Later; the second is question 1 |
| Hand-written tables, charts | Leaf work, separate tasks (decision 8) |
| Hero and marketing pages, device frames, canvas geometry | Local parts, as decided |

### Open questions 1 to 5 and 8

1. **Should `Part.Pane` replace `PaneScroll`?** Yes, and not in this task. Three things need the pane's one scroller to be `Part.Pane`'s: a floating header, a body that follows its end (two panes: the shell output and the transcript), and a kept scroll offset. Naming the scroller (`keep="part-pane"`) was tried here and removed: two `Part.Pane`s in one keep scope throw, which the exhibit page itself does. Today the scroller is kept by its call site, which holds while a pane has one `Part.Pane`. The change is in `PaneChrome` (a body mode that renders no `PaneScroll` and hands its keep scope and floating header to the part) and it reaches every app's pane, so it belongs with the first pane migrated, the Tasks pilot, where a before/after can show it.
2. **Which part pins?** `Part.Pinned`, above. Bars do not scroll at all.
3. **The header, bar and Card cuts.** Above.
4. **Rhythm: one `--part-gap` per surface, or a token per part pair?** Neither: two ordered steps per surface. Pair tokens are refused by the evidence (no pair maps to one step across panes). The values are today's; which values an app wants is its theme's business and is a visual choice, to be shown as before/after on the pilot's real screens, not decided here.
5. **A Row under a padder.** Unchanged: no inline padding, so its text stays level with the text beside it. The case exists only under a padder that is no part (`Inset`, a `px-*` class), which a migrated screen does not have.
8. **`Part.*` as the public spelling.** Kept. Places is being written against it.

### Built and measured

Under `./equin check layout-geometry`, with step 1's proofs unchanged except `sticky`, which now pins with `Part.Pinned` instead of `rail-bleed`:

| Exhibit | Holds |
|---|---|
| `head` | A Head as a toolbar bar: title and meta on `text`, the meta one tight step under the title. In a body: a 40px lead on `text`, the title and the meta line on one edge 12px past it. On a card: title, meta and body text on the card's `text` |
| `bars` | At 360 and 1100px in a `reading` pane: a card and a composer in one footer bar start where the body's text starts; the card takes a line and the composer is 4px under it; seven chips wrap in the toolbar with nothing cut |
| `sticky` | A `Pinned` band under two toolbars with the body scrolled to its end: 72px down, box at 0, text at 16, to the far edge |
| `card-body` | `fill`: the child 1px in (the border), a follower band's content on the card's `text`. `maxHeight="sm"`: the card is exactly its title bar plus 192px plus its border; a `Pinned` in it spans the card and its text is on `text`. A card in a card: the well on the outer card's `text`, its own text 13px further |
| `rhythm` | Section to section 12, Group after a Section 12, items in a Section 4, in a Group 4, in a card 8 |
| `wide` | At 1100px the text is 102px in (a 896px column); a Rule still reaches both pane edges |
| `state-in-fill` | A State's box at 0 and its text at 16 in a `fill` pane |
| `overlay` | A piece pinned bottom-right is 12px above the footer bar with the body scrolled to its end |

Recipes: `recipe-detail` gains a Head, a Callout icon and a Group; `recipe-chat` is a `reading` pane with a pinned prompt, a bounded card, an overlay and one footer bar holding a card over the composer, which starts on the transcript's text at 480 and 1100px; `recipe-card-grid` gains a head with a hint and a meta line and a one-line card; `recipe-detail-cards` is new: a `wide` pane, a Head over a stack of collapsible Cards (one `fill`, one bounded holding a well, one with no body), the shape of a detail pane built from slot contributions.

**The proofs have teeth.** Six assertions were made wrong by 1px, one per exhibit (`sticky`, `head`, `bars`, `card-body`, `rhythm`, `overlay`): exactly those six failed. That run was by hand.

**Screenshots caught two things the geometry did not**, as in step 1: the named scroller that threw on a second `Part.Pane` (question 1), and a text field that took a whole line of a wrapping bar and pushed Send under it (now it takes the spare room).

**No app pixel changes.** No app on main uses a part, and nothing outside `surface-parts` is edited. For the Places pilot, which is being written against the parts: the API is additive (no prop or member removed or renamed). What an existing call renders differs in these ways: a bar wraps where it used to clip, hides when it holds no DOM, and gives a block part or a text field placed directly in it a line or the spare room; bars in a `reading` pane move from the pane's inset to the column; a card inside a card takes the well's background; a callout's actions wrap and may drop under its text; a `State` gains the surface's inset in a `fill` body or a Full and, centred, fills a `fill` body; a `Section`'s and a `Disclosure`'s inner gaps read `--part-gap-tight` (the same 4px); `Part.Pane`'s scroller sits in one more box (`.part-body`).

### The two scores

Two independent agents, each given only the plugin's doc and source and told to find what does not fit, scored the list as it stood after the recut and before the last five changes (the Head's lead cell, `wide`, a self-hiding bar and slot-fed blocks, wrapping callout actions, a held fold, `State` in `fill`): those changes come from the two reports. Strict rule: a pane is FULL only if every box and distance is owned by a part or a leaf with no part bent.

| | First twenty (in-sample) | Second twenty (held out) |
|---|---|---|
| Fully expressible | 5 | 9 |
| Only if a part gains a variant | 10 | 7 |
| Needs a local part | 5 | 4 |
| Spacing sites: a part owns as-is / with a variant / leaf / nothing | 36% / 15% / 25% / 25% of about 171 | 38% / 7% / 34% / 21% of about 198 |

The second twenty were sampled the same way (every `Pane.define` outside Debug, primitives and ui, sorted by path; the first twenty removed; 20 taken at an even stride) and fixed before the recut was designed. Three of them belong to the Debug app or the exhibit pages though they live outside `plugins/debug`.

**The first twenty did not move: 5 / 10 / 5 before and after.** The five full panes are the same kind as before (four are one DataView or one viewer in a `fill` pane). What changed is the reasons: none of the ten variant panes is held back by a header with a second line, a multi-line bar, a pinning band, a card level or body, or unowned rhythm any more. They are held back by narrower things, listed below. So the recut removed the four wrong cuts and exposed the next layer, and on a strict reading that is not yet a pane that fits.

**Held out: 9 of 20.** Seven of the nine are a DataView alone, a DataView with one bar, or a redirect; two exercise the parts (a detail of Cards built by a section host, and a sub-agent report: a wrapping bar, a bounded collapsible card in a second bar, a `fill` transcript). Without the two website pages, a part or a leaf owns 95% of the spacing sites (59% a part as-is, 10% with a variant, 26% a leaf).

What the last five changes answer, by the scorers' own stated reason, and not re-scored:

| Reason given | Panes | Now |
|---|---|---|
| The Head's lead is fixed at 1rem and `meta` starts under it | account, agent side, supervisors shared | The lead is a cell of its own size. Agent side also needs an editable title |
| One measure only | plugin view, stats, sites index | `wide`. Their own measures (48rem, 56rem, 1180px) become one |
| A callout's actions are one line | config detail | They wrap |
| A card's fold is uncontrolled | backup run | A held state. Its three static indents remain |
| A bar is drawn for a node that renders nothing | config nav | Not drawn when the bar holds no DOM. A bar fed by a render slot still is: the slot's own boxes are in it |
| A slot-wrapped block does not take a line of a bar | conversation | It does. The transcript's other needs remain |
| A State in `fill` lands on the edge | four panes that would switch `layout` per state | It stands on `text` |

### Remaining misfits

By recurrence across both samples. Each is a candidate for the Tasks pilot to confirm or refuse, not a decision.

| Misfit | Panes | Reads as |
|---|---|---|
| Typography inside a Head: the title is always the `title` role and the hint always a caption (a mono command, a title-sized total, an editable title) | 4 | The head owns its type; the slots may need to be neutral |
| A bar that is flush or quiet: no block padding, no hairline (a connected tab strip, a sidebar's footer rows) | 3 | A bar skin, or a second kind of bar |
| The pane's scroller is not reachable (follow the end, jump to it) | 2 | Question 1 |
| Loose controls at the end of a line with no title (a chip row, Reset / Raw, a Launch button); a bare Button in a body stretches | 4 | Missing: an action line. Today a row `Stack` |
| A key at the start and a value at the end; a row of two lines with a lead cell; a static block on the `label` edge | 5 | `Facts`, `Row` and `Option` leave a hole between them |
| `overlay` owns no placement: each `Pin` restates its offset, and the body reserves no room under a floating piece | 2 | The layer needs a skin |
| `Pinned`: no off state, no offset under a floating header, masks pane-wide in a reading column | 2 | Acceptable until a pilot needs one |
| A Rule that abuts a block (a ruled band flush on a table) | 1 | A Rule always keeps the body's step on both sides |
| A header and a rule on the editor's block-content edge | 1 | Local to the page editor |
| Section hosts (`detail-sections`, `section-card`) are primitives not on parts: three sampled panes go through one | 3 | The Tasks pilot's first job: the host becomes a stack of `Part.Card`s, and a contribution must be able to ask for `layout="fill"` |
| `Section` and a Card's head both mean "titled block"; `Group` is a Section without a label | noted by both scorers | Kept: a Section adds no box, a Card does. To watch |
| A custom leaf with its own stylesheet needs a `local-part` exemption though it is no surface shape | 1 | The census will hold leaves |
| Hero, marketing bands, zoom scene, device frame, canvas with a docked tray | 8 | Local parts |
| Unused in the second twenty: `Timeline`, `Option`, `Strip`, `Pinned`, a Card's `media` | | No evidence yet that they earn their place |

Rhythm normalises: where a pane states `lg` or `xl` between sections it becomes the pane's `md`, `md` in a card becomes `sm`, `2xs` and `sm` inside a group become `xs`. That is a visible change on almost every migrated screen, and it is the visual choice the pilots will put to the user as before/after pairs.

### Open for the Tasks pilot

1. `detail-sections` and `section-card` onto `Part.Card` (held fold state, a contribution asking for `fill`), since the task detail is built from them.
2. Question 1: `Part.Pane` as `PaneChrome`'s body scroller.
3. The rhythm values, shown on Tasks' own screens.
4. Whether a Head's title and hint stay typed, and whether an action line is a part.
5. The counts of "What to count after the pilot", in particular props added to a part during the pilot: Card now has eleven.

### Review of this revision

An independent agent reviewed the diff against the merge base. It confirmed the counts (18 members, 50 props, Card 11), the measures, and that no prop or member was removed, renamed or made stricter. What it found and what changed:

| Finding | Change |
|---|---|
| A centred `State` did not centre in a `fill` body (a block, not a flex column) | It is as tall as the body there; `state-centred-in-fill` asserts top and bottom |
| "A bar that rendered nothing is not drawn" was false for a slot-fed bar | The claim is narrowed here and in the plugin doc; the rule is unchanged |
| A callout's body wrapped under its icon in a narrow box | Icon and body are one cell that never wraps; only the actions move |
| A card's level crossed surfaces and portals (a card in a popover opened from a card was a well) | A pane and a panel start the count again |
| `{cond && <List />}` as a card's only child drew an empty padded body | A card with nothing to render is a one-line card |
| A card with `collapsible` and an undefined title hid its body with no trigger | Without a title a card does not fold |
| A one-line card with a toolbar lost the hairline between header and toolbar | Only a card with no body, media or bars is bare, and only its last bar loses the hairline |
| A `State` under a part that pads (a Callout) in a Full would be inset twice | Parts that pad reset what is owed |
| `Part.Head` had no heading semantics | Its title is an `h2` |
| Two exhibit comments claimed more than they assert (that a band stays pinned in a card; that chips wrap) | The comments say what is asserted and what is only seen in the screenshot |
| "Three behaviours differ" for an existing caller undercounted | The list above is the full one |

Not acted on: the bars of a `reading` or `wide` pane are inline-size containers, so an unnamed container query inside a bar resolves against the bar (documented); `recipe-chat` asserts only where its composer starts.

## As implemented: Places pilot (2026-11-30, task-1796053611-fx0d41)

Step 2 of "Migration". Places is built from the parts: its debt entry for `surface-parts/no-spacing-in-feature` is gone and the app is clean under the lint. Where this section and the sections above disagree, this one is what was measured.

**In short.** The lint is satisfied, and nothing moved by more than 12px, but the shared parts absorbed a minority of the app. Three shared parts are used (`Panel`, `Full`, `State`); no content part (`Section`, `Rows`, `Row`, `Facts`, `Rule`, `Callout`, `Disclosure`, `Option`, `Timeline`, `Strip`) and no `Card` or `Pane` fit a single Places site without a visible change. Nine local parts hold the rest, against a threshold of four.

### What was built

| Surface | Before | Now |
|---|---|---|
| Side panel (list or gallery of the preset's places) | `Column` with a hand-padded header line and footer strip | `Part.Panel`: header and footer are its bars, the DataView is in a `Part.Full`, the empty states are `Part.State centred` |
| Page overlay panel | `Column`, a three-line hand-padded header, `rail-x-sm` around its messages | `Part.Panel`: the three lines are one header bar, messages are `Part.State` |
| Place card and Google place card (floating, or drilled into the panel) | `Column` whose props came from `cardColumnProps`; body `p-md`, footer `border-t p-md` | `PlaceCardShell`: a card-skin `Part.Panel` with the hero as `media`, the Maps actions as `footer`, the drill's Back line as `header` |
| Photos panel of a card | header strip, grid `p-xs` | the same shell's `Part.Panel`, the grid in a `Part.Full` |
| Pick bar | `Surface` with `p-sm` | a card-skin `Part.Panel` body in the `Surface` |
| Tag sidebar | `Column inset="sm"` | unchanged (below) |

Sites: the lint reported 61 violations at 44 places in 14 files. A shared part took 16 places, 28 went into local parts. The doc predicted "six parts absorb about 34 of 42".

### The counts

| Count | Value | Reads as |
|---|---|---|
| Local parts declared | **11** | Over the threshold of 4: parts are missing (table below) |
| Props added to a shared part | **4, all on `Part.Panel`**: `media`, `skin`, `keep` (`keep` on `Part.Pane` too), `layout` | More than one on one part: Panel's cut is wrong for a detail card, and it lacked the `fill` body a Card and a Pane have |
| `Part.Full` uses per surface | 1 each on the side panel, the overlay panel, the photos panel; 0 elsewhere | Under the threshold of 2 |
| Lint exemptions left in Places | 0 debt, 0 sanctioned, 9 `local-part` | Target met for debt |
| Per-site disables | 2 of the old `rail/no-adhoc-band`, both in the `FactRow` local part (its rule spans the card's text column on purpose). 0 of the new rule. The 7 band disables Places had are gone | |
| Spellings the lint does not see, left in Places | 1 primitive spacing prop: `Column inset="sm"` on the tag sidebar. 1 `style` padding, inside a declared local part (`PlaceCardHead` pads by `--pad-card`, for which no utility exists). No `cp-*`, `menu-field`, template-built class or cross-file class constant | |
| Parts found stepping out of a box that did not reset | 0 | The three `Full`s are direct children of their region; DataView rows inside them keep the same gutter as on main (measured, 0px) |
| `Stack` / `Cluster` `gap` props left | 55 (2xs 20, xs 13, sm 9, none 9, md 2, lg 2) | Parts absorbed none: `--part-gap` is 0 in a panel, so every card body is still its own `Stack gap` |
| Review rounds | 1 code review, 1 visual check of the pairs, each by an independent agent | Target 1 |

### Local parts, and what each says is missing

All in `places/plugins/places-map/web/parts/`, one file each, declared `kind: "local-part"` in `places/exempt/index.ts`.

| Local part | Sites | Why no shared part fit | Missing from the list |
|---|---|---|---|
| `PlaceCardHead` | 3 | The pin's head stands half on the hero, the name beside it | An overlap of media and body. One-off |
| `TintedNote` | 5 | Washed notes in the app's own accents, padded xs / sm; `Callout` has status tones only and one size (sm / md, bordered) | `Callout`: an accent tone and a compact size. The reviewer judged this one expressible by a variant |
| `FactRow` | 4 | Ruled, 40px rows led by an icon, with rich content and an action; one folds a body out under its text | A ruled row with a lead and a trailing action; `Disclosure` with the chevron at the end. `Facts` is label / value only |
| `PhotoMasonry` | 2 | Two flowing columns of photos at their own shape | A masonry. One-off |
| `MediaPill` | 3 | A caption pill on a photo | Leaf work: a `Badge` look |
| `ResultRow` | 3 | A multi-line row lit by a hover linked with a map pin, holding its own controls | The multi-line row the held-out test and the twenty panes both asked for |
| `FoldLine` | 3 | A fold's button drawn as a title line or a bordered summary, outside any list of rows | A fold trigger that is not a region row. Weak: it is a padded button |
| `FilterBox` | 5 | A sunken box of chip rows where a chip group is a drop target | A chip group / drop zone. One-off |
| `MenuNote` | 1 | Content handed to another plugin's dropdown, which is not a region | Nothing in the list: it goes when menus are Panels |
| `ChipRail` | 1 | The phone's floating chips on the map, under the DataView's search pill: on no surface, under a band whose height is only known measured | Floating chrome over a canvas as a surface; `Part.Strip` is the same line inside a region |
| `PickBarFrame` | 1 | The pick bar floats on the map and, on a phone, is pushed down by the measured height of the chips: an offset in px no part states | Floating chrome over a canvas as a surface, as for `ChipRail` |

Two alike across apps would be `ResultRow` and `FactRow` (both "a row that is not one line of text"): the same shape the first twenty panes named.

### What the shared parts needed

| Change | Screen that needed it | Why |
|---|---|---|
| `Part.Panel` `media` | Place card | The hero is edge to edge at the top of the scrolling body. In the region it would sit under the body's block padding; `Card` has `media` but does not scroll |
| `Part.Panel` `skin: "menu" \| "card"` | Place card, pick bar | The panel skin pads the body by the panel pad (4px) and its bars by 4px: right for a menu, 8px short on each side of a card's body and footer. `card` gives a panel the `Part.Card` distances and its footer the card pad |
| `Part.Panel` `layout: "flow" \| "fill"` | Side panel list | A `Full` in a panel still has the panel pad above and under it, so the list sat 4px lower and the panel grew 8px. `fill` is the body a Card and a Pane already have: no inset on either axis, the one child keeps its own gutter. The list is back on main's pixels |
| Card skin: header bar pads `2xs` on both axes, no minimum height | Drilled card | A bar is 37px with a 28px control and puts its content on the text edge; main's Back line was 33px with the button's box 2px from the edge, so its label was on the card's text edge. The 4px pushed the card's last visible line under the footer, and the usual inset stood the label 10px further in than the body (found by the third eye check). A card-skin header is the way back (one quiet button), not a toolbar |
| `keep` on `Part.Pane` and `Part.Panel`, stamped by the build (`scroll/vite`) | Side panel, cards | Every panel shared the one `<Scroll>` call site in `parts.tsx`: two panels on a screen stopped keeping their scroll across a reload, and one panel's offset could be restored into another. The stamp now names a surface by where it is written. Found by the review |
| Recipe exhibit `surface-parts/recipe-floating-card` | | Measures the media on `edge` and flush with the top, the body one card pad under it, the footer on the same text edge |

### Visual result

Captured on main and on the build at 1400x900 with `places-map/e2e/surface-shots.ts`, which also records the box of every text and control off the map; the two sets are diffed by number, not by eye. Main is at the 2026-11-30 recut of the parts (e372d7d08c), which changed no Places pixel: no Places surface used a part before this pilot.

| State | Pair | Result |
|---|---|---|
| Floating place card | ba-1796386865-j1mlcs | Identical |
| Card drilled into the panel | ba-1796386861-mxhxob | Identical |
| Card scrolled to facts and footer | ba-1796386862-hoy2y2 | Identical |
| Tag picker popover | ba-1796386863-pmu61d | Identical |
| Photos panel | ba-1796386864-qdhgqx | Back button and title 4px further in |
| Side panel, list and gallery | ba-1796386856-zsb4q9, ba-1796386857-jxdcmz | Header controls 8px further in on each side; footer text 4px further in; rows and cards on the same pixels |
| Short list, tag filter box | ba-1796386866-kx5os9 | The same; filter box and sidebar identical |
| Tag sidebar, folded and unfolded | ba-1796386867-90op57, ba-1796387187-mtz2e0 | Sidebar identical; the side panel as above |
| Search results in the side panel, a Google result and no match | ba-1796386859-ob6d54, ba-1796386858-nzfvlr | Header title 8px further in, Clear 8px further in; results on the same pixels |
| None of the places in view | ba-1796386860-p1e374 | Message 16px higher and on one line where it took two, its actions 60px higher, the panel 60px shorter: main padded this state by 12px and 16px by hand, a State in a panel stands 12px from the bars |
| Pick bar | ba-1796386869-uqeglc | 8px taller and 4px wider on each side, its content on the same line |
| Page overlay panel | ba-1796386870-mtvc77 | Rows identical; header 4px higher and 4px further in; footer 4px lower and 4px further in |
| Page overlay, page missing | ba-1796386871-e6ww42 | Header as above; message 4px further in |
| Phone (390x844): map, chips, the list's sheet at its peek, half and raised | ba-1796386872-0e6uys, ba-1796386873-4uv4uz, ba-1796386874-9484wv | The sheet's In view / All chips 8px further in (the same header rule); search pill, chips, grabber and rows identical |
| Phone: a place's card in the sheet, as it opens, raised, at its facts | ba-1796386875-c8wsnn, ba-1796386876-o7wh2w, ba-1796386877-50pqhk | Identical |
| Phone: tag filter sheet | ba-1796386878-8ued53 | Identical |

Every shift comes from one of three rules of the Panel skin: a bar's content is on the body's text edge (12px) where Places had 2, 4 or 8px; a bar pads 4px on the block axis; a `State` in a flow body stands 12px from the bars. These pairs are against main of 2026-12-04, which changed Places four times during the pilot and was carried into the migrated files each time: the phone layout (88831530bc: a full-screen map under a search pill and chips, one sheet for the list and the card), search results in the side panel (73930e5388), the held-spot form of the pick bar, and photo strips on Google results (f72c340e02). Two local parts come from that code: `ChipRail` (the phone's floating chips on the map) and `PickBarFrame` (the pick bar's floating card under a measured top offset). Earlier sets, on earlier mains, showed the same desktop shifts; the search pair of the first set (ba-1796060456-aokzfe) showed the popover scrolled 9px sideways on the build side, a bug of the shared popover that was on main too (fixed there by 9a469e60cb), first reported here as identical and caught by the user. Not captured: the hours row unfolded, the tag row menu's note, a page place's card (the same shell as the other cards), the phone card at the sheet's full rest, the Ask thread (its history row moved into the new search page), the phone's search page, page overlay and held-spot bar, the transcript's picks list.

In the first sets (not these) the toolbar over the map sat 17 to 31px further right on the build side of every pair: it is anchored to the right and the status chip beside it was narrower at capture time (a dot, where main showed a count). Not a change of this pilot.

A second independent agent looked at the fourteen pairs of the set before the two fixes by eye, zoomed on every edge, without being told the measurements. It agrees with the table but for two things: it read the scrolled card as identical where the Back bar does move (10px in, 4px taller, confirmed on a zoomed crop), and it adds that in the drilled card the 4px taller Back bar pushes the body down, so the last visible line (the address) is cut by the footer where it showed whole, and that the empty state is 4px tighter above and under while the filled list is 4px looser.

An independent agent looked at the first set of pairs and found three regressions, all fixed before these: an empty state pushed 12px down by `State centred` in a panel that hugs its content (now a plain State), a pick bar cramped by the menu skin (now the card skin), and page rows 4px shorter after a 2px padding was dropped (restored, in `ResultRow`).

### Evidence on the open questions

1. **`Part.Pane` or `PaneScroll`.** None: the Places pane is one full-bleed DataView and states no inset, so nothing became a `Part.Pane`.
2. **Which part pins.** None.
3. **Header, bar and Card cuts.** The most evidence.
   - A header of three lines works as one bar holding a `Stack`, but takes the bar's 4px block padding (it had 8 / 4).
   - A bar does not stretch its content: 7 of 9 bar contents had to be wrapped in `<Fill>` to span the bar. The bar should do it.
   - A card's footer needs the card pad; the skin was added for it.
   - A one-line floating bar (the pick bar) has no surface: it is a Panel body, so it is a scroller with a reserved gutter for one line.
   - A panel whose body is one DataView wants Pane's `fill`: `Full` in a padded body leaves 4px above and under the list.
4. **Rhythm.** A panel's `--part-gap` is 0, so each card body is a `Stack gap="lg"` of its own and a head a `Stack gap="2xs"`. One value per surface did not describe a single body here.
5. **A Row under a padder.** None: no `Part.Row` is used.
6. **The reset's holes.** None hit. The one raw padding is inside a local part, in a media block that holds no part.
7. **Classic scrollbars.** Not measured. Every Places panel now reserves the gutter, the pick bar included.
8. **`Part.*` as the spelling.** It cost one thing: the build stamp that names a scroller by its call site matched an imported identifier and had to learn `<Part.Panel>`.

Not asked, and found: a `Part.State` given a bare string draws it at the inherited size, larger than `Placeholder`'s body text; the two messages here wrap their text in `<Text variant="body">`. A State should own its text style.

### Against the 2026-11-30 recut

The pilot was written against step 1's list and rebased onto the recut; it uses none of the new members. Read against them, not built: the page overlay's header (icon, title, a link at the end, a line of counts under it) is the `Part.Head` anatomy and could be `header={<Part.Head … />}`, at the cost of the head's own type and gaps (a visible change); the cards' bodies are `Stack gap="lg"` where `Part.Group` and the two rhythm steps would give 0 and 4px in a panel, so the rhythm recut does not reach a card-skin panel. `Part.Pinned`, Card `layout` / `maxHeight`, Pane `overlay` and `wide` have no site in Places. No local part is replaced by a new member.

### Review of the implementation

An independent agent reviewed the diff. Acted on: the shared scroll site (above); the card head padded by `space-md` while the body under it is on `--pad-card` (now the same token); a `min-h-15` standing in for the 2px it replaced (removed; the 2px is in the `ResultRow` local part); the photos header not spanning its bar; the exhibit asserting less than its comment. Not acted on, and still true: the pick bar is a scroller; the head of a place card lives in the panel's `media` with its text, which bends that slot; `TintedNote`, `FoldLine`, `MediaPill` and `MenuNote` are thin.

## As implemented: Tasks pilot (2026-12-04, task-1796392034-nbkyoz)

The second pilot, surfaces only (decision D2 = A, "The Tasks pilot under B" in [`2026-12-01-global-surface-parts-keep-or-cut.md`](2026-12-01-global-surface-parts-keep-or-cut.md)). Tasks' panes are `Part.Pane`s, and `section-card` (so `detail-sections`, so the detail panes of about nine apps) draws a `Part.Card`. Content inside panes and cards is as it was written; the content parts are frozen (D1). Where this section and the sections above disagree, this one is what was measured.

**In short.** Both surfaces carry real screens now and no screen moved. That took making the Card's look the section card's look (its own had no user) and moving every distance, height, radius and fill of the two surfaces into a token group an app theme can override (D3). `Part.Pane` replaces the pane's scroller without loss. What the pilot did not buy is clean feature code: the surfaces took 9 of Tasks' 46 spacing statements; the other 37 are content, which waits on the frozen parts.

### What was built

| Piece | Before | Now |
|---|---|---|
| Token group `ui/tokens/surface-parts` (new) | A pane's and a card's distances were written in `parts.css` from density tokens | 21 tokens (`--part-pane-*`, `--part-card-*`): insets, gaps, bar heights, the card's head height, head rule, radius, fill, well fill, border, border width, shadow. Defaults are what real screens drew. Editable in the theme customizer ("Surface parts") |
| `Part.Card` | Its own head (36px bar, 12px inset, a hairline under the head); used by no screen | The head is the app's `SectionHeaderRow` (the row the section card always had: hover fill, focus ring, lead chevron, warm-up of the body on hover). Defaults: 16px inset, 44px head, no head rule, 16px under the body |
| `section-card`, `card` variant | `Card` chrome + `SectionHeaderRow` + `CollapsibleContent`, with `py-sm px-lg`, `rail-x-lg pb-lg` written in the file | A `Part.Card`. The file holds the fold state (kept per title) and states no spacing. `className` prop removed (no caller used it) |
| `section-card`, `inspector` variant (Sonata) | Same file, same header expression | Unchanged, and not a card (below) |
| `PaneChrome` | `inset`: `chrome` \| `content` \| `document`; always one `PaneScroll` | A fourth value, `inset="part"`: no `PaneScroll`, the child `Part.Pane` is the body's scroller. A type error with `floatingHeader` or `header="card"` |
| Tasks' panes: task list, task detail, automations list and detail, decisions inbox list and detail, supervisors list, role, all supervisors, spend (10 panes) | Default `PaneChrome` and a hand-written `rail-lg` wrapper around each body (9 of them) | `<PaneChrome inset="part">` + `<Part.Pane layout="flow">` for content, `layout="fill"` for a list and for a loading / error / missing state. The 9 wrappers are gone |
| Not switched | The decisions tray pane beside a conversation (`inset="document"`) and the attempt pane (`rail-sm rail-rows`) | As they were (below: "What a token could not express") |

### The counts

| Count | Value | Reads as |
|---|---|---|
| Props added to `Part.Pane` | **0** | Passes (limit 1). One new value on `PaneChrome`'s existing `inset` prop |
| Props added to `Part.Card` | **1**: `ref` (the outer element, for `detail-sections`' scroll-into-view) | Passes (limit 1) |
| Local parts declared | 0 | Nothing was moved into an exempt file |
| Spacing statements in Tasks (lint messages with the debt entry removed) | 46 before, **37 left**, in 14 files; plus 7 declarations in one stylesheet (`spend.css`), untouched | The surfaces removed the 9 body wrappers and nothing else. No bar strip existed to remove: Tasks' panes have no toolbar or footer of their own (the decisions inbox's submit bar is a floating overlay inside its DataView) |
| The 37 left | All content inside a pane or a card: a row's or a note's own padding, a nested list's indent. None restates the pane's or the card's inset | A narrower rule ("no surface distances in feature code") would pass all 37 |
| Exemptions left in Tasks | 2 `debt` entries, narrowed from the whole app to those 14 files and the one stylesheet. The rest of the app (about 200 web files) is now linted | Not clean, so the entry is narrowed, not removed |
| `Part.Full` uses | 0 | A list pane is `layout="fill"` |
| `rail-*` / `<Inset>` in the migrated pane files | 0 | |
| Spellings the lint does not see, left in Tasks | 5 `<Card padding>` (3 files), 1 popover `padding`, 1 `<PaneChrome inset="document">` (tray), 10 `<PaneChrome inset="part">` (not a distance), `defineDetailSections({ inset: "none" })` (task detail: the pane pays the inset now) | |
| Other apps' pane scrollers | Untouched | `inset="part"` is used by Tasks only |
| Review rounds | 1 code review, 1 visual check of the pairs, each by an independent agent | |

### What a token could not express

The main finding for the next design step. Each is a difference between two real screens that is not a number or a fill:

1. **The inspector chrome is not a card.** Sonata's sections put the chevron at the far end of the row, show open or shut by the title's tone, have no frame and no gap. That is another anatomy. It stays `section-card`'s `inspector` variant, in the same file, sharing nothing with `Part.Card` but the header row.
2. **Two panes of one app want two insets.** Every Tasks pane is 16px on all sides, except the decisions tray (16 inline, 12 block: `inset="document"`) and the attempt pane (8px, rows on the edge). One `--part-pane-*` set per theme scope cannot hold both, and a pane is not a theme scope. Left as written. Either the two join the 16px look (a visible change, the user's call), or a pane needs a closed `density` (not a free inset).
3. **A state pays its own edge.** `Loading`, `Placeholder`, the error block and `PaneMessage` follow the rail and pad themselves, so in a `flow` pane they would be inset twice. Each pane therefore renders `layout="fill"` around a state and `layout="flow"` around content: structure, written as 12 `fill` panes beside 9 `flow` ones. With `Part.State` frozen this is the honest spelling; a pane that owned its states would remove it.
4. **A card's body rhythm.** `Part.Card` spaces its direct children by the card gap; a section's body is arbitrary content with its own rhythm. `section-card` wraps the body in one box, so the token `partCardGap` does nothing there. A gap token only means something once content is parts.
5. **Type.** The Card's title is the row's (body, semibold). The type-scale rule forbids a per-component type token, so an app that wants another title picks another row variant, which `Part.Card` does not offer. No app asked.
6. **A floating or card header over a `Part.Pane`.** Not built: the part does not hold the pane's header. No Tasks pane has one; the website and the prototype viewer do.
7. **A nested section card is a well.** `Part.Card` draws a card in a card with the muted fill and no shadow. The old section card drew two raised cards. No screen nests them today.

Expressed by a token and worth knowing: the Card's old look (12px, 36px head, hairline) is one theme fragment away (`partCardPadX`, `partCardHeadMinH`, `partCardHeadRule`), which is what the `recipe-*` exhibits would need to look as they did; they now show the section-card look.

### Evidence on the open questions

1. **Should `Part.Pane` replace `PaneScroll`. Yes, and nothing broke.** Under `inset="part"` the part's `Scroll` is the only scroller. Checked on the build against main: a scrolled task list, task detail and supervisor role come back at the same offset after a reload; the DataView's toolbar stays pinned while its rows scroll; windowed rows fill the viewport (they find the part's scroller as their scroll parent); `overlay` and `ground` still wrap the body. One cost: the kept offset is now keyed by the `Part.Pane` call site, not by "pane", so each Tasks pane opened at its top once after the change. Not built: `floatingHeader` and `header="card"` (finding 6). Not solved: the pairing is by convention. A branch under `inset="part"` that forgets its `Part.Pane` has no scroller, and a `Part.Pane` under another inset is a double scroller; nothing checks either. The clean fix is for `PaneChrome` to take the part's props itself (`<PaneChrome layout toolbar footer>`), so the pane has one spelling; a context assert is the guard version. **Solved the same day: "Note 2026-12-04: one spelling for a pane on the part", below.**
2. **Which part pins.** None used. The DataView pins its own toolbar inside a `fill` pane.
3. **Header, bar and Card cuts.** The Card's head had to become the existing row, and its body `layout` and level were enough. No pane bar was exercised (no Tasks pane has one).
4. **Rhythm.** Not exercised: a `flow` pane's body here is one child (a stack written by the feature), so `partPaneGap` never applies; see finding 4 for the card.
5. **A Row under a padder.** None: no `Part.Row`.
6. **The reset's holes.** None hit: the DataViews in section cards and in `fill` panes keep the gutter they had (measured, 0px).
7. **Classic scrollbars.** Decided for panes: a pane reserves no gutter (`scrollbar-gutter: auto`), as every pane body before it. Reserving one would have moved every Tasks pane for users with classic scrollbars. Panels still reserve.
8. **`Part.*` as the spelling.** No cost this time.

"Open for the Tasks pilot" (Revision 2026-11-30): 1 done; 2 answered above; 3 not shown (the rhythm values apply to nothing in Tasks); 4 the title stays the row's type, and an action line was not needed; 5 Card has twelve props with `ref`.

### Visual result

Main against the build, 1400x1700, dark, toasts and hints hidden, every scroller at its top (or at a stated offset): 31 screens and 6 scrolled or reloaded states. Capture and diff: `surface-parts/e2e/surface-shots.ts` and `surface-diff.ts` (element boxes), then a pixel comparison of the changed pane, then an independent agent looking at the pairs without the numbers.

**Nothing moved in any main app.** By measurement: outside the sidebar and the top bar, every box that changed position is in a list whose rows differ between main's database and the build's fork (one more conversation row, an unread dot, a plugin that now depends on `surface-parts`), never a surface. The changed pane compared pixel by pixel: task detail scrolled 500px, and the same after a reload, 0 pixels differ; conversation review, page detail, events source detail and run, theme customizer, attempt: 0. Elsewhere what differs is live content (amounts, relative times, status chips, live dots) plus, on some cards, one to three anti-alias pixels at a rounded corner that differ by 1 or 2 levels out of 255 (not visible; cause not traced).

By eye (an independent agent, without the numbers, 38 pairs, with magnified crops of card heads, corners, pane corners and card bottoms on eight apps): "no layout or look change in any of the 38 pairs". It disagreed with the measurement on nothing, and caught three things the numbers had hidden: the spend pane had been captured on a route that does not exist (both sides showed the not-found page, so "0 moved" meant nothing); two scroll tests had scrolled the neighbouring list column, not the migrated pane; and the Debug build detail's bodies and the release detail's Artifact card held different data on the two sides and could not be compared. The first two were recaptured (the capture script now scrolls the scroller under a given point) and are in the list below; the third is not compared.

| Screen | Pair | Result |
|---|---|---|
| Tasks: task list; scrolled then reloaded | ba-1796397396-5mrnf4, ba-1796397397-ogw6kp | Same; toolbar pinned, rows windowed on both |
| Tasks: task detail (long, new, with an attachment) | ba-1796397399-8p357s, ba-1796397400-lgsu7b, ba-1796397402-1myefc | Same |
| Tasks: task detail pane scrolled 500px then reloaded | ba-1796397438-ph9itd | Same pixels in the pane |
| Tasks: automations list and detail | ba-1796397404-h8vo4c, ba-1796397405-6jwxie | Same; "Run now" is disabled on the build (its data) |
| Tasks: decisions inbox; scrolled then reloaded; a decision open and closed | ba-1796397407-inihoh, ba-1796397440-j75j3z, ba-1796397408-0u1w17, ba-1796397410-rtveca | Same; rows with an unread dot are 3px taller on both sides and the dots differ |
| Tasks: supervisors list, a background supervisor, all supervisors, spend | ba-1796397411-9lyt97, ba-1796397413-4bp54v, ba-1796397414-4acvtw, ba-1796397436-8rt6fd | Same; figures differ |
| Deploy: site settings, server detail | ba-1796397416-9fcv1b, ba-1796397418-osqs2i | Same |
| Events: source detail, source run | ba-1796397419-c8pi0j, ba-1796397421-aatux8 | Same |
| Plugin Studio: composition, release, table, plugin view | ba-1796397422-x705k1, ba-1796397424-clnk0q, ba-1796397425-d8eg7c, ba-1796397427-i9d59x | Same frames and heads; the release's Artifact card not compared |
| Settings: account detail, theme customizer | ba-1796397428-yeizl8, ba-1796397430-mxs3kd | Same |
| Agent manager: conversation review | ba-1796397432-oeykgc | Same |
| Sonata: player inspector | ba-1796397433-jeheig | Same (code path not touched) |
| Pages: page detail | ba-1796397435-p05ky6 | Same (no section card drawn) |

Not captured: the Debug app's three screens are captured but not published as pairs (the rule excludes Debug); a section card's fold was checked by script on the build (the Task card folds to its 44px head and back, the head's hover fill, radius and padding read the same values as on main), not as a pair; a supervisor role taller than the window (the role captured fits, so its kept scroll was not exercised); loading, error and missing states of the Tasks panes (not reachable on main without a write); phone width; light theme; a classic-scrollbar system.

The 17 files that import `section-card` or `detail-sections`, and the screen each draws: Deploy site settings and server detail; Events source detail and source run; Pages page detail (no section is contributed today, so no card is drawn); Plugin Studio composition detail, release detail, table detail and plugin view; Sonata player (inspector chrome, a code path this change does not touch); Settings account detail and theme customizer; the conversation review pane; Tasks task detail; and, in the Debug app, backup run, build detail and MCP tool detail.

### Review of the implementation

An independent agent reviewed the diff against the merge base. Acted on: the `inset="part"` guard was a runtime throw labelled as no flaw (now a type error: the props union has no spelling for it with a floating or card header); a one-line section card claimed a kept fold key it never used (split into its own component); three stale comments and two false doc lines; history in the exemption manifest. Recorded, not changed: the pane/part pairing by convention (question 1); a nested section card drawn as a well (finding 7); `.part-surface { min-height: 0 }` now applies to section cards, which could let one shrink under its content in a height-bound flex column (no host does that: the stacks sit in scrollers). Refused by the lint: hoisting the head's `actions` expression out of the two rows (`row-actions/no-raw-actions-slot` follows `actions` only into an `actions` attribute).

## Note 2026-12-04: one spelling for a pane on the part (task-1796407517-u7ohyc)

Decision D6 = A. The Tasks pilot left a pane on the part as two pieces paired by convention (`<PaneChrome inset="part">` and a `<Part.Pane>` child), and each pane switched by hand between `layout="fill"` around a state and `layout="flow"` around its content. Both are gone. Where this note and "As implemented: Tasks pilot" disagree, this note is what is on main.

### The API now

| | Before | Now |
|---|---|---|
| A pane on the part | `<PaneChrome pane={p} inset="part">` + `<Part.Pane layout="flow">…</Part.Pane>` | `<PaneChrome pane={p} layout="flow">…</PaneChrome>`: `PaneChrome` renders the `Part.Pane` itself. `inset="part"` no longer exists |
| A state in place of the body | `<Part.Pane layout="fill"><Loading /></Part.Pane>` in the state's branch, `<Part.Pane layout="flow">` in the content's | `<Part.StandIn><Loading /></Part.StandIn>` where the content would be; the pane states `layout` once |
| Bars | `Part.Pane toolbar / footer` | `PaneChrome toolbar / footer`, passed through (no Tasks pane has one) |

One call site, the automation detail:

```tsx
// before: panes.tsx
<PaneChrome pane={automationDetailPane} inset="part">
  <AutomationDetail automationId={automationId} />
</PaneChrome>
// before: automation-detail.tsx, five branches
return <Part.Pane layout="fill"><PaneMessage><Loading variant="rows" /></PaneMessage></Part.Pane>;
return <Part.Pane layout="flow"><AutomationDetailBody entry={result.data} /></Part.Pane>;

// now: panes.tsx
<PaneChrome pane={automationDetailPane} layout="flow">
  <AutomationDetail automationId={automationId} />
</PaneChrome>
// now: automation-detail.tsx
return <Part.StandIn><PaneMessage><Loading variant="rows" /></PaneMessage></Part.StandIn>;
return <AutomationDetailBody entry={result.data} />;
```

### Which rung each part of the fix reaches

| What could be written wrong | Rung | How |
|---|---|---|
| A pane on the part with no scroller (a branch that forgot its `Part.Pane`) | 1, no spelling | The pane does not write the part: `layout` is a prop of `PaneChrome`, which renders it |
| `layout` with `inset`, `floatingHeader`, `header="card"` or `PaneChrome`'s `overlay`; `toolbar` / `footer` without `layout` | 2, type error | Two signatures of `PaneChrome` (a `PaneScroll` body, a part body). Two overloads and not one union parameter: against the union, TypeScript refuses an object of forwarded props (`{ inset?, header? }`) for having no `layout` |
| A state in the wrong layout | 1, no spelling | A stand-in has no layout: the region's `:has(> .part-stand-in)` rule gives it the `fill` body in every layout |
| A hand-written `<Part.Pane>` in a pane (a second scroller in the pane's own) | 3, lint | `surface-parts/no-part-pane-in-feature`. `Part.Pane` has to stay an export: `PaneChrome` is another plugin and an exhibit's stage has no pane. Those two are the rule's only (sanctioned) exemptions |
| A `Part.StandIn` under an element, or beside content | 4, throws on mount | The stylesheet finds the marker by position, which no prop type states |
| A state not wrapped in a `Part.StandIn` | 5, documented | Nothing sees it. It costs the state the region's block padding on top of its own (16px more above it in a `flow` pane); the pane still scrolls |

The last two rows are what is left. Their cause is finding 3 of the pilot ("a state pays its own edge"), which this change does not remove: `Loading`, `Placeholder` and the error block still follow the rail and pad themselves, so a state still needs another body than content, and something has to say which one is drawn. `Part.StandIn` says it with one marker instead of a second pane, and the wrong layout can no longer be chosen. They go away with the marker once a state stands on `text` like any part (`Part.State`, frozen by D1). Two designs were weighed and not taken: a `standIn` prop on `PaneChrome` (no position rule, but the read moves up into every pane body and the state and the content become two parallel conditions), and a stand-in that registers through context (works at any depth, which is the wrong behaviour: a loading card deep in the content would take the whole pane's inset away).

### Counts

| Count | Value |
|---|---|
| Props added to `Part.Pane` | 0 (it has the six it had) |
| Members added to `Part` | 1: `StandIn`, children only |
| Props added to `PaneChrome` | 3: `layout`, `toolbar`, `footer`; one value removed from `inset` |
| Tasks panes on the new spelling | 10 of 10; hand-written `<Part.Pane>` left in feature code: 0 |
| `fill` / `flow` pairs written per pane | 12 + 9 before, 0 now: 10 `layout` props and 11 `Part.StandIn` |

### Behaviour that changed

- **The kept scroll offset of each Tasks pane resets once more.** The body is kept under the name every pane body has (`pane`, as `PaneScroll`), no longer under the call site of a `Part.Pane`. This is the last time: a pane that moves from `PaneScroll` onto `layout` keeps the same name, so the next apps keep their reader's place.
- Nothing else. The DOM under the pane header is the one the pilot produced, plus a `display: contents` box around a state.

### Visual result

Main against the build, 1400x1000, dark, 26 states of the ten panes: every pane loaded, three scrolled then reloaded, and for the automation, decision, role and spend panes a loading and an error state, plus the missing state of the task, automation, decision and role panes. Loading and error are reached by a new `force` option of `surface-shots.ts`: it puts one cached live read into its loading or failed state in the page only (the query client is read off the React tree), so a pane whose resolve guard already answered draws its own body's state. That is what makes these states comparable on main, which the pilot could not do.

**Nothing moved.** By measurement: the box of every pane part (surface, scroller, region) and the scroller's offset are the same in all 26 states (the script records them now); the only differences are two region heights that follow list length (main's database has more task rows, and one decision differs by a line). Pixel by pixel in the migrated pane: 0 pixels differ in the eight forced loading and error states, the four missing states, and the scrolled-then-reloaded role pane; the loaded panes differ only where data does (amounts, relative times, a status dot, the disabled "Run now" of a fork). By eye (an independent agent, without the numbers, all 26 pairs): "No pair shows a layout or look difference in the pane bodies"; it looked for a 1 to 16px shift and found none.

Pairs, in the order above: ba-1796409646-jv187j ba-1796409648-y53jma (task list; scrolled, reloaded), ba-1796409649-96gemn ba-1796409651-lqy1ie ba-1796409653-bhhueg (task detail; scrolled, reloaded; missing), ba-1796409654-92q469 (automations), ba-1796409656-0lx32h ba-1796409657-qcid5q ba-1796409659-zij6td ba-1796409661-qsj8jm (automation detail; loading; error; missing), ba-1796409662-jbuc2n ba-1796409664-g241e7 (decisions; scrolled, reloaded), ba-1796409665-c3tetq ba-1796409671-lswvyx ba-1796409673-zk2f9t ba-1796409674-57i53o (decision detail; loading; error; missing), ba-1796409676-ywwk02 (supervisors), ba-1796409678-nfbd9k ba-1796409680-w4e6lk ba-1796409681-np2kio ba-1796409683-tn6xya ba-1796409685-zabac7 (role; loading; error; missing; scrolled, reloaded), ba-1796409686-xojv6d (all supervisors), ba-1796409688-qzj3xp ba-1796409689-9msk3e ba-1796409691-dcwzqz (spend; loading; error).

Not compared: a "missing" state drawn by a pane's own body (the resolve guard answers first and draws Not Found, which is what the four missing pairs show; the body's own "no longer exists" branches are reached only in the frame before the guard unmounts the pane); the "unavailable" state (a host with no machine); a pane scrolled to its end; phone width; light theme; a classic-scrollbar system. Seen and not changed, the same on both sides: the decision pane's loading state is a bare "Loading..." on the pane's edge and the role pane's error a bare message there, with no inset and no Retry (their content, written before the parts).

### Review

An independent agent reviewed the diff against the merge base. Applied: the four type-error tests proved nothing (each element lacked `children`, so it failed for that) and now have children; the props union broke a forwarded-props spread, now two signatures; the stand-in's guard missed a stand-in beside content (now thrown) and was labelled as no flaw (it compensates for states paying their own edge); `PaneChrome`'s `overlay` with `layout` was accepted and would have spanned the part's bars (now a type error); a hand-written `Part.Pane` was called harmless in the doc without a measurement (now a lint error); two doc bullets that contradicted each other and one stale comment. Not applied: a `standIn` prop or a context registration in place of the marker (above).

## Rollout batch 1 (2026-12-04, task-1796407547-40hxik)

Decision D6 = A: the pane part goes to the apps, small ones first, surfaces only. This batch is Backup, Build, Events, Review and Settings' config panes. Each pane's body is `<PaneChrome layout>`; content inside is as it was written. Where this note and the sections above disagree about which apps are on the part, this note is what is on main.

**In short.** Twelve panes moved, two were left, no prop was added and no local part was declared. A pane whose body was a list or a full-bleed surface became `layout="fill"` with a one-word change. A pane whose body was a stack of section cards became `layout="flow"`, and its sections' own 16px wrapper went (`defineDetailSections({ inset: "none" })`). One screen state changed: the Events run pane's loading skeleton, which main insets twice.

### Panes

| App | Pane | Before | Now |
|---|---|---|---|
| Events | landing, events list, sources list | default body | `fill` |
| Events | source detail | default body, sections inset 16px by their stack | `flow`, sections `inset: "none"`, error and missing states in a `Part.StandIn` |
| Events | run | an `<Inset x="lg" t="lg">` around the summary, then the sections' own inset | `flow`, summary and sections in one `Stack gap="lg"`, the `<Inset>` gone |
| Review | conversation review | default body (its own tab strip and scroller inside) | `fill` |
| Settings | config index, config list | default body | `fill` |
| Build (Debug) | builds list | default body | `fill` |
| Build (Debug) | build run | sections inset by their stack | `flow`, `inset: "none"` |
| Backup (Debug) | backup run | sections inset by their stack | `flow`, `inset: "none"`, loading state in a `Part.StandIn` |

Left as written, with the reason:

| Pane | Why |
|---|---|
| Backup (Debug): the Backup pane | Its body pads 24px (`py-xl rail-x-xl`) under a max width. The part's `flow` is 16px, and its two width layouts are other widths. A token cannot say it: the app's other pane is 16px (finding 2 of the Tasks pilot, "two panes of one app want two insets") |
| Settings: config detail | `inset="document"`: 16px inline, 12px above and under. `flow` is 16px on every side, so it would move 4px. The same case as Tasks' decisions tray |

Not in this batch, though they are Settings screens (their plugins were not named): the accounts list (a hand-written `rail-lg` wrapper, a `flow` candidate with no change expected), the account detail (`p-xl`, 24px: the Backup case) and the theme customizer (a `px-xl pt-lg` header over a 16px section stack: two insets in one body).

### The counts

| Count | Value |
|---|---|
| Panes moved onto the part | 12 (8 `fill`, 4 `flow`) |
| Panes left | 2, plus 3 Settings panes of other plugins not attempted |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0 |
| Local parts declared | 0 |
| `Part.StandIn` written | 3 (source detail error and missing, backup run loading) |
| Spacing statements removed | 1 (`<Inset>` in the run pane) plus 4 section-stack insets moved to the pane (`inset: "none"`) |
| Debt entries | 5 narrowed from a whole app to files: Events 2 files, Backup 2, Build 5, Review 6, Config 7 (its stylesheet entry is unchanged). Settings' own plugin had none |
| What is left in those files | Content inside a pane or a card (a row's or a banner's own padding, a nested list's indent, `rail-follow` strips above a list), one unmigrated pane body (Backup), two exhibit stages. None is a migrated pane's body inset |
| Kept scroll offset | Kept: a pane body has the same kept name on the part as under `PaneScroll` (the pairing fix), so no reader's place was reset. Checked on the events list, a source detail and the config index (scrolled, reloaded: same offset on both sides) |

### What the batch showed

1. **`fill` is the common case and costs one word.** Eight of twelve panes hold a DataView or a full-height body of their own. Nothing in them changes: no rail is published and `--pane-inset` stays the floor.
2. **A sections pane is `flow` plus `inset: "none"`.** Four panes. The stack's inset option now has two users per value; once every host of `detail-sections` is a pane on the part the option can go.
3. **A hand-padded wrapper around a `rail-follow` child was a double inset.** The run pane wrapped its summary in an `<Inset>`, which pads without publishing a rail, so the loading skeleton inside paid the pane edge again (32px). In a `flow` region it pays nothing. This is the one visible change of the batch and it is the kind the parts exist to remove. Expect it wherever a body pads by hand around a `Loading`.
4. **Two insets in one app is the recurring blocker.** Backup pane, config detail, account detail, theme customizer header, and from the pilot the decisions tray and the attempt pane: six panes that want 24px, 12px or 8px where their app's other panes want 16px. Either they join 16px (a visible change, the user's call, pane by pane) or the part needs a closed density. This batch adds four cases to the two the pilot found.
5. **No state was found unwrapped.** Every pane was read for a state drawn in place of a `flow` body. Sections draw their own states inside their cards, which is not a stand-in.

### Visual result

Main against the build, 1400x1000, dark, toasts and hints hidden: 29 states (every moved pane loaded; scrolled then reloaded for the events list, a source detail, the config index and the review pane; loading and error for the sources list, a source detail, the run pane, the config list and the review pane; a missing source). Loading and error states by `surface-shots.ts`'s `force`.

By measurement: no box moved in a pane body in any state but one. Pixel by pixel, 0 pixels differ in the forced error states, the missing state, the landing pane, the config list and the two reloaded Settings and source-detail states; the other pairs differ only in poster images, skeleton shimmer, relative times and the conversation column beside the review pane. **The one change: the Events run pane while its run is loading.** The six skeleton rows of the summary are 16px wider on each side (32px from the pane edge on main, 16px on the build, level with the cards under them); nothing under them moves.

By eye (an independent agent, without the numbers, all 29 pairs): the same single change, and nothing else in a pane body. It also flagged a small spinner at the bottom right corner of four review pairs on the build only: the page's sync indicator, shown after the capture script unfolds a card on a host that accepts the write (main refuses agents' writes). It is not in the pane.

Not compared: the run pane's error arm (the pane keeps the run as last seen, so a forced error draws the loaded pane on both sides) and the arm where its read answers with no row (16px less above the sections on the build; the resolve guard closes the pane first); a real loading state of the config list (no forced read reached one); Debug's build run pane with one run on both sides (each host has its own runs: the cards stand at the same positions); phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the diff against the merge base: no blocking finding. It confirmed by reading the code the one visible change above and found the unreachable no-row arm; two debt reasons that misdescribed their files and two doc lines were corrected.

### Next batch

Order by what this batch showed: first the apps whose panes are lists or section stacks with a 16px wrapper (Plugin Studio and Deploy: detail panes already drawn by `detail-sections`, so `flow` plus `inset: "none"`), then Settings' accounts list. Before prototypes, file-explorer and mail, the two-insets question (finding 4) needs the user's answer: it will block one pane in almost every app.

## Rollout batch 2 (2026-12-04, task-1796417767-5cei4f)

Decision D6 = A, second batch: Plugin Studio, Deploy, and Settings' accounts screens (the `auth` plugin). Surfaces only, as batch 1: each moved pane's body is `<PaneChrome layout>`, content inside is as it was written. Each app is its own push. Where this note and "Rollout batch 1" disagree about which apps are on the part, this note is what is on main.

**In short.** Eleven panes moved, nine were left, no prop was added and no local part was declared. Nothing moved on screen. Plugin Studio went as batch 1 predicted (lists are `fill`, section stacks are `flow` plus `inset: "none"`). Deploy did not: batch 1 expected `detail-sections` panes at 16px, and five of its eight panes are page columns padded 24px or 12px under a 1180px max width (the sixth left only forwards to one of them), so only its list and its replay pane moved.

### Panes

| App | Pane | Before | Now |
|---|---|---|---|
| Plugin Studio | explorer, graph, compositions list, contributions | default body | `fill` |
| Plugin Studio | composition detail, table detail, release run | default body, sections inset 16px by their stack | `flow`, sections `inset: "none"` |
| Deploy | servers list | default body (a DataView) | `fill` |
| Deploy | session replay | default body (a full-height player) | `fill` |
| Settings (auth) | accounts list | a hand-written `rail-lg` wrapper | `flow`, the `rail-lg` gone |
| Settings (auth) | privileged access | default body (a heading over a DataView) | `fill` |

Left as written, with the measured value:

| Pane | Body inset | Why it is left |
|---|---|---|
| Plugin Studio: Compare | `inset="document"`: 16px inline, 12px above and under | `flow` is 16px on every side: it would move 4px. The config-detail case of batch 1 |
| Plugin Studio: plugin detail (`plugin-meta/plugin-view`, also hosted by the conversation side pane of `active-data/plugin-link`) | its own scroller; header `px-xl pt-xl` (24px) over a 16px section stack, under `max-w-3xl` | Two insets in one body under a max width: the theme-customizer case. Its failed and unavailable states are not centred like its loading one (seen, not changed) |
| Deploy: sites index, site page, Feeds, Activity | `px-xl pb-2xl`: 24px inline, 0 above, 40px under, column `max-w-[1180px]` | 24px, and a measure neither `reading` nor `wide` is |
| Deploy: the old deployment address | a bare `Loading` on the pane edge | It forwards to the site page and draws that page's loading state: it moves with the site page |
| Deploy: server pane, a registered server | `px-md pb-2xl` (12px) around section stacks that add their own 16px: 28px to a card | 12px wrapper; a two-column split of one section slot |
| Deploy: server pane, the add-server form (same pane) | `inset="document"` (16px / 12px) | As Compare |
| Settings (auth): account detail | `p-xl`: 24px | The Backup case of batch 1 |

All but the forwarding pane are the open two-insets decision (D9): none was moved.

### The counts

| Count | Value |
|---|---|
| Panes moved onto the part | 11 (7 `fill`, 4 `flow`): Plugin Studio 7, Deploy 2, auth 2 |
| Panes left | 9: Plugin Studio 2, Deploy 6, auth 1 |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0 |
| Local parts declared | 0 |
| `Part.StandIn` written | 0: no moved `flow` pane draws a state in place of its body (below) |
| Spacing statements removed | 1 (`rail-lg` on the accounts list) plus 3 section-stack insets moved to the pane (`inset: "none"`) |
| Debt entries, before | 3 whole-app entries (`.`): Plugin Studio, Deploy, auth |
| Debt entries, after | the same 3, narrowed to files: Plugin Studio 6, Deploy 23, auth 3. `plugin-meta/plugin-view` keeps its whole-plugin entry (its pane is left) |
| What is left in those files | Plugin Studio: strips above a list, the graph's floating controls, a chip, a log foot: content in a pane. Deploy: the unmigrated page bodies and their headers (9 files), then rows, banners, dialogs, the replay player's bars and two exhibit stages. auth: the unmigrated account pane, a caption's and a heading's `px-md`, a warning box |
| Kept scroll offset | Kept (same kept name). Checked on the explorer: scrolled 500px, reloaded, same offset and same picture on both sides |

The generated reasons said 6, 22 and 2 files; the lint finds 6, 23 and 3. The file lists are what the rule reports with the entry removed, not the generated counts.

### What the batch showed

1. **The prediction for Deploy was wrong, and D9 is why.** Deploy's pages are a centred column at 24px, a third measure beside `reading` and `wide`. Six of Deploy's eight panes wait on D9 or on a pane that does. An app designed as pages, not as panes of cards, does not move at all until the part can say its column.
2. **`flow` replaces a hand-written `rail-lg` wrapper exactly.** The accounts list holds a caption, a warning box and a DataView in a `Stack`; with the wrapper gone and the pane on `flow`, no box moved, the DataView's bands included.
3. **No state was found unwrapped.** The four `flow` panes were read for a state in place of the body: the three section panes draw states inside their cards, and the accounts list draws its failed read as a line above the list. The `fill` panes' states (`Center h-full`, a DataView's own skeleton) need no stand-in.
4. **An entry narrowed to "files that state an inset" barely shrinks where the app pads rows by hand.** Deploy goes from one entry to 23 files; 14 of them are content, which no surface migration removes.

### Visual result

Main against the build, 1400x1000, dark, toasts and hints hidden: 26 states. Every moved pane loaded; loading and read-failed for the explorer, the compositions list, contributions, the servers list and the accounts list (by `surface-shots.ts`'s `force`); a missing composition and a missing visit; the explorer scrolled then reloaded; Compare and the plugin detail (left as written) as controls.

By measurement: **no box moved in any pane in any state.** The differences are data (counts, a host's own extension path, health and notification chips in the app chrome, the replayed page's host name).

By eye (independent agents, without the numbers, 25 pairs): "No pane moved". It flagged one thing: in the missing-composition pair, the "Serving" chip of one list row sat 4px further right on the build. That is not the change: captured eight times a side, it shows on 3 of 8 on the build, 0 of 8 on main, and on 2 of 8 and 3 of 8 on two other worktree builds that do not have this change. The row and its other cells do not move; the list's trailing column is measured before its chip has its final width on a freshly built host. A second independent agent looked at the two replay pairs: "no layout or styling change in the right pane in either pair".

Pairs: ba-1796419243-rs8xz1 ba-1796419500-9h2nws ba-1796419501-upkx6p ba-1796419502-f5knz5 (explorer; loading; read failed; scrolled, reloaded), ba-1796419503-6wbyes (graph), ba-1796419504-b30atb ba-1796419505-78hab9 ba-1796419506-o2lzo0 (compositions list; loading; read failed), ba-1796419507-adf64s ba-1796419508-yrp1ym (composition detail; missing), ba-1796419509-57d0pw (Compare, left as written), ba-1796419510-2oofl2 ba-1796419511-nr0l8t ba-1796419512-fncy0m (contributions; loading; read failed), ba-1796419513-2xngdl (table detail), ba-1796419514-2tqnoo (release run), ba-1796419515-ejetj0 ba-1796419516-6bzwqs ba-1796419517-4lb5t2 (servers list; loading; read failed), ba-1796419522-zla8mt ba-1796419522-zjl744 (replay; missing visit), ba-1796419518-pyqd73 ba-1796419519-m52g64 ba-1796419520-mbe6ow (accounts list; auth state read failed; loading), ba-1796419521-v9og25 (privileged access). The plugin detail beside the explorer was captured and measured (no box moved) and not published.

Not compared: the composition detail, table detail and release panes' own loading or failed states (their sections draw them inside cards; no forced read reached a pane-level one); a real loading state of the replay pane (its resolve guard answers first) and its "no app for this visit" state; privileged access with rows (both hosts list none); a pane scrolled then reloaded other than the explorer (the composition detail and accounts list are shorter than the window); phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the diff against the merge base: no blocking finding. It confirmed by reading the code each layout choice, that no `flow` pane draws a state in place of its body, and that the three stacks set to `inset: "none"` are hosted only by their migrated pane. Applied: pane counts (the server page and the add-server form are one pane: nine left, not ten), the Deploy debt reason (it listed the form as a pane that pads its body), and one capture it asked for: the explorer scrolled past a full screen, to check that the list's toolbar still pins in a `fill` region (it does, same picture on both sides). Noted, not changed: `flow` pads by the part's token where the old wrappers used `--space-lg`; they are equal by default, and a theme that overrides the part token moves these panes, which is the part's design.

### Next batch

What is left splits on D9, not on app size. Movable now, as this batch: panes that are a list, a canvas or a 16px section stack (agent-manager's lists, Debug's remaining panes, Pages' side panes). Not movable until D9 is answered: Deploy's six panes, the account and Backup panes, config detail and Compare (`inset="document"`), the plugin detail, the theme customizer; and prototypes, file-explorer and mail were already held for it. If D9 gives the part a page column (24px under a max width) Deploy moves in one push.

## Note 2026-12-05: the `page` layout (task-1796473401-leladq)

Decision D9 = A (dec-1796417759-9dvcfu): the pane part gets one more layout, `page`, for a pane that is a page: one centred column under a max width, on a wider side inset than `flow`'s. The pane states only that; every number is the app theme's. Where this note and the rollout notes above disagree about which panes are on the part, this note is what is on main.

**Status (final, 2026-12-05, after D12 = A and D15 = A):** every pane this note lists as held is pushed, each visible change approved by the user as a pair: Deploy's sites index, Activity, site page, old deployment address and server page, Settings' account pane, and the three agent panes. Pages' landing pane and Debug's Stats and Backup are pushed too. The "State" columns below say what each pane was when measured; "What remains" at the end of "Second pass" is the list for a follow-up.

### The census

Read before building. Sizes at the default density (`xl` 24px, `2xl` 32px; "Rollout batch 2" wrote 40px for `pb-2xl`, which is wrong).

| App (theme) | Pane | Column cap | Aligned | Side | Above / under | Own scroller |
|---|---|---|---|---|---|---|
| Deploy (deploy-graphite) | sites index, Feeds, Activity | 1180px box | centred | 24 | 0 (the header's own 16) / 32 | no |
| Deploy | site page | 1180px box | centred | 24 | 0 (the header's own 4) / 32 | yes: the tab host's |
| Deploy | server page | 1180px box | centred | 12, plus the section stacks' 16 | 0 / 32 | no |
| Settings (default) | account detail | none | – | 24 | 24 / 24 | no |
| Debug (default) | Backup | 1024px box | left | 24 | 24 / 24 | no |
| Debug | Stats | 896px | centred | 24 | 24 / 24 | no |
| Debug | Events test | 768px | centred | 24 | 24 / 24 | yes |
| Debug | Memory, the prose half of a split | none | – | 24 | 16 / 16 | yes |
| Plugin Studio (default) | plugin detail | 768px box | centred | header 24, sections 16 | 24 / 16 | yes |
| Agents (mist) | agent detail, system agent | none | – | 24 | 24 / 24 | no |
| Settings | theme customizer | none | – | top block 24, sections 16 | 16 / 16 | no |
| Mail (mail) | thread, attached message, sorting check, message check | none | – | 24 | 12 or 16 / 12 to 24 | mostly yes; no `PaneChrome` |
| Files (files) | markdown preview | none | – | 32 (a sub-theme's `documentPadX`) | 12 / 48 | yes |

Not this shape, and not counted: a reading column (Pages' page and block panes, the conversation transcript: `reading`'s case), Mail's thread list (a DataView `measure`), and landing pages whose offsets follow the window or the pane (Home, New app, the browser start page, the Pages and agent-manager welcome panes).

**Does one layout with per-app values describe them? Yes.** The side inset is 24px in every pane but two (the server page, Files' preview), and block padding differs by app, which a theme value says. What disagrees inside one theme is the cap (none, 768, 896, 1024, 1180 among the apps on the default theme) and Backup's left alignment. Per D9 these join the app's value: no variant and no per-pane number was needed. Panes that mix two insets in one body (plugin detail, theme customizer) or that own their scroller need their content restructured first; that is their migration's work, not a second layout.

### The API as written

```tsx
<PaneChrome pane={feedsPane} layout="page">
  <FeedsPage />
</PaneChrome>
```

`PaneLayout` is `"flow" | "reading" | "wide" | "page" | "fill"`. No prop was added to `PaneChrome` or `Part.Pane`; no hand-written `Part.Pane`; a state in place of the body is a `Part.StandIn`, as in `flow`. The mechanism is `reading`'s (the distance is stated against the scroller's width and computed once on the region; bars keep to the column; the `edge` stays the pane's).

Four tokens in `ui/tokens/surface-parts`:

| Token | Default | Deploy's theme |
|---|---|---|
| `partPageMaxW` (the column's box, side inset included) | `73.75rem` (1180px) | default |
| `partPagePadX` | `var(--space-xl)` (24px) | default |
| `partPagePadTop` | `var(--space-xl)` | `0px` |
| `partPagePadBottom` | `var(--space-xl)` | `var(--space-2xl)` |

The defaults are what Settings, Debug, Plugin Studio and the agent manager's panes get (none of those themes sets the group): 24px on every side, as most of their page panes wrote, under the widest cap measured. Deploy's `0px` above says "each page's header pads itself" (`<Inset y="lg">`, the site page's `t="xs"`): content, left as written like every rollout batch. The alternative that removes those insets is `partPagePadTop: var(--space-lg)` with the three headers' top inset deleted, which moves the site page's header down 12px; it is the user's call.

Exhibits: `surface-parts/page` (1400px pane: text 134px in, a bar on the same edge, a Rule on the pane edge) and `surface-parts/page-narrow` (900px: 24px).

### Panes

| Pane | State | What changes on screen |
|---|---|---|
| Deploy: Feeds | pushed | nothing |
| Debug: Backup | pushed (Debug needs no comparison) | the column is centred under 1180px and no longer left under 1024px |
| Deploy: sites index | held | the DataView (toolbar, cards) stands 16px further out on each side, level with the page title |
| Deploy: Activity | held | the same: toolbar and rows 16px further out on each side |
| Deploy: site page | held | Sessions tab: its list 16px further out on each side. Scrolled: the tab strip now pins under the pane header; on main it scrolls away, because the tab host's own scroller never scrolls inside the pane's. The pane's scrollbar replaces a hidden one |
| Deploy: old deployment address | held with the site page | nothing (it forwards) |
| Settings: account detail | held | loading state only: the three skeleton rows are 16px wider on each side, level with the header |
| Deploy: server page | left | would move: header 12px in, cards 4px out (12 + 16 against 24) |
| Plugin detail, theme customizer, Events test, Memory, Mail's panes, Files' preview | left | two insets in one body, their own scroller, or no `PaneChrome`: content work first |

Every held change has one cause. A hand-written `px-xl` column pads without publishing a rail, so a `rail-follow` band inside (a DataView, a `Loading` skeleton) pays the pane edge a second time: 24 + 16px. A `page` region is a paid rail region, so the band stands on the column's edge. It is finding 3 of "Rollout batch 1" again.

The site page needed one change outside the pane: `tabbed-view`'s underline host is no longer a scroller (it was a `Column fill` taking the column's classes); it is one block of the pane's body. Only Deploy uses the underline strip.

### Visual result

Main against the build, 1400x1000, dark: 20 states (Feeds; the sites index; Activity; the site page's seven tabs, scrolled, and a missing site; the server page as a control; the old address; the account pane loaded for two accounts, loading, read failed and missing; Backup). By measurement no box moved in Feeds, the account pane's five states, the missing site and the server page; the sites index, Activity and the Sessions tab moved by 16px as above. The account pane's loading skeleton has no text, so the measurement did not see it: the pairs did.

Pairs: ba-1796474477-ez52zx (Feeds), ba-1796474479-mfapqy ba-1796474480-knvicp ba-1796474482-1bzeyt ba-1796474484-e1znes (account: loaded; loading; read failed; missing), ba-1796474485-r109yi (sites index), ba-1796474487-4uqee1 (Activity), ba-1796474489-axv0hs (site page, Sessions), ba-1796474490-sl9jj0 (site page scrolled).

Not compared: loading and failed states of the sites index and Activity (no forced read reached one); Feeds scrolled (shorter than the window); a window wider than the cap on a real pane (the exhibit measures it); phone width; light theme; a classic-scrollbar system.

### Second pass (same day)

Asked by the supervisor after D12 = A and D10 = A (the server page joins `page`, not a hand-written column).

| Pane | State | What changes on screen |
|---|---|---|
| Pages: landing pane | pushed | nothing (ba-1796477753-zb2bm7). The Pages Ink theme states the app's page values: `partPageMaxW` 42rem, the three insets the `2xl` step, which is the 672px box with 32px around the pane wrote by hand |
| Debug: Stats | pushed (Debug needs no comparison) | the column is centred under 1180px, no longer under 896px |
| Deploy: server page | held | cards 4px further out on each side (12 + 16 against the page's 24); 16px less under the last card (the stacks' own 16 is gone); header, column gap and header-to-card distance unchanged (ba-1796477751-y01ttz). Sections `inset: "none"`, loading / failed / not-found in a `Part.StandIn`. The add-server form (same pane, `inset="document"`) is as written |
| Agents: agent detail, agent side pane, system agent | held | the Attempts DataView 16px wider on each side, level with its label (ba-1796477754-z9odmj): the double pane-edge again. Not closed before a push: a failed first read is drawn by `RowView` itself, which has no arm to wrap in a `Part.StandIn`, so it would stand 24px lower and 48px narrower than on main. The contributed view cards are no longer drawn while the agent is loading or gone |

Looked at and left: the agent manager's welcome pane (its own scroller, an offset that follows the pane's height: a landing page, not this shape). Still needing content work first: plugin detail, Mail's panes, Files' preview (the theme customizer went onto `flow` in a push of its own, next note).

**Before the agent panes were pushed** (asked by the supervisor): `RowView` got one optional prop, `stateFrame`, a component every state it draws in place of the row is wrapped in (loading, missing, and the failed first read it draws itself); the side pane passes `Part.StandIn`. The contributed view cards stay drawn in every state, as on main: a stand-in is the body's only child, so in the detail pane a state is one block of the page column (about 24px lower and narrower than on main, in the frame before the resolve guard answers).

**The 1180px cap on a wide window** (the user kept it, D15): it bites once the pane itself is wider than 1180px, which in a list-and-detail split is a window of about 2620px. At 2200px nothing moves (ba-1796478723-obox2o, ba-1796478727-pa6n4n); at 3000px the account pane's and the agent detail's content stand about 95px in on each side (ba-1796478725-av422f, ba-1796478729-1f5dg5). The account "before" is main with the cap lifted by a stylesheet (`surface-shots.ts` takes a `css` per state for that). An app that wants no cap sets `partPageMaxW` in its theme.

**What remains page-like and not on `page`:** Plugin Studio's plugin detail (its own scroller, a 24px header over a 16px section stack; also hosted by a conversation side pane), Mail's thread, attached-message and sorting-check panes (their own scrollers, the thread without `PaneChrome`), Files' markdown preview (32px from a sub-theme's `documentPadX`, its own scroller), Debug's Events test and Memory (own scrollers), Deploy's add-server form (`inset="document"`, an arm of the server pane). For a follow-up: a pane whose loading state sits beside content cannot use a stand-in for it; Deploy's page headers still pad themselves (`partPagePadTop` is 0 there), and giving the theme 16px with the headers' top inset removed moves the site page's header 12px; `page` shares `partPaneGap` with `flow` for the distance between region children, which no page pane uses yet (each has one child).

A cap that was not there: the account, agent and Backup panes had no max width (or a smaller one) and now centre under 1180px on a window wider than that. Nothing shows at 1400px.

Not compared in this pass: the agent panes' own loading, failed and missing states and the server's "Server not found." (the forced read hit the list beside the pane, and the resolve guard answers a missing id first); the bottom of the server page; a window wider than the cap.
## Rollout batch 3 (2026-12-05, task-1796473545-dz08yg)

Decision D6 = A, third batch: the agent manager (`conversations` and `apps/agent-manager`), Pages (`apps/pages`) and the Debug panes under `plugins/debug`. Surfaces only, as before: each moved pane's body is `<PaneChrome layout>`, content inside is as it was written. Each app is its own push. Where this note and "Rollout batch 2" disagree about which apps are on the part, this note is what is on main.

**In short.** Thirty-two panes moved (31 `fill`, 1 `flow`), 28 were left, no prop was added and no local part was declared. Nothing moved on screen. Almost every pane that could move is a full-height body or a DataView, so the move is one word; the batch-2 forecast of "16px section stacks" found one (the MCP tool pane). What is left is the two cases already owned by other tasks: `inset="document"` and 12px / 8px bodies (task-1796473408-vaxlex), and page-like columns (task-1796473401-leladq).

### Panes

| App | Pane | Before | Now |
|---|---|---|---|
| Agent manager | all conversations, the conversation (transcript), before / after, app preview, push profiling, commits graph, conversation file tree, file peek, shell output, sub-agent report | default body (a DataView, or a full-height body with its own scrollers) | `fill` |
| Pages | the page-tree column (`pages-tree`) | default body (a full-height column of sidebar items) | `fill` |
| Debug | reports, queue, MCP tools, broadcasts, profiling, icons, render profiler, memory, worktree cleanup, config orphans, logs, log channel, background, slow events, trace detail, boot profile, boot profile detail, boot profile list, Claude CLI calls, slow-op detail | default body | `fill` |
| Debug | MCP tool | default body, a `rail-lg` on the body's stack | `flow`, the `rail-lg` gone, its four whole-body states (unavailable, loading, failed, no such tool) each in a `Part.StandIn` |

The conversation pane is a plain move: its body is a clipped full-height box and the transcript scrolls in its own scroller, so the pane's scroller was never the transcript's.

Left as written, with the measured value:

| Pane | Body inset | Why it is left |
|---|---|---|
| Agent manager: welcome (`/agents`) | its own scroller; centred column `max-w-2xl`, 24px inline, 32px under | Page-like: a candidate for the `page` layout (note above), not read against its tokens here |
| Agent manager: agents list | `<Inset pad="lg">`, 16px on every side, around a DataView and a slot | Would move: an `<Inset>` publishes no rail, so the list's bands and its `Loading` rows pay the pane edge again inside it (the double inset of batch 1, finding 3); on `flow` they pay it once. Not measured, read from the code. The user's call |
| Agent manager: agent detail, system agent detail, agent side pane | `<Inset pad="xl">` then `px-xl pb-xl`: 24px | 24px |
| Agent manager: conversation summary, workflow node | `inset="document"`: 16px inline, 12px above and under | task-1796473408-vaxlex |
| Pages: landing (`/pages`) | `<Inset x="2xl" y="2xl">` (32px) under `max-w-2xl` | Page-like |
| Pages: page, block | the editor's reading column (`max-w-reading`) with its own rail; the pane's `overlay` holds the outline and the find bar | Page-like, and `layout` refuses `overlay` (the part's overlay layer is frozen). Their pending / missing / failed branches stay on the default body with them |
| Debug: report detail, health monitor, read set, heap snapshot, job / dead job / emission / trigger detail, live-state health, Claude CLI call detail, tab memory, op detail, live-state emit (13) | `inset="document"`: 16px / 12px | task-1796473408-vaxlex |
| Debug: build profile detail | `<Inset pad="sm">`: 8px | 8px |
| Debug: tests, test health, test file | a nested `Scroll`, `<Inset pad="md">`: 12px (the tests pane's empty and computing states 16px) | 12px, and two insets in one body |
| Debug: background entry | `rail-lg` on its stack: 16px | A clean `flow` move, but its body (`EntryDetail`) lives in `infra/background/catalog`, another plugin with its own debt entry; it moves with that plugin |

### The counts

| Count | Value |
|---|---|
| Panes moved onto the part | 32 (31 `fill`, 1 `flow`): agent manager 10, Pages 1, Debug 21 |
| Panes left | 28: agent manager 7, Pages 3, Debug 18 |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0 |
| Local parts declared | 0 |
| `Part.StandIn` written | 4 (the MCP tool pane) |
| Spacing statements removed | 1 (`rail-lg` on the MCP tool body) |
| Debt entries, before | 4 whole-plugin entries (`.`): `conversations`, `apps/agent-manager`, `apps/pages`, `debug` |
| Debt entries, after | `conversations` 75 files, `apps/pages` 16 files, `debug` 52 files (what the rule reports with the entry removed). `apps/agent-manager` keeps its whole-plugin entry: its one pane is left |
| What is left in those files | The unmigrated pane bodies above; otherwise content inside a pane, a card, a popover or the transcript (rows, strips above a list, banners, the prompt bar) |

The three file lists are as long as the generated counts said the whole-plugin entries covered (75, 16, 52): finding 4 of batch 2 again. A `fill` move removes no spacing statement, so in these apps the entry only changes from a plugin to a list of files; new files are linted.

### What the batch showed

1. **The remaining default-body panes are almost all `fill`.** 31 of 32. The agent manager's and Debug's panes are tools with their own height and scrollers (a Gantt, a transcript, a table), not stacks of cards.
2. **A pane whose body lives in another plugin moves with that plugin.** The background entry pane is registered in Debug and drawn by `infra/background/catalog`. A rollout by app misses it; the remaining rollout should go by where the body is written.
3. **`layout` and `overlay` exclude each other, and the page panes need both.** Until the part has its overlay layer the page and block panes cannot move, whatever the `page` layout (note above) gives them.
4. **No state was found unwrapped.** The one `flow` pane's four states are stand-ins. The `fill` panes' states (`Center h-full`, `PaneMessage`, a DataView's skeleton) pay their own edge as before.

### Visual result

Main against the build, 1400x1000, dark, toasts and hints hidden: 19 states of the agent manager's and Pages' moved panes (Debug panes need no visual check). All conversations; the conversation, and a missing one; before / after, and a missing pair; push profiling; the commits graph loaded, loading and failed (by `surface-shots.ts`'s `force`); the file tree; the file peek on a file, a missing file and an ambiguous name; an unknown shell; an invalid sub-agent link; the page-tree column beside a conversation, scrolled, and in the Pages app.

By measurement: **no box moved in a pane body in any state.** What differs is data: the two hosts' rows (a running conversation in main's sidebar shifts the rows under it by 32px; the page tree's Recent list is in another order), counts and relative times. Three middle column headers of the all-conversations table stand 0.5 to 1px further left on the build: the table sizes those columns from its rows, which differ; its toolbar, first and last columns are at the same place. In the failed commits state the pane header's Close button stood 9.5px apart in the first capture: captured four more times a side, main itself draws it at two positions (1292, 1310) and the build at 1292 four times; the global action bar's health chip arrives late beside it.

By eye (an independent agent, without the numbers, all 19 pairs): "No pane body moved, changed padding, gained or lost a scrollbar, stopped filling its height, or changed background or border." It named two things outside a pane body: main's sidebar is one row longer (data), and the Close button of the failed commits state, covered above.

Pairs: ba-1796474857-mhknfk ba-1796474859-k6pseu (all conversations; sidebar scrolled, reloaded), ba-1796474860-j7sll6 ba-1796474862-7y4dal (conversation; missing), ba-1796474864-ipi3cj ba-1796474865-z9imau (before / after; missing pair), ba-1796474867-2n42of (push profiling), ba-1796474868-sbpqco ba-1796474870-y9641c ba-1796474871-4nkd54 (commits; loading; failed), ba-1796474877-ksi3qr (file tree), ba-1796474878-jfwcyz ba-1796474880-sadziw ba-1796474882-p1xvsw (file peek; missing; ambiguous), ba-1796474883-sz9weq (unknown shell), ba-1796474885-6ge5sd (invalid sub-agent link), ba-1796474887-qgh6b8 ba-1796474888-3kokxs ba-1796474890-3me0kh (page tree beside a conversation; scrolled; in Pages).

Not compared: the app preview pane (its iframe never settles for the capture script on either host); the all-conversations list in a forced loading or failed state (the page holds no read under the key the script could name) and scrolled then reloaded (the script scrolled the sidebar, the longer scroller); a shell output and a sub-agent report with content, push profiling and file tree in their loading and failed states; the Debug panes (by the task's rule), so the MCP tool pane's `flow` move is checked by reading only; phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the diff against the merge base: no blocking finding. It confirmed by reading the code and the stylesheet that a `fill` region is the same box as the default body (height chain, pinned bands, kept scroll name), that no moved pane uses `overlay`, `inset` or a nested `PaneScroll`, that the transcript's own scroller (`data-pane-scroll`) is untouched, that the MCP tool pane's four states are direct stand-ins and its body is hosted nowhere else, and that each narrowed file list is exactly what states an inset. Applied: the conversations debt reason names the agent side pane. Noted, not changed: `flow` pads by the part's tokens where `rail-lg` used `--space-lg` (equal by default, as batch 2), and a `flow` region is an open rail region where `rail-lg` was a closed one, which only a bleeding table's last row line reads (the MCP tool pane's tables sit in cards).

### Next batch

The rollout by app is nearly spent: what is left waits on the 12px / 8px / `inset="document"` task, is a candidate for the `page` layout that landed the same day (the two landing panes), or on the part's overlay layer (Pages' page and block panes). Still unread, all small: the panes registered in the agent manager or Debug from other plugins (`stats`, `plugin-meta/exhibits`, `code-explorer/commit-detail`, `active-data/plugin-link`, `screenshot`, `infra/deps`, `infra/background/catalog`, `shell/notifications/pane`), then prototypes, file-explorer and mail, held since batch 1. The agents list needs the user's answer (it would move).

## Rollout batch 4 (2026-12-05, task-1796477015-8ekdek)

Decisions D6 = A (roll out), D9 = A and D10 = A (a pane that pads 12px joins its app's 16px; each main-app pair is shown to the user before it lands). This batch is the panes batch 3 left for their inset: `inset="document"` (16px inline, 12px above and under), 12px and 8px bodies, the background entry pane, and the agents list. Surfaces only, as before. Where this note and "Rollout batch 3" disagree about which panes are on the part, this note is what is on main.

**In short.** Twenty-one panes moved onto `layout="flow"`: eighteen Debug panes, and three agent-manager panes that each move on screen and landed on the user's answer (decision D14 = A). No prop was added and no local part was declared. A `document` pane on `flow` gets 4px more above and under its content; a state standing in for the body is a `Part.StandIn` and sits 12px higher than it did (it no longer pays the region's block padding on top of its own).

### Panes

| App | Pane | Before | Now |
|---|---|---|---|
| Debug | report detail, health monitor, read set, heap snapshot, job / dead job / emission / trigger detail, live-state health, Claude CLI call detail, tab memory, op detail, live-state emit (13) | `inset="document"`: 16px / 12px | `flow`: 16px on every side. Whole-body `Loading`, `Placeholder` and block errors are a `Part.StandIn` around a `PaneMessage` |
| Debug | report detail's loading, failed and missing branches | a second `<PaneChrome>` on the default body | the same `flow` pane, each a `Part.StandIn` |
| Debug | build profile detail | `<Inset pad="sm">`: 8px around the Gantt card | `flow`, the `<Inset>` gone: 16px. Its five states are stand-ins |
| Debug | test health, test file | a nested `<Scroll>`, `<Inset pad="md">`: 12px | `flow`, both gone. Their DataViews and charts stand on the 16px edge (inside the `<Inset>` their bands paid the pane edge a second time: 28px) |
| Debug | tests | a nested `<Scroll>`; header in `<Inset pad="md">` (12px) over an edge-to-edge DataView; computing and failed states in `<Inset pad="lg">` | `flow`; header on 16px; the DataView in a `Part.Full`, so its rows still fill edge to edge; every state a stand-in (the failed one is a `Placeholder` now) |
| Debug | background entry (body in `infra/background/catalog`) | `rail-lg` on its stack; states in a `PaneMessage` | `flow`, the `rail-lg` gone, three stand-ins |

The three agent-manager panes. Each moves, so each was shown to the user first (D10) and pushed on D14 = A, the agents list included, which the by-eye check judged worse:

| Pane | What moves | By how much |
|---|---|---|
| Agent manager: agents list | The list's toolbar, rows and "+ Agent" line stand 16px further out on each side, level with the pane title; the loading skeleton is 16px wider on each side. The failed state does not move | 16px. Cause: the `<Inset>` published no rail, so every band inside paid the pane edge a second time (finding 3 of batch 1) |
| Agent manager: conversation summary | The button and the card (or the "No summary yet" line) sit 4px lower. Loading and failed states (stand-ins) would sit 12px higher | 4px / 12px |
| Agent manager: workflow node | Content sits 4px lower. Loading and failed states (stand-ins) would sit 12px higher | 4px / 12px |

Read and left, with the reason:

| Pane | Body | Why |
|---|---|---|
| Debug: Exhibits list, Dependencies, Notifications (`plugin-meta/exhibits`, `infra/deps`, `shell/notifications/pane`) | default body, a DataView | Not this batch's kind (no inset of their own): each is a one-word `fill` move. Dependencies draws its "no computer" line bare on the pane edge |
| Debug: exhibit viewer, exhibit stage | its own two-axis scroller under `<Inset pad="lg">`; a `SurfaceOverlay` | Their own scroller or overlay: `fill` candidates, content first |
| Agent manager: screenshot, commit detail (`screenshot`, `code-explorer/commit-detail`) | default body: a full-height editor; one scroll over a message and a DataView | `fill` candidates; main-app panes, so each needs its pairs |
| Agent manager: plugin side pane (`active-data/plugin-link`) | hosts the plugin detail | Left with the plugin detail since batch 2 (two insets in one body, its own scroller) |

### The counts

| Count | Value |
|---|---|
| Panes moved onto the part and pushed | 18, all `flow` (Debug) |
| Panes that move on screen, pushed on D14 = A | 3 (agent manager), `flow` |
| Panes read and left | 8 (above) |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0 |
| Local parts declared | 0 |
| `Part.StandIn` written | 34 in the Debug panes; 4 in the agent-manager panes |
| `Part.Full` written | 1 (the Tests list) |
| Spacing statements removed | 7: four `<Inset>` in the Tests panes, one in the build profile detail, `rail-lg` on the background entry, and the agents list's `<Inset>` |
| Debt entries, before | `debug` 52 files; `infra/background` the whole plugin; `conversations` 75 files |
| Debt entries, after | `debug` 50 files (build profile detail and test health are clean); `infra/background` 1 file (the list pane's `rail-follow` line); `conversations` unchanged at 75 files (the three panes' files still pad a card or another pane) |

### What the batch showed

1. **`document` to `flow` is 4px on the block axis and nothing else.** Thirteen panes, one word each. The inline edge is the same token.
2. **A state in a `document` pane was 12px lower than in any other pane.** The region's block padding stacked on the state's own. As a stand-in it sits where every pane's state sits. `PaneMessage`'s doc already said not to put a state in a `document` body; sixteen states did.
3. **A bare line of text is content, not a stand-in.** "This job is no longer listed." and an inline error stand on `text` in the flow region. Only what pays its own edge (`Loading`, `Placeholder`, a block error) needs the marker.
4. **A DataView that should stay edge to edge under a padded header is a `Part.Full`.** The Tests list is the first real use in a pane: without it the rows' fills stop 16px short of the pane edge.
5. **A state beside a slot cannot be a stand-in.** The agents list draws its loading rows in a stack next to its `List` slot, so they stay content. They are right there (16px), because `flow` is a paid region.

### Visual result

Debug panes: none, by the task's rule; checked by reading and by an independent review.

Agent manager, main against the build, 1400x1000, dark: 7 states. By measurement: the agents list's toolbar and rows moved 16px outward on each side and nothing moved vertically; its failed state did not move; the summary pane's content moved 4px down in three states; the workflow pane's "Step not found." line moved 4px down. The skeleton of the loading agents list has no text, so the measurement did not see it: the pair shows it 16px wider on each side.

By eye (an independent agent, without the numbers, all 7 pairs): the same moves and no other. Its judgement: the summary and workflow panes are slightly better (the gap under the header now equals the side inset); the agents list is worse to its eye: the list is tighter, and its rows now start about 26px left of the pane title's text (the title stands after the header's lead glyph; the rows start on the pane edge, as every list pane's do). The failed agents list: no change.

Pairs: ba-1796477682-9gahqf ba-1796477684-nvylwg ba-1796477685-hhni8e (agents list; loading; read failed), ba-1796477687-gmx0gi ba-1796477689-rg7hlk (summary; no summary yet), ba-1796477690-8l3qzd (workflow node, step not found).

Not compared: the summary and workflow panes' loading and failed states (no forced read reached them: their reads are keyed by a typed query the script cannot name), so their 12px is read from the code; a workflow node with a real step; the agents list with a contributed `List` section (none exists); phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the diff against the merge base: no blocking finding. It traced every `Part.StandIn` to its pane and found each the region's one child (`ResourceView`, `foldResource` and `matchResource` return their arm with no wrapper). Applied: the Tests list's DataView sat inside the padded region, its fills 16px short of the edge (now a `Part.Full`); the Tests pane's computing and failed states were content, not stand-ins; one comment. Noted, not changed: `EntryDetail` is exported from `infra/background/catalog` and now throws outside a pane on the part (one host today); the op detail's inline error stays content while the report detail's is a stand-in (as each was written); indentation in files the formatter does not cover.

### Next batch

What is left by a rollout of surfaces: the `fill` candidates read above; prototypes, file-explorer and mail, held since batch 1; the page-like panes (task-1796473401-leladq); Pages' page and block panes (the part's overlay layer).

## Note 2026-12-05: three 12px panes join 16px (task-1796473408-vaxlex)

Decisions D9 = A and D10 = A. A pane whose body pads 12px (`inset="document"`: 16px inline, 12px above and under) or two insets, where its app's other panes pad the part's 16px, moves onto `<PaneChrome layout="flow">` and takes 16px. This is a visible change, so every pair was shown to the user before its push. Where this note and "Rollout batch 1" / "Rollout batch 2" disagree about these panes, this note is what is on main.

| Pane | Before | Now | What moved | Verdict |
|---|---|---|---|---|
| Settings: config detail | `inset="document"` | `flow` | body 4px down (12px to 16px above it and under its last line); nothing sideways | neutral |
| Plugin Studio: Compare | `inset="document"` | `flow` | 4px down at the top, 4px more under the last line; nothing sideways | neutral |
| Theme customizer | default body; header `px-xl pt-lg` (24px) over a 16px section stack | `flow`, the header's padding gone, sections `inset: "none"`, its loading / failed state in a `Part.StandIn` | controls 8px out on each side (24px to 16px, now on the cards' edge and, as a side pane, on the pane title's); section cards 16px up (the gap above them 32px to 16px); loading state and scrolled end: nothing | better |

**Left: Deploy's server pane** (a registered server's page and the add-server form). It was migrated and shown (16px on `flow`: the header and cards on one edge, the title's; judged better by measurement and by eye), and held by D10: the page is a centred column that shares the site page's measure, so it moves once, onto the `page` layout ("Note 2026-12-05: the `page` layout"), not onto `flow` with a hand-written max width.

Counts: 3 panes moved, 1 left; props added to `Part.Pane` / `PaneChrome` 0 / 0; local parts 0; `Part.StandIn` written 1 (the customizer's state); spacing statements removed 1 (the customizer header's `px-xl pt-lg`) plus 1 section-stack inset moved to the pane. Debt entries: two reasons corrected (config, Plugin Studio: every pane of their own plugins is on the part); no file left a list (each still pads content).

Seen and not changed: config detail's "Config not found" is plain content in the `flow` region, not a stand-in (it moves the same 4px; wrapped, it would be centred, another change). In config detail the loaded form starts 12px right of the scope tabs and of the loading text, on both sides (content).

Main against the build, 1400x1000, dark, by element measurement and by an independent agent by eye without the numbers ("nothing looks worse"): ba-1796474472-z34a19 ba-1796474474-njmxkr ba-1796474475-77uol2 ba-1796474477-cysg1b ba-1796474479-mti5vk (config detail: loaded twice, loading, read failed, not found), ba-1796474480-oyy2cw ba-1796474482-j9sf6q (Compare: loaded, scrolled to the end), ba-1796474495-xh0rv9 ba-1796474496-agq9r9 ba-1796474498-7bczz9 ba-1796474499-bflndc (customizer: in Settings, as a side pane, scrolled to the end, loading). The held server pane: ba-1796474483-sn3y8l ba-1796474485-58firm ba-1796474487-fv8rkr ba-1796474488-2d5sfc ba-1796474490-y71y22 ba-1796474491-xecmk5 ba-1796474493-3wohim. Not compared: the customizer's failed read (a forced error keeps the last answer and draws the loaded pane), phone width, light theme, a classic-scrollbar system.

An independent agent reviewed the diff against the merge base: no blocking finding (each stand-in is the body's one child; each stack set to `inset: "none"` has one host, its pane).

Still on `inset="document"`, not in this task's list, when this note landed: Tasks' decisions tray, the conversation summary and the workflow node pane (see "Rollout batch 4" for what it holds).

## Rollout batch 5 (2026-12-05, task-1796480599-yn7lj9)

Decision D6 = A, fifth batch: Prototypes, Files, Chord, Sonata, and the panes small plugins register in the agent manager and Debug (`plugin-meta/exhibits`, `infra/deps`, `shell/notifications/pane`, `screenshot`, `code-explorer/commit-detail`, `active-data/plugin-link`). Surfaces only, as before. Where this note and "Rollout batch 4" disagree about which panes are on the part, this note is what is on main.

**In short.** Fourteen panes moved onto `layout="fill"` and are pushed, in three pushes (Files; the agent manager's three side panes; five Debug panes): nothing moved on screen. Chord's trainer is migrated onto `page` and Sonata's two state panes onto `flow`, and both are held: each has a state that moves. Prototypes moved nothing: none of its panes can state `layout`. No prop was added and no local part was declared. The background entry pane of `infra/background/catalog`, named in the task, was already moved by batch 4.

**Status (updated 2026-12-07, after D16 = A):** the three held panes are pushed, each move shown to the user as a pair first: Chord's trainer (ffd1582a2e) and Sonata's player and song peek state arms (the push after it). Their loading and failed states were captured after all, by holding back or failing the pane's own request (`surface-shots.ts`'s `request`, 1187b8c583) and by forcing Chord's progress read by its key alone; the measurements are the ones the code reading gave. Where the tables below say "held", read "pushed".

### Panes

Pushed:

| App | Pane | Before | Now |
|---|---|---|---|
| Files | home ("no files here" state), folder column, folder peek, preview column, preview beside another surface, attachment preview, and their pending / failed / unknown-file-system states (6 panes) | default body: a full-height listing or a preview with its own scroller | `fill` |
| Agent manager | Screenshot (`screenshot`), commit (`code-explorer/commit-detail`), plugin side pane (`active-data/plugin-link`) | default body: a full-height editor; one scroll over a message and a DataView; the plugin detail's own scroller | `fill` |
| Debug | Dependencies (`infra/deps`), Notifications (`shell/notifications/pane`), Exhibits list, viewer and stage (`plugin-meta/exhibits`) | default body | `fill` |

The preview panes are the "Files: markdown preview" row of the `page` census. The pane itself never padded: the 32 / 12 / 48px document inset is the renderer's, worn through a sub-theme inside the preview's own scroller. So the pane is `fill` and the document inset is content.

Migrated, held for the user, then pushed on D16 = A:

| Pane | Now | What moves | By how much |
|---|---|---|---|
| Chord: trainer | `page`; the Chord theme states `partPageMaxW` 80rem and the insets `lg` / `lg` / `xl` (the 1280px box, 16px sides and top, 24px under, the pane wrote by hand); the hand-written `<Inset>` column is gone; the song index gate (loading, progress, failed) is a `Part.StandIn` | Loaded, scrolled, at the end, and the gate's states: nothing, at 1400, 1210, 1190 and 1800px. One state moves: while the progress read is loading, the four skeleton rows inside the "Your progress" card are 16px wider on each side | 16px. Cause: the hand-written column published no rail, so the `rail-follow` rows paid the pane edge inside the card; a `page` region is a paid rail region (finding 3 of batch 1). Found by the review reading the code, then captured (ba-1796483594-qqvv3p): judged better by measurement and by eye, the rows stand on the card's own edge |
| Sonata: player, its state arms (loading, failed read, a source preparing the song, a link preview unavailable) | `flow`; loading and failed arms are a `Part.StandIn` around a `PaneMessage`, the other two are content; the `<Inset pad="lg">` is gone | Loading text and the error block sit 16px higher (24 to 8px and 32 to 16px under the header). The preparing arm and the text line do not move | 16px, measured (ba-1796483590-8x7685 loading, ba-1796483591-td0037 failed): neutral. The preparing arm and the text line were not captured |
| Sonata: song peek, its state arms | `flow` in place of `inset="document"`; same split | Loading and error 12px higher; the preparing arm 4px lower, 4px more under it | 12px, measured (ba-1796483592-z9qdj2 loading, ba-1796483593-cxwzsk failed): better by eye, the peek's states now sit where the player's do (4px apart before). The preparing arm's 4px is read from the code |

The container query of the trainer's two tracks went from `@[1200px]` to `@[1168px]`: its box now stands inside the page's two 16px insets, so the same pane width switches the tracks (checked at 1210 and 1190px).

Read and left, with the measured value:

| Pane | Body | Why it is left |
|---|---|---|
| Prototypes: gallery, gallery column | `inset="content"`: one pane-relative inset for the toolbar and the cards, `max(clamp(16px, 4cqi, 56px), (100cqi - 1560px) / 2)` (56px at 1400px), over a fixed ground | `layout` excludes `inset`, and no layout says a pane-relative inset for `rail-follow` bands that still bleed their fills. `page` is a padded column: the DataView's bands would stop at it |
| Prototypes: canvas | `header="card"` over an edge-to-edge canvas; its missing state pads `p-lg` (16px) | `layout` excludes the card header |
| Prototypes: present page | no `PaneChrome` (a chromeless stage) | not in a `PaneChrome` |
| Sonata: library | `inset="content"`: `max(clamp(16px, 3cqi, 40px), (100cqi - 1520px) / 2)` | as the gallery |
| Sonata: player (loaded), song peek (loaded) | their own header band over a full-bleed player, no `PaneChrome` | not in a `PaneChrome` |
| Files: home pane, loading and failed arms | a bare `Loading` / error block, no `PaneChrome` | not in a `PaneChrome` (it forwards to the folder pane) |
| Debug: exhibit viewer and stage, their loading and missing states | `<Inset pad="lg">` (16px) around a `Loading` or a line, inside the `fill` body | content of a `fill` pane; Debug, left as written |

### The counts

| Count | Value |
|---|---|
| Panes moved onto the part and pushed | 14, all `fill`: Files 6, agent manager 3, Debug 5 |
| Panes migrated and held | 3: Chord's trainer (`page`), Sonata's player states and song peek states (`flow`) |
| Panes read and left | 9 (above) |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0 |
| Local parts declared | 0 |
| `Part.StandIn` written | 0 pushed; 3 held (the song index gate; one in each Sonata state wrapper) |
| Spacing statements removed | 0 pushed; 2 held (the trainer's `<Inset>` column, the player states' `<Inset>`) |
| Debt entries, before | 9 whole-plugin entries (`.`): `apps/prototypes`, `apps/file-explorer`, `apps/chord`, `apps/sonata`, `plugin-meta/exhibits`, `shell`, `screenshot`, `code-explorer`, `active-data`. `infra/deps` had none; `infra/background` was narrowed by batch 4 |
| Debt entries, after, on main | files: `apps/prototypes` 8, `apps/file-explorer` 5, `plugin-meta/exhibits` 3, `shell` 6, `screenshot` 4, `code-explorer` 3, `active-data` 6. `apps/chord` 4 and `apps/sonata` 35 once their panes landed |
| What is left in those files | Content: rows, strips, popovers, the editor's tools, the canvas's floating controls, and the unmigrated panes above. Every list is as long as the generated count said (finding 4 of batch 2), but for Chord: 5 to 4 |

### What the batch showed

1. **The apps held since batch 1 were held for the wrong pane.** Files was held for its 32px preview, which is a renderer's inset, not the pane's: all its panes are `fill`. Prototypes and Sonata's library are held by something else: `inset="content"`.
2. **`inset="content"` is the next gap.** Three panes (two galleries, one library) align a DataView's bands on a pane-relative inset from the theme. It is a `fill` body whose floor is another token, not a new layout; the part cannot say it without a prop or a token for the floor. The user's call.
3. **A hand-written column around cards hides a double inset in a loading state, again.** The trainer's loaded page is identical on `page`; one skeleton inside one card is not. Every hand-padded pane moved so far had one such state (batch 1's run pane, Deploy's lists, the agents list).
4. **An app whose first read is a write cannot be compared on main.** Chord asks the server to open its song index on mount, and main refuses an agent's write: main draws the failed state. The trainer was compared between two builds of this worktree, without and with the change.
5. **A body that hands over to another screen has no forced state, but its request can be held.** Sonata's state arms are drawn before the player replaces them; once the song is loaded no read puts the pane back. Holding back or failing the song's own HTTP read keeps the pane in its loading or failed arm. Such a capture files what a real failure files unless the read is typed as held (see the script's doc).
6. **One wrapper per pane, not one per kind of state.** Two wrapper components (content, stand-in) would remount the pane header when a loading arm hands over to a preparing arm; the wrapper takes a `standIn` flag.

### Visual result

Main against the build, 1400x1000, dark, toasts and hints hidden: 25 states of the pushed main-app panes. Files: home, a folder, a folder scrolled then reloaded, an unknown file system, a missing folder, a Markdown preview (and scrolled), a code preview, a missing file, a preview on an unknown file system, the folder peek (and unknown file system), the preview beside the agent manager, the attachment preview loaded, loading, failed (by `force`) and missing. Agent manager: the commit pane loaded, scrolled then reloaded, an unknown commit, its commit read failed and its files loading (by `force`), the Screenshot pane (not found), the plugin side pane (loaded, unknown id).

By measurement: **no box moved in any pane in any state.** By eye (an independent agent, without the numbers): 15 pairs pixel-identical, the other 10 differ only in a relative time and the home screen's counters; "Nothing moved and nothing looks worse".

Chord, the build without the change against the build with it, at 1400, 1210, 1190 and 1800px: loaded, scrolled then reloaded, at the end, the index loading and failed, the curriculum and the catalog loading (28 pairs). By measurement: every box that does not depend on the song (the trainer draws a random song per load) is at the same place in all of them, and the two tracks switch between 1210 and 1190px on both. By eye: 23 pairs pixel-identical, 5 differ only by the random song; the curriculum and catalog loading states draw nothing visible on either build.

Pairs. Files: ba-1796482260-3hk34w ba-1796482261-nbd3qj ba-1796482262-krveni ba-1796482263-0lz4nz ba-1796482264-5bqnou ba-1796482265-7vnlp0 ba-1796482266-5rizx6 ba-1796482267-5efc12 ba-1796482268-vahyuz ba-1796482269-k7k11f ba-1796482270-khn2c5 ba-1796482271-9026qw ba-1796482272-npfpau ba-1796482273-v21gp4 ba-1796482274-hx50dz ba-1796482275-ipeqo2 ba-1796482276-d8hbc7. Agent manager: ba-1796482237-s1bk6p ba-1796482239-9fr48j ba-1796482240-tokuz3 ba-1796482242-iqcbgo ba-1796482243-poh9a8 (commit), ba-1796482245-ub1nwi (screenshot), ba-1796482247-bv0oig ba-1796482248-21hti7 (plugin). Chord (held): ba-1796482683-72kvki ba-1796482684-gotn56 ba-1796482685-zayp5o ba-1796482686-0zza1a ba-1796482687-cei4bd ba-1796482689-jpoarm ba-1796482690-xpxv7k (1400px), ba-1796482691-bf7mfn (1210px), ba-1796482692-pd0ljw (1190px), ba-1796482693-3k3sak (1800px).

Not compared: Sonata's "a source is preparing the song" arm and its link preview's "unavailable" line (they need a song mid-preparation, or a link with no reader: read from the code); the Screenshot pane with a capture; a real not-found of the plugin pane (an unknown id draws the "Select a plugin" placeholder on both sides); a file being edited; a real loading state of a folder listing; the Debug panes (by the task's rule); phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the diff against the merge base: no blocking finding. It confirmed by reading the stylesheet that a `fill` region is the default body's box for each pushed pane (the exhibit stage's overlay is portaled, the commit pane's toolbar pins to the part's scroller), that Chord's column, breakpoint and `cqi` lengths are unchanged, and that every stand-in is its region's one child. It found the trainer's progress skeleton (above: the reason Chord is held) and the header remount between Sonata's state arms (applied: one wrapper with a `standIn` flag), and gave the Sonata offsets in the held table.

### What remains

`<PaneChrome>` call sites without `layout`, by where the body is written (a pane often has several: one per state arm):

| Where | Sites | What holds them |
|---|---|---|
| `conversations` | 10 | the agent panes on `page` and the summary / workflow panes on `flow`, held for the user (batch 4, the `page` note); the welcome pane |
| Pages | 10 | the page and block panes and their pending / missing arms: `overlay` (the part's overlay layer is frozen) |
| Website | 9 | not read: about twenty panes, marketing pages with their own geometry (local parts by the parts' own table) |
| Prototypes | 7 | `inset="content"`, `header="card"` (above) |
| Mail | 5 | not read: the thread list's `measure`, and thread / message panes that mostly draw no `PaneChrome` (the `page` census) |
| Deploy | 5 | the server page (held on `page`), the add-server form |
| Tasks | 4 | the decisions tray (`inset="document"`), not in a rollout batch |
| Sonata | 1 | the library (`inset="content"`) |
| Browser, agent manager, Stats, plugin detail, Files' doc comment | 1 each | not read (Browser); the welcome pane; held or left earlier |

Not in a `PaneChrome` at all, so outside a surfaces rollout: Home, Isle, Desktop, Keyboard Party, Places' map, Sonata's player, Mail's reading panes. About 55 sites in all; without Website and Mail, what is left waits on three things: the user's answer on the held panes, a way to say `inset="content"` on the part, and the part's overlay layer.

## Note 2026-12-07: the rail is refused in feature code by its own rule (task-1796601579-lt81k3)

Asked by the user (D17 = A: "remove rail uses from feature code"; target end state one system, the rail deleted). Census: [`2026-12-05-global-edge-spacing-census.md`](2026-12-05-global-edge-spacing-census.md), its task 11. Plan this feeds: [`2026-12-07-global-one-spacing-system-rail-deletion.md`](2026-12-07-global-one-spacing-system-rail-deletion.md), its task 9.

**Result in short.** Feature code is not rail-free and cannot be made so today without moving pixels or adding parts: 6 of 45 class tokens went, 39 remain in 28 files, each now named in a debt list of its own with what its surface is missing. What changed is that the list can no longer grow and is no longer hidden inside the spacing lint's debt.

**Recount** (at `e7c733d847`, class tokens in code, comments excluded; feature = outside `plugins/primitives` and `plugins/ui`, tests, e2e, lint, check and exhibits excluded): 45 tokens in 34 files (`rail-follow` 23, `rail-x-<step>` 11, `rail-bleed` 6, `rail-md`, `rail-sm`, `rail-rows`, `rail-document`, `rail-x-none` 5). The census's "about 48 in about 33" counted with a looser pattern. Disables of the rail's lints: 71 (`no-adhoc-band` 65, `no-unowned-overlay` 6), unchanged.

**What the parts could say, with no prop and no local part** (6 tokens, 6 files, no pixel moved):

- A state in a list's place in a `fill` pane, written `<div className="rail-follow">` around a `Placeholder` or a `Loading`: it is a `PaneMessage` (the pane's text edge, the same number in a `fill` body). Debug's MCP tools and Icons (unavailable arm), the profiling pane's runtime section (loading), Background activity's central-runtime strip.
- `rail-bleed` on the two tree stacks of plugin-view's Sub-plugins and Depends on / Used by sections: the class moved the stack's own box to the card edge and padded it back, so its rows stood where they stand without it. Deleted.

**What they cannot say** (39 tokens, 28 files), by what unblocks each. These are the debt entries of `rail/no-rail-in-feature` (`./equin exempt list --rule rail/no-rail-in-feature`):

| Group | Files | Tokens | Unblocked by |
|---|---|---|---|
| 1. Inside a popover, a dialog or a companion panel: quick-find, notifications (2), version history, the Build popover's strip and deployment chain (5), the menu-bar app grid | 6 | 11 | the host stands on `Part.Panel` (the popover pilot, task-1796601557-bo8xit, and its rollout) |
| 2. Inside the app sidebar (the rail's owing region): Pages' search and nav row, the conversations sidebar frame | 3 | 3 | the sidebar is a `fill` panel (the plan's task 7) |
| 3. A strip in or beside a DataView that must pay the list's gutter: Deploy's sessions toolbar, Mail's toolbar (2), the commit diff's notice, Plugin Studio's compositions strips (3), Sonata's library notices, Tasks' decisions submit bar and closed-decisions row | 7 | 10 | DataView pays for its own slots, or a `text` placement that keeps the strip's block padding (the plan's tasks 3 and 4) |
| 4. A region opened at a distance that is not the surface's, which children read: the file browser (8px), the running-agents band (2px), the attempt pane's row host (2), Deploy's site card body, Debug's boot summary, `GanttMessage`, the two config diffs, the shell output state, the recovery view (3), Sonata's icon rail, reorder's divider | 12 | 15 | the box becomes a surface (a card, a pane layout: pixels move), or the parts export a region placement |

Not replaced by `<Inset>`: where the children are a `Placeholder` or a text `Loading` the pixels would be the same today, but a padder publishes nothing, so a follower placed inside later pays the pane edge a second time (the plan's trap 1b). `Part.State` was not used for group 3 or 4: it adds 8px above and under and its own colour.

**The rule.** `rail/no-rail-in-feature` (`css/rail/lint`): a `rail-*` class token or `railClass()` outside primitives and ui, which exempt themselves. It is a rule of its own because the spacing lint's debt entries cover whole files of content padding, and a rail class in one of them was hidden with it; the spacing lint no longer matches `rail-*`. The 28 files carry per-file debt entries naming their group and the task that removes them. `surface-parts:debt-only-shrinks` now holds this rule too, `local-part` entries included (a local part is no way to keep a rail class), so no new file can write one. Five spacing debt entries whose only content was a rail class are gone with it (those files are now linted for padding).

**Not done, and why.** The 65 `no-adhoc-band` disables stay (decided by the supervisor): they sit on hand-rolled `border-b px-* py-*` strips, moving them onto pane bars moves pixels on about 40 screens, and scoping the rule to primitives has no conforming spelling (a lint contribution can only put file categories out of scope; a path list in `lint/` is refused by `exempt/no-path-allowlist`). They go with the plan's step that deletes the rule. The 6 `no-unowned-overlay` disables go with the overlay hosts.

**Visual result.** Main against the build, 1400x900, by measurement (`surface-shots` / `surface-diff`) and by an independent agent by eye. Nothing moved. Plugin view with its sections open, for `primitives` (also scrolled 500px) and `tasks`: 0 boxes moved, screenshots byte-identical (ba-1796604454-1ty3p5, ba-1796604455-99l3mo). Background activity with the central catalog forced to loading and to failed: the strip's box is the same (x 272, y 40) (ba-1796604457-pmb4ki, ba-1796604458-i5rd1i). Profiling with the runtime profile forced to loading, scrolled to its end: the line's box is the same (x 296, y 835) (ba-1796604460-rm6000). Not compared: the unavailable arms of MCP tools, Icons and Background (a forced read can be loading or failed, not unavailable; read from the stylesheet: `rail-follow` and `rail-x-pane` both pay `--pane-inset` in a `fill` body, and no child follows the rail); phone width; light theme. Behaviour: no scroller, focus target or kept-scroll owner was touched; the scrolled capture of the plugin view matches main's.
## Popover pilot (2026-12-07, task-1796601557-bo8xit)

Decision D17 = A: one popover host on `Part.Panel`, then decide on the rest. Where this section and the sections above disagree, this one is what was measured.

**In short.** A popover can stand on the part without moving, for the two shapes the part already has: a padded popover of loose content, and a popover whose one child runs edge to edge. Seven call sites in six apps are on it; five were compared with main and four are identical to the tenth of a pixel. The fifth, the Builds popover, moved 12px, and for the better: on main its content sat flush on the popover's edge. The pilot also found that 18 of the 39 `InlinePopover` sites cannot move without a visible change or a number at the call site, and that no host in ui-kit (menus, dialogs, listboxes) can draw a part at all today.

### Stop conditions, fixed before the first edit

1. More than one new prop on `Part.Panel`. Not hit: none added.
2. A local part needed. Not hit.
3. Call sites that must each choose a number. **Hit for 18 sites, which were therefore not migrated** (below).

### The host

`InlinePopover` (`primitives/overlay/popover`): 39 written sites, about 50 popovers through its wrappers (`LaunchAgentPopover`, `TagPickerPopover`, `DatePickerPopover`), all of them popovers. It touches no menu, listbox or dialog, whose popups have constraints of their own (a Select's percentage height chain, a menu's rows).

The census proposed `OverlayPanel`. It cannot: `surface-parts` imports ui-kit, so a part drawn inside ui-kit is an import cycle. The same holds one level up: `Part.Card` is built on `row` and `row-actions`, and `row-actions` opened its folded menu through `InlinePopover`. That one site now writes ui-kit's `Popover` pieces itself (same props, same popup).

### The API

```tsx
// before
<InlinePopover
  width="3xl"
  // eslint-disable-next-line rail/no-unowned-overlay -- debt …
  padding="none"
>
  <Stack
    direction="row" align="center" justify="between" gap="none"
    // eslint-disable-next-line rail/no-adhoc-band -- debt …
    className="border-b px-md py-sm"
  >…title, expand button…</Stack>
  <BuildPopoverContent … />
</InlinePopover>

// after
<InlinePopover
  width="3xl"
  layout="fill"
  header={<Fill><Stack direction="row" align="center" justify="between" gap="none">…</Stack></Fill>}
>
  <BuildPopoverContent … />
</InlinePopover>
```

`layout` (`flow` | `fill`) is opt-in, as `PaneChrome layout` was: with it the popover draws `<Part.Panel skin="popover">` itself and `padding` / `rows` are type errors; without it the popover is as before. `header` and `footer` become the panel's bars: they stay while the body scrolls.

### What was added

| | |
|---|---|
| `Part.Panel` props | 0 |
| `Part.Panel` skin values | 1: `popover` (the theme's popover pad on every side; bars padded as a popover's strips were; no scrollbar gutter; the body paints the edge fade every clamped popover has) |
| Theme tokens (`ui/tokens/surface-parts`) | 2: `partPopoverPad` (default `var(--popover-pad)`), `partPopoverBarPadY` (default `space-sm`). Prototypes' theme sets `popoverPad`; its popover kept its 16px with no change to the theme |
| Local parts | 0 |
| ui-kit | `OverlayPanel` / `PopoverContent` `scroll="content"`: the popup floats, sizes and clamps, and leaves inset, strips and scroller to its content. Written by `InlinePopover` only |

### What it removed

Three `padding="none"` props with their three `rail/no-unowned-overlay` disables; the Builds popover's hand-written header (`border-b px-md py-sm`) with its `rail/no-adhoc-band` disable; `build-button.tsx` from Build's spacing-lint debt entry.

### Sites

| Site | App | `layout` | Compared with main |
|---|---|---|---|
| Builds popover | toolbar, every app | `fill` + `header` | moved (below) |
| Context window | agent manager | `flow` | identical |
| Raw JSON | agent manager | `fill` | identical |
| Version list | Prototypes | `flow` | identical |
| Entry-point Add | Plugin Studio | `flow` | identical, 102 elements |
| Site information | Browser | `flow` | this build only (12px on four sides): main refuses the page load to an agent |
| Change folder | Sonata | `fill` | not opened: needs a watched MIDI folder that went missing |

Compared twice: by element (every text, icon, button and field's box relative to the popover), and by an independent agent from screenshots alone, without the numbers. The two agree on every pair.

**The one move** (ba-1796603093-oswgqa; short window, scrolled: ba-1796603246-1rxrl1). On main the "Deployment" label, the Build button and the "Active" pill sit at x = 0 to 1 of the popover and "Up to date" ends on its right edge; the header's title is at 12. On the part they stand at 12 on both sides, and the run row moves 12px in on both sides. Cause: main's popover publishes a rail of 0 (`padding="none"`), so the bands that follow the rail pay nothing; a `fill` body publishes the surface's own text distance as the floor, as a `fill` pane does. Second change: in a short window the header no longer scrolls away. Both judged better by the by-eye agent.

### Keyboard

Checked by hand against main on the Builds popover (`fill`) and Prototypes' version list (`flow`), in a 260px-high window so both scroll: focus on open, Tab order, scroll-into-view while tabbing, Escape, and focus returning to the trigger are the same. One regression found and fixed: with the part's body as the scroller, a click on the body left the focus on the popup around it, which does not scroll, so the arrow keys, PageDown, Home and End scrolled nothing. The popover's body is now focusable by a click (`tabIndex={-1}`). One difference left: Tab after a click on the body goes to the first control of the body, not to the header's (Shift+Tab reaches it); on main the header was inside the scroller. A pane on `PaneChrome layout` has the same shape (the scroller is a child of the focusable box) and was not checked here.

### The sites that do not fit

| Shape today | Sites | On the part |
|---|---|---|
| Default padding | 13 (+ the launch and task-draft popovers) | `flow`. 4 moved, 4 of 4 measured identical; 9 left |
| `padding="none"` | 6 | `fill`. 3 moved; 3 left (the folder picker twice, the reorder editor: each has a footer, which loses the 4px the old strip kept above it) |
| `padding` + `rows` (`xs`, `sm`, `2xs`) | 7 | **No spelling.** The app's `Row` does not step out to the fill edge (the one part that did, `Part.Rows`, had no user and was deleted the same day). In `flow` the rows' text moves in by 8px; in `fill` the rows touch the edge |
| A step that is not the theme's (`sm` 6, `xs` 3, `2xs` 1, `lg` 1) | 11 | Moves to the theme's 12px (4 to 10px), or the site keeps a number |

### Other hosts

| Host | Sites | Cost |
|---|---|---|
| `InlinePopover`, the 12 sites that fit | 12 | Small: one prop each, no move expected |
| `InlinePopover`, rows and odd steps | 18 | A decision first: accept the moves, or a rows answer on the part (a third layout whose body stands on the fill edge). Then medium |
| Menus (`DropdownMenuContent` 15, `CursorAnchoredMenu` 7, `CaretTriggerMenu` 5) | 27 | Large. They live in ui-kit, under the parts: `Part.Panel` must first move to a plugin below ui-kit's hosts (its stylesheet is shared with Pane and Card). Menu items are rows: the rows problem again |
| Dialogs (`DialogContent` 9), sheets | 13 | Medium to large: the same split, plus a `dialog` skin |
| `ControlPanelPopover` | 29 | Not worth it (census, section C): a closed vocabulary with no spacing prop already |

### Recommendation

Finish the twelve `InlinePopover` sites that fit: cheap, no move expected, and the Builds popover shows what it protects (content flush on a popover edge, which the old `padding="none"` allowed). Do not start the rows and odd-step sites before the user decides between the moves and a rows answer. Do not move menus, dialogs or the control panel: the part would have to be split out from under Card first, for no visible gain.

### Follow-up batch (2026-12-08): the sites that fit

Decision D20 = A landed the pilot as is (08ca0c3b98). Eleven more `InlinePopover` sites are on the part, one prop line each: eight default-padded ones on `flow` (the Wish / task-draft popover, the launch popover, Prototypes' frame source picker, Pages' text colour and link, the enum inline editor, the DataView filter's value picker, the Claude sign-in fix) and three `padding="none"` ones on `fill` (the reorder editor's Add, the folder picker twice), which drops their three `rail/no-unowned-overlay` disables. All eleven were opened on main and on the build: identical element by element, and the same to an independent agent by eye. The three `fill` hosts keep the strips their content writes itself (the folder picker's path bar and footer, the reorder editor's bands); moving those onto the panel's `header` / `footer` is the 4px change noted above and was not done.

**A click-focusable body can change a host's behaviour.** The twelfth site, the UI-context chip, has the same pixels on the part but stays on its old body: inside a task description, a click on the popover's body closed it. Cause: the description editor (`tasks/task-description`, `description-view.tsx`) leaves edit mode when focus leaves its DOM, unless focus comes back into its React tree before a microtask runs. That holds when a popup takes focus from script (on open) and not when a mouse click moves focus between two elements of a portaled popup: the microtask runs between the blur and the focus, the editor unmounts, the chip and its popover go with it. On the old body a click focused nothing new. The real fix is the editor's rule (decide after the focus event, or ask whether the new target is in its React tree), not the part's: any popup with a focusable element opened from that editor has the same bug today. Checked for it everywhere else: on the eleven sites and the pilot's six openable ones, a click on plain content leaves the popover open and its host's state intact (draft text, selection toolbar, inline editor, filter rule), as on main; the only difference is that focus lands on the body's scroller instead of the popup.

`InlinePopover` now has 18 sites on `layout` and 20 on the old arm: the UI-context chip, the 7 rows popovers, the 11 odd-step ones and the date-picker wrapper, which forwards its caller's `padding`.

### Not done

`InlinePopover`'s old arm stays (20 sites after the follow-up batch), so `rail/no-unowned-overlay` stays. A part popover's body scrolled sideways where the old popup clipped; the follow-up batch made it vertical only, as the old body was. (A card dragged sideways in the Wish popover makes the body scroll after it mid-drag and snap back on drop; that is the drag's auto-scroll and happens on the old body too, measured on main.)

## Note 2026-12-07: the old pane bodies are gone (task-1796601547-5yoojc)

Decision D17 = A (one system). The 27 `<PaneChrome>` sites that stated no `layout` (the census's "old pane bodies", [`2026-12-05-global-edge-spacing-census.md`](2026-12-05-global-edge-spacing-census.md), tasks 3 to 8) are on the part, and `PaneChrome`'s `inset` prop and default body are deleted. Where this note and "Rollout batch 5", "What remains" disagree, this note is what is on main.

**In short.** A pane states `layout`, or is one of two named exceptions that have none: `floatingHeader` (the Website's chrome) and `header="card"` (Prototypes' canvas). A bare `<PaneChrome pane={p}>` is a type error. Twenty-three sites moved with no change on screen, in seven pushes, one per app. Two panes move 4px and were shown to the user first (D18 = A: both on `flow`). One prop was unfrozen (`overlay` with `layout`), one theme token was added (`contentInsetContainer`), no layout and no per-pane number. A regression that every pane on the part already had was found on the way and fixed on its own (the keyboard did not scroll the body).

### Panes

| App | Pane | Before | Now | On screen |
|---|---|---|---|---|
| Agent manager | Home, Responsiveness trend, Attempts (3 arms) | default body | `fill` | nothing |
| Browser | web page pane | default body | `fill` | nothing |
| Plugin Studio | plugin pane | default body | `fill` | nothing |
| Mail | Sorting check, its message pane, attachment pane (3 arms) | default body | `fill` | nothing (see "not compared") |
| Pages | page pane, block pane, trashed page (one surface, with `overlay`); their six pending / missing / failed arms | default body + `overlay` | `fill`, the overlay in the part's own layer | nothing |
| Prototypes | gallery, gallery column | `inset="content"` | `fill`, the inset from the theme | nothing |
| Sonata | library | `inset="content"` | `fill`, the inset from the theme | nothing |
| Tasks | decisions tray beside a conversation | `inset="document"` | `flow`; loading and failed are a `Part.StandIn` | content 4px lower (12px to 16px under the header); loading and failed 12px higher (read) |
| Deploy | add-server form | `inset="document"` | `flow` | the form 4px lower |

Chord's trainer and Sonata's player and song peek, held by batch 5, landed during this task (D16 = A) and are that batch's.

Read and left, as the task asked:

| Pane | Why |
|---|---|
| Website: `WebsiteChrome` (about twenty pages) | `floatingHeader`: the header is pinned inside the body's own scroller, which a `Part.Pane` cannot hold. Not trivial: each page is its own geometry under that scroller (the parts' "local part" row). Named exception 1 |
| Prototypes: canvas | `header="card"` over an edge-to-edge canvas. Named exception 2. Its missing state pads `p-lg` itself (content) |
| Mail: threads list | draws no `PaneChrome` (the app sidebar names the view) and opens its own `PaneScroll`: `PaneScroll` therefore stays exported |
| Mail's reader, Sonata's player and song peek (loaded), Prototypes' present page, Files' home loading arm, Home, Isle, Desktop, Keyboard Party, Places' map | no `PaneChrome` at all: outside the old props |

### What changed in the primitives

| | Before | Now |
|---|---|---|
| `PaneChrome` body | `layout`, or `inset` (`chrome` / `content` / `document`) over a `PaneScroll` | `layout`, or `floatingHeader`, or `header="card"`: three signatures. No `inset`, no default body. A caller past the types with none of the three throws |
| `overlay` with `layout` | type error (the part's overlay layer was frozen) | handed to `Part.Pane`'s `overlay`: one layer over the body, between the bars. A piece that is decoration (`pointer-events-none`) stays click-through |
| The inset that follows the pane's width | `inset="content"` on the pane: the root became a container and published the theme's `contentInset` | theme only. `parts.css`: a `fill` pane's floor is `var(--content-inset, <the pane edge>)`, and the pane is a container when the theme sets the new density token `contentInsetContainer: inline-size` beside `contentInset` (Prototypes, Sonata). It reaches every `fill` pane of the app, no longer the panes that asked: the same panes today |
| `rail/no-pad-under-owner` | covered `inset="document"` panes | its pane arm is gone (`Column inset` and padded overlay panels remain) |
| The part's scroller | not focusable; `PaneChrome`'s focusable Ctrl+A scope stood AROUND it | focusable by a click, not by Tab, in `PartPane` and `PartPanel`; a pane's is also the body's Ctrl+A scope (5468c9f938) |

Why two tokens and not one: `container-type` cannot be derived in CSS from "the inset is set", and making every `fill` pane a container was refused for the reason `inset="content"` was opt-in (a container is the containing block of an un-portaled `position: fixed` descendant and the nearest container of an unnamed `@container` / `cq*`): 64 `fill` sites would have had to be checked for a gain no screen shows.

### The counts

| Count | Value |
|---|---|
| `<PaneChrome>` sites without `layout`, before | 27 in feature code (29 with the three batch 5 held) |
| After | 2: the Website's chrome (`floatingHeader`), Prototypes' canvas (`header="card"`) |
| Sites moved here | 25: `fill` 23, `flow` 2 |
| Props added to `Part.Pane` / `PaneChrome` | 0 / 0; removed from `PaneChrome`: `inset`; one exclusion lifted (`overlay` with `layout`) |
| Layouts added | 0 |
| Theme tokens added | 1 (`contentInsetContainer`, density group) |
| Per-pane numbers added | 0 |
| `Part.StandIn` written | 2 (the tray's loading and failed arms) |
| Pushes | 1 fix, 7 without a visible change, 1 last (the two moved panes, the deletion, this note) |

### What the task showed

1. **Every pane on the part had lost keyboard scrolling.** `PaneChrome` wrapped the part in its focusable Ctrl+A scope, so a click on plain content focused a box around the scroller and PageDown, the arrows and Space scrolled nothing (about 130 panes; Places' panels the same way through their host surface). Seven rollout batches compared boxes and pixels and none pressed a key. The independent review found it by reading; `e2e/keyboard-scroll.ts` now checks it on a build.
2. **A screenshot does not see behaviour.** The same holds for the find bar's tick strip, which the part's overlay layer would have made take the pointer over the scrollbar: no pixel moved.
3. **Space still scrolls nothing on a screen that mounts a graph canvas** (task detail). React Flow's default pan key is Space and it prevents the key's default on the document. It is `graph-canvas`'s, older than the parts, and reported to the supervisor.
4. **`inset="content"` was a theme value with a per-pane switch.** The token existed; only the switch was a prop.
5. **An unmoved body is `fill`, whatever it pads.** The scoreboard's 24px `Inset`, Mail's check panes and the attempts' row region are content; `page` or `flow` would have moved them.

### Visual result

Main against the build, 1400x900, dark, toasts and hints hidden, by element measurement and by an independent agent by eye without the numbers; the two galleries also at 900 and 2000px. 28 pairs.

- **Nothing moved** in the 23 `fill` sites that could be reached: Home, Responsiveness trend (it differs only by the fork's data: a one-line summary against two), Attempts, the web page pane, the plugin pane (known and unknown id), Sorting check, Pages (a long page, the same scrolled then reloaded, a short page, a trashed page, a missing page, a block, a missing block), the gallery (and scrolled then reloaded, and as a column), the library (and scrolled then reloaded). By eye: identical or data only.
- **Moved, as expected**: the decisions tray (rows, "25 closed", Submit 4px lower) and its missing line (4px lower); the add-server form (4px lower). By eye: about 4px, nothing sideways, neutral.
- The add-server form on `page` (the option D10 pointed at) was captured too: 8px in on each side and 12px up, the first label 8px under the header (Deploy's theme gives a page no top padding). Judged worse. The user chose `flow` for both panes (D18 = A).

Pairs: ba-1796603122-fpmvgv ba-1796603124-sk3t92 (tray; missing), ba-1796603125-ottww7 (add-server form, `flow`), ba-1796604554-cwkz2m (add-server form, `page`), ba-1796603131-l4v1v5 (Pages, a long page), ba-1796603133-unrfm0 (gallery, 1400px), ba-1796603134-u8hozf (library, 2000px).

Tried in a browser: PageDown, ArrowDown, Home and Ctrl+A after a click on plain content in a `flow`, a `fill` and a `page` pane and in Places' side panel (dead on main before the fix, working after); Ctrl+F in a page (the bar in place, 11 matches, 11 ticks, the tick strip click-through).

Not compared: Mail's attachment pane in every arm and the check's message pane (no thread with a file in the local database; read from the code); the Attempts pane's and the tray's loading and failed arms and Pages' pending and failed arms (the forced read did not reach them, or the resolve guard answers first; read from the code); the gallery column at 900 and 2000px; a user theme that sets `contentInset` on another app (it would now reach that app's `fill` panes); phone width; light theme; a classic-scrollbar system.

### Review

An independent agent reviewed the whole diff against the merge base, and a second one the keyboard fix alone. Applied: the keyboard regression (above); the tick strip; a loud failure for a body with no layout; six stale doc statements. Its other findings, not applied: `rail/no-pad-under-owner` no longer flags a padded root under a `flow` pane in an app with a debt entry (the spacing lint sees it only where the file is linted); every pane body is now a positioned, isolated box (`.part-body`), so an absolute descendant with no positioned ancestor of its own is placed against the body (spot-checked, none found).

### What remains

Nothing for panes. `floatingHeader` and `header="card"` are the two spellings left beside `layout`, by decision. Outside panes, the census's tasks stand: the popover pilot, feature code's `rail-*` tokens, and the rail's deletion plan.

## Migration

1. **Build the parts, change no app.** The reset in the padding utilities and scroller primitives; Pane slots and layouts, Panel, Card, the content parts; the rail compatibility exhibit (an unmigrated DataView and `Loading` on both placements); the unmeasured cases of "Two mechanisms, measured"; one exhibit per recipe; the lint rule with generated debt entries. The four requirements of the held-out section run here.
2. **Pilot: Places**, as the brief names it. 40 sites, 7 band disables, floating panels over a map. Six parts absorb about 34 of its 42 sites (panel header / body / footer / state 13, card body and footer 5, callout 5, facts 4, rows 4, media pill 3). **Places is a weak pilot on its own**: it has one pane, a map, so it exercises Panel and Card only, the family already built, and none of what the review found risky (pane bodies, DataView, slot contributions, the rail compatibility).
3. **Second pilot: Tasks** (25 sites; list, detail, DataViews, and a detail pane built from slot contributions). Open decision 6.
4. **App by app**, small first: backup, build, events, review, settings and config, tasks, plugin-studio, deploy, prototypes, file-explorer, mail, pages and page (`Block`), chord, sonata, stats (onto `DataTable`), conversations (141 sites, the transcript cards), shell and desktop chrome, website. **Debug last**, with no visual check.
5. **Primitives off the rail**, then delete it.

Each app migration ships with before/after pairs; a diff must be neutral or better.

**How slices 1-3 are absorbed.** They stay on main and become the first implementation behind the parts; the tokens keep their values, so the renames are zero-diff.

| On main | Becomes |
|---|---|
| `OverlayPanel` `header` / `footer` | Panel slots |
| `OverlayPanel` `padding`, `rows` | gone: every Panel has the three edges |
| `menu-field` room | Panel `search` slot |
| `Column inset` / `rules` (2 users) | Panel in a docked host |
| `Band` (2 feature users), `Separator bleed` | surface bars, Rule |
| `PaneChrome inset="document"` (15 feature files) / `"content"` / `"chrome"` | `layout="flow"` / a skin token / `layout="fill"` |
| `PaneMessage` (70 uses), `Placeholder` (148 feature uses) | State |
| The pane edge (`documentPadX`) | the Pane skin's `text` inset |
| 3 rail lint rules, 85 disables | the one rule; disables leave with each app |
| Debt tasks task-1794239361-kagy27, task-1794490549-cbyqt4 | closed by the migration (reading columns are `layout="reading"`) |

## Open decisions

**No visual decision is asked now.** Every skin token keeps today's value for its host, so building the parts changes no pixel. Four visual questions are latent and will be put to the user as before/after pairs, or as prototype variants where there is a choice, when the pilot reaches them: one `fill` distance per surface where a screen draws several; inset pill or edge-to-edge row fill per surface kind; whether popover, dialog, sheet and sidebar really share one skin shape; the rhythm between sections.

1. **Mechanism.** Pad and step out with resets (recommended, on the measurements), or lines.
2. **Coverage that is good enough.** Proposed kill numbers: v1.1 fully expresses at least 60% of prototypes made after today and at least 80% of twenty app panes read in full; and in the pilot, at most one local part per screen. The first draft proposed 80% of held-out prototypes; v1 scored 43%, and I am lowering that bar to 60% for v1.1 because I cannot tell the two readings above apart. That is a judgement, not a result: say if 80% should stand.
3. **Gap.** Keep `Stack gap` and decide after the pilot (recommended), or ban it now as the brief says.
4. **Archetypes as recipes and exhibits** (recommended), or as components.
5. **Hero and landing pages** (5 panes, 5 held-out prototypes) are left to local parts of the website. Confirm, or ask for a marketing-band part.
6. **Pilots.** Places then Tasks (recommended), Places alone, or another pair.
7. **Home of the parts.** `primitives/css/surface-parts` was created under the css umbrella for the exhibit. Confirm, or name another home.
8. **Leaf work** (table cells onto `DataTable`, media pills, code boxes: about 125 sites). Part of this effort, or separate tasks (recommended).
9. **Promotion threshold.** Candidate at two apps, mandatory at three (recommended).
10. **`data-geo` on parts.** The exhibit's parts forward one attribute for the geometry harness. Keep it as the parts' only pass-through (recommended), or measure through children only.

## Verification (of a later implementation)

- `./equin check layout-geometry`: every part exhibit, the region kit in every body, the traps exhibit.
- `./equin exempt list`: the debt count falls by the migrated app's entries and nothing else.
- Per app: before/after pairs registered with `register_before_after`; the counts of "What to count after the pilot".

## Review findings

An independent agent reviewed the first draft and the exhibit, checked the counts against the repo, and reasoned about the CSS. What changed:

| Finding | Change |
|---|---|
| Under lines, a bare string or a child of a `display: contents` wrapper lands in the first 4px track; a part outside the grid displaces its own label | Confirmed by measurement (`surface-parts/wrappers`). A second mechanism was built and measured beside it; the recommendation moved to it |
| The trap table claimed more than the exhibit measured | Rewritten as what is measured, with a list of what is not |
| The rail compatibility publication cannot serve a child on `text` and a child on `edge` with one set of variables | A `Full` republishes; the claim is marked unproven and gated on an exhibit |
| Replacing the failed 80% threshold with a looser rate was goalpost-moving | Both readings stated; four requirements and kill numbers set; the lowered bar is now an explicit open decision |
| The lint is rung 3, with holes (style objects, a plugin's own CSS, no ratchet, census buried among 430 sanctioned entries) | Said so; the holes are in the rule's scope; debt can only shrink; local parts get their own kind |
| Places exercises only the family already built | Said so; Tasks proposed as second pilot; raised as a decision |
| "None of these is visual" was wrong | Replaced by the latent visual questions and when they will be shown |
| Counts off (variables 9 → 10, `inset="document"` files 20 → 15, margins uncounted, 340 files untraceable) | Corrected in place |

Not acted on: the reviewer could not run a browser, so its CSS findings were predictions; the wrapper exhibits now measure them.

## 2026-12-08: the three lengths became the edge protocol

`--part-out-fill`, `--part-out-edge` and `--part-owed` (above: "Three registered lengths", "The reset") are now start / end pairs plus `--part-end`, published by the rail's region classes and the control panel as well as by the parts: `surface-parts/CLAUDE.md`, "The edge protocol", and the dated note in `research/2026-12-07-global-one-spacing-system-rail-deletion.md`. A one-sided padder resets its own side only.
