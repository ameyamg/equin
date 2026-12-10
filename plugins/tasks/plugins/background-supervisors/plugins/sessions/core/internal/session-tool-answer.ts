/**
 * The text of `adopt_task`'s and `route_task`'s success answers, written by
 * the tools and read back by the transcript viewer, from this one place so
 * the two cannot drift. Any other answer is a refusal in the tool's words
 * (each names its own reason), read as such.
 */
export type AdoptTaskAnswer = {
  kind: "adopted";
  taskId: string;
  /** The session's root task it moved under. */
  rootTaskId: string;
  /** The tasks it runs after; empty when none. */
  after: readonly string[];
  /** The model it launches with once armed; null when adopted unarmed. */
  model: string | null;
};

export type RouteTaskAnswer = {
  kind: "routed";
  taskId: string;
  roleId: string;
};

export type ReadSessionToolAnswer<A> = A | { kind: "refused"; message: string };

export function formatAdoptTaskAnswer(
  a: Omit<AdoptTaskAnswer, "kind">,
): string {
  const waits =
    a.after.length > 0 ? `, running after ${a.after.join(", ")}` : "";
  return a.model !== null
    ? `Adopted ${a.taskId} into your session (under ${a.rootTaskId})${waits}, armed with ${a.model}.`
    : `Adopted ${a.taskId} into your session (under ${a.rootTaskId})${waits}, not armed: arm it with \`edit_task start: "armed"\`.`;
}

const ADOPTED =
  /^Adopted (\S+) into your session \(under (\S+)\)(?:, running after (.+?))?, (?:armed with (.+)\.|not armed: )/;

export function readAdoptTaskAnswer(
  text: string,
): ReadSessionToolAnswer<AdoptTaskAnswer> {
  const m = ADOPTED.exec(text);
  if (!m) return { kind: "refused", message: text };
  return {
    kind: "adopted",
    taskId: m[1]!,
    rootTaskId: m[2]!,
    after: m[3] === undefined ? [] : m[3].split(", "),
    model: m[4] ?? null,
  };
}

export function formatRouteTaskAnswer(
  a: Omit<RouteTaskAnswer, "kind">,
): string {
  return `Routed ${a.taskId} to ${a.roleId}.`;
}

export function readRouteTaskAnswer(
  text: string,
): ReadSessionToolAnswer<RouteTaskAnswer> {
  const m = /^Routed (\S+) to (\S+)\.$/.exec(text);
  return m
    ? { kind: "routed", taskId: m[1]!, roleId: m[2]! }
    : { kind: "refused", message: text };
}
