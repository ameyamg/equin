import type {
  ResourceResult,
  ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import {
  missingScopes,
  scopeLabel,
  type AuthStateValue,
  type DisabledService,
} from "@plugins/auth/core";
import type {
  AuthScopeRequirement,
  DeclaredScopeRequirements,
} from "@plugins/auth/web";

/** What gaps are computed from: a requirement's provider, scopes and feature. */
export type DeclaredRequirement = Pick<
  AuthScopeRequirement,
  "providerId" | "scopes" | "reason"
>;

/** One account that needs the user: what it lacks, or what is off where its credentials live. */
export interface AccountGap {
  providerId: string;
  name: string;
  /** Refused at its last refresh: nothing works until it is reconnected. */
  needsReconsent: boolean;
  /**
   * Scopes main's features need that the grant lacks, deduplicated: those of
   * every enabled declared requirement (known at push) ∪ those main asked
   * central for at runtime (`ungranted.main`, the net for an undeclared one).
   */
  main: string[];
  /** The features (each declared requirement's `reason`) the grant lacks scopes for. */
  features: string[];
  /** Missing scopes no declared requirement names — asked at runtime only. */
  askedOnly: string[];
  /** Read-only scopes agent worktrees are narrowed to that the grant lacks. */
  checkouts: string[];
  /**
   * Provider APIs a consumer found turned off where the account's credentials
   * live (Google: the OAuth client's Cloud project) — a setup, not a grant:
   * no reconnect turns one on.
   */
  servicesDisabled: DisabledService[];
}

/** Whether the account needs a reconnect (rather than, or besides, a setup). */
export function needsReconnect(gap: AccountGap): boolean {
  return gap.needsReconsent || gap.main.length > 0 || gap.checkouts.length > 0;
}

/** Every account that needs reconnecting, in provider order. */
export function accountGaps(
  state: AuthStateValue,
  declared: readonly DeclaredRequirement[],
  nameOf: (providerId: string) => string,
): AccountGap[] {
  const gaps: AccountGap[] = [];
  for (const [providerId, account] of Object.entries(state.providers)) {
    const needsReconsent = account.needsReconsent === true;
    // Declared needs are judged against a connected grant only: a
    // disconnected account has nothing to reconnect here (its pane offers
    // the connect), and only oauth2 accounts have scopes.
    const judged = account.connected && account.kind === "oauth2";
    const features: string[] = [];
    const declaredMissing: string[] = [];
    if (judged)
      for (const r of declared) {
        if (r.providerId !== providerId) continue;
        const missing = missingScopes(r.scopes, account.scopes);
        if (missing.length === 0) continue;
        if (!features.includes(r.reason)) features.push(r.reason);
        declaredMissing.push(...missing);
      }
    const declaredSet = new Set(declaredMissing);
    const askedOnly = (account.ungranted?.main ?? []).filter(
      (s) => !declaredSet.has(s),
    );
    const main = [...new Set([...declaredMissing, ...askedOnly])];
    const checkouts = account.ungranted?.checkouts ?? [];
    const servicesDisabled = account.servicesDisabled ?? [];
    if (
      !needsReconsent &&
      main.length === 0 &&
      checkouts.length === 0 &&
      servicesDisabled.length === 0
    )
      continue;
    gaps.push({
      providerId,
      name: nameOf(providerId),
      needsReconsent,
      main,
      features,
      askedOnly: [...new Set(askedOnly)],
      checkouts,
      servicesDisabled,
    });
  }
  return gaps;
}

function labels(scopes: readonly string[]): string {
  return scopes.map(scopeLabel).join(", ");
}

/**
 * What one account's gap means, in a sentence — naming each feature by its
 * declared `reason`, and by scope only what was asked without being declared.
 * Null when it needs no reconnect (only a setup: {@link serviceSentence}).
 */
export function gapSentence(gap: AccountGap): string | null {
  if (!needsReconnect(gap)) return null;
  if (gap.needsReconsent)
    return `${gap.name} refused its last refresh: reconnect it.`;
  const parts: string[] = [];
  const lacking = [...gap.features, ...gap.askedOnly.map(scopeLabel)];
  if (lacking.length > 0) parts.push(`doesn't grant: ${lacking.join(", ")}`);
  if (gap.checkouts.length > 0)
    parts.push(
      `agent worktrees get read-only access through ${labels(gap.checkouts)}, which it does not grant yet`,
    );
  return `${gap.name} ${parts.join("; ")}. Reconnect to grant it.`;
}

/** What one API found off means, and what the user does about it. */
export function serviceSentence(
  gap: Pick<AccountGap, "name">,
  service: DisabledService,
): string {
  return `${service.title} is turned off in the project ${gap.name}'s credentials belong to, so ${service.what} stopped. Turn it on, then check again.`;
}

/** The row's title for one account: what it needs. */
function gapTitle(gap: AccountGap): string {
  const reconnect = needsReconnect(gap);
  const setup = gap.servicesDisabled.length > 0;
  if (reconnect && setup) return `${gap.name} needs reconnecting and setup`;
  if (reconnect) return `${gap.name} needs reconnecting`;
  const titles = gap.servicesDisabled.map((s) => s.title).join(", ");
  return `${gap.name} needs setup: turn on ${titles}`;
}

/**
 * The Accounts row: `attention` while any account needs reconnecting or has
 * an API found off (one named, or how many), `ok` when every connected
 * account grants what main's features declare and ask and none has an API
 * found off; `unknown` until both the accounts and the
 * declared set are known; absent where there are no accounts (no computer).
 */
export function accountsHealth(
  read: ResourceResult<AuthStateValue> | ResourceUnavailable,
  declared: DeclaredScopeRequirements,
  nameOf: (providerId: string) => string,
): HealthStatus {
  if (read.status === "unavailable") return { state: "absent" };
  if (read.status === "loading") return { state: "unknown" };
  if (read.status === "error")
    return { state: "unknown", summary: "Couldn't read the accounts" };
  if (read.data.mainOffline)
    return { state: "unknown", summary: "Unknown while accounts are offline" };
  // Which features are on is not known yet: never green before it is.
  if (declared.state === "pending") return { state: "unknown" };
  if (declared.state === "failed")
    return {
      state: "unknown",
      summary: `Couldn't read whether "${declared.reason}" is on`,
    };
  const gaps = accountGaps(read.data, declared.requirements, nameOf);
  if (gaps.length === 0)
    return {
      state: "ok",
      summary: "Every connected account grants what is asked of it",
    };
  if (gaps.length === 1) {
    const gap = gaps[0]!;
    return {
      state: "attention",
      causedBy: ownFailure,
      title: gapTitle(gap),
      summary: [
        gapSentence(gap),
        ...gap.servicesDisabled.map((s) => serviceSentence(gap, s)),
      ]
        .filter((line) => line !== null)
        .join(" "),
    };
  }
  return {
    state: "attention",
    causedBy: ownFailure,
    title: `${gaps.length} accounts need attention`,
    summary: gaps.map((g) => g.name).join(", "),
  };
}
