import {
  asNamespace,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import { hash53 } from "@plugins/packages/plugins/string-hash/core";

/** A namespace's byte bound (`NAMESPACE_RE`): one DNS label. */
const SLUG_MAX = 63;

/**
 * The op-log slug a project run's op is recorded under:
 * `repo-<projectId>-<attemptId | main>`. It is a namespace like a checkout's
 * (the op log keys every marker dir by one), but no backend, database or
 * gateway entry ever exists for it — so nothing that reads a slug as an equin
 * checkout finds one (audited: the op-store reconciler, worktree cleanup,
 * reclaim, sentinel and the gateway only act on namespaces they registered).
 *
 * A project id long enough to push the slug past 63 bytes is cut and
 * suffixed with a hash of the whole id, so two long ids never share a slug.
 */
export function projectOpSlug(projectId: string, target: string): Namespace {
  const whole = `repo-${projectId}-${target}`;
  if (whole.length <= SLUG_MAX) return asNamespace(whole);
  const hash = hash53(projectId).toString(36).slice(0, 8);
  const room = SLUG_MAX - `repo--${hash}-${target}`.length;
  const cut = projectId.slice(0, Math.max(1, room)).replace(/-+$/, "");
  return asNamespace(`repo-${cut}-${hash}-${target}`);
}
