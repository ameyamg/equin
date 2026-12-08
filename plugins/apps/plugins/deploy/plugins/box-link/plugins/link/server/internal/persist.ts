import { db } from "@plugins/database/server";
import type {
  BoxLink,
  LinkState,
} from "@plugins/apps/plugins/deploy/plugins/box-link/core";
import type { ProbedPublicPath, PublicPathOutage } from "../../core";
import {
  _deployPublicPathOutages,
  deploymentBoxLink,
  deploymentPublicPath,
} from "./tables";

/** What a link keeps across a restart of this computer (its state starts over). */
export type KeptBoxLink = Pick<
  BoxLink,
  "lastHeardAt" | "lastBeat" | "lastError" | "hello"
> & {
  /**
   * The state the row holds. Never restored (a link starts over as
   * `connecting`): the link manager compares against it, so a boot that
   * lands on the row's record again (a server still refused) does not
   * rewrite it.
   */
  state: LinkState;
};

/** Every deployment's link as last persisted, for the link manager's boot. */
export async function readKeptBoxLinks(): Promise<Map<string, KeptBoxLink>> {
  const rows = await db.select().from(deploymentBoxLink.table);
  return new Map(
    rows.map((r) => [
      r.deploymentId,
      {
        lastHeardAt: r.lastHeardAt === null ? null : r.lastHeardAt.getTime(),
        lastBeat: r.lastBeat,
        lastError: r.lastError,
        hello: r.hello,
        state: r.state,
      },
    ]),
  );
}

/** Write a link's record — called on a state change only, never per beat. */
export async function writeBoxLinkState(link: BoxLink): Promise<void> {
  await deploymentBoxLink.upsert(link.deploymentId, {
    state: link.state,
    since: new Date(link.since),
    lastHeardAt: link.lastHeardAt === null ? null : new Date(link.lastHeardAt),
    lastBeat: link.lastBeat,
    lastError: link.lastError,
    hello: link.hello,
  });
}

/** Every deployment's public path as last persisted, for the probe's boot. */
export async function readKeptPublicPaths(): Promise<
  Map<string, ProbedPublicPath>
> {
  const rows = await db.select().from(deploymentPublicPath.table);
  return new Map(rows.map((r) => [r.deploymentId, r.path]));
}

/** Write a public path's record — called when a probe changed it only. */
export async function writePublicPath(
  deploymentId: string,
  path: ProbedPublicPath,
): Promise<void> {
  await deploymentPublicPath.upsert(deploymentId, { path });
}

/**
 * Record an ended outage of a public path — once per outage: its key is the
 * outage's own, so a probe step retried after a later write threw records
 * nothing twice.
 */
export async function recordPublicPathOutage(
  outage: PublicPathOutage,
): Promise<void> {
  await db
    .insert(_deployPublicPathOutages)
    .values(outage)
    .onConflictDoNothing({ target: _deployPublicPathOutages.id });
}
