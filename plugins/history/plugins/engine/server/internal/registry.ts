import type { Registration } from "@plugins/framework/plugins/server-core/core";
import type { KeyedMembers } from "./delta";

// A registered history source. The engine owns the table and the
// list/get/restore wiring; each source owns how its entity serializes to an
// opaque snapshot and how a snapshot is restored back onto the entity.
// Collection-consumer separation: the engine never names a source — sources
// register themselves and the engine looks them up by id.
export interface HistorySource {
  id: string;
  /**
   * Capture the entity's current state as an opaque snapshot. `label`/`author`
   * are optional display metadata stored alongside the version (engine treats
   * the snapshot itself as opaque). Return `null` to decline the snapshot — e.g.
   * the entity was deleted during a debounce window — so the engine skips it
   * cleanly instead of erroring (a snapshot job must not retry on a vanished
   * entity).
   */
  serialize: (entityId: string) => Promise<{
    snapshot: unknown;
    label?: string;
    author?: string;
  } | null>;
  /**
   * Whether edits inside one ~10-minute window collapse onto a single version
   * (default `true` — right for a page saved on every keystroke). `false`
   * keeps every recorded edit as its own version: for an entity whose writes
   * are each deliberate (an agent's tool call), so no state a reader saw is
   * folded away.
   */
  coalesce?: boolean;
  /**
   * The snapshot's members that are lists of records, each with the fields
   * that key a record (`{ cards: ["id"], placements: ["cardId", "nodeId"] }`).
   * Declared, a version is stored as the records that changed since the one
   * before it — whole, in the snapshot's own shape — with a full snapshot
   * every so often (`delta.ts`): a version then costs what the edit changed,
   * not the entity's size. Undeclared, every version is stored whole. A
   * member's records must each have a distinct key (a duplicate throws).
   */
  keyedMembers?: KeyedMembers;
  /** Replace the entity's current state with a previously captured snapshot. */
  restore: (entityId: string, snapshot: unknown) => Promise<void>;
}

// Module-load-time registry. Populated by `defineHistorySource`'s `register()`
// during the framework's register phase (mirrors `defineJob`'s `jobRegistry`).
const historySourceRegistry = new Map<string, HistorySource>();

/**
 * Register a history source. Returns a {@link Registration} — a lazy registry
 * write the framework applies when the token sits in a plugin's
 * `register: [...]` array. Mirrors the `defineJob` / `defineResource` shape:
 * the returned object carries the public API (`id`) alongside `register()` plus
 * the `_kind` / `_factory` / `_doc` docgen metadata the framework reads.
 */
export function defineHistorySource(
  source: HistorySource,
): HistorySource & Registration {
  return {
    ...source,
    _kind: "history-source",
    _factory: "defineHistorySource",
    _doc: { label: source.id },
    register() {
      if (historySourceRegistry.has(source.id)) {
        throw new Error(`[history] duplicate history source id: ${source.id}`);
      }
      historySourceRegistry.set(source.id, source);
    },
  };
}

export function getHistorySource(id: string): HistorySource | undefined {
  return historySourceRegistry.get(id);
}
