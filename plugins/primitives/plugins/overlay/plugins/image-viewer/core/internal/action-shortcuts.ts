import {
  VIEWER_KEYS,
  keyOffered,
  type KeyInput,
  type ViewerOffers,
} from "./keys";

/**
 * Keyboard shortcuts for the actions a caller adds to the viewer's top bar
 * (`ViewerExtensions.actions`). A shortcut is one printable key, pressed with
 * no ⌘ / Ctrl / Alt, acting while the viewer shows its controls (single image
 * or grid, never the slideshow). It may not take a key the viewer itself
 * answers — `VIEWER_KEYS` is the one table of those.
 *
 * No flaw: which keys a caller picks is the caller's data, known only at
 * render, so a collision can only be refused there (loudly).
 */
export interface ShortcutOwner {
  readonly id: string;
  readonly shortcut?: string;
  readonly emphasis?: "primary";
}

/** The key as `KeyboardEvent.key` reports it, compared lower-cased. */
function normal(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/**
 * Throws when two actions share an id, more than one is primary, or an
 * action's shortcut is not one printable key, is a key the viewer answers on
 * this instance (`offers`: the `I` of a details panel counts only when there
 * is one), or is taken by another action.
 */
export function assertViewerActions(
  actions: readonly ShortcutOwner[],
  offers: ViewerOffers,
): void {
  const ids = new Set<string>();
  for (const a of actions) {
    if (ids.has(a.id))
      throw new Error(`ImageViewer: two actions have the id "${a.id}"`);
    ids.add(a.id);
  }
  const primary = actions.filter((a) => a.emphasis === "primary");
  if (primary.length > 1) {
    throw new Error(
      `ImageViewer: actions ${primary.map((a) => `"${a.id}"`).join(", ")} are all primary — at most one is`,
    );
  }
  const taken = new Map<string, string>();
  for (const a of actions) {
    if (a.shortcut === undefined) continue;
    if ([...a.shortcut].length !== 1 || a.shortcut.trim() === "") {
      throw new Error(
        `ImageViewer: action "${a.id}" has shortcut "${a.shortcut}" — a shortcut is one printable key`,
      );
    }
    const key = normal(a.shortcut);
    const builtIn = VIEWER_KEYS.find(
      (k) => !k.mod && keyOffered(k, offers) && k.keys.includes(key),
    );
    if (builtIn) {
      throw new Error(
        `ImageViewer: action "${a.id}" has shortcut "${a.shortcut}", which the viewer uses for "${builtIn.description}"`,
      );
    }
    const other = taken.get(key);
    if (other !== undefined) {
      throw new Error(
        `ImageViewer: actions "${other}" and "${a.id}" both have shortcut "${a.shortcut}"`,
      );
    }
    taken.set(key, a.id);
  }
}

/** The id of the action whose shortcut `e` is, if any. */
export function matchActionShortcut(
  e: KeyInput,
  actions: readonly ShortcutOwner[],
): string | undefined {
  if (e.metaKey || e.ctrlKey || e.altKey) return undefined;
  const key = normal(e.key);
  return actions.find(
    (a) => a.shortcut !== undefined && normal(a.shortcut) === key,
  )?.id;
}
