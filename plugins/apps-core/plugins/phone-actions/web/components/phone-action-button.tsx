import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useTabs } from "@plugins/apps-core/plugins/tabs/web";
import { useApps } from "@plugins/apps-core/web";
import type { PhoneButtonMode } from "@plugins/apps-core/core";
import type { HintTarget } from "@plugins/hints/core";
import { useHintAnchor } from "@plugins/hints/web";
import { isChromelessDocument } from "@plugins/primitives/plugins/embed/web";
import { Theme } from "@plugins/primitives/plugins/css/plugins/theme-boundary/web";
import {
  BottomSheet,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useIsPhone } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import {
  useBottomReserve,
  useKeyboardInset,
  useReserveBottom,
} from "@plugins/primitives/plugins/dom/plugins/viewport-insets/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  renderAsContribution,
  renderIsolated,
  useSlotOrder,
} from "@plugins/primitives/plugins/slot-render/web";
import type {
  Contribution,
  SealContributions,
} from "@plugins/framework/plugins/web-sdk/core";
import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  PhoneActions,
  isPhoneEntries,
  type PhoneFanContribution,
} from "../slots";
import { PhoneMenuContext } from "./phone-menu-entry";
import {
  FAB_SIZE,
  restingPoint,
  snapPlace,
  useFabPlace,
  useViewport,
  type Viewport,
} from "../internal/place";
import { useTuckOnScroll } from "../internal/use-tuck-on-scroll";
import {
  drawnButton,
  useNestedOffers,
  useOfferNested,
  useOtherSheetOpen,
  useSheetOpen,
  usePhoneButtonOwner,
  type NestedOffer,
} from "../internal/owner";
import { useElementSize } from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { useDock, type DockPoint } from "../internal/dock";
import { phoneActionsThemeScope } from "../internal/theme";
import {
  useExternallyOpenAction,
  usePresentOpenActions,
} from "../internal/external-open";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { layerClasses } from "@plugins/primitives/plugins/css/plugins/layer/web";
import {
  placedClasses,
  placedStyle,
} from "@plugins/primitives/plugins/css/plugins/coords/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  Stack,
  insetClass,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";

const closeIcon = symbol("close");

/** A press that moves less than this (px) is a tap, not a drag. */
const DRAG_THRESHOLD = 6;
/** A sub-action bubble's diameter (px). */
const BUBBLE = 46;
/** The gap between the button's edge and the first bubble (px). */
const FIRST_GAP = 18;
/** The tucked tab's width (px): what is left showing at the edge. */
const TAB_WIDTH = 10;
/** How far down the tucked tab sits within the button's height (px). */
const TAB_INSET = 6;
/** How far toward the button a closed step is drawn back (px). */
const CLOSED_SLIDE = 24;
/** Each bubble follows the one before it by this much as the menu opens (ms). */
const STAGGER_MS = 30;
/** How long a `held` button must be pressed to open (ms). */
const HOLD_MS = 2000;
/** How long "Hold to open" shows after a tap on a `held` button (ms). */
const NUDGE_MS = 1600;
/** The gap between a docked button and its slot's edges (px): the slot is
 *  the tab bar's height and the button's width plus this on each side. */
const DOCK_INSET = { x: 4, y: 2 };

/** A sub-action as the slot hands it: its component sealed, drawn only
 *  through `renderIsolated`. */
type FanItem = SealContributions<PhoneFanContribution>;
type Action = Exclude<FanItem, { kind: "entries" }>;
/** Live entries as the slot hands them. */
type Entries = Extract<FanItem, { kind: "entries" }>;

const NO_ACTIONS: readonly Action[] = [];
const NO_ITEMS: readonly FanItem[] = [];

/** A bubble of the menu: one of the drawing tab set's own actions, or one
 *  another tab set offers (`NestedOffer`). */
interface Bubble {
  kind: "bubble";
  key: string;
  label: string;
  icon: IconRef;
  pick: () => void;
  /** The drawing tab set's own action, rendered as its contribution. */
  action?: Action;
}

/** One step of the fan: a bubble, or a contribution's live entries. */
type FanStep = Bubble | { kind: "entries"; key: string; entries: Entries };

/**
 * The phone action button, mounted at `Apps.Overlay` — by the page's layout
 * and by every `AppEmbed`: drawn only on a phone, never in a chromeless
 * document (a companion's panel), and by ONE of the tab sets that mount it —
 * the outermost (`usePhoneButtonOwner`). So an embed inside a page that draws
 * the button draws none, and one on a page that draws none (the website's
 * demo) draws it.
 */
export function PhoneActionButton() {
  const isPhone = useIsPhone();
  const { id, depth, label } = useTabs();
  const candidate = isPhone && !isChromelessDocument();
  const owns = usePhoneButtonOwner(candidate ? id : null, depth);
  if (owns) return <PhoneActionHost />;
  // An embed under the tab set drawing the button offers its own
  // `perTabSet` actions there, named by the embed ("Demo Apps").
  if (candidate && label !== undefined)
    return <NestedPhoneActions tabSetId={id} label={label} />;
  return null;
}

/**
 * The actions this tab set offers: the slot's, in its order, less those
 * scoped to an app that is not its focused one.
 */
function useTabSetActions(): {
  actions: readonly Action[];
  /** The whole menu in its order: the actions and the live entries. */
  items: readonly FanItem[];
  focusedAppId: string | undefined;
} {
  const order = useSlotOrder(PhoneActions.Action);
  const all: readonly FanItem[] = foldResource(order, {
    // Actions are offers: while their order is unknown there are none yet.
    loading: () => NO_ITEMS,
    // A failed read with nothing to fall back on is not "no actions": throw
    // it to the slot's error boundary.
    error: (error, stale) => {
      if (stale) return stale;
      throw error;
    },
    ready: (list) => list,
  });
  // The focused app of the tab set: its own actions join the shared ones.
  const { tabs, focusedTabId } = useTabs();
  const focusedAppId = tabs.find((t) => t.tabId === focusedTabId)?.appId;
  // Memoized: the outside open states are subscribed per list.
  const items = useMemo(
    () =>
      all.filter(
        (a) =>
          isPhoneEntries(a) || a.app === undefined || a.app.id === focusedAppId,
      ),
    [all, focusedAppId],
  );
  const actions = useMemo(
    () => items.filter((a): a is Action => !isPhoneEntries(a)),
    [items],
  );
  return { actions, items, focusedAppId };
}

function PhoneActionHost() {
  const { actions, items, focusedAppId } = useTabSetActions();
  const { id: tabSetId } = useTabs();
  // The focused app of the tab set drawing the button says how the button
  // behaves (`phoneButton`).
  const entries = useApps();
  const mode: PhoneButtonMode | undefined = entries.find(
    (e) => e.app.id === focusedAppId,
  )?.phoneButton;
  // What embeds under this tab set offer (their Apps): placed after this
  // set's own action of the same id, else at the end.
  const offers = useNestedOffers();
  const nestedOpen = useOtherSheetOpen(tabSetId);
  const vp = useViewport();
  const dock = useDock();
  // The sheet the user opened from a bubble. An action whose open state lives
  // outside the button (`open`) is open while that says so, whoever opened it
  // — except on a `held` button, which opens nothing it was not held for (a
  // child's key press must not reach Wish): there only a picked one shows.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const openedOutside = useExternallyOpenAction(actions);
  const externalId =
    openedOutside !== null && (mode !== "held" || pickedId === openedOutside)
      ? openedOutside
      : null;
  // An outside open replaces the sheet the user had picked (More, then the
  // tour's Try it opens Wish): closing it must not bring that one back.
  if (externalId !== null && pickedId !== null && pickedId !== externalId) {
    setPickedId(null);
  }
  // A picked action whose open state lives outside was closed there (Wish
  // sent from its sheet): it is no longer picked — or a held button would
  // keep presenting it, and show the next outside open it was not held for.
  const picked = actions.find((a) => a.id === pickedId);
  if (picked?.open && openedOutside !== picked.id) setPickedId(null);
  // What the button would draw were it open — what it presents to the
  // actions that keep their open state outside (`present`): nothing while it
  // draws nothing, and on a `held` button only the one the user held it for.
  const drawn = vp !== null && mode !== "hidden";
  const presented = useMemo(
    () =>
      !drawn
        ? NO_ACTIONS
        : mode === "held"
          ? actions.filter((a) => a.id === pickedId)
          : actions,
    [drawn, mode, actions, pickedId],
  );
  usePresentOpenActions(presented);
  // Where focus returns when a sheet closes: the button (the bubble that
  // opened it is hidden by then).
  const fabRef = useRef<HTMLElement>(null);
  // The button's element as state: the hint anchors register on it.
  const [fabEl, setFabEl] = useState<HTMLElement | null>(null);
  const setFab = useCallback((el: HTMLElement | null) => {
    fabRef.current = el;
    drawnButton.current = el;
    setFabEl(el);
  }, []);
  // While the on-screen keyboard is up the user is typing: the button steps
  // aside rather than sit over the field or the keyboard's top edge.
  const typing = useKeyboardInset() > 0;
  // The open sheet, while its action is still offered: an app's own sheet
  // whose app lost focus (a back swipe) unmounts without closing, and must
  // not leave the button away for good.
  const openSheet =
    actions.find((a) => (a.open ? a.id === externalId : a.id === pickedId)) ??
    null;
  const setSheetOpen = (action: Action, open: boolean) => {
    if (open) setPickedId(action.id);
    else if (pickedId === action.id) setPickedId(null);
    action.open?.setOpen(open);
  };
  // One sheet at a time: this one open (an outside open, Wish) closes an
  // embed's offered one.
  useSheetOpen(tabSetId, openSheet !== null);
  const away = openSheet !== null || nestedOpen || typing;
  const fan: FanStep[] = [];
  const placed = new Set<string>();
  for (const item of items) {
    if (isPhoneEntries(item)) {
      fan.push({ kind: "entries", key: item.id, entries: item });
      continue;
    }
    const action = item;
    fan.push({
      kind: "bubble",
      key: action.id,
      label: action.label,
      icon: action.icon,
      pick: () => setSheetOpen(action, true),
      action,
    });
    for (const offer of offers)
      if (offer.actionId === action.id) {
        fan.push(offerBubble(offer));
        placed.add(offer.key);
      }
  }
  // An offer with no action of its id here goes after the last bubble (before
  // the live entries that follow the bubbles).
  const lastBubble = fan.findLastIndex((step) => step.kind === "bubble");
  fan.splice(
    lastBubble + 1,
    0,
    ...offers.filter((o) => !placed.has(o.key)).map(offerBubble),
  );
  if (vp === null || actions.length === 0 || mode === "hidden") return null;
  return (
    <Theme name={phoneActionsThemeScope} surface="none">
      <Fab
        ref={setFab}
        vp={vp}
        dock={dock}
        held={mode === "held"}
        fan={fan}
        away={away}
      />
      {/* The anchors sit on the button only while it is shown (away, it keeps
          its box at scale 0, which the anchor registry would count as drawn).
          A held button is not tapped: a tip teaching a tap on it would be
          wrong, so it carries none (and the tips on them wait). */}
      {fabEl &&
        !away &&
        mode !== "held" &&
        actions.flatMap((action) =>
          (action.anchors ?? []).map((anchor) => (
            <AnchorOn
              key={`${action.id}:${anchor.id}`}
              target={anchor}
              el={fabEl}
            />
          )),
        )}
      {actions.map((action) => (
        <BottomSheet
          key={action.id}
          title={action.label}
          open={openSheet?.id === action.id}
          onOpenChange={(open) => {
            if (!open) setSheetOpen(action, false);
          }}
          finalFocus={fabRef}
          layout="dialog"
        >
          {renderIsolated(
            PhoneActions.Action,
            action as unknown as Contribution,
            { close: () => setSheetOpen(action, false) },
          )}
        </BottomSheet>
      ))}
    </Theme>
  );
}

function offerBubble(offer: NestedOffer): Bubble {
  return {
    kind: "bubble",
    key: offer.key,
    label: offer.label,
    icon: offer.icon,
    pick: offer.open,
  };
}

/**
 * An embedded tab set under the one drawing the button (the demo on main's
 * `/about/demo`): it offers its `perTabSet` actions on that button, each
 * labelled `<label> <action>` ("Demo Apps"), and draws their sheets here, in
 * its own tree — so the Apps grid lists and switches the embed's apps. Offered
 * only while the embed has a box (a keep-alive tab behind another has none).
 */
function NestedPhoneActions({
  tabSetId,
  label,
}: {
  tabSetId: string;
  label: string;
}) {
  const { actions: all } = useTabSetActions();
  const actions = useMemo(() => all.filter((a) => a.perTabSet === true), [all]);
  const [openId, setOpenId] = useState<string | null>(null);
  // The embed's box (`data-app-embed`, its frame): a zero box is not shown.
  const [markerRef, shown] = useElementSize(
    (s) => s.width > 0 && s.height > 0,
    (el: HTMLSpanElement) => el.closest("[data-app-embed]"),
  );
  const offers = useMemo(
    (): readonly NestedOffer[] =>
      shown
        ? actions.map((a) => ({
            key: `${tabSetId}:${a.id}`,
            actionId: a.id,
            label: `${label} ${a.label}`,
            icon: a.icon,
            open: () => setOpenId(a.id),
          }))
        : [],
    [shown, actions, tabSetId, label],
  );
  useOfferNested(tabSetId, offers);
  // The sheet closes for good — never to pop up again by itself later — once
  // the embed is not shown (a keep-alive tab behind another), its action is
  // no longer offered (its app lost focus), or another sheet opens.
  const otherOpen = useOtherSheetOpen(tabSetId);
  const openSheet = actions.find((a) => a.id === openId);
  if (openId !== null && (!shown || openSheet === undefined || otherOpen))
    setOpenId(null);
  useSheetOpen(
    tabSetId,
    openId !== null && shown && openSheet !== undefined && !otherOpen,
  );
  return (
    <>
      <span ref={markerRef} hidden />
      <Theme name={phoneActionsThemeScope} surface="none">
        {actions.map((action) => (
          <BottomSheet
            key={action.id}
            title={`${label} ${action.label}`}
            open={openSheet?.id === action.id}
            onOpenChange={(open) => {
              if (!open) setOpenId(null);
            }}
            finalFocus={drawnButton}
            layout="dialog"
          >
            {renderIsolated(
              PhoneActions.Action,
              action as unknown as Contribution,
              { close: () => setOpenId(null) },
            )}
          </BottomSheet>
        ))}
      </Theme>
    </>
  );
}

/**
 * Registers hint anchor `target` on the button: the control an action stands
 * in for (the launcher, the action bar) is not drawn on a phone, so a tip or a
 * tour step on it points at the ⋯.
 */
function AnchorOn({ target, el }: { target: HintTarget; el: HTMLElement }) {
  const ref = useHintAnchor(target);
  useEffect(() => {
    ref(el);
    return () => ref(null);
  }, [ref, el]);
  return null;
}

interface Press {
  /** Where the press started. */
  sx: number;
  sy: number;
  /** The button's top-left when it started. */
  ox: number;
  oy: number;
  /** Past the drag threshold: a drag, not a tap. */
  moved: boolean;
  /** The button's top-left as of the last move — what a drop snaps from
   *  (the release can arrive before React has rendered that move). */
  left: number;
  top: number;
  /** A `held` button's hold ran its course and opened the menu: the release
   *  does nothing more. */
  opened: boolean;
}

function Fab({
  ref,
  vp,
  dock,
  held,
  fan,
  away,
}: {
  ref: (el: HTMLElement | null) => void;
  vp: Viewport;
  /** The slot of a tab bar on screen: the button sits in it, still. */
  dock: DockPoint | null;
  /** Opens only after a {@link HOLD_MS} press (the focused app asked). */
  held: boolean;
  fan: readonly FanStep[];
  away: boolean;
}) {
  const [place, setPlace] = useFabPlace();
  const [open, setOpen] = useState(false);
  const closeMenu = useCallback(() => setOpen(false), []);
  const scrollTuck = useTuckOnScroll(closeMenu);
  // Docked in a tab bar, the button is a cell of it: it never tucks away.
  const scrollTucked = scrollTuck.tucked && dock === null;
  const untuck = scrollTuck.untuck;
  // The button's top-left while it is dragged; null at rest.
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const press = useRef<Press | null>(null);
  // A `held` button: the hold under way (its ring fills), and the "Hold to
  // open" label a plain tap brings up.
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!nudge) return;
    const t = setTimeout(() => setNudge(false), NUDGE_MS);
    return () => clearTimeout(t);
  }, [nudge]);
  useEffect(() => () => clearTimeout(holdTimer.current), []);
  const stopHold = () => {
    clearTimeout(holdTimer.current);
    setHolding(false);
  };

  // A surface standing on the bottom edge (a bottom sheet at rest): the
  // button rests above it, so it never covers the sheet's first row.
  const floor = useBottomReserve("surface");
  const rest = dock
    ? { left: dock.left + DOCK_INSET.x, top: dock.top + DOCK_INSET.y }
    : restingPoint(place, vp, floor);
  const at = drag ?? rest;
  // Lifted above a sheet, the button still belongs to the bottom edge, even
  // when a tall sheet lifts it into the top half: its menu fans up (never
  // down over the sheet) and it keeps reserving the bottom it rests over.
  const lifted = !drag && "lifted" in rest && rest.lifted;
  // Over a surface it cannot rise above (a sheet at full), the button would
  // cover the sheet's own controls (a composer's Send, a footer): it rests as
  // its edge tab there, a tap on which opens the menu, until the sheet lowers.
  // A `held` button grows back while it is pressed or says how to open it,
  // so its ring and its label sit on the button, not on the tab.
  const overSheet = !drag && "covering" in rest && rest.covering;
  const covering = overSheet && !open && !holding && !nudge;
  // Over a sheet the tab is already its resting form: a scroll changes nothing.
  const tucked = covering || (scrollTucked && !overSheet);
  const onRight = at.left + FAB_SIZE / 2 > vp.w / 2;
  const goDown = at.top < vp.h / 2 && !lifted;
  const cx = at.left + FAB_SIZE / 2;
  const cy = at.top + FAB_SIZE / 2;
  // Resting over the bottom half (or lifted above a sheet), the button covers
  // the screen's bottom up to its top edge: what rises from the bottom (the
  // toasts) stays above it. Over a sheet it is a tab (or, open, under the
  // menu's scrim), so it reserves nothing: the toasts never jump as it opens.
  useReserveBottom(
    "control",
    !away && !drag && !goDown && !overSheet ? Math.ceil(vp.h - rest.top) : 0,
  );

  // A tap toggles the menu — on a `held` button it only says how to open it.
  // A tap on the tab a scroll tucked brings the button back; on the tab it
  // rests as over a sheet, it acts as the button (nowhere else to come back).
  const tap = () => {
    if (scrollTucked && !overSheet) untuck();
    else if (held && !open) setNudge(true);
    else setOpen((o) => !o);
  };

  return (
    // One viewport layer for the scrim, the bubbles and the button: it lets
    // every press through but on what it draws, and each piece is placed in
    // it by runtime numbers.
    <ViewportOverlay className="pointer-events-none">
      {/* The scrim fades in under the open menu; a tap on it closes it. */}
      <div
        aria-hidden
        className={cn(
          layerClasses(),
          "bg-scrim transition-opacity duration-250",
          open ? "pointer-events-auto opacity-100" : "opacity-0",
        )}
        onClick={closeMenu}
      />
      <Fan
        fan={fan}
        open={open}
        close={closeMenu}
        vp={vp}
        cx={cx}
        cy={cy}
        onRight={onRight}
        goDown={goDown}
      />
      {held && (
        // A tap on a `held` button says how to open it, on its inner side.
        <Text
          variant="label"
          aria-live="polite"
          className={cn(
            placedClasses(),
            insetClass({ x: "sm", y: "xsm" }),
            "rounded-md bg-popover whitespace-nowrap text-popover-foreground shadow-[0_6px_18px_#0008] transition-opacity duration-200",
            nudge && !away ? "opacity-100" : "opacity-0",
          )}
          style={placedStyle(
            onRight
              ? { end: vp.w - at.left + 10 }
              : { start: at.left + FAB_SIZE + 10 },
            { start: cy - 16 },
          )}
        >
          {nudge ? "Hold to open" : ""}
        </Text>
      )}
      <Center
        as="button"
        ref={ref}
        aria-label={held ? "Actions (hold to open)" : "Actions"}
        // The fan floats over the page: a popup, not a fold. Its steps are
        // contributed controls of any kind (buttons, links, a row of
        // entries), not menu items, so it is a dialog, not a menu.
        aria-haspopup="dialog"
        aria-expanded={open}
        data-phone-action-button=""
        className={cn(
          placedClasses(),
          "pointer-events-auto touch-none bg-primary text-primary-foreground select-none shadow-[0_8px_24px_#0009,inset_0_0_0_1px_#ffffff22]",
          drag
            ? "scale-[1.08] transition-none"
            : "transition-[left,top,transform,scale,width,height,border-radius,opacity] duration-[300ms,300ms,200ms,200ms,250ms,250ms,250ms,250ms] ease-[cubic-bezier(.2,.9,.3,1.2),cubic-bezier(.2,.9,.3,1.2),ease,ease,ease,ease,ease,ease]",
          tucked
            ? "h-[44px] w-[10px] rounded-sm opacity-75"
            : "size-[56px] rounded-full",
          away && "pointer-events-none scale-0 opacity-0",
        )}
        style={placedStyle(
          { start: tucked ? (onRight ? vp.w - TAB_WIDTH : 0) : at.left },
          { start: tucked ? at.top + TAB_INSET : at.top },
        )}
        // The shared long-press (a `contextmenu` at 450ms) is not this
        // button's gesture: claimed, so no OS callout covers a hold.
        onContextMenu={(e: ReactMouseEvent<HTMLElement>) => e.preventDefault()}
        onPointerDown={(e: ReactPointerEvent<HTMLElement>) => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = {
            sx: e.clientX,
            sy: e.clientY,
            ox: at.left,
            oy: at.top,
            moved: false,
            left: at.left,
            top: at.top,
            opened: false,
          };
          if (held && !open && (!scrollTucked || overSheet)) {
            setNudge(false);
            setHolding(true);
            clearTimeout(holdTimer.current);
            holdTimer.current = setTimeout(() => {
              const p = press.current;
              setHolding(false);
              if (!p || p.moved) return;
              p.opened = true;
              setOpen(true);
            }, HOLD_MS);
          }
        }}
        onPointerMove={(e: ReactPointerEvent<HTMLElement>) => {
          const p = press.current;
          if (!p) return;
          const dx = e.clientX - p.sx;
          const dy = e.clientY - p.sy;
          if (!p.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
          if (!p.moved) {
            p.moved = true;
            stopHold();
            setOpen(false);
          }
          // Docked, the button is a cell of the tab bar: a finger sliding
          // off it cancels the press, but does not move it.
          if (dock) return;
          p.left = p.ox + dx;
          p.top = p.oy + dy;
          setDrag({ left: p.left, top: p.top });
        }}
        onPointerUp={() => {
          const p = press.current;
          press.current = null;
          stopHold();
          if (!p || p.opened) return;
          // Tap or drag is decided here, not in a click: a touch that moved
          // gets no click at all on a phone.
          if (p.moved) {
            if (dock) return;
            setDrag(null);
            setPlace(snapPlace(p.left, p.top, vp));
          } else tap();
        }}
        onPointerCancel={() => {
          press.current = null;
          stopHold();
          setDrag(null);
        }}
        onClick={(e: ReactMouseEvent<HTMLElement>) => {
          // The keyboard's activation (a pointer's was handled on release).
          // A `held` button is not opened by a key either: a child's key
          // press is no more a grown-up's than a tap.
          if (e.detail !== 0) return;
          tap();
        }}
      >
        <FabGlyph open={open} tucked={tucked} />
        {held && <HoldRing holding={holding} />}
        {!tucked && !open && (
          // What the chrome a phone does not draw would show (the health
          // report's dot), at the button's corner. Never a target: a press
          // there is the button's.
          <span
            aria-hidden
            className={cn(placedClasses(), "pointer-events-none")}
            style={placedStyle({ end: 2 }, { start: 2 })}
          >
            <PhoneActions.Badge.Render>
              {(badge) => <badge.component />}
            </PhoneActions.Badge.Render>
          </span>
        )}
      </Center>
    </ViewportOverlay>
  );
}

/**
 * The menu: every step in the slot's order, nearest the ⋯ first, as one
 * column from the button toward the open side (down from the top half, up
 * from the bottom half) — a bubble opening its sheet, or a contribution's
 * live entries (`PhoneMenuEntry`s, as many as it offers right now, none
 * taking no room). Each step flies out of the button, the farther ones a
 * little later. Mounted while the menu is closed too (inert, unseen), so what
 * an entry opened (its popover) outlives the menu closing.
 */
function Fan({
  fan,
  open,
  close,
  vp,
  cx,
  cy,
  onRight,
  goDown,
}: {
  fan: readonly FanStep[];
  open: boolean;
  close: () => void;
  vp: Viewport;
  /** The button's centre. */
  cx: number;
  cy: number;
  onRight: boolean;
  goDown: boolean;
}) {
  const menu = useMemo(() => ({ open, close }), [open, close]);
  const reach = FAB_SIZE / 2 + FIRST_GAP;
  return (
    <Stack
      gap="sm"
      align={onRight ? "end" : "start"}
      inert={!open}
      role="dialog"
      aria-label="Actions"
      className={cn(
        placedClasses(),
        // Only the steps take a press: between and beside them is the scrim.
        "pointer-events-none",
      )}
      style={placedStyle(
        onRight ? { end: vp.w - cx - BUBBLE / 2 } : { start: cx - BUBBLE / 2 },
        goDown ? { start: cy + reach } : { end: vp.h - cy + reach },
      )}
    >
      <PhoneMenuContext.Provider value={menu}>
        {/* Nearest the ⋯ first: upward, the first step is the bottom one. */}
        {(goDown ? fan : [...fan].reverse()).map((step, j) => {
          // Its place in the order, nearest the ⋯ first: the farther steps
          // come out a little later.
          const i = goDown ? j : fan.length - 1 - j;
          const motion = {
            className: cn(
              "transition-[transform,opacity] duration-[280ms,200ms] ease-[cubic-bezier(.2,.9,.3,1.25)]",
              open ? "pointer-events-auto opacity-100" : "opacity-0",
            ),
            style: {
              // Grows out of its edge facing the button, where it sits — a
              // step's place is its drawn one (an entries step offering
              // nothing takes none), so it is never derived from the order.
              transformOrigin: `${onRight ? "right" : "left"} ${goDown ? "top" : "bottom"}`,
              ...(open
                ? { transitionDelay: `${i * STAGGER_MS}ms` }
                : {
                    transform: `translateY(${goDown ? -CLOSED_SLIDE : CLOSED_SLIDE}px) scale(.4)`,
                  }),
            },
          };
          if (step.kind === "entries")
            return (
              <Stack
                key={step.key}
                gap="sm"
                align={onRight ? "end" : "start"}
                {...motion}
                // Offering no entry right now, the step takes no room (nor a gap).
                className={cn(
                  motion.className,
                  "[&:not(:has(button,a,[role=button]))]:hidden",
                )}
              >
                {renderIsolated(
                  PhoneActions.Action,
                  step.entries as unknown as Contribution,
                )}
              </Stack>
            );
          return (
            <BubbleButton
              key={step.key}
              bubble={step}
              open={open}
              onRight={onRight}
              close={close}
              motion={motion}
            />
          );
        })}
      </PhoneMenuContext.Provider>
    </Stack>
  );
}

/** One bubble: its disc and its label on the inner side; a tap picks it. */
function BubbleButton({
  bubble,
  open,
  onRight,
  close,
  motion,
}: {
  bubble: Bubble;
  open: boolean;
  onRight: boolean;
  close: () => void;
  motion: { className: string; style: CSSProperties };
}) {
  const disc = (
    <Center
      key="bubble"
      as="span"
      className={cn(
        rigidClass(),
        "size-[46px] rounded-full bg-popover text-popover-foreground shadow-[0_6px_18px_#0008]",
      )}
    >
      <Icon icon={bubble.icon} className="size-5" />
    </Center>
  );
  const label = (
    <Text
      key="label"
      variant="label"
      className={cn(
        insetClass({ x: "sm", y: "xsm" }),
        "rounded-md bg-popover whitespace-nowrap text-popover-foreground shadow-[0_6px_18px_#0008]",
      )}
    >
      {bubble.label}
    </Text>
  );
  const button = (
    <Stack
      as="button"
      data-phone-bubble=""
      direction="row"
      gap="sm"
      align="center"
      aria-label={bubble.label}
      tabIndex={open ? 0 : -1}
      className={motion.className}
      style={motion.style}
      onClick={() => {
        close();
        bubble.pick();
      }}
    >
      {/* The label on the inner side: after the bubble on the left edge,
          before it on the right. */}
      {onRight ? [label, disc] : [disc, label]}
    </Stack>
  );
  return bubble.action
    ? renderAsContribution(PhoneActions.Action, bubble.action, button)
    : button;
}

/** The ring a `held` button's press fills over {@link HOLD_MS}. */
function HoldRing({ holding }: { holding: boolean }) {
  const r = 26;
  const length = 2 * Math.PI * r;
  return (
    <svg
      aria-hidden
      viewBox="0 0 56 56"
      className={cn(layerClasses(), "pointer-events-none -rotate-90")}
    >
      <circle
        cx="28"
        cy="28"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={length}
        style={{
          strokeDashoffset: holding ? 0 : length,
          transition: holding
            ? `stroke-dashoffset ${HOLD_MS}ms linear`
            : "none",
        }}
      />
    </svg>
  );
}

/** ⋯ at rest, turning into × while the menu is open; nothing on the tab. */
function FabGlyph({ open, tucked }: { open: boolean; tucked: boolean }) {
  // Both glyphs fill the button's box, one fading and turning into the other.
  const swap = cn(
    layerClasses(),
    "transition-[transform,rotate,scale,opacity] duration-[250ms,250ms,250ms,200ms]",
  );
  return (
    <>
      <Center
        as="span"
        className={cn(
          swap,
          open && "scale-50 rotate-90 opacity-0",
          tucked && "opacity-0",
        )}
      >
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="5.5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="18.5" cy="12" r="2" />
        </svg>
      </Center>
      <Center
        as="span"
        className={cn(
          swap,
          !open && "scale-50 -rotate-90 opacity-0",
          tucked && "opacity-0",
        )}
      >
        <Icon icon={closeIcon} className="size-6" />
      </Center>
    </>
  );
}
