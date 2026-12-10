import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";

/**
 * Something a role was handed that is not a task, read with its backlog: a
 * report its event stream delivered that no task has taken yet. The `backlog`
 * tool is where a session asks "do we already have this?", so what the role
 * holds outside its tasks answers there too — a delivered report with no task
 * is found by the same read as a filed one (2026-11-27: a slow Drop & Close
 * report delivered to the Performance role was answered "nothing in my
 * backlog", for it had no task).
 */
export interface BacklogSectionSpec {
  id: string;
  /**
   * The section's text for `roleId` (a heading line, then one line per item),
   * narrowed to items whose text holds `query` (case-insensitive) when given;
   * null when there is nothing to list.
   */
  read(roleId: string, query: string | null): Promise<string | null>;
}

export const BacklogSection = defineServerContribution<BacklogSectionSpec>(
  "supervisor-backlog-section",
  { docLabel: (s) => s.id },
);
