/**
 * The crash banner's queued toast, with the live reads stubbed: a toast as
 * soon as the role the crash stream is routed to is gathering the banner's
 * report — once per report, however many banners show it — and none for
 * another report or when no supervisor is routed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const live = vi.hoisted(() => ({
  pending: [] as unknown[],
  routed: true,
}));
const toasts = vi.hoisted(() => [] as { title: string; subjectId?: string }[]);

// Each live read is told by its declaration's key.
vi.mock("@plugins/network/plugins/live/web", async (importOriginal) => {
  const refetch = () => Promise.resolve();
  const ready = (data: unknown) => ({ status: "ready", data, refetch });
  return {
    ...(await importOriginal<object>()),
    useLive: (decl: { key: string }) => {
      switch (decl.key) {
        case "supervisor-events.streams":
          return ready([
            {
              id: "error-reports",
              label: "Error reports",
              icon: "bug-report",
              description: "",
              kinds: ["crash"],
              addressed: false,
            },
          ]);
        case "supervisor-events.routes":
          return ready(
            live.routed
              ? [{ streamId: "error-reports", roleId: "srole-1", kinds: null }]
              : [],
          );
        case "supervisor-events.pending":
          return ready(live.pending);
        case "background-supervisors.all":
          return {
            status: "ready",
            found: true,
            row: { id: "srole-1", name: "Bug report watchers" },
            refetch,
          };
        default:
          throw new Error(`unexpected live read ${decl.key}`);
      }
    },
  };
});

vi.mock("@plugins/shell/plugins/notifications/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useToast: () => (args: { title: string; subjectId?: string }) =>
    toasts.push(args),
}));

import { cleanup, render } from "@testing-library/react";
import { CrashDeliveryToast } from "../components/crash-delivery-toast";

const report = {
  error: new Error("boom"),
  componentStack: null,
  slot: null,
  label: null,
};

let seq = 0;
function gathered(ref: string) {
  seq += 1;
  return {
    id: `sevt-${seq}`,
    roleId: "srole-1",
    streamId: "error-reports",
    key: ref,
    kind: "crash",
    title: "x",
    ref,
    waited: false,
    count: 1,
    firstAt: new Date().toISOString(),
    lastAt: new Date().toISOString(),
  };
}

function banner(reportId: string) {
  const el = () => (
    <CrashDeliveryToast report={report} context={{ reportId, taskId: null }} />
  );
  const r = render(el());
  return { update: () => r.rerender(el()) };
}

afterEach(() => {
  cleanup();
  live.pending = [];
  live.routed = true;
  toasts.length = 0;
});

describe("CrashDeliveryToast", () => {
  it("toasts once the report is queued, naming the supervisor, once per report", () => {
    const b = banner("report-a");
    banner("report-a");
    expect(toasts).toEqual([]);
    live.pending = [gathered("report-a")];
    b.update();
    b.update();
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.title).toBe("Crash sent to Bug report watchers");
    expect(toasts[0]!.subjectId).toBe("srole-1");
  });

  it("stays quiet for another report's event, or with no route", () => {
    live.pending = [gathered("report-z")];
    banner("report-c");
    expect(toasts).toEqual([]);
    cleanup();
    live.routed = false;
    live.pending = [gathered("report-d")];
    banner("report-d");
    expect(toasts).toEqual([]);
  });
});
