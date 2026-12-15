import type { ClassName } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { createHoverIntent } from "@plugins/primitives/plugins/overlay/plugins/hover-popover/core";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { foldRegionId, mintFoldToken, type FoldToken } from "./fold-token";
import { checkFoldAfterOpen } from "./fold-check";
import { z } from "zod";
import {
  defineKept,
  useKept,
} from "@plugins/primitives/plugins/kept-state/web";

export interface UseCollapsibleOptions {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Keep the uncontrolled open state as view state of the place this renders
   * in (kept-state's `KeepScope`), so a remount, a tab switch or a reload
   * gives it back: an id stable across a reload and unique among the kept
   * collapsibles of one place (a section's name, a row's id). Absent, the
   * state lives as long as the component. Ignored when `open` is controlled
   * (the owner of `open` keeps it).
   */
  keep?: string;
  /**
   * `false`: the content is never warmed — mounted only while open, never
   * (hidden) under a resting pointer or focus — for content whose mount runs
   * reads that must wait for an open (the health report's row details). The
   * trigger bags are the same either way, so the trigger still spreads them
   * whole.
   */
  warm?: false;
}

/**
 * One trigger over several regions (Mail's sidebar "More": tucked entries in
 * more than one list): each key names a region, `partProps(key)` is its
 * content bag, and the trigger's `aria-controls` names them all. The keys are
 * the regions' identity, so keep them stable.
 */
export interface UseCollapsiblePartsOptions<
  K extends string,
> extends UseCollapsibleOptions {
  parts: readonly K[];
}

const keptOpen = defineKept({
  owner: "collapsible.open",
  tier: "view",
  schema: z.boolean(),
});

/**
 * What makes something the collapsible's trigger, WITHOUT saying what element it
 * is: that it discloses the content, whether that content is open, and what
 * toggles it. Spread onto a component that owns its own host element — `Row`
 * infers `<button>`/`<a>` from its props and stamps the `type` itself, so a
 * caller handing it one is a type error.
 */
export interface CollapsibleTriggerControlProps {
  "aria-expanded": boolean;
  "aria-controls": string;
  onClick: () => void;
}

/**
 * What warms a trigger's content (see `UseCollapsibleReturn.warm`): the
 * pointer resting on the trigger, or focus on it — and, leaving, what lets it
 * go. Part of both trigger bags; a host that composes its own handlers for
 * these events calls them from there (`SectionHeaderRow`).
 */
export interface CollapsibleWarmHandlers {
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

/**
 * The whole trigger: what makes a host the collapsible's trigger
 * ({@link CollapsibleTriggerControlProps}) and what warms its content
 * ({@link CollapsibleWarmHandlers}). `triggerControlProps`, and what
 * `SectionHeaderRow`'s `trigger` takes.
 */
export type CollapsibleTriggerBag = CollapsibleTriggerControlProps &
  CollapsibleWarmHandlers;

/**
 * What makes a box the collapsible's content: the open state it folds on, and
 * the fold token the box registers under — `FoldMotion` reads the region's id
 * off it, the one the trigger's `aria-controls` names, and takes the `region`
 * role. Spread onto `<FoldMotion>` — the content is never `{open && …}`, which
 * drops the motion. The id is not handed out: a trigger can only name a region
 * the hook issued, and only a `FoldMotion` can be that region.
 */
export interface CollapsibleContentBindProps {
  open: boolean;
  warm: boolean;
  fold: FoldToken;
}

/** What every `useCollapsible` returns: the state and the trigger. */
interface UseCollapsibleBase {
  /** For the trigger's chrome (a chevron, a label) — never to gate the
   *  content: that is `contentProps` on a `<FoldMotion>`. */
  open: boolean;
  toggle: () => void;
  /**
   * Mount the content (hidden) while closed: true while the pointer has
   * rested on the trigger for {@link WARM_INTENT_MS}, or focus is on it — so
   * the click that opens it does not first pay for mounting what it reveals.
   * A pointer sweeping past never warms (no mount per header it crosses), and
   * leaving lets it go, so at most the section under the pointer is mounted
   * while closed. `warmHandlers` drive it; the trigger bags carry them.
   */
  warm: boolean;
  warmHandlers: CollapsibleWarmHandlers;
  /** {@link CollapsibleTriggerControlProps} — for a host that owns its element. */
  triggerControlProps: CollapsibleTriggerBag;
  /**
   * The same semantics for a RAW `<button>` you render yourself, plus the
   * `type="button"` that keeps it from submitting a surrounding form. Derived
   * from `triggerControlProps` rather than written beside it, so the two can
   * never disagree about what the trigger does.
   */
  triggerProps: CollapsibleTriggerBag & { type: "button" };
  chevronClassName: ClassName;
}

export interface UseCollapsibleReturn extends UseCollapsibleBase {
  /**
   * {@link CollapsibleContentBindProps} — spread onto `<FoldMotion>` so the
   * content folds with motion: `<FoldMotion {...contentProps}>…</FoldMotion>`.
   */
  contentProps: CollapsibleContentBindProps;
}

export interface UseCollapsiblePartsReturn<
  K extends string,
> extends UseCollapsibleBase {
  /** Region `key`'s content bag — spread onto its `<FoldMotion>`. Throws for
   *  a key not in `parts`. */
  partProps: (key: K) => CollapsibleContentBindProps;
}

/** How long the pointer rests on a trigger before its content warms. */
const WARM_INTENT_MS = 100;

/** The single region's key, when no `parts` are declared. */
const ONE_PART = "";

// Name the return by its type (`UseCollapsibleReturn`), never by
// `ReturnType<typeof useCollapsible>`: an overloaded hook has two.
export function useCollapsible<K extends string>(
  options: UseCollapsiblePartsOptions<K>,
): UseCollapsiblePartsReturn<K>;
export function useCollapsible(
  options?: UseCollapsibleOptions,
): UseCollapsibleReturn;
export function useCollapsible(
  options: UseCollapsibleOptions & { parts?: readonly string[] } = {},
): UseCollapsibleReturn | UseCollapsiblePartsReturn<string> {
  const {
    defaultOpen = false,
    open: controlledOpen,
    onOpenChange,
    keep,
    warm: warmable,
    parts,
  } = options;
  const baseId = useId();
  // One token per region, minted once per key and kept for the hook's life,
  // so a region's id is stable however often the caller re-creates `parts`.
  // JSON, not a joined string: an empty `parts` must stay no region at all.
  const partsKey = parts === undefined ? null : JSON.stringify(parts);
  const [minted] = useState(() => new Map<string, FoldToken>());
  const tokens = useMemo(() => {
    const keys =
      partsKey === null ? [ONE_PART] : (JSON.parse(partsKey) as string[]);
    const byKey = new Map<string, FoldToken>();
    keys.forEach((key) => {
      let token = minted.get(key);
      if (token === undefined) {
        // Numbered by how many were minted, never by position: a key
        // added after another was dropped must not reuse its id.
        token = mintFoldToken(
          partsKey === null ? baseId : `${baseId}-${minted.size}`,
        );
        minted.set(key, token);
      }
      byKey.set(key, token);
    });
    return byKey;
  }, [partsKey, minted, baseId]);
  const controls = useMemo(
    () => [...tokens.values()].map(foldRegionId).join(" "),
    [tokens],
  );
  const isControlled = controlledOpen !== undefined;
  const [internalOpen, setInternalOpen] = useKept(keptOpen, defaultOpen, {
    key: isControlled ? null : (keep ?? null),
  });
  const open = isControlled ? controlledOpen : internalOpen;

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const warm = warmable !== false && (hovered || focused);
  const intent = useMemo(
    () =>
      createHoverIntent({
        openDelay: WARM_INTENT_MS,
        closeDelay: 0,
        onOpen: () => setHovered(true),
        onClose: () => setHovered(false),
      }),
    [],
  );
  useEffect(() => () => intent.cancel(), [intent]);
  const warmHandlers = useMemo<CollapsibleWarmHandlers>(
    () => ({
      onPointerEnter: () => intent.enter(),
      onPointerLeave: () => intent.leave(),
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
    }),
    [intent],
  );

  // The fold check (`fold-check.ts`): a flip to open after mount must reach
  // a mounted `FoldMotion` under each region's token. A passive effect runs
  // after every layout effect of the commit — every `FoldMotion` the flip
  // rendered has registered by then. Content that starts open, and a close,
  // are not flips to open.
  const seenOpen = useRef(open);
  useEffect(() => {
    const was = seenOpen.current;
    seenOpen.current = open;
    if (was || !open) return;
    tokens.forEach((token) => checkFoldAfterOpen(token));
  }, [open, tokens]);

  const toggle = useCallback(() => {
    const next = !open;
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  }, [open, isControlled, onOpenChange, setInternalOpen]);

  return useMemo(() => {
    const triggerControlProps: CollapsibleTriggerBag = {
      "aria-expanded": open,
      "aria-controls": controls,
      onClick: toggle,
      ...warmHandlers,
    };
    const contentOf = (key: string): CollapsibleContentBindProps => {
      const fold = tokens.get(key);
      if (fold === undefined)
        throw new Error(
          `useCollapsible: no part "${key}" — declare it in \`parts\` (${[...tokens.keys()].join(", ")})`,
        );
      return { open, warm, fold };
    };
    const base: UseCollapsibleBase = {
      open,
      toggle,
      warm,
      warmHandlers,
      triggerControlProps,
      triggerProps: { type: "button" as const, ...triggerControlProps },
      chevronClassName: cn(
        "transition-transform duration-200",
        open && "rotate-90",
      ),
    };
    return partsKey === null
      ? { ...base, contentProps: contentOf(ONE_PART) }
      : { ...base, partProps: contentOf };
  }, [open, toggle, warm, warmHandlers, controls, tokens, partsKey]);
}
