import { useMemo } from "react";
import {
  DataView,
  defineDataView,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { formatRelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  taskWindow,
  type TaskStatus,
  type TaskTreeRow,
} from "@plugins/tasks/plugins/tasks-core/core";
import { StatusBadge } from "@plugins/tasks/plugins/task-status/web";
import { taskDetailPane } from "@plugins/tasks/plugins/task-detail/web";
import { taskWorkspaceColumns } from "@plugins/conversations/plugins/workspace/plugins/launch-option/core";
import type { RegisteredProjectView } from "@plugins/apps/plugins/projects/plugins/shell/web";

// Marker scraped by codegen (data-views.generated.ts). Must live in web/**.
const PROJECT_TASKS_VIEW = defineDataView("projects.tasks");

const tasksIcon = symbol("checklist");

/** A task still to finish: every status but done and dropped. */
const OPEN_STATUSES = [
  "new",
  "in_progress",
  "need_action",
  "attempted",
  "held",
  "blocked",
  "in_progress_blocked",
] as const satisfies readonly TaskStatus[];

/** How many it lists: the most recent, a page's worth. */
const SHOWN = 100;

const NO_ROWS: TaskTreeRow[] = [];

/**
 * The project's open tasks: those whose STATED workspace is its repository
 * (a tree's root launched there, the subtasks filed under it) — newest
 * first. A row opens the task in the agent manager.
 */
export function TasksSection({ project }: { project: RegisteredProjectView }) {
  const openPane = useOpenPane();
  const read = useLive(taskWindow, {
    columns: [taskWorkspaceColumns],
    where: {
      "tasks_ext_workspace.project": project.id,
      status: { in: [...OPEN_STATUSES] },
    },
    orderBy: [["createdAt", "desc"]],
    limit: SHOWN,
  });
  const rows = foldResource(read, {
    loading: () => NO_ROWS,
    error: () => NO_ROWS,
    ready: (d) => d as TaskTreeRow[],
  });
  const fields = useMemo<FieldDef<TaskTreeRow>[]>(
    () => [
      {
        id: "title",
        label: "Task",
        type: "text",
        primary: true,
        value: (t) => t.title,
        sortable: true,
      },
      {
        id: "status",
        label: "Status",
        type: "text",
        value: (t) => t.status,
        cell: (t) => <StatusBadge status={t.status} />,
        filterable: false,
      },
      {
        id: "created",
        label: "Filed",
        type: "text",
        value: (t) => t.createdAt,
        cell: (t) => (
          <Text variant="caption" tone="muted">
            {formatRelativeTime(new Date(t.createdAt), "short")}
          </Text>
        ),
        filterable: false,
        sortable: true,
      },
    ],
    [],
  );
  return (
    <Part.Card
      title="Tasks"
      icon={<Icon icon={tasksIcon} />}
      hint={rows.length >= SHOWN ? `the newest ${SHOWN} open tasks` : undefined}
      layout="fill"
    >
      <Part.Full>
        <DataView<TaskTreeRow>
          rows={rows}
          fields={fields}
          rowKey={(t) => t.id}
          views={["list"]}
          storageKey={PROJECT_TASKS_VIEW}
          readiness={read}
          searchAccessor={(t) => t.title}
          searchPlaceholder={`Search ${project.name} tasks`}
          rowActivation={(t) =>
            openPane.to(taskDetailPane, { taskId: t.id }, { mode: "push" })
          }
          emptyState="No open task works in this repository."
        />
      </Part.Full>
    </Part.Card>
  );
}
