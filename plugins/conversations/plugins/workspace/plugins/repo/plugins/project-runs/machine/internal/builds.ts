import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { _projectRuns } from "../../server";
import { PROJECT_BUILD_PURPOSES, type ProjectRun } from "../../core";

/**
 * The project's latest build of its app on its own main — a person's Build or
 * main's auto-build (`PROJECT_BUILD_PURPOSES`), finished or still running —
 * or null when it was never built. What the auto-build decides from: the
 * commit it built (`headSha`), and whether one is in flight (`finishedAt`).
 */
export async function latestMainBuild(
  projectId: string,
): Promise<ProjectRun | null> {
  const [row] = await db
    .select()
    .from(_projectRuns)
    .where(
      and(
        eq(_projectRuns.projectId, projectId),
        eq(_projectRuns.target, "main"),
        inArray(_projectRuns.purpose, [...PROJECT_BUILD_PURPOSES]),
      ),
    )
    .orderBy(desc(_projectRuns.startedAt))
    .limit(1);
  return row ?? null;
}
