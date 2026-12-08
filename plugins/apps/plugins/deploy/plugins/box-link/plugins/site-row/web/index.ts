import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { HealthReport } from "@plugins/shell/plugins/health-report/web";
import { SiteLive } from "./slots";
import {
  SiteDetail,
  SiteGlance,
  SiteStep,
  useSiteRows,
} from "./components/site-row";
import {
  ServerSection,
  ServerSectionExhibit,
} from "./components/server-section";
import { OpenSiteAction, RetryAction } from "./components/site-actions";

export { SiteLive } from "./slots";
export type {
  SiteExhibitState,
  SiteLiveExhibitProps,
  SiteLivePart,
  SiteLiveProps,
} from "./slots";
// The frame every body section draws through, and the freshness every part
// showing the box's numbers dims by — so the parts of one row agree.
export { SiteLiveAside, SiteLiveBlock } from "./components/site-block";
export { siteFreshness, siteRunInFlight } from "./internal/status";
export type { SiteFreshness } from "./internal/status";

export default {
  description:
    "The health report's deployed-site rows: one row per deployment from deploy.site-health (titled by its hostname; ok while live (up to date or behind main — the summary names the commits), info and transitioning while a deploy or restart runs, whatever the link says, attention while reconnecting, after a failed deploy or with a release too old for the link, critical while down, unreachable or refused), and its body — the alert (what is wrong, in one sentence) over blocks — drawn from four render slots the owning plugins contribute to — SiteLive.Glance (lines of their own under the summary, collapsed or not: visitors now, a deploy's progress), SiteLive.Step (the end of the title line: its next step — Deploy, Restart site), SiteLive.Section (body blocks) and SiteLive.Action (the footer's controls), each told the deployment and its health. Contributes its own Server block (CPU / memory / disk from the last heartbeat, uptime or last heard, dimmed when stale), Retry now and Open site.",
  contributions: [
    HealthReport.Row({
      kind: "set",
      id: "sites",
      title: "Deployed sites",
      useRows: useSiteRows,
      glance: SiteGlance,
      actions: SiteStep,
      component: SiteDetail,
    }),
    SiteLive.Section({
      id: "server",
      component: ServerSection,
      exhibit: ServerSectionExhibit,
    }),
    SiteLive.Action({ id: "retry", component: RetryAction }),
    SiteLive.Action({ id: "open-site", component: OpenSiteAction }),
  ],
  slots: SiteLive,
} satisfies PluginDefinition;
