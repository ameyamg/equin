import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import { unreachableStatus } from "@plugins/infra/plugins/health/plugins/internet/core";
import type { DeployVerb } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import {
  behindMainSummary,
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import {
  REFUSAL_FIXED_BY_DEPLOY,
  type LinkRefusal,
} from "@plugins/apps/plugins/deploy/plugins/box-link/core";
import {
  PUBLIC_PATH_DOWN_MISSES,
  type PublicPathFailure,
  type SiteHealth,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link/core";

/** What a run in flight reads as on the site's row, per verb. */
const RUNNING_WORDS: Record<DeployVerb, string> = {
  converge: "Deploying",
  ship: "Deploying",
  update: "Deploying",
  restart: "Restarting",
  maintain: "Maintaining its server",
};

/** What a failed latest run reads as on the site's row, per verb. */
const FAILED_WORDS: Record<DeployVerb, string> = {
  converge: "Deploy failed",
  ship: "Deploy failed",
  update: "Deploy failed",
  restart: "Restart failed",
  maintain: "Server maintenance failed",
};

/** A site's name on its row: its first public hostname, else its composition. */
export function siteTitle(site: SiteHealth): string {
  return site.hostname ?? site.compositionId;
}

/** "7:01 PM" / "19:01" — a moment of today, in the user's clock. */
function clockTime(at: number | string, fmt: DateFormatter): string {
  return fmt.time(new Date(at));
}

/**
 * Where what it runs stands, on the row's one line — the health report's
 * shared wording, so it reads like the releases row: "142 commits behind
 * main · deployed 11h ago". No commit hash and no "Live": the dot says the
 * state, the deploy history names the commit.
 */
function shippedLine(site: SiteHealth): string {
  const { release } = site;
  if (release.kind === "unknown") return "Release unknown";
  return behindMainSummary({
    behind: release.behindMain,
    shipped: { verb: "deployed", at: new Date(release.shippedAt) },
  });
}

/** Why a refused link cannot dial, in the words the user acts on. */
export const REFUSAL_WORDS: Record<LinkRefusal, string> = {
  auth: "the server refused this computer's link key",
  "host-key-mismatch": "the server's host key changed",
  "forwarding-refused": "the server does not let the link reach this site yet",
  "no-link-key": "this computer has no link key for the server yet",
  "no-ssh-key": "this computer has no SSH key for the server",
  unverified: "the server's connection was never verified",
};

/**
 * What the user does about a refused link — the alert's second half. The
 * link logs in as the box's `equin-link` account with the link key, which
 * converge installs (and permits every site's port in): so a refused key, a
 * site whose port is not permitted yet and a missing key are all fixed by
 * deploying the site once. A successful deploy run reopens the link itself.
 */
const REFUSAL_FIX: Record<LinkRefusal, string> = {
  auth: "deploy the site once (that installs the link key on its server)",
  "host-key-mismatch":
    "verify the connection again from the server's SSH key section if the server was rebuilt, then Retry now",
  "forwarding-refused":
    "deploy the site once (that permits its port for the link)",
  "no-link-key": "deploy the site once to install the link key",
  "no-ssh-key": "deploy the site once to install the link key",
  unverified:
    "verify the connection in the server's SSH key section, then Retry now",
};

/**
 * The site's line in the health report — its state as a `HealthStatus`, from
 * the one `deploy.site-health` entry (the design's table):
 *
 * | Site | Status |
 * |---|---|
 * | live, up to date | `ok` |
 * | live, behind main | `ok` (main moves on every push — the summary names the commits) |
 * | deploying (any link state) | `info`, transitioning |
 * | restarting (a Restart site run, any link state) | `info`, transitioning |
 * | reconnecting | `attention`, transitioning |
 * | public site failing, box up | `attention`, transitioning; `critical` from `PUBLIC_PATH_DOWN_MISSES` misses |
 * | deploy failed / outdated | `attention` (a failed run whose ssh never reached the box: caused by the internet) |
 * | down / unreachable / refused | `critical` (unreachable for a dial that never reached the box: caused by the internet, folded while the machine was offline) |
 *
 * A real box seen from a worktree (`main-only`) has no link state here: the
 * line says what the runs and the running commit do.
 */
/**
 * The run in flight on the site, or `null` — the one answer every part of the
 * row reads to say "a deploy is running": the dot and summary
 * (`siteStatus`), the progress (remote-deploy's glance), the next step
 * (hidden while it runs). A run in flight wins over whatever the link says:
 * while a deploy runs, its progress is the row's story.
 */
export function siteRunInFlight(
  site: SiteHealth,
): NonNullable<SiteHealth["run"]> | null {
  return site.run?.status === "running" ? site.run : null;
}

export function siteStatus(site: SiteHealth, fmt: DateFormatter): HealthStatus {
  const { run } = site;
  const linkState =
    site.link.kind === "linked" ? site.link.link.state : undefined;
  const since = site.link.kind === "linked" ? site.link.link.since : null;

  // A run in flight is what the user just asked for, and the likely reason
  // the box does not answer (a restart, a deploy that installs the link
  // key): it reads as that run in progress — never as an error — whatever
  // the link says. The row's glance draws its progress from the same
  // `siteRunInFlight`, so the dot and the progress cannot disagree.
  const inFlight = siteRunInFlight(site);
  if (inFlight !== null) {
    return {
      state: "info",
      transitioning: true,
      summary: `${RUNNING_WORDS[inFlight.verb]} · since ${clockTime(inFlight.startedAt, fmt)}`,
    };
  }
  // What the box itself says comes first: a site that is not answering is
  // not "deploying" or "behind", whatever its last run did.
  switch (linkState?.kind) {
    case "connecting":
      return { state: "unknown" };
    case "down":
      return {
        state: "critical",
        causedBy: ownFailure,
        summary: `Not answering since ${clockTime(since ?? Date.now(), fmt)}`,
      };
    case "unreachable": {
      const summary = `Unreachable since ${clockTime(since ?? Date.now(), fmt)}`;
      // A dial that never reached the box: the internet's to explain while
      // the machine was offline; otherwise (online, the box away) it counts.
      return linkState.dial === null
        ? { state: "critical", summary, causedBy: ownFailure }
        : unreachableStatus(linkState.dial, { summary });
    }
    case "refused":
      return {
        state: "critical",
        causedBy: ownFailure,
        summary: `Can't connect · ${REFUSAL_WORDS[linkState.reason]}`,
      };
    case "outdated":
      return {
        state: "attention",
        causedBy: ownFailure,
        summary: "Too old for the live link",
      };
    case "reconnecting": {
      const summary = "Reconnecting…";
      return linkState.dial === null
        ? {
            state: "attention",
            transitioning: true,
            summary,
            causedBy: ownFailure,
          }
        : {
            ...unreachableStatus(linkState.dial, {
              summary,
              state: "attention",
            }),
            transitioning: true,
          };
    }
    case "live":
    case undefined:
      break;
  }
  // The box answers (the link is live), but visitors may not reach it: the
  // public path, probed through Cloudflare once a minute.
  const publicPath = flaggedPublicPath(site);
  if (publicPath !== null) {
    return publicPath.misses >= PUBLIC_PATH_DOWN_MISSES
      ? {
          state: "critical",
          causedBy: ownFailure,
          summary: `Public site down since ${clockTime(publicPath.since, fmt)}`,
        }
      : {
          state: "attention",
          causedBy: ownFailure,
          transitioning: true,
          summary: "Public site not answering…",
        };
  }
  if (run?.status === "failed") {
    const summary = FAILED_WORDS[run.verb];
    // Its ssh never reached the box (the daily window run while this
    // computer was offline): the internet's to explain inside an outage.
    return run.dial === null
      ? { state: "attention", causedBy: ownFailure, summary }
      : unreachableStatus(run.dial, { summary, state: "attention" });
  }
  // Behind main is the normal state (main moves on every push): the summary
  // names the commit count, the dot stays green.
  return {
    state: "ok",
    summary: shippedLine(site),
  };
}

/**
 * How fresh what the row shows is — the link's word on it, which every
 * section that draws the box's numbers reads, so they agree:
 *
 * - `live` — the link is up: what is shown is seconds old;
 * - `stale` — the link was up and is not now (`lastHeardAt`: when the box
 *   was last heard, `null` when never): numbers are dimmed;
 * - `elsewhere` — this instance does not hold the link (a real box seen
 *   from a worktree): freshness is the copy's own, nothing to dim.
 */
export type SiteFreshness =
  | { kind: "live" }
  | { kind: "stale"; lastHeardAt: number | null }
  | { kind: "elsewhere" };

export function siteFreshness(site: SiteHealth): SiteFreshness {
  if (site.link.kind === "main-only") return { kind: "elsewhere" };
  const { link } = site.link;
  return link.state.kind === "live"
    ? { kind: "live" }
    : { kind: "stale", lastHeardAt: link.lastHeardAt };
}

/** A sentence about what is wrong, drawn under the row's summary. */
export interface SiteAlert {
  tone: "warning" | "critical";
  lead: string;
  /** The rest, muted. */
  rest?: string;
}

const RECONNECT_WHY = {
  slept: "this computer slept; retrying",
  restarting: "the site is restarting for a deploy",
  network: "retrying",
} as const;

/**
 * The public path the row speaks of, if any: failing with a COUNTED miss
 * (a miss the probe did not count — during a deploy, or with no answer while
 * this computer may be offline — says nothing about the site yet) while the
 * box answers SSH (otherwise the link's own state is the story).
 */
function flaggedPublicPath(
  site: SiteHealth,
): Extract<SiteHealth["publicPath"], { kind: "failing" }> | null {
  const { publicPath, link } = site;
  return publicPath.kind === "failing" &&
    publicPath.misses > 0 &&
    link.kind === "linked" &&
    link.link.state.kind === "live"
    ? publicPath
    : null;
}

/** Where the public path broke, as the alert says it (the box answers SSH). */
function publicPathAlert(
  failure: PublicPathFailure,
): Pick<SiteAlert, "lead" | "rest"> {
  switch (failure.kind) {
    case "edge":
      return {
        lead: `Public site: Cloudflare can't reach the server (${String(failure.status)})`,
        rest: "the server answers SSH — Caddy or its firewall is not letting Cloudflare in",
      };
    case "proxy":
      return {
        lead: `Public site: Caddy answers, but equin behind it does not (${String(failure.status)})`,
        rest: "the server answers SSH",
      };
    case "status":
      return {
        lead: `Public site: its health check answered ${String(failure.status)}`,
        rest: failure.detail,
      };
    case "no-answer":
      return {
        lead: "Public site: no answer through Cloudflare",
        rest: failure.error,
      };
  }
}

/** The row's alert, or `null` when nothing needs saying beyond the summary. */
export function siteAlert(
  site: SiteHealth,
  fmt: DateFormatter,
): SiteAlert | null {
  if (site.link.kind === "linked") {
    const { link } = site.link;
    const { state } = link;
    switch (state.kind) {
      case "reconnecting":
        return {
          tone: "warning",
          lead: `Lost the connection at ${clockTime(link.lastHeardAt ?? link.since, fmt)}`,
          rest: RECONNECT_WHY[state.cause],
        };
      case "down":
        return {
          tone: "critical",
          lead: "The server answers SSH, but equin is not running on it",
        };
      case "unreachable":
        return {
          tone: "critical",
          lead: "Can't reach the server over SSH",
          rest: link.lastError ?? undefined,
        };
      case "refused":
        // The deploy running now is this refusal's fix: the row shows its
        // progress, not a call to deploy.
        if (
          siteRunInFlight(site) !== null &&
          REFUSAL_FIXED_BY_DEPLOY[state.reason]
        )
          break;
        return {
          tone: "critical",
          lead: `Can't connect: ${REFUSAL_WORDS[state.reason]}`,
          rest: REFUSAL_FIX[state.reason],
        };
      case "outdated":
        return {
          tone: "warning",
          lead: "This site's release predates the live link",
          rest: "deploy it again",
        };
      case "connecting":
      case "live":
        break;
    }
  }
  const { run } = site;
  const publicPath = flaggedPublicPath(site);
  // Deploying explains a failing public path (a restart): no alert for it.
  if (publicPath !== null && run?.status !== "running") {
    return {
      tone:
        publicPath.misses >= PUBLIC_PATH_DOWN_MISSES ? "critical" : "warning",
      ...publicPathAlert(publicPath.failure),
    };
  }
  if (run?.status === "failed") {
    return {
      tone: "warning",
      lead: run.message ?? `The last ${run.verb} failed`,
      rest: clockTime(run.finishedAt ?? run.startedAt, fmt),
    };
  }
  return null;
}
