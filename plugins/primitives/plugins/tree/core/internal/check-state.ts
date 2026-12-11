/**
 * Tri-state checkboxes over a tree: which nodes are picked, as ONE closed set
 * of ids, and what each node's box shows.
 *
 * The picked set is closed downward and upward: a picked node has every node
 * under it picked, and a node all of whose children are picked is picked
 * itself. So "this section and everything in it" has one spelling, whichever
 * way the user got there (ticking the parent, or each child), and a consumer
 * reading the set (a parent stands for its subtree) and one reading the
 * leaves see the same pick.
 */

/** A node of the forest, by its parent. */
export interface CheckNode {
  readonly id: string;
  readonly parentId: string | null;
}

/** What one node's box shows: ticked, partly (some of what is under it), or not. */
export type CheckState = "on" | "some" | "off";

function childrenOf(nodes: readonly CheckNode[]): Map<string | null, string[]> {
  const ids = new Set(nodes.map((n) => n.id));
  const map = new Map<string | null, string[]>();
  for (const n of nodes) {
    // A node whose parent is not in the forest is a root.
    const parent =
      n.parentId !== null && ids.has(n.parentId) ? n.parentId : null;
    const list = map.get(parent) ?? [];
    list.push(n.id);
    map.set(parent, list);
  }
  return map;
}

/**
 * The closed form of a pick: every id under a picked node added, then every
 * node whose children are all picked added (bottom up). Ids not in the forest
 * are dropped.
 */
export function closeChecked(
  nodes: readonly CheckNode[],
  picked: Iterable<string>,
): Set<string> {
  const children = childrenOf(nodes);
  const ids = new Set(nodes.map((n) => n.id));
  const out = new Set<string>();
  const addDown = (id: string): void => {
    out.add(id);
    for (const c of children.get(id) ?? []) addDown(c);
  };
  for (const id of picked) if (ids.has(id)) addDown(id);
  const up = (id: string): boolean => {
    const kids = children.get(id) ?? [];
    let all = kids.length > 0;
    for (const k of kids) if (!up(k)) all = false;
    if (all) out.add(id);
    return out.has(id);
  };
  for (const root of children.get(null) ?? []) up(root);
  return out;
}

/** Each node's box for a (closed) pick: `some` when only part of its subtree is. */
export function checkStates(
  nodes: readonly CheckNode[],
  picked: ReadonlySet<string>,
): Map<string, CheckState> {
  const children = childrenOf(nodes);
  const states = new Map<string, CheckState>();
  const walk = (id: string): boolean => {
    let any = picked.has(id);
    for (const c of children.get(id) ?? []) if (walk(c)) any = true;
    states.set(id, picked.has(id) ? "on" : any ? "some" : "off");
    return any;
  };
  for (const root of children.get(null) ?? []) walk(root);
  return states;
}

/**
 * The pick after a press on `id`'s box: a ticked node unticks with its whole
 * subtree and every node above it (they no longer hold all of it); any other
 * ticks with its whole subtree. Returned closed.
 */
export function toggleChecked(
  nodes: readonly CheckNode[],
  picked: ReadonlySet<string>,
  id: string,
): Set<string> {
  const closed = closeChecked(nodes, picked);
  if (!closed.has(id)) return closeChecked(nodes, [...closed, id]);
  const children = childrenOf(nodes);
  const parentOf = new Map(nodes.map((n) => [n.id, n.parentId] as const));
  const drop = (x: string): void => {
    closed.delete(x);
    for (const c of children.get(x) ?? []) drop(c);
  };
  drop(id);
  for (
    let p = parentOf.get(id) ?? null;
    p !== null;
    p = parentOf.get(p) ?? null
  )
    closed.delete(p);
  return closed;
}
