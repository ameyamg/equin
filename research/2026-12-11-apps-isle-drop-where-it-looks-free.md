# Isle: a building drops wherever it looks like it can

## Context

The user could not move Image Studio's building anywhere (task-1796955922-fe9j84). Investigation on main's
world `1/9` showed the drag works, but `newPlotAt` (`plugins/apps/plugins/isle/plugins/world/core/internal/move.ts`)
refuses land that looks free, for reasons nothing on screen shows:

- **Ground boxes wider than the painting.** `plotBoxes` widens `g` to the signpost and pads it by 4. `plotsClash`
  adds an 8 px gap. Fairground drop: the camera's `g` edge touches Mail's `g`.
- **Tidiness rules.** The building in front may not cover the `k` (door + sign) of the one behind, nor 30 % of its
  `u`. Fairground drop: the camera would cover Files' sign, which is drawn on top of everything anyway.
- **Margins beyond the paint.** `CLEAR` is trunk 31 / street 22 / spur 18 / square `r+18`, against painted
  half-widths `ROAD_R` of 22 / 15 / 12 and the square's `r`.
- **Undrawn district borders.** `territoryMargin < 30` refuses a spot as `terr`. Nothing paints a district edge.
- **Candidates only.** The search tries the nearest 32 precomputed candidates within 180 px. Brindle, Market Green:
  2 candidates fit but were never tried.
- **Straight door paths.** The door path is tried as straight spurs to a few net points, so a door with an obvious
  way out is refused as `path`.
- **No feedback.** A refused drop shows a red shadow (barely visible when zoomed out) and never says why.

**The user's rule:** if it looks like the building could be dropped there, the drop is accepted. When it can't be,
the reason is something the user can see.

**The user's choice:** a building that outgrew its plot (Image Studio over Tap Tap Party) is left where it is. The
user moves it, which this change makes possible.

## Design

### 1. One pure drop function whose refusals can only be visible things (rung 1)

`newPlotAt` is replaced by `dropAt(M, placement, residents, appId, x, y): Drop`, in `world/core/internal/move.ts`.
It evaluates the exact point (the ghost's door). It does not snap to the nearest candidate.

```ts
type Drop =
  | { kind: "ok"; target: MoveTarget }       // stay | plot (lot / swap) | new
  | { kind: "refused"; why: DropRefusal };
type DropRefusal =
  | { kind: "water" }
  | { kind: "road" }                         // a trunk, street, lane, bridge or pier, at its painted width
  | { kind: "square" }                       // a square's paved ring, at its painted radius
  | { kind: "dock" }
  | { kind: "building"; appId: string }      // another building's painted ground
  | { kind: "lot"; plotId: string }          // an empty lot's drawn patch (dropping on the lot itself takes it)
  | { kind: "no-way-out" };                  // no path from the door to any road or square
```

There is no variant for a margin, a district, a sign or a candidate, so a hand move cannot be refused for one.

The checks at the drop point live in a new `world/core/internal/drop.ts`. They cover only what is drawn:

- **Land:** the building's own painted ground (`footprint.ground`, not the sign-widened `g`) stands on land
  (`M.height` probes, as in `groundOK`).
- **Roads:** clear of every road polyline at its painted half-width. Read from `ROAD_R` (`roads.ts:22`) and the
  landing, pier and bridge radii already used by `layout.ts`. No `CLEAR`. The radii move into one exported table
  that both the painter and this check import, so the check cannot drift from the paint.
- **Squares:** clear of a drawn square's paved ring, using `t.r` with no `+18`, and only for squares `layout.ts`
  actually draws.
- **Other buildings:** their painted ground (`footprint.ground` at their plot), plus their signpost's foot, with
  no gap.
- **Upper bodies and signs:** they may overlap freely. Depth is drawn by y order, signs are drawn on top, and people
  are cut out by the solid mask.
- **Empty lots:** an empty lot occupies only its drawn patch (`lotPatch`, `paint.ts:875`). A wild lot occupies
  nothing. Dropping onto a lot's own spot takes that lot.
- **Door path:** a lane from the door to the nearest road or square, found with the walk grid's `findPath`
  (`world/core/internal/walk.ts:164`) over land, avoiding painted ground. It is then simplified into the plot's
  `lane`. `layout.ts`'s `wornRoads` already bends lanes off ground bands. Refused only when no path exists.
- **District:** the slot whose territory contains the door (largest `territoryMargin`), with no minimum margin. The
  plot id is that district's next id, as today.
- **Sign side:** the side whose signpost foot lands on free ground, else the preferred side. The sign never blocks
  a drop.

`moveTargets` (existing lots and swaps) keeps working. A target there is used when the ghost is within `MOVE_SNAP`
of it, as today. Its fit check (`canTake`) switches to the same visible checks, so the empty lot north-west of Pages
(9 px narrower than the camera's `g`) is accepted.

`applyMove`, the `plots` endpoint and the stored row shape are unchanged. A `new` target is still a plot with
`g` / `u` / `k`, so automatic placement of later apps keeps avoiding it.

### 2. Automatic placement keeps its tidiness rules

`placeResidents` (new apps) still uses `groundOK` / `standAt` with `CLEAR`, `territoryMargin`, the `k` and `u`
rules, and the candidate rows. Tidy spacing is right for an island that lays itself out. A hand move answers only
to what the user sees. A comment at both entry points says which rule set each uses, and why.

Hand-placed plots are ordinary plots to automatic placement, so a later app never lands on them.

### 3. Engine: exact drop, readable feedback

In `renderer/web/internal/engine.ts`:

- `pickTarget` calls `dropAt` at the ghost's door. The memo per `MOVE_CELL` stays. `DROP_REACH`, `DROP_TRIES` and
  `DROP_SNAP` are deleted from `move.ts`. Wheel zoom and edge-scroll re-run `pickTarget`; today zoom does not.
- A refused drop shows a small label by the ghost naming the reason: "In the water", "On the road",
  "On the square", "Over Mail" (from the app's name), "On an empty lot", "No way to a road". The red shadow stays.
- The target outline, the shadow and the label are sized in screen px (divided by `cam.z`), so they stay readable
  zoomed out.

### 4. Footprints declared as painted

The visible checks trust `footprint.ground`. The buildings' footprint suite (`buildings/core/testing`,
`paintedExtent`) gains an assertion that each declared `ground` box is within a few px of the painted ink, not just
containing it. A loose box would make open-looking land refuse again. This is a test, rung 2/3: it checks a
declared value the API cannot derive, because placement is pure and cannot measure.

### 5. Misfit buildings

Nothing moves them automatically (the user's choice). Their current spot stays a `stay` target. Lifting one hides
it, and its plot counts as free while it is lifted, as `clearable` does today, so it can always be dropped elsewhere.

## Files

- `plugins/apps/plugins/isle/plugins/world/core/internal/move.ts`: `dropAt` replaces `newPlotAt`; `canTake` uses
  the visible checks; the `DROP_*` constants are removed.
- `plugins/apps/plugins/isle/plugins/world/core/internal/drop.ts` (new): the visible checks, and the door path via
  `findPath`.
- `plugins/apps/plugins/isle/plugins/world/core/internal/roads.ts` and `layout.ts`: one painted-radius table shared by
  the painter and the checks.
- `plugins/apps/plugins/isle/plugins/world/core/index.ts`: export `dropAt`, `Drop`, `DropRefusal`; drop `newPlotAt`.
- `plugins/apps/plugins/isle/plugins/renderer/web/internal/engine.ts`: `pickTarget`, the refusal label,
  zoom-independent feedback, `pickTarget` on zoom.
- `plugins/apps/plugins/isle/plugins/buildings/core/testing` and the footprint suite: the tight-box assertion. Fix
  any building whose declared ground is loose, Image Studio's camera first.
- `plugins/apps/plugins/isle/plugins/world/core/CLAUDE.md` / the isle `CLAUDE.md`: the two rule sets.

## Verification

- **Pure tests** (`world/core/internal/move.test.ts`, new). Fixtures: seed 1, residents made with `residentOf`
  from the real building specs, and the stored world `1/9` placement exported as a JSON fixture.
  - The Fairground drop (≈1955, 2890) and the Brindle Market Green drop (≈6150–6250, 1300–1400) are accepted,
    exactly at the drop point, unless a named visible object overlaps.
  - Points in the sea, on a trunk, on a square or over a building are refused with that reason.
  - Property: over a grid of land points, every refusal names an object whose painted extent really overlaps the
    building's painted ground (re-checked geometrically), or the door has no path.
  - Every accepted `new` plot passes `applyMove`, and a following `placeResidents` places a new app clear of it.
- **`./equin test`** on the isle plugin, then `./equin build`.
- **E2E on the worktree build** (writes allowed there): a repeatable `world-view/e2e/move-drop.ts`, built from this
  investigation's script.
  - Start, lift Image Studio (found by the `grabbing` cursor), drop in the Fairground spot and in Brindle's Market
    Green.
  - Expect `POST /api/isle/plots/move` → 200 and the building drawn there after reload.
  - Screenshots of a refused drop show the reason label, zoomed in and zoomed out.
- `register_before_after` for the drag feedback (label and zoom-independent outline).
