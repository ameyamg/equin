import { useEffect, type ReactNode } from "react";
import { mapRow, useLive } from "@plugins/network/plugins/live/web";
import {
  combineResources,
  foldResource,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type { BoundaryErrorReport } from "@plugins/primitives/plugins/error-boundary/web";
import type { ReportContext } from "@plugins/reports/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { backgroundSupervisors } from "@plugins/tasks/plugins/background-supervisors/core";
import {
  eventPending,
  eventRoutes,
  eventStreams,
} from "@plugins/tasks/plugins/background-supervisors/plugins/events/core";

/** The report kind a boundary crash is filed as (`reports/crash`'s `collectBoundaryCrash`). */
const CRASH_KIND = "crash";

const bugIcon = symbol("bug-report");

/**
 * The reports this page already toasted: several banners of one crash (a
 * list whose every row crashed), or Retry crashing again, toast it once.
 */
const toasted = new Set<string>();

/**
 * A crash banner's notice that its report is queued for a supervisor: as soon
 * as the supervisor the crash's stream is routed to is gathering this report
 * for its next message (a few seconds after the crash — before that message
 * is sent, which can wait out the role's quiet period), a toast says so,
 * naming the supervisor. Nothing when no stream carries it, no supervisor is
 * routed, or the report already has a live task (it is not announced then).
 * Only the queuing is told: a message later dropped (no live session, the
 * role's policy) raises nothing more.
 *
 * Draws nothing in the banner itself. A read that fails is reported by the
 * live layer (resource-errors); the banner is the error path, so this notice
 * never throws into it.
 */
export function CrashDeliveryToast({
  context,
}: {
  report: BoundaryErrorReport;
  context: unknown;
}): ReactNode {
  const reportId = (context as ReportContext | null)?.reportId ?? null;
  // Not recorded (yet, or shed): no report a supervisor could be told about.
  if (reportId === null) return null;
  return <RoutedRole reportId={reportId} />;
}

/** The role the crash kind's stream is routed to, if any. */
function RoutedRole({ reportId }: { reportId: string }): ReactNode {
  const all = combineResources({
    streams: useLive(eventStreams),
    routes: useLive(eventRoutes),
  });
  // Not known yet, or not read (see above): no notice — the banner stands.
  return foldResource(all, {
    loading: () => null,
    error: () => null,
    ready: ({ streams, routes }) => {
      const stream = streams.find(
        (s) => !s.addressed && s.kinds.includes(CRASH_KIND),
      );
      if (stream === undefined) return null;
      const route = routes.find((r) => r.streamId === stream.id);
      if (route === undefined) return null;
      if (route.kinds !== null && !route.kinds.includes(CRASH_KIND))
        return null;
      return <QueuedWatch reportId={reportId} roleId={route.roleId} />;
    },
  });
}

/**
 * Watches what the role is gathering for its next message, and toasts once
 * this report is among it.
 */
function QueuedWatch({
  reportId,
  roleId,
}: {
  reportId: string;
  roleId: string;
}): ReactNode {
  const pending = foldResource(useLive(eventPending, { where: { roleId } }), {
    loading: () => null,
    error: () => null,
    ready: (d) => d,
  });
  // Its name, once known (a role deleted since: unnamed).
  const roleName = foldResource(
    mapRow(
      useLive(backgroundSupervisors, { id: roleId }),
      (r) => r?.name ?? "a supervisor",
    ),
    { loading: () => null, error: () => null, ready: (name) => name },
  );
  const toast = useToast();
  const queued = pending?.some((p) => p.ref === reportId) ?? false;
  useEffect(() => {
    if (!queued || roleName === null || toasted.has(reportId)) return;
    toasted.add(reportId);
    // eslint-disable-next-line reactive-server-io/no-reactive-server-io -- per-tab, gated by this tab's own crash banner (only a tab that showed this crash watches), once per page (`toasted`); its bell write coalesces across tabs (`dedupe`), so it is idempotent.
    toast({
      kind: "announcement",
      type: "crash-queued",
      category: "reports",
      icon: bugIcon,
      title: `Crash sent to ${roleName}`,
      description: "The supervisor will look into it.",
      subjectId: roleId,
      subjectName: roleName,
      replaces: `crash-queued:${reportId}`,
      dedupe: { key: `crash-queued:${reportId}`, resurfaceAfterMs: 600_000 },
    });
  }, [queued, roleName, reportId, roleId, toast]);
  return null;
}
