import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { restartCostDailyJob } from "./internal/daily-job";
import { recordHeldFindings, recordRestart } from "./internal/recorder";
import { restartCostKind } from "./internal/restart-cost-kind";
import {
  daysFiledRetention,
  opsRetention,
  restartsRetention,
  tableContributions,
} from "./internal/table-contributions";

export default {
  description:
    "Restart cost (D29): every server per-op finding held as evidence of a restart's replay (slow-ops' onHeldFinding) is summed per restart and op in this backend's database, and a daily job (main) files each finished UTC day's restart cost as one incident: a recovery report when a restart's tabs were slow to be live again (latency-ledger's per-tab recoveries attributed to the restart they recovered onto; queue gates and host load its evidence, never ranked by summed waits), and the top ops by held own time as `restart-cost` reports, one per op, naming each op's total, per-restart cost and own-time split.",
  register: [
    restartCostDailyJob,
    restartsRetention,
    opsRetention,
    daysFiledRetention,
  ],
  contributions: [restartCostKind, ...tableContributions],
  onReadyBlocking: () => {
    recordHeldFindings();
  },
  onReady: () => {
    recordRestart();
  },
} satisfies ServerPluginDefinition;
