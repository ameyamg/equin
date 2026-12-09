import { ViewGlyph } from "./view-glyph";
import { type CSSProperties, type ReactNode, useState } from "react";
import {
  Button,
  ButtonGroup,
  cn,
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuContent,
  ControlSizeProvider,
  Separator,
  useControlSize,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { StatusDot } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { paintClass } from "@plugins/primitives/plugins/css/plugins/badge/core";
import {
  rolePickClass,
  rolePickScope,
} from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  DATA_VIEW_ACTIVE_CHIP_PICK,
  DATA_VIEW_PICKS,
} from "@plugins/ui/plugins/tokens/plugins/data-view/core";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { ControlPanelPopover } from "@plugins/primitives/plugins/css/plugins/control-panel/web";
import { ToggleChip } from "@plugins/primitives/plugins/css/plugins/toggle-chip/web";
import {
  SortableList,
  SortableItem,
} from "@plugins/primitives/plugins/sortable-list/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import type { ViewTypeMeta } from "../../core";
import type { ResolvedViewInstance } from "../internal/resolve-instances";
import type { ViewActionsCore, ViewDrafts } from "../internal/use-view-model";
import {
  type HostViewSettings,
  ViewSettingsPopover,
} from "./view-settings-popover";
import { AddViewMenuItems } from "./add-view-menu-items";
import { symbol } from "@plugins/ui/plugins/icons/core";

const addIcon = symbol("add");
const saveMenuIcon = symbol("keyboard-arrow-down");

// ── The view chip's look, from the data-view token group ──────────────────
// The defaults draw the ghost chip with its icon and name, the active one on a
// soft neutral fill (`viewChipActiveFill`, a 7% foreground tint) in the
// foreground ink, on soft 7px corners. The `data-part` names are
// DataView parts (`DATA_VIEW_PARTS`, data-view core) spelled literally: this
// plugin sits under data-view's core, which already imports it.

/** The active chip's fill, ink and ring (a soft neutral fill / the
 *  foreground / transparent by default). The ring is inset: a hairline inside
 *  the chip's box, so a ringed chip is no larger. */
const ACTIVE_CHIP_CLASS =
  "bg-view-chip-active-fill text-view-chip-active-ink ring-1 ring-inset ring-view-chip-active-ring";

/** An inactive chip's inset ring (`viewChipRing`, transparent by default):
 *  the outlined chip, no larger than the ghost one. */
const INACTIVE_CHIP_RING_CLASS = "ring-1 ring-inset ring-view-chip-ring";

/**
 * The active chip's inline padding: the theme's `viewChipActivePadStart/End`,
 * else (unset) the `md` chip's own `px-control-sm` sides — so unset it is
 * that padding exactly. Inline, because an unset token must fall back to the
 * chip's own expression, which only a `var()` fallback can say.
 */
const ACTIVE_CHIP_PAD: CSSProperties = {
  paddingInlineStart:
    "var(--view-chip-active-pad-start, calc(var(--control-pad-sm) + var(--pill-extra-start)))",
  paddingInlineEnd:
    "var(--view-chip-active-pad-end, calc(var(--control-pad-sm) + var(--pill-extra-end)))",
};

/** `viewChipIcon: never` hides every chip's icon (`always` by default). */
const CHIP_ICON_CLASS = "[@container_style(--view-chip-icon:never)]:hidden";

/**
 * The `md` chip's glyph size and glyph↔name gap (`viewChipIconSize` /
 * `viewChipGap`) and corners (`viewChipRadius`); defaults the chip's own
 * `icon-auto`, `gap-control-sm` and `rounded-full`.
 */
const MD_CHIP_ICON_CLASS = "size-view-chip-icon";
const MD_CHIP_GAP_CLASS = "gap-view-chip rounded-view-chip";

/**
 * `viewChipLabel: active` hides an inactive chip's name (`always` by
 * default): the label goes, and the chip's icon/label gap with it (the empty
 * label box would otherwise still hold the gap open).
 */
const INACTIVE_LABEL_HIDE_CLASS =
  "[@container_style(--view-chip-label:active)]:hidden";
const INACTIVE_CHIP_GAP_CLASS =
  "[@container_style(--view-chip-label:active)]:gap-none";

/**
 * The hover area the add-view button reveals with (`viewAddReveal: hover`):
 * the strip itself, and any box around it that names itself the same group —
 * the wide toolbar's views lane (`PillsRow`), so the room between the last
 * chip and the tools reveals it too. Shown while ANY of them is hovered.
 */
export const VIEW_STRIP_HOVER_GROUP = "group/view-strip";

/**
 * `viewAddReveal: hover` (the default) shows the add-view button only while
 * its hover area ({@link VIEW_STRIP_HOVER_GROUP}) is pointed at, the button
 * holds keyboard focus, or its menu is open; `always` keeps it at rest.
 * Opacity only: hidden, it still takes its place in the strip (no reflow on
 * reveal) and stays in the tab order — a keyboard user tabbing to it sees
 * it. Hidden by default and shown by a hovered group (not hidden by an
 * unhovered one), so nested groups widen the area instead of narrowing it.
 * On touch (nothing hovers) it stays shown.
 */
const ADD_REVEAL_CLASS =
  "transition-opacity [@container_style(--view-add-reveal:hover)]:opacity-0 [@container_style(--view-add-reveal:hover)]:group-hover/view-strip:opacity-100 [@container_style(--view-add-reveal:hover)]:touch:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100";

/** The add-view button's ring (`viewAddRing`, on the button's own 1px
 *  border — transparent by default), its style (`viewAddRingStyle`) and its
 *  glyph's ink (`viewAddInk`). */
const ADD_LOOK_CLASS =
  "border-view-add-ring [@container_style(--view-add-ring-style:dashed)]:border-dashed text-view-add-ink hover:text-foreground";

/** `viewAddSeparator: show` draws a rule before the add-view button
 *  (`hide` by default), boxed like the toolbar's pill divider. */
const ADD_SEPARATOR_CLASS =
  "[@container_style(--view-add-separator:hide)]:hidden h-pill-divider px-pill-divider";

/**
 * A chip's name. At the `md` chip size (every toolbar: `sm` density) it takes
 * the type the theme picks (`DATA_VIEW_PICKS.viewChip`, default the chip's
 * caption at the chip's weight); at the compact `sm` chip (`xs` density, a
 * `text-2xs` chip) it inherits as before. Spelled with `rolePickScope` /
 * `rolePickClass` rather than `<Text pick>`, which in a single-line row would
 * add a native `title` beside the chip's own tooltip. The active chip's
 * weight is `DATA_VIEW_ACTIVE_CHIP_PICK`'s (the chip's unless a theme sets it).
 */
function ChipLabel(props: {
  picked: boolean;
  active: boolean;
  hideClass: string | undefined;
  children: ReactNode;
}): ReactNode {
  const pick = props.active
    ? DATA_VIEW_ACTIVE_CHIP_PICK
    : DATA_VIEW_PICKS.viewChip;
  return props.picked ? (
    <span
      className={cn("contents", props.hideClass)}
      style={rolePickScope(pick)}
    >
      <span className={rolePickClass(pick.fallback)}>{props.children}</span>
    </span>
  ) : (
    <span className={cn("contents", props.hideClass)}>{props.children}</span>
  );
}

/**
 * A chip's row count, after its name: the chip's `suffix` — words on the
 * name's own baseline, parted from it by the chip's gap (`viewChipGap`),
 * never a space in the truncating name run (where the gap cannot reach). Not
 * a `trailing` mark: centred on the line, an 11px count beside a 13px name
 * sat ~2px above the name's baseline (task-1796854680-4yrpoe). The count is
 * the caption's faint tally; it goes with the name when the theme draws
 * inactive chips icon-only (`hideClass`).
 */
function ChipCount(props: {
  /** The `md` chip: the count takes the theme's `viewChipCount` pick (the
   *  compact chip's count inherits its 2xs, as its name does). */
  picked: boolean;
  /** The active chip's count wears `viewChipActiveCountInk`. */
  active: boolean;
  count: number;
  hideClass: string | undefined;
}): ReactNode {
  const { picked, active, count, hideClass } = props;
  const pick = DATA_VIEW_PICKS.viewChipCount;
  return (
    <span
      className={cn(
        "tabular-nums",
        picked ? rolePickClass(pick.fallback) : "font-normal",
        active ? "text-view-chip-active-count-ink" : "text-view-chip-count-ink",
        hideClass,
      )}
      style={picked ? rolePickScope(pick) : undefined}
      data-part="dv.view-chip-count"
    >
      {count}
    </span>
  );
}

/** A chip's unsaved-edits dot: the chip's `trailing` mark, centred on its
 *  line. Always shown, even when the theme draws inactive chips icon-only. */
function ChipDirtyDot(props: { dirty: boolean }): ReactNode {
  return props.dirty ? (
    <span
      title="Unsaved changes"
      aria-label="Unsaved changes"
      data-part="dv.view-chip-dirty"
    >
      <StatusDot colorClass={paintClass("bg-primary")} />
    </span>
  ) : null;
}

/**
 * The active view's unsaved edits, kept or dropped (`ViewDrafts`): a
 * **Save view** split button whose menu offers **Save as new view** and
 * **Discard changes**. On the home view (`homeId`, an "All" that is never
 * redefined) the primary action is Save as new view — saving onto the home
 * view would change what "All" means.
 */
function SaveViewAction(props: {
  activeId: string;
  activeName: string;
  homeId: string | null;
  /** The active view is a host's locked view: copy-only, like the home view. */
  locked: boolean;
  drafts: ViewDrafts;
  /** A view made by Save as new: its settings open, to rename it. */
  onCreated: (id: string) => void;
}): ReactNode {
  const { activeId, activeName, homeId, locked, drafts, onCreated } = props;
  const saveAsNew = () =>
    onCreated(drafts.saveAsNew(activeId, { name: `${activeName} copy` }));
  // A copy-only view (the home view, a locked one): its edits are saved as a
  // new view, never over it.
  const isHome = activeId === homeId || locked;
  return (
    <ControlSizeProvider size="sm">
      <ButtonGroup data-part="dv.view-save">
        <Button
          variant="ghost"
          className="text-primary-text"
          onClick={isHome ? saveAsNew : () => drafts.save(activeId)}
        >
          {isHome ? "Save as new view" : "Save view"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton
                icon={saveMenuIcon}
                label="More save options"
                className="text-primary-text"
              />
            }
          />
          <DropdownMenuContent align="start">
            {isHome ? null : (
              <DropdownMenuItem onClick={saveAsNew}>
                Save as new view
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => drafts.discard(activeId)}>
              Discard changes
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
    </ControlSizeProvider>
  );
}

/**
 * Config-mode switcher: drag-reorderable ghost chips (matching the read-only
 * `SegmentedControl variant="ghost"` look so chrome stays identical) + a trailing
 * `+` add menu, revealed with the strip (`viewAddReveal`). Click an inactive chip → select; click the **active** chip → open
 * its settings popover (rename / options sub-form / duplicate / delete).
 */
export function EditableViewSwitcher<T extends ViewTypeMeta>({
  instances,
  activeId,
  onSelect,
  actions,
  hostSettings,
  countFor,
  dirtyFor,
  drafts = null,
  homeId = null,
}: {
  instances: ResolvedViewInstance<T>[];
  activeId: string;
  onSelect: (id: string) => void;
  actions: ViewActionsCore;
  /** The consumer's own per-instance settings (see `ViewSettingsPopover`). */
  hostSettings?: HostViewSettings<T>;
  /** A view's row count, drawn after its name (`undefined` = not known: no
   *  number rather than a wrong one) — `ViewList`'s contract. */
  countFor?: (id: string) => number | undefined;
  /** Whether a view has unsaved edits — a dot after its name. */
  dirtyFor?: (id: string) => boolean;
  /**
   * The surface's working copies (`useViewModel(…, { drafts: true })`):
   * while the active view is dirty (`dirtyFor`), a Save view action follows
   * the chips (Save as new view / Discard changes in its menu). `null` /
   * absent: every edit is saved as made, nothing to keep.
   */
  drafts?: ViewDrafts | null;
  /** The surface's home view (`ViewList.homeId`): its edits are saved as a
   *  new view, never onto it. */
  homeId?: string | null;
}): ReactNode {
  // WHICH view's settings are open, not merely whether some are: a bare boolean
  // stayed true when the active instance changed under it, so the panel silently
  // re-aimed at a different view and the next click in it edited that one.
  const [settingsForId, setSettingsForId] = useState<string | null>(null);
  const ids = instances.map((r) => r.instance.id);
  const activeInstance = instances.find((r) => r.instance.id === activeId);
  // The chip is `md` (the small control's height, padding and caption type)
  // at every density but `xs` — see `ToggleChip`'s `chipSizeForDensity`.
  const mdChip = useControlSize() !== "xs";

  const onMove = (movedId: string, overId: string) => {
    const overIndex = ids.indexOf(overId);
    if (overIndex < 0) return;
    actions.reorderView(movedId, overIndex);
  };

  return (
    // Hugs its chips: the chips keep their content floor and never truncate —
    // the host (the toolbar's views pill) scrolls the strip sideways when it
    // runs out of room.
    <Stack
      direction="row"
      align="center"
      gap="xs"
      className={cn("gap-view-switcher", VIEW_STRIP_HOVER_GROUP)}
    >
      <SortableList items={ids} onMove={onMove} orientation="horizontal">
        <Stack
          direction="row"
          align="center"
          gap="xs"
          className="gap-view-chips"
        >
          {instances.map((r) => {
            const id = r.instance.id;
            const isActive = id === activeId;
            const count = countFor?.(id);
            const chip = (
              <ToggleChip
                active={isActive}
                variant="ghost"
                icon={
                  <ViewGlyph
                    view={r.instance}
                    className={cn(
                      CHIP_ICON_CLASS,
                      mdChip && MD_CHIP_ICON_CLASS,
                    )}
                  />
                }
                suffix={
                  count === undefined ? undefined : (
                    <ChipCount
                      picked={mdChip}
                      active={isActive}
                      count={count}
                      hideClass={
                        isActive ? undefined : INACTIVE_LABEL_HIDE_CLASS
                      }
                    />
                  )
                }
                trailing={<ChipDirtyDot dirty={dirtyFor?.(id) ?? false} />}
                tooltip={r.instance.name}
                // The name, also when the theme draws inactive chips icon-only.
                aria-label={r.instance.name}
                data-part={isActive ? "dv.view-chip-active" : "dv.view-chip"}
                className={cn(
                  // Top-aligned in its sortable wrapper's line, not on the
                  // baseline: an icon-only chip (`viewChipLabel: active`) has
                  // no text baseline, so `align-baseline` seated it on the
                  // line's strut and grew the pill by the strut's descent. A
                  // labelled `md` chip, taller than the strut, lands where it
                  // did (the compact chip keeps its baseline seat).
                  mdChip && ["align-top", MD_CHIP_GAP_CLASS],
                  isActive
                    ? ACTIVE_CHIP_CLASS
                    : [INACTIVE_CHIP_RING_CLASS, INACTIVE_CHIP_GAP_CLASS],
                )}
                {...(isActive && mdChip ? { style: ACTIVE_CHIP_PAD } : {})}
                // Which view type the chip opens — what a script driving the
                // surface picks a view by (`data-view/e2e/live-pages-scroll.ts
                // --view`), whatever the instance is named.
                data-view-type={r.instance.type}
                onClick={() => {
                  // A locked view has no settings to edit (copy-only).
                  if (isActive && r.instance.locked === true) return;
                  if (isActive) {
                    setSettingsForId((open) => (open === id ? null : id));
                  } else {
                    setSettingsForId(null);
                    onSelect(id);
                  }
                }}
              >
                <ChipLabel
                  picked={mdChip}
                  active={isActive}
                  hideClass={isActive ? undefined : INACTIVE_LABEL_HIDE_CLASS}
                >
                  {r.instance.name}
                </ChipLabel>
              </ToggleChip>
            );
            return (
              <SortableItem key={id} id={id}>
                {() =>
                  isActive && r.instance.locked !== true ? (
                    <ControlPanelPopover
                      open={settingsForId === id}
                      onOpenChange={(open) =>
                        setSettingsForId(open ? id : null)
                      }
                      align="start"
                      trigger={chip}
                      label={`${r.instance.name} settings`}
                    >
                      <ViewSettingsPopover
                        instance={r}
                        actions={actions}
                        hostSettings={hostSettings}
                        onClose={() => setSettingsForId(null)}
                      />
                    </ControlPanelPopover>
                  ) : (
                    chip
                  )
                }
              </SortableItem>
            );
          })}
        </Stack>
      </SortableList>

      {drafts !== null && activeInstance && dirtyFor?.(activeId) ? (
        <SaveViewAction
          activeId={activeId}
          activeName={activeInstance.instance.name}
          homeId={homeId}
          locked={activeInstance.instance.locked === true}
          drafts={drafts}
          onCreated={setSettingsForId}
        />
      ) : null}
      {/* The `+` add-view button — revealed with the strip by default
          (`ADD_REVEAL_CLASS`), always tabbable. Ambient size comes from
          the surrounding `ControlSizeProvider`, with `IconButton` itself as the
          trigger's `render` target (mirroring CreatorsControl) — a provider as
          the render root would swallow base-ui's trigger wiring. */}
      <Center
        axis="horizontal"
        aria-hidden
        data-part="dv.pill-divider"
        className={cn(ADD_SEPARATOR_CLASS, rigidClass())}
      >
        <Separator orientation="vertical" className="bg-pill-divider-ink" />
      </Center>
      <ControlSizeProvider size="sm">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton
                icon={addIcon}
                label="Add view"
                data-part="dv.view-add"
                className={cn(
                  "[@container_not_style(--view-add-radius:initial)]:rounded-view-add",
                  ADD_LOOK_CLASS,
                  ADD_REVEAL_CLASS,
                )}
              />
            }
          />
          <DropdownMenuContent align="start">
            <AddViewMenuItems actions={actions} />
          </DropdownMenuContent>
        </DropdownMenu>
      </ControlSizeProvider>
    </Stack>
  );
}
