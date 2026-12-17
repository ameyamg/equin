import type { ReactElement } from "react";
import { useLive, rowOrStale } from "@plugins/network/plugins/live/web";
import {
  Pane,
  PaneChrome,
  useOpenPane,
  resolveRow,
  type ResolveResult,
} from "@plugins/primitives/plugins/pane/web";
import { agentManagerApp } from "@plugins/apps/plugins/agent-manager/plugins/shell/core";
import { TasksListView } from "@plugins/tasks/plugins/task-list/web";
import {
  taskRows,
  tasksRootRoute,
  taskDetailRoute,
} from "@plugins/tasks/plugins/tasks-core/core";
import { FileLinksWorkspaceProvider } from "@plugins/primitives/plugins/file-links/web";
import { TaskDetailFlushProvider } from "./context";
import { TaskDetail } from "./components/task-detail";

// Panes are declared first so their types are known before the component
// bodies reference them. Component identifiers below are function
// declarations (hoisted), so the forward reference is safe at runtime.

export const tasksRootPane = Pane.define({
  title: "Tasks",
  route: tasksRootRoute,
  app: agentManagerApp,
  component: TasksRoot,
});

function useResolveTask({ taskId }: { taskId: string }): ResolveResult {
  return resolveRow(useLive(taskRows, { id: taskId }));
}

/** The task's title from its live row, or undefined. */
function useTaskTitle({ taskId }: { taskId: string }): string | undefined {
  // No title until the task is known; a failed read keeps the title as last
  // seen (the pane's sections render that failure).
  return rowOrStale(useLive(taskRows, { id: taskId }))?.title;
}

export const taskDetailPane = Pane.define({
  route: taskDetailRoute,
  app: agentManagerApp,
  component: TaskDetailBody,
  useResolve: useResolveTask,
  // The task's title: tab, document and header title alike.
  title: { useText: useTaskTitle },
  // Main surface: a conversation or aux pane opened under the task is a
  // drill-in — it never steals the tab title from the task.
  titleOwner: true,
});

function TasksRoot(): ReactElement {
  const openPane = useOpenPane();
  const selectedId = taskDetailPane.useRouteEntry()?.params.taskId;

  return (
    <PaneChrome pane={tasksRootPane} layout="flow" ownScroll>
      {/* `flow`, not `fill`: the list stands on the pane's text edge, its
          toolbar as wide as its rows (the look it had in a padded body). */}
      <TasksListView
          selectedId={selectedId}
          linkTo={(id) =>
            openPane.to(taskDetailPane, { taskId: id }, { mode: "push" })
          }
      />
    </PaneChrome>
  );
}

// One mode everywhere: the pane always shows the detail of the task named in
// the route. Task-to-task navigation is the sections' job (deps tree, graph),
// which re-root this pane by swapping its own route param.
function TaskDetailBody(): ReactElement {
  const { taskId } = taskDetailPane.useParams();

  return (
    <TaskDetailFlushProvider key={taskId}>
      {/* A task is about the repo as it is on main: paths in its description
          and sections name main's checkout. */}
      <FileLinksWorkspaceProvider workspace="main">
        <PaneChrome pane={taskDetailPane} layout="flow" ownScroll>
          <TaskDetail taskId={taskId} />
        </PaneChrome>
      </FileLinksWorkspaceProvider>
    </TaskDetailFlushProvider>
  );
}
