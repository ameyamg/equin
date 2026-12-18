import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  brokenTestsStream,
  errorReportsStream,
  harnessFaultsStream,
  reportEventJob,
  reportRecordedToStreams,
  slowOpReportsStream,
} from "./internal/streams";
import { deliveredReportsSection } from "./internal/backlog-section";

export default {
  description:
    "The report event streams: Error reports, Slow-op reports, Broken tests and Harness faults (the kinds whose `category` is error / slow-op / test / harness), each fed every recorded report of its category — one event per occurrence, keyed by the report so its occurrences fold into one line of the supervisor's next message. A broken test is announced like any other report: the role decides what to do, no task is filed for it. Each role's `backlog` read also lists the reports its kept messages delivered that still need someone (open or regressed, not noise, no live task) — waited-on first — so a report the role was told about but never filed is found by the same read as a filed task.",
  contributions: [
    errorReportsStream,
    slowOpReportsStream,
    brokenTestsStream,
    harnessFaultsStream,
    reportRecordedToStreams,
    deliveredReportsSection,
  ],
  register: [reportEventJob],
} satisfies MachinePluginDefinition;
