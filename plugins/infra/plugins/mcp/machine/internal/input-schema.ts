import { z } from "zod";
import type { McpTool } from "../../server";

/**
 * A tool's arguments object, the one way every listing and every call reads
 * it: STRICT, so a call naming a parameter the tool does not declare is
 * refused, never run without it. A plain `z.object` strips unknown keys, so
 * such a call used to do something other than what the agent asked, with no
 * error — a stale tool list (a session listed before a parameter was added or
 * renamed), a typo, a guessed name. Incident: on 2026-12-10 a supervisor's
 * `add_task` carried `supervise: true` while main still served the schema
 * without it; the key was dropped and the task filed as a plain worker.
 *
 * Its JSON Schema carries `additionalProperties: false`, so `tools/list` tells
 * the client the same rule (and the listing fingerprint moves with it).
 * Memoized per tool object — a tool is fixed once registered.
 */
const inputObjects = new WeakMap<McpTool, z.ZodObject>();

export function toolInputObject(tool: McpTool): z.ZodObject {
  const known = inputObjects.get(tool);
  if (known !== undefined) return known;
  const accepted = Object.keys(tool.inputSchema);
  const object = z.strictObject(tool.inputSchema, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? unknownParametersMessage(tool.name, issue.keys, accepted)
        : undefined,
  });
  inputObjects.set(tool, object);
  return object;
}

/** The refusal of a call naming parameters `tool` does not declare: names
 * each unknown one and lists what the tool accepts, so the agent can redo the
 * call without re-reading the tool. */
function unknownParametersMessage(
  tool: string,
  unknown: readonly string[],
  accepted: readonly string[],
): string {
  const names = unknown.map((k) => `"${k}"`).join(", ");
  const noun = unknown.length === 1 ? "parameter" : "parameters";
  const takes =
    accepted.length === 0
      ? `${tool} takes no parameters`
      : `${tool} accepts: ${accepted.join(", ")}`;
  return `unknown ${noun} ${names} (${takes}). Nothing was done. If you expected it, your tool list may be stale: the tool may have changed since it was listed.`;
}
