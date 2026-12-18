import {
  createContext,
  useCallback,
  useContext,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  cn,
  useInSidebarPanel,
  useMenuSurface,
  railCellProps,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import {
  RowActions,
  rowActionsAnchor,
} from "@plugins/primitives/plugins/row-actions/web";
import {
  splitPassthrough,
  type Passthrough,
} from "@plugins/primitives/plugins/passthrough/core";
import type React from "react";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import {
  useJoinedRef,
  type FocusStopProps,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/web";

/**
 * `nav`: a sidebar's place to go — the sidebar-metrics row (its height,
 * inline padding, glyph size and glyph-to-name gap) in the label role. In an
 * icon rail its box is a rail cell (ui-kit `railCellProps`: the rail places
 * and sizes it, its glyph centred in it); its name, count and actions stay in
 * the DOM for its accessible name, out of the layout. Every other size has
 * that rail form too when drawn in a sidebar panel (a DataView list in a
 * sidebar region), so a list there needs no second rail copy.
 */
export type RowSize = "sm" | "md" | "nav";

/**
 * The row's focusable control, as a capability rather than a node. `Row` decides
 * WHICH element that is — the row box, or the inner button of the split path
 * below — and deliberately never says, so a holder can focus it and do nothing
 * else with it.
 */
export interface RowFocus {
  /** Move DOM focus onto the row's control; `reveal` as `focusElement`'s. */
  focus(opts: { reveal: boolean }): void;
}

/** Write one node into a ref of either form (callback or object). */
function setRef(
  ref: React.Ref<HTMLElement> | undefined,
  el: HTMLElement | null,
) {
  if (typeof ref === "function") ref(el);
  else if (ref) ref.current = el;
}

/**
 * The attributes that describe the row's **control** — the `<button>`/`<a>` the
 * row infers — as opposed to the row as a node. `Row` routes these onto whichever
 * element it synthesized; everything else a caller spreads goes to the row BOX
 * (see the passthrough note on {@link RowProps}).
 *
 * This array is the ONE list: the runtime split reads it, and `RowControlProps`
 * is derived from it, so the type and the routing cannot drift into the classic
 * "these two must agree" hazard. `aria-*` is handled by prefix instead — on both
 * sides — so the aria family stays open with no list to maintain.
 *
 * Membership is decided by whose behaviour the attribute describes, and every
 * entry has a reason to be on the control specifically:
 * `onClick` because a `disabled` `<button>` must swallow it and Enter/Space only
 * synthesize a click on the button; `href`/`target`/`rel`/`download` because they
 * ARE the `<a>`; `role`/`tabIndex`/`autoFocus` and the keyboard/focus handlers
 * because the control is the focusable node (on the split path the box is a plain
 * `<div>` that cannot take focus at all). `onAuxClick`/`onMouseDown` travel with
 * `onClick` because together they are a link's gestures (`link-gesture`): on the
 * split path the box also wraps the row's actions, so a middle-click on an action
 * would otherwise open the row's link.
 */
const CONTROL_KEYS = [
  "onClick",
  "onAuxClick",
  "onMouseDown",
  "onKeyDown",
  "onKeyUp",
  "onFocus",
  "onBlur",
  "autoFocus",
  "href",
  "target",
  "rel",
  "download",
  "role",
  "tabIndex",
] as const;

const CONTROL_KEY_SET: ReadonlySet<string> = new Set(CONTROL_KEYS);

function isControlKey(key: string): boolean {
  return key.startsWith("aria-") || CONTROL_KEY_SET.has(key);
}

/**
 * Typed face of {@link CONTROL_KEYS}. Derived from the array rather than written
 * beside it, so adding a key to one adds it to the other.
 *
 * `aria-current` is deliberately absent: `Row` derives it from `selected`, and a
 * row that is "current" twice, from two sources, is a contradiction rather than a
 * feature. (If one arrives anyway through an untyped spread, `Row`'s own value
 * wins — it is written after the control bag.)
 */
export type RowControlProps = Pick<
  React.AnchorHTMLAttributes<HTMLElement>,
  (typeof CONTROL_KEYS)[number]
> &
  Omit<React.AriaAttributes, "aria-current">;

/**
 * `Row`'s passthrough ({@link Passthrough}) lands on the **row box** — the node
 * `ref` gives you — on BOTH paths, with ONE named exception:
 * {@link RowControlProps}, the closed set of attributes that describe the row's
 * CONTROL (`onClick`, the link attributes, `role`, `tabIndex`, the
 * keyboard/focus handlers, and any `aria-*`). Those `Row` routes onto whichever
 * node it synthesized, through `splitPassthrough` below.
 *
 * So the caller states MEANING and `Row` decides the node — the same move as
 * `focusRef` (a capability, not a node) and `className` (the treatment, owned by
 * the row).
 */
export interface RowProps extends RowControlProps, Passthrough {
  /** Persistent selection → bg-selected-fill + text-selected-foreground; aria-current on buttons. */
  selected?: boolean;
  /** Text+gap density: sm=caption gap-xs, md=body gap-row (density `rowGap`, default the sm step; PADDING p-row); nav=the sidebar-metrics row (its own height, padding, glyph and gap). Default "md". */
  size?: RowSize;
  /**
   * A row in a sidebar's icon rail (`nav`, or any size drawn in a sidebar
   * panel): its glyph (`"glyph"`, the default — a rail cell), or not drawn
   * there (`"none"`: an action of the full sidebar, "More", "+ New view").
   * Means nothing outside a sidebar.
   */
  rail?: "glyph" | "none";
  /** Adds a `border` (bordered chip-rows). */
  bordered?: boolean;
  /** Tree depth px → style paddingLeft (overrides p-row's left). */
  indent?: number;
  /** Leading slot (icon / StatusDot / chevron), rendered before children. */
  icon?: React.ReactNode;
  /**
   * A leading slot that may hold a CONTROL (a disclosure toggle), drawn ahead of
   * the row's own control rather than inside it — so a clickable row never nests
   * it (a row with a `lead` takes the split path, like one with `actions`).
   *
   * Click-through: the slot's box ignores the pointer, so a press on anything in
   * it that is not a control (an icon at rest) lands on the row's hit-area and
   * activates the row like a press anywhere else on it. A control inside opts
   * back in with `pointer-events-auto` (the tree's `TreeDisclosureToggle` does).
   */
  lead?: React.ReactNode;
  /**
   * Where the `lead` sits on a row taller than one line: `"center"`
   * (default) on the row's middle, `"start"` at its top (beside a body that
   * stacks several lines). The same on a one-line row. (`icon` is drawn
   * inside the row's control, so it stays centred: a glyph that must move
   * goes in `lead`.)
   */
  leadAlign?: "center" | "start";
  /**
   * The body (`children`) holds controls of its own — a file chip, a link, a
   * toggle — each wrapped in a {@link RowIsland}. Never required: an
   * interactive row draws itself this way on its own as soon as an island
   * mounts in its body (the island draws nothing until it has), so an island
   * can never be nested in the row's control, whatever this flag says.
   * Declaring it up front saves that discovery — one extra render and a
   * remount of the body when the first island appears (of the control too on
   * a row with no `actions`/`lead`, losing a focus it held) — so a row that
   * always holds islands (a list's rows), or may hold focus then, declares it. An interactive row then
   * draws its control as a full-bleed, empty overlay (named by the body,
   * `aria-labelledby`) and the body as its SIBLING, so a control in the body
   * is never nested in the row's link or button.
   *
   * The body is then click-through, exactly like `lead`: a press anywhere on
   * it that is not on an island lands on the overlay and activates the row
   * (click, middle- / ⌘-click, Enter once focused — all the control's own).
   * The cost is the same as `lead`'s: content of the body that needs the
   * pointer itself (a native `title` tooltip, a hover card) must be an island
   * too. Once a row has held an island it stays drawn this way (no remount
   * back and forth when its islands come and go).
   */
  bodyControls?: boolean;
  /** Trailing slot, rendered through the `row-actions` primitive; hover-revealed by default. */
  actions?: React.ReactNode;
  actionsAlwaysVisible?: boolean;
  /**
   * The ROW ELEMENT — the row's outermost box, on both paths.
   *
   * Concretely, what {@link Passthrough} means by "never the node you focus":
   * on a row carrying `actions` the box is a plain `<div>` that cannot take
   * focus at all. Reach for `focusRef`, which hands out the capability instead
   * of the node.
   */
  ref?: React.Ref<HTMLElement>;
  /**
   * The capability to move focus onto the row's control — NOT that control's
   * node. A host that lands focus on a row programmatically (keyboard
   * navigation arriving at a void editor block) calls `focusRef.current.focus()`
   * and is told nothing else about the element it focused.
   *
   * Handing out the node is the bug this replaces. The control is SYNTHESIZED by
   * `Row`: it is the row box right up until the row carries `actions`, and from
   * that moment on it is an inner `<button>`/`<a>` rendered as a SIBLING of the
   * action cluster (nesting interactive elements is invalid DOM). So a caller
   * holding the node held one that changed identity the day someone added an
   * action, and the old `interactiveRef` — a second ref you had to know to reach
   * for — failed SILENTLY when you didn't: `.focus()` on an unfocusable `<div>`
   * neither throws nor focuses anything. A capability cannot be measured,
   * dragged, or compared against `document.activeElement`, so it cannot be
   * confused with `ref`, and `Row` stays free to move the focus target between
   * paths because that is now an internal detail.
   *
   * `focus()` is synchronous, and has to stay that way: the page editor's
   * `CaretSurface` contract is `focus: () => void` invoked imperatively from a
   * keydown handler, so a declarative `focused` prop would make the landing
   * async and break it. On a row that renders no control it THROWS — a
   * `focusRef` on a non-interactive row is a caller bug, and a loud one is
   * debuggable where the old silent no-op was not.
   */
  focusRef?: React.Ref<RowFocus>;
  /**
   * The row's control is a stop of the enclosing focus group
   * (`dom/focus-group`'s `useFocusStop`): its ref, roving `tabIndex` and keys
   * land on whichever node `Row` synthesized — the box, or the inner
   * `<button>`/`<a>` of the split path — so the arrows reach the row however
   * it is drawn. Only on an interactive row (`onClick` / `href`): a plain row
   * has no control to be a stop, and saying so throws. Beside it, a caller's
   * own `tabIndex` / `onKeyDown` / `onFocus` throw (two owners of one key).
   */
  stop?: FocusStopProps;
  disabled?: boolean;
  className?: string;
  title?: string;
  children: React.ReactNode;
  /**
   * Inline styles for the ROW BOX, merged under `indent` (which wins — it is the
   * row's own vocabulary for the same property). Declared rather than left to the
   * passthrough because it used to be spread AFTER the indent, so a caller's
   * `style` silently deleted a tree row's indentation.
   */
  style?: React.CSSProperties;
  /**
   * `Row` owns `type`, because it owns the element: it is `"button"` exactly when
   * the row infers a `<button>`, and absent otherwise. Spelled `never` so setting
   * it is a type error rather than a row that quietly became a submit button
   * inside someone's form.
   */
  type?: never;
}

export function Row({
  selected,
  size = "md",
  rail = "glyph",
  bordered,
  indent,
  icon,
  lead,
  leadAlign = "center",
  bodyControls,
  actions,
  actionsAlwaysVisible,
  ref,
  focusRef,
  stop,
  disabled,
  className,
  style,
  children,
  ...rest
}: RowProps) {
  // ONE pass splits the passthrough by DESTINATION, which is the whole contract:
  // the routed bag goes to whichever node `Row` synthesized, the anchored one to
  // the row box — the node `ref` hands out — on BOTH paths. Nothing a caller
  // spreads changes node the day the row grows an `actions` slot.
  //
  // `splitPassthrough` is the split as a NAMED act (it lives in the passthrough
  // plugin, beside the contract it serves): saying out loud that a second
  // destination exists is what tells a deliberate routing apart from the
  // accidental one, both to a reader and to the lint rule. `isControlKey` stays
  // here — WHICH keys describe the control is `Row`'s own vocabulary.
  const { anchored: boxProps, routed: ownControlProps } = splitPassthrough(
    rest,
    isControlKey,
  );
  // A stop's keys and tab index are the control's: they join the routed bag.
  const controlProps = withStop(ownControlProps, stop);

  // The element is inferred, never authored: a row with `href` is a link, a row
  // with `onClick`/`disabled` is a button, anything else is a plain container.
  // This removes the `as` footgun — a clickable row can no longer be declared as
  // a `<button>` that then nests its `actions` buttons (invalid DOM). Inferred
  // FIRST because the focus handle below has to know whether this row renders a
  // control at all, and a hook cannot be moved past the conditional return.
  //
  // Read off `controlProps` rather than the raw passthrough: the two attributes
  // that DECIDE the element are by definition the control's own, so the split
  // that routes them is also the split that classifies them.
  const href = controlProps.href;
  const onClick = controlProps.onClick;
  const Tag: React.ElementType =
    href != null ? "a" : onClick != null || disabled != null ? "button" : "div";
  const isButton = Tag === "button";
  const interactive = Tag !== "div";
  // No flaw: whether a row activates is its caller's data, so a stop on a
  // row that draws no control can only be caught here.
  if (stop !== undefined && !interactive)
    throw new Error(
      "Row: `stop` on a row that renders no control — a plain row is no focus stop. Give it an `onClick` / `href`, or drop the `stop`.",
    );

  // WHICH node takes the focus is `Row`'s business, so it keeps a private handle
  // on it — the row box itself on the single-element path, the inner
  // `<button>`/`<a>` on the split path — and publishes only the capability to
  // focus whatever that is (see `focusRef`).
  const controlRef = useRef<HTMLElement | null>(null);
  useImperativeHandle(
    focusRef,
    () => ({
      focus({ reveal }) {
        // A non-interactive row renders a plain `<div>`, and focusing it would
        // do nothing while looking like it worked — exactly how the ref this
        // replaces failed. So it throws instead: the caller either meant to make
        // the row clickable, or meant not to hold a `focusRef` at all.
        if (!interactive) {
          throw new Error(
            "Row: focusRef.focus() on a row that renders no focusable control. A Row " +
              "is only focusable when it infers one from its props (`href` → <a>, " +
              "`onClick`/`disabled` → <button>); with neither it is a plain <div>. Give " +
              "the row an `onClick`/`href`, or drop the `focusRef`.",
          );
        }
        // Unreachable-null: the handle is published by the same commit that
        // attaches the ref below, so anyone holding it holds a mounted row.
        focusElement(controlRef.current, { reveal });
      },
    }),
    [interactive],
  );

  // SINGLE-ELEMENT PATH refs — the one element is both the box and the control,
  // so the caller's `ref` and the private control handle collapse onto it.
  // Memoised on the caller's ref so React does not detach and re-attach it on
  // every render.
  const setBoxAndControl = useCallback(
    (el: HTMLElement | null) => {
      setRef(ref, el);
      controlRef.current = el;
    },
    [ref],
  );
  // SPLIT PATH — `ref` still goes to the box untouched, and the control handle
  // is written through a CALLBACK rather than a ref object handed straight to
  // `<Tag>`. `Tag` is an `ElementType`, so its `ref` prop types as the
  // INTERSECTION of every element it could be — a `Ref<HTMLElement>` satisfies
  // none of them, while a callback taking the supertype satisfies all of them.
  const setControl = useCallback((el: HTMLElement | null) => {
    controlRef.current = el;
  }, []);
  // The control's node is the stop's too (one ref per path, joined, each
  // cleanup kept).
  const setBoxAndControlStop = useJoinedRef<HTMLElement>(
    setBoxAndControl,
    stop?.ref,
  );
  const setControlStop = useJoinedRef<HTMLElement>(setControl, stop?.ref);
  // The layered body's id: what names the overlay control it no longer wraps.
  const bodyId = useId();
  // Whether an island has ever mounted in this row's body. The body's layout
  // is DERIVED from it rather than only declared: an island drawn in a body
  // that sits inside the control renders nothing and claims the layered
  // layout (before paint), so no caller can get the two out of step — the
  // crash this replaced (report-1796214426-p9ma47) was a Row whose
  // `bodyControls` followed a fold state while its islands stayed mounted.
  // Sticky: a row whose islands come and go is not remounted each time.
  const [islandClaimed, setIslandClaimed] = useState(false);
  const claimLayered = useCallback(() => setIslandClaimed(true), []);
  const layered = interactive && (bodyControls === true || islandClaimed);
  // What the body's islands read: where the body is drawn, and the control a
  // `presses="row"` island hands its presses to.
  const bodyKind: RowBody = !interactive
    ? "plain"
    : layered
      ? "layered"
      : "control";
  const body = useMemo<RowBodyValue>(
    () => ({
      kind: bodyKind,
      disabled: disabled === true,
      control: controlRef,
      claimLayered,
    }),
    [bodyKind, disabled, claimLayered],
  );

  // The single-line contract (region-line + SingleLineProvider) comes from
  // <Line>; Row layers its interactive row chrome (width, padding, hover) on top.
  //
  // `rowActionsAnchor` is unconditional: it establishes the `group/row-actions`
  // hover group the actions cluster reveals off (a CSS group, so a hovered row
  // costs zero re-renders — the list and table views window 100+ rows), plus the
  // `relative` a pinned cluster anchors to. Both are inert on a row with no
  // actions, and pinning them to `actions ? …` would only make the row's
  // positioning context depend on which slots the caller filled.
  //
  // The two focus utilities are UNCONDITIONAL because each is inert on the path
  // where it cannot match, and a branch would only re-state the path split in a
  // second place. On the single-element path the box IS the control, so
  // `focus-ring` fires and `focus-ring-from`'s `:has(> …)` can never match (the
  // box is not its own child). On the split path the box is a `<div>` that can
  // never be focused, so `focus-ring` never fires and `focus-ring-from` picks up
  // the inner control's focus instead. Either way the ring is painted by the
  // BOX: one indicator, identical whether or not the row carries actions, and
  // covering the whole `p-row` padding ring that the control — a `flex-1` child
  // of an `items-center` line — can never reach. `focus-ring-within` is
  // deliberately not what this uses: it would also fire when a row ACTION takes
  // focus, stacking the row's ring on top of that button's own.
  // A row in a floating panel (a popover, a menu) is a PANEL row: its corners
  // are the shape group's `radiusPanelRow` — the same role a control-panel row
  // (`cp-row`) wears, defaulting to this `rounded-md` step — so a theme rounds
  // every row in its popovers at once.
  const onPanel = useMenuSurface();
  // Whether the row has an icon-rail form: a `nav` row, or ANY row drawn in
  // a sidebar panel (a DataView list in a sidebar region) — so a list in a
  // sidebar is its own rail form, with no second copy drawn for the rail.
  // Elsewhere the DOM is unchanged.
  const inSidebar = useInSidebarPanel();
  const railForm = size === "nav" || inSidebar;
  const chromeClass = cn(
    "group w-full text-left transition-colors",
    size === "nav"
      ? "h-sidebar-row px-sidebar-row py-none [&_svg:not([class*='size-'])]:size-sidebar-icon"
      : "p-row [&_svg:not([class*='size-'])]:icon-auto",
    onPanel ? "rounded-panel-row" : "rounded-md",
    "focus-ring focus-ring-from",
    rowActionsAnchor,
    "disabled:pointer-events-none disabled:opacity-50",
    size === "sm" && "gap-xs text-caption",
    size === "md" && "gap-row text-body",
    // A place to go reads in its sidebar's ink, brightening under the pointer.
    size === "nav" && "gap-sidebar-icon text-label",
    size === "nav" && !selected && "hover:text-foreground",
    // Each tint co-publishes itself as `--scrim` — the color the pinned action
    // cluster's mask paints so it hides the row instead of letting the label
    // show through the action icons. Same contract as a Surface publishing
    // `--chrome-mask`, one level down: the surface says what is behind the row,
    // the row says what is *painted* on it right now. A translucent tint
    // publishes its composite over the ambient mask, which is why this is a
    // second property and not a `--chrome-mask` re-declaration — a custom
    // property whose value reads itself is a cycle, and CSS drops it.
    // A selected row also takes the selected tier's text (`--selected-foreground`,
    // default the accent's own text colour — the tree's and the table's token),
    // so its label reads brighter than its neighbours' (a theme whose accent
    // text equals its body text sees no change). Leaves that set their own tone (a muted
    // subtitle, a finished row's dimmed title) keep it.
    // The hover is the SURFACE's, never the caller's: every surface publishes
    // `--hover-fill` (a card its muted tone, the sidebar its accent, a popover
    // its own `popoverHover`), so a row hovers to the right step above
    // whatever it sits on. There used to be a `hover="accent" | "muted"` prop
    // — a caller's guess at that surface — and a guess for one theme was wrong
    // in another (Mist's popover IS its muted tone, so a `muted` row in a menu
    // hovered to nothing).
    selected
      ? // The selected tier ON this surface (`--selected-fill`: the
        // palette's `--selected` on the canvas, a popover's own
        // `popoverSelected` in a menu), so a theme can set hover and
        // selection apart and a selected row shows on every surface.
        "bg-selected-fill text-selected-foreground [--scrim:var(--selected-fill)]"
      : // Not while the pointer is on a control island (a `RowIsland` with
        // its own press): a press there is the island's, not the row's, so
        // the row stays unlit and the island's own hover shows against it
        // (it would otherwise paint the same fill over the same fill).
        "[&:hover:not(:has([data-row-island]:hover))]:bg-hover-fill [&:hover:not(:has([data-row-island]:hover))]:[--scrim:var(--hover-fill)]",
    bordered && "border",
    className,
  );
  // `indent` wins over a caller's `paddingLeft`: it is the row's OWN vocabulary
  // for that property (tree depth), so a `style` that could delete it would be a
  // silently un-indented tree. Merged rather than replaced, because the realistic
  // caller `style` is a dnd transform that has nothing to do with padding.
  const rowStyle =
    indent !== undefined ? { ...style, paddingLeft: indent } : style;
  // The box is the row's rail cell: in an icon rail the rail sizes and
  // places it, never the row.
  const railCell = railForm && rail === "glyph" ? railCellProps : {};

  // The trailing cluster is the `row-actions` primitive — the ONE implementation
  // of a row-action cluster, owning the reveal, the popup-hold, the click +
  // pointerdown guards (a press on an action must not fire the row's onClick nor
  // arm its drag source) and the control size. `Row` keeps only the PLACEMENT
  // decision, which is the one thing that genuinely differs per host:
  //
  // - Hover-revealed actions are PINNED to the right edge, so a hidden cluster
  //   reserves ZERO flow width — otherwise a multi-button cluster (e.g. a queue
  //   row's 4 icon buttons) permanently steals ~100px from the row body via
  //   `shrink-0`, collapsing the flex-1 title cell and truncating the title even
  //   when nothing is shown. On reveal the cluster overlays the row's right edge,
  //   which is why the pin's `mask` (owned by the primitive) is not optional: it
  //   paints the row's own `--scrim` under the buttons with a gradient ramp on
  //   its inner edge, so what the cluster covers (a trailing status badge, a long
  //   title) dissolves under it rather than interleaving its glyphs with the
  //   icons. Reserving the width instead would cure the overlap too, at the cost
  //   the paragraph above rejects.
  // - `actionsAlwaysVisible` actions instead stay in flow (`pin={null}`): they
  //   are part of the row layout and legitimately reserve their space, so the
  //   placement `Row` hands down is `ml-auto shrink-0` — flush right, never
  //   crushed.
  //
  // Either way they paint above the split path's `z-under` hit-area, so their
  // buttons stay clickable.
  // A rail-form row's body (name, count, marks) as one box: in an icon rail
  // it leaves the layout (`sr-only`, so it still names the row); else it is
  // no box at all (`contents`), its children laid out in the row's own line.
  const railBody = railForm ? (
    <span className="contents rail:block rail:sr-only">{children}</span>
  ) : (
    children
  );

  const actionsCluster = actions ? (
    <RowActions
      pin={actionsAlwaysVisible ? null : "right"}
      alwaysVisible={actionsAlwaysVisible}
      className={cn(
        actionsAlwaysVisible && "ml-auto shrink-0",
        railForm && "rail:hidden",
      )}
    >
      {actions}
    </RowActions>
  ) : null;

  // The `lead` box: a plain inline-flex cell of the row's line, click-through
  // (see `RowProps.lead`) so only the controls it holds take a press.
  const leadCell =
    lead != null ? (
      <span
        className={cn(
          "pointer-events-none inline-flex shrink-0 items-center",
          leadAlign === "start" && "self-start",
        )}
      >
        {lead}
      </span>
    ) : null;

  // SPLIT PATH — an interactive row that also carries actions (or a `lead`). The interactive
  // element must be a SIBLING of the actions, never their ancestor, so we render
  // a non-interactive container and put the primary <button>/<a> beside the
  // actions. A full-bleed, aria-hidden hit-area child keeps the whole padded row
  // clickable and gives the button its accessible name from {children}.
  //
  // The hit-area is sized to the CONTAINER (`inset-0` resolves against the
  // `relative` box, not the button), so it also covers the `p-row` padding ring
  // the button — a `flex-1` child of an `items-center` line — can never reach.
  //
  // It MUST paint below the row's own content (`z-under`), never above it.
  // Absolutely-positioned siblings paint over non-positioned ones regardless of
  // DOM order, so an on-top hit-area silently swallows every pointer event aimed
  // at the row body: hover-driven body content (a tooltip trigger, a CSS
  // `group-hover` chip) goes dead, because :hover only applies to the element
  // under the pointer and its ANCESTORS — and the hit-area is a sibling. Clicks
  // on the ring still land on it (nothing else is there to hit), so pushing it
  // under costs nothing. `isolate` is load-bearing: it makes the container a
  // stacking context, without which the negative layer escapes to the nearest
  // one up the tree and sinks behind intervening backgrounds.
  // LAYERED PATH — an interactive row whose body holds controls
  // (`bodyControls`). The control can no longer wrap the body, so it is the
  // hit-area itself: an empty, full-bleed `<button>`/`<a>` under the content
  // (`z-under`, the split path's hit-area reasoning below), named by the body.
  // The body is a plain sibling, click-through like the `lead` cell, so a
  // press on it reaches the control — except on a `RowIsland`, which takes
  // the pointer back. Still a direct child of the box, so `focus-ring-from`
  // rings the box when the control has focus.
  if (layered) {
    const named =
      controlProps["aria-label"] != null ||
      controlProps["aria-labelledby"] != null;
    return (
      <Line
        as="div"
        ref={ref}
        className={cn(chromeClass, "isolate")}
        style={rowStyle}
        {...boxProps}
        {...railCell}
      >
        {leadCell}
        <Tag
          aria-labelledby={named ? undefined : bodyId}
          {...controlProps}
          ref={setControlStop}
          type={isButton ? "button" : undefined}
          disabled={isButton ? disabled : undefined}
          aria-current={isButton && selected ? true : undefined}
          data-focus-ring=""
          className={cn(
            "absolute inset-0 z-under outline-none",
            onPanel ? "rounded-panel-row" : "rounded-md",
            "disabled:pointer-events-none",
          )}
        />
        <span
          id={bodyId}
          className={cn(
            "pointer-events-none flex min-w-0 flex-1 items-center",
            size === "sm"
              ? "gap-xs"
              : size === "nav"
                ? "gap-sidebar-icon"
                : "gap-row",
            disabled && "opacity-50",
          )}
        >
          <RowBodyContext value={body}>
            {icon}
            {railBody}
          </RowBodyContext>
        </span>
        {actionsCluster}
      </Line>
    );
  }

  if (interactive && (actions || leadCell)) {
    return (
      <Line
        as="div"
        ref={ref}
        className={cn(chromeClass, "isolate")}
        style={rowStyle}
        {...boxProps}
        {...railCell}
      >
        {leadCell}
        <Tag
          // The control bag is spread FIRST so every attribute below — the ones
          // `Row` owns because it owns the element — wins over a caller's. It
          // used to be `{...rest}` last, which let a passthrough quietly displace
          // `type`, `disabled` or the `aria-current` that `selected` derives.
          {...controlProps}
          ref={setControlStop}
          type={isButton ? "button" : undefined}
          disabled={isButton ? disabled : undefined}
          aria-current={isButton && selected ? true : undefined}
          // Nominates THIS node as the one whose focus rings the box
          // (`focus-ring-from` above). Written `=""` like the other marker
          // attributes in the repo — presence is the whole signal.
          data-focus-ring=""
          className={cn(
            // `outline-none`: the ring is painted by the box, so the UA outline
            // would be a second, tighter indicator hugging the label inside it.
            "flex min-w-0 flex-1 items-center text-left outline-none",
            size === "sm"
              ? "gap-xs"
              : size === "nav"
                ? "gap-sidebar-icon"
                : "gap-row",
            "disabled:pointer-events-none disabled:opacity-50",
          )}
        >
          <RowBodyContext value={body}>
            {icon}
            {railBody}
          </RowBodyContext>
          <span
            aria-hidden
            className={cn(
              "absolute inset-0 z-under",
              onPanel ? "rounded-panel-row" : "rounded-md",
            )}
          />
        </Tag>
        {actionsCluster}
      </Line>
    );
  }

  // SINGLE-ELEMENT PATH — no actions (any element), or a non-interactive
  // container row with actions (a <div> may legally nest the action buttons).
  // The positioning context a hover-revealed cluster pins against already comes
  // from `rowActionsAnchor` in `chromeClass`.
  return (
    <Line
      as={Tag}
      // Box and control are the SAME element here, so both bags land together and
      // the routing is a no-op — which is exactly the point: the destination rule
      // is one rule, stated once, and this path is the degenerate case of it
      // rather than a second contract. Both spread before the attributes `Row`
      // owns, so a passthrough can never displace them.
      {...boxProps}
      {...controlProps}
      {...railCell}
      ref={setBoxAndControlStop}
      type={isButton ? "button" : undefined}
      disabled={isButton ? disabled : undefined}
      aria-current={isButton && selected ? true : undefined}
      className={chromeClass}
      style={rowStyle}
    >
      {leadCell}
      <RowBodyContext value={body}>
        {icon}
        {railBody}
      </RowBodyContext>
      {actionsCluster}
    </Line>
  );
}

/**
 * The routed control bag with a focus stop's props on it. A caller's own
 * `tabIndex` / `onKeyDown` / `onFocus` beside a stop would be a second owner
 * of the row's keys (the stop's walk, Enter, Space) — refused.
 */
function withStop(
  control: RowControlProps & Record<string, unknown>,
  stop: FocusStopProps | undefined,
): RowControlProps & Record<string, unknown> {
  if (stop === undefined) return control;
  for (const key of ["tabIndex", "onKeyDown", "onFocus"] as const)
    if (control[key] !== undefined)
      throw new Error(
        `Row: \`${key}\` beside \`stop\` — the focus stop owns the row's tab index and keys`,
      );
  return {
    ...control,
    tabIndex: stop.tabIndex,
    onKeyDown: stop.onKeyDown,
    onFocus: stop.onFocus,
    "data-focus-key": stop["data-focus-key"],
  };
}

/**
 * Where a row's body is drawn: inside the row's own control (`control` — a
 * control there would be nested in it), beside it (`layered`, a
 * `bodyControls` row), or in a row with no control at all (`plain`).
 */
type RowBody = "control" | "layered" | "plain";

interface RowBodyValue {
  kind: RowBody;
  /** The row is disabled: its islands take no press either. */
  disabled: boolean;
  /** The row's control (null on a plain row). */
  control: React.RefObject<HTMLElement | null>;
  /** Draw the body beside the control from now on: an island is in it. */
  claimLayered: () => void;
}

const RowBodyContext = createContext<RowBodyValue | null>(null);

/** Under no row: nothing to hand a press to, so an island is a plain row's. */
const NO_ROW: RowBodyValue = {
  kind: "plain",
  disabled: false,
  control: { current: null },
  claimLayered: () => {},
};

/**
 * A part of a row's body that takes the pointer itself.
 *
 * - `presses="island"` (default): a control (a file chip, a link, a toggle).
 *   A press on it never activates the row — the click and the press that
 *   would arm a host's drag stop at it, as on the row's actions.
 * - `presses="row"`: content that only needs the hover (a `title` tooltip, a
 *   truncated label's full name). Its click and middle-click are the row's:
 *   handed to the row's control as the same gesture (modifiers included), so
 *   ⌘- and middle-click open the row elsewhere as anywhere else on it.
 *
 * Never nested in the row's control: in a clickable row whose body is still
 * inside its link or button, the island draws nothing and has the row draw
 * its body beside the control instead (as `bodyControls` declares up front),
 * then appears there — before paint, so it is never seen missing.
 *
 * Drawn under no row at all (the same mark in a reader, a table cell), there
 * is no row to take the pointer back from: it draws its content as a plain
 * row's island does, so a part shared by a row and a non-row surface needs
 * no second spelling.
 */
export function RowIsland({
  children,
  className,
  presses = "island",
}: {
  children: React.ReactNode;
  className?: string;
  presses?: "island" | "row";
}): React.ReactNode {
  const body = useContext(RowBodyContext) ?? NO_ROW;
  const claim = body.kind === "control" ? body.claimLayered : null;
  useLayoutEffect(() => {
    if (claim !== null) claim();
  }, [claim]);
  // Inside the row's control: drawing the island here would nest it in the
  // row's link or button. The claim above re-draws the row layered, which
  // remounts this island beside the control.
  if (body.kind === "control") return null;
  const className_ = cn(
    "inline-flex min-w-0",
    body.disabled ? "pointer-events-none" : "pointer-events-auto",
    className,
  );
  // Only a row whose body sits beside its control has presses to hand over:
  // in a plain row the press is the box's own already.
  if (presses === "row" && body.kind === "layered") {
    // The gesture, re-dispatched on the row's control: its own handlers (a
    // link's click / ⌘-click / middle-click) read it as a press on the row,
    // and the control takes the focus a press on it would have given it.
    const handOver = (e: React.MouseEvent) => {
      const control = body.control.current;
      if (control === null) return;
      e.stopPropagation();
      if (e.type === "click") focusElement(control, { reveal: false });
      control.dispatchEvent(new MouseEvent(e.type, e.nativeEvent));
    };
    return (
      <span
        className={className_}
        onClick={handOver}
        onAuxClick={handOver}
        // A middle press would start the browser's autoscroll, as the row's
        // own link gesture prevents.
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
      >
        {children}
      </span>
    );
  }
  if (presses === "row") {
    return <span className={className_}>{children}</span>;
  }
  return (
    <span
      className={className_}
      // Read by the row's hover: it stays unlit while the pointer is here.
      data-row-island=""
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </span>
  );
}
