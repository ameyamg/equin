import { useMemo } from "react";
import {
  defineDataView,
  type DataViewViewEdits,
} from "@plugins/primitives/plugins/data-view/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { RunsDataView } from "@plugins/runs/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";

/**
 * The project page's own view space over the runs surface — apart from the
 * build popover's shared `runs` instances, so nothing picked there narrows
 * this list (and nothing here moves theirs).
 */
const PROJECT_RUNS_VIEW = defineDataView("projects.runs");

/** The one view: this project's runs, newest first. */
const VIEW_ID = "project";

const runsIcon = symbol("history");

/**
 * The project's view, locked to its runs: its one base rule (the project
 * arm's `projectId`) is `locked`, so no filter edit widens the list to
 * other ledgers.
 */
function projectRunsEdits(project: string): DataViewViewEdits {
  return {
    mode: "draft",
    locked: [
      {
        id: VIEW_ID,
        name: "Runs",
        view: {
          type: "list",
          sort: [{ fieldId: "startedAt", direction: "desc" }],
          filter: {
            kind: "group",
            id: "project-root",
            conjunction: "and",
            children: [
              {
                kind: "rule",
                id: "project-is",
                fieldId: "project.projectId",
                operatorId: "is",
                value: project,
                locked: true,
              },
            ],
          },
        },
      },
    ],
  };
}

/**
 * The project's builds of its app on main — a person's Build and main's
 * auto-build — newest first, live (the runs surface lists only those; a
 * check is its conversation's). A row opens its log.
 */
export function RunsSection({ project }: { project: RegisteredProjectView }) {
  const viewEdits = useMemo(() => projectRunsEdits(project.id), [project.id]);
  return (
    <Part.Card title="Builds" icon={<Icon icon={runsIcon} />} layout="fill">
      <Part.Full>
        <RunsDataView
          surface={PROJECT_RUNS_VIEW}
          pinnedView={VIEW_ID}
          viewEdits={viewEdits}
          emptyState="This project's app was never built."
        />
      </Part.Full>
    </Part.Card>
  );
}
