# world

Isle's world as pure data: a deterministic function of (seed, ordered residents, stored placement).
No DOM, no canvas. A port of the prototype `proto-1794374690-9xmb84`'s `islands.js` and the pure half of
`scene-island.js`, same shapes and placement rules.

- `WorldModel(seed)` — the archipelago: hand-shaped home (Equin Isle: lake, river, dock) plus generated
  islands (`planIsland`: soft primitives → signed-distance height grid), each with district slots and
  hills. Everything lazy and memoised: an island's shape is rasterised on first read.
- `placeResidents(world, placement, residents)` → a new `Placement`. **Append-only**: an app keeps its
  plot; a plot outlives its app as a lot a later app may take. A `Resident` is an app's id, its **group**
  (the leaf category tag id it is filed under) and **region** (that tag's root id) — both `NO_GROUP` (`"_"`)
  for an uncategorised app — and its building's DECLARED footprint (`buildings/core`) — placement never
  paints or measures, nor reads the category tree: the caller passes group and region. Build one with
  `residentOf(app, spec)`.
- **Grouped by category, densely.** A district holds the apps of ONE **region** (the root of their
  category tag; `districtRegion`: a district's kind is its first plot's region). A new app joins a district
  of its own region — the spot its setting likes best (`bestSpot` tries every candidate before calling a
  district full), the emptier district breaking ties — on a lot it fits or a new plot. A region with no
  district opens one on the slot that holds the most of its apps still to come in this call (each tried in
  turn on a copy of the island's plots, up to `KIN_TRIAL`), so a big category gets a big district; it opens
  another only when no spot of its own fits. A new island only when the revealed sites are all taken (home
  holds five districts — the default tree's five roots). A plot keeps the `group` / `region` it was made
  for (append-only: re-filing never moves a building).
- `liftBuilding` / `applyMove` — moving a building by hand (`drop.ts`). A hand move answers only to what
  the island DRAWS, not to placement's tidy rules: `liftBuilding(world, placement, residents, appId)` → a
  `Lift`, judged against the layout with the building lifted. `targets` lists existing plots it may go to
  (`stay` first — a drop over its old spot, nothing written — then empty lots and swaps its painted ground
  fits). `at(x, y)` is a drop anywhere else, asked live under the cursor: a NEW plot exactly at the point,
  or a `DropRefusal` naming what is drawn there — the sea, a road at its painted width (or the trunk a new
  district would lay), a square's paving, the dock, another building's painted ground or signpost (`Over
  <app>`), an empty lot's fenced patch, or a door with no way to a road. Nothing else refuses it.
  `confirm(target)` re-judges against the layout as it will be after the move (roads relaid) — the engine
  asks it once the pointer rests and before writing. `applyMove` then retires each clearable plot the new
  one overlaps, so no two live plots share ground. `restoreLot` gives an empty lot back to nature (`wild`).
  New apps are still placed by the tidy rules (`placeResidents`), clear of a hand-moved building's plot.
- A plot is never deleted (ids are positional, `<district>:<n>`). One built over (by a move's new plot,
  or a duplicate made before 2026-11-15) is `retired`: kept for its place, but no land at all (never
  drawn, never taken, in no one's way).
- `layoutWorld(world, placement, residents)` — what is revealed: islands, roads (with samples and
  bridge flags), squares, buildings, empty lots, ferries, piers, the world rect.
  Roads are **laid as footpaths at layout time** (`footpath.ts`, `wornRoads` in `layout.ts`); the routed
  lines (`roads.ts` trunks, a plot's stored `lane`) are what placement checks clearances against and are
  never changed, so stored plots stay valid. `Road.pts` / `samples` — what is painted, stamped on the walk
  grid and walked by villagers — are:
  - trunks and streets: the routed line, chained through square-less nodes, drawn into a road it runs
    beside, corners rounded and a wander added, each point only as far as the nearest plot's band allows;
  - **door lanes: a minimal network, not the stored lane.** Each door takes the cheapest way over free
    ground (off every plot's band, off water; `cheapestWay`: Dijkstra on an 8 px grid, pulled taut) to the
    network as it stands — a trunk, a street, a square or a lane already laid — nearest doors first, so
    neighbours share a lane and none runs beside another. The stored `lane` is only the fallback when no
    way is within reach. A new building is another obstacle and another spur: lanes it does not block or
    shorten stay as they were. A door facing away from its road still has to go round its own band.
  A road's key carries a hash of its shape (tiles repaint when it moves).
- `walkGrid(world, layout, solids?)` + `findPath` — the 16 px walk grid and A*.
- `districtLabels` / `pickLabelSpot` / `islandLabels` — map labels; the renderer picks a spot at the
  label's on-screen size. A district's name comes from its kind — the look of its region's buildings
  (`buildingStyleOf`) — in the order the districts opened (Workshop Quarter, Forge Row, Music Row…).

The tests (`core/internal/world.test.ts`) pin the invariants: same seed → deep-equal world; adding an app
never moves a plot (40 → 41, 14 → 142 one by one); no plot clashes at 14 / 40 / 142; A* stays walkable.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: Isle's world as pure data, deterministic from (seed, residents, stored placement): the archipelago (hand-shaped home plus generated island shapes), district slots and hills, append-only plot placement from each building's declared footprint, the revealed layout (roads, squares, buildings, lots, ferries), the walk grid with A*, and map labels.
- Core:
  - Uses:
    - `apps/isle/buildings.Box`
    - `apps/isle/buildings.BuildingStyle`
    - `apps/isle/buildings.buildingStyleOf`
    - `apps/isle/buildings.Footprint`
    - `apps/isle/buildings.GROUND_BAND`
    - `apps/isle/buildings.Setting`
    - `apps/isle/buildings.SETTINGS`
    - `apps/isle/buildings.SIGN_POST`
    - `apps/isle/buildings.signSpotOn`
    - `apps/isle/buildings.SignSpots`
    - `packages/seeded-random.mulberry32`
    - `packages/string-hash.fnv1a32`
  - Exports (types):
    - `CoastPoint`
    - `DistrictLabel`
    - `Drop`
    - `DropRefusal`
    - `Ferry`
    - `Hill`
    - `IslandKind`
    - `IslandLabel`
    - `IslandOptions`
    - `IslandPlan`
    - `IslandShape`
    - `IslandShapeData`
    - `Layout`
    - `Lift`
    - `MoveTarget`
    - `Pier`
    - `PlacedBuilding`
    - `Placement`
    - `Plot`
    - `PlotBoxes`
    - `PointIndex`
    - `Pt`
    - `Resident`
    - `Road`
    - `RoadKind`
    - `RoadSample`
    - `SignStand`
    - `Solid`
    - `Square`
    - `WalkGrid`
  - Exports (values):
    - `adoptHomeCarve`
    - `applyMove`
    - `arcsOf`
    - `cutAt`
    - `districtLabels`
    - `districtName`
    - `districtRegion`
    - `DOCK_ROOT`
    - `EMPTY_PLACEMENT`
    - `fbm`
    - `findPath`
    - `footprintTop`
    - `hash`
    - `HOME_CX`
    - `HOME_CY`
    - `HOME_RX`
    - `HOME_RY`
    - `homeAt`
    - `homeCarveBuilt`
    - `homeCarveGrid`
    - `Island`
    - `ISLAND_COUNT`
    - `islandLabels`
    - `islandsInPlay`
    - `kindOf`
    - `labelSpotScore`
    - `LAKE`
    - `layoutWorld`
    - `liftBuilding`
    - `lotPatch`
    - `NO_GROUP`
    - `pickLabelSpot`
    - `placeResidents`
    - `planIsland`
    - `plotBox`
    - `plotBoxes`
    - `plotById`
    - `plotsClash`
    - `pointIndex`
    - `residentOf`
    - `restoreLot`
    - `RIVER`
    - `riverWidth`
    - `roadHash`
    - `routeAround`
    - `segDist`
    - `SIGN_BOARD_Y`
    - `SIGN_FOOT`
    - `signBoard`
    - `signHalfWidth`
    - `signLifts`
    - `Slot`
    - `smoothstep`
    - `spline`
    - `SQUARE_FLAT`
    - `SQUARE_PAVED`
    - `unplacedResidents`
    - `vnoise`
    - `WALK_CELL`
    - `walkable`
    - `walkGrid`
    - `WorldModel`
- Cross-plugin:
  - Imported by:
    - `apps/isle/renderer`
    - `apps/isle/world-view`

<!-- AUTOGENERATED:END -->
