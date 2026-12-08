# Script-written CSS custom properties: declared, with their reach

Task: task-1796734117-7da0ey (Places phone sheet drag stutters).

## Context

Dragging the Places phone sheet (`DetentSheet`) stutters. Measured on main at
390×844 with touch and the CPU throttled 4× (`places-map/e2e/sheet-drag-perf.ts`):

| | frame p50 | p90 | max | restyled per move |
|---|---|---|---|---|
| as shipped | 117 ms | 1417 ms | 2283 ms | ~16,600 elements |
| `--sheet-offset` registered `inherits: false` | 33 ms | 67 ms | 83 ms | 1–9 |

The cause: every touch move writes `--sheet-offset` on the sheet root. Custom
properties inherit, so each write restyles the sheet's whole subtree: 14.6k
elements, because the list renders all 448 places in view.

This is the third bug of its kind, and the fourth of its family:

- the phone `BottomSheet` / popover sheet's `--sheet-drag`, which has the same shape;
- `floating-surface` / base-ui's `--available-*` vars, which restyled ~63k
  elements per reposition. It was patched by hand in `app.css`
  (`[data-overlay-panel] > * { --available-*: initial }`);
- the family: `data-input-modality` on `<html>`, 7k restyles per flip, which led
  to `css/script-state`.

Nothing makes the writer say who reads the var, so the expensive spelling
(inherited, written on a big container, per frame) is the default one.

## End state

Every CSS custom property that script writes, imperatively or through a React
`style` object, goes through a **declared var**. The declaration names its
**reach**:

- `reach: "self"` — only the element it is written on reads it. The var is
  registered `@property { syntax: "*"; inherits: false }`, so a write restyles
  that element alone. Universal syntax with no initial value keeps every
  `var(--x, fallback)` reader behaving exactly as before.
- `reach: "subtree"` — descendants read it on purpose (a scroll scene's
  `--h`, the rail vars, base-ui's `--available-*`). It stays inherited, and
  the declaration carries a written `why`. That is documentation, the weakest
  rung, and the plan says so.

A lint rejects every other spelling: a raw `el.style.setProperty("--…")` /
`removeProperty("--…")`, and a `"--…"` key in a JSX `style` object. A check
keeps the declarations sound: literal names, one declaration per name.

The answer to "would it have prevented them":

- This bug and `--sheet-drag`: yes. Both are `self`.
- `floating-surface`: only partly. Base-ui shares the names and its panel reads
  them from its parent, so they are `subtree` with a reason, and the `app.css`
  cut stays as a guard for base-ui's own writes.

## Design

### 1. `plugins/primitives/plugins/css/plugins/script-var/` (new, nested under `css`, beside `script-state`)

- **`core/`** holds the types and the pure declaration:
  `defineScriptVar({ name: \`--${string}\`, reach: "self" } | { name, reach: "subtree", why: string })`.
  It returns a handle with no `name` getter, following `script-state`'s rule:
  - `set(el, value: string)` / `clear(el)` — imperative writes;
  - `style(value)` → `{ "--x": value }` typed as `CSSProperties` — spread into a JSX `style`;
  - `read(el)` — the computed value, for the few readers in script.
- **`web/`** registers a `self` var on first use with `CSS.registerProperty`
  (`{ name, syntax: "*", inherits: false }`), once per realm.
  - Feature-tested, because the browser floor's Firefox 115 lacks it. Without
    it, the var stays inherited: the same behaviour as today, slower but not
    broken. That is documented in the file.
  - Re-registration after a module re-evaluation (HMR) throws
    `InvalidModificationError`. Only that error is caught, with a comment;
    anything else is rethrown.
  - Under jsdom there is no `CSS.registerProperty`. The feature test covers it.
- **`check/`**: `script-var:declarations`, a fold check shaped like
  `script-state/check`. It requires a string-literal `name` and a literal
  `why`, and one declaration per name across the repo.
- `CLAUDE.md`: the rule, the reach choice, and the measured incidents.

### 2. Lint: `plugins/framework/plugins/tooling/plugins/lint/plugins/css-var-safety/`

Rule `css-var-safety/no-raw-css-var-write`, modelled on
`scroll-safety/no-adhoc-scroll-write`:

- It reports `X.style.setProperty(<"--…" literal or template>)` and
  `removeProperty(…)`, and in a JSX `style={{ … }}` object a property key
  starting with `--`.
- Its message names `defineScriptVar` and the reach question.
- Header: `Compensates for: a style write cannot say who reads the var; the declaration is the API change, this rule guards its bypass`.
- `noDebt`: the only exemptions are `sanctioned`. They are script-var's own
  `web/internal`, and the writers of arbitrary names: `embed/frame/agent`
  `setVars` and `media/film`'s e2e renderer, each with a reason.
- A test sits beside it with the `createRuleTester` convention.

Out of scope, stated in the docs: Tailwind arbitrary properties
(`[--x:…]`) and plugin CSS, which are static declarations, not script writes.

### 3. Migration

The rule for each writer: read its readers. Use `self` if the reading rule
applies to the written element, otherwise `subtree` with a `why`.

From the inventory:

- **self**: `--sheet-offset` (detent-sheet), `--sheet-drag` (sheet-form),
  `--eased-height` (streaming-message), iceberg's `--row` / `--row-open` (drop
  its hand-written `@property`).
- **subtree**: `--available-*` / `--anchor-*` (floating-surface; reason: base-ui
  shares the names and its panel reads them from the positioner — the `app.css`
  cut stays), `--tile` (image-viewer: the tiles read it), slot widths
  (data-view list), `--sonata-rail-h`, `--chord-chart-progress`,
  `--pull-arc-offset`, the layout-harness `--rail-*`, and the website scenes'
  vars.
- **Where a per-frame `subtree` write lands on a big container,** consider
  moving the write onto the reader instead. A candidate is `--tile` while
  pinching. Each agent measures before changing it and reports.
- **React `style` objects**: 71 keys in 36 files, migrated the same way.

## Execution

1. **Me, first:** the `script-var` plugin, the lint rule as `warn`, the check,
   both sheets and streaming-message.
   - `./equin build`, then `sheet-drag-perf.ts` against the build. Expected:
     ~1–9 elements restyled per move, frames near the measured 33 ms at 4×.
   - `register_before_after` for the drag.
2. **Parallel migration**, in Opus agents on disjoint file sets of this
   worktree. Each one runs `./equin check` on its files and reports each var's
   reach with the reader it found:
   - A: the website scenes (`apps/website/**`);
   - B: the imperative writers in primitives, data-view, overlay, sonata,
     chord, embed, film and layout-harness;
   - C / D: the React `style` object keys, split by area.
3. **Me:** switch the rule to `error`, build, `./equin check`, and
   `./equin test` on the touched plugins. Then an independent review agent
   reads the diff from the merge-base.
4. **Follow-ups, filed after the push:**
   - window the sheet's place list (448 rows in the DOM at peek);
   - trace the ~33 ms that remain per frame at 4× throttle.

## Verification

- `sheet-drag-perf.ts` before (main) and after (build): frame p50/p90/max and
  restyled elements per move. The same flow on a phone popover sheet
  (`--sheet-drag`).
- The website scenes and the overlay panels, by eye on the build. Each
  `subtree` var keeps inheriting, so there should be no visual change.
  `exhibit-shot` where an exhibit exists.
- The lint rule test, the check's own tests, `./equin check`, and
  `./equin test` for ui-kit, data-view and floating-surface.
