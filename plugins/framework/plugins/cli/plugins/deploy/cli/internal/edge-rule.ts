/**
 * The one Cloudflare Cache Rule a `cloudflare` edge needs, declared here and
 * kept by converge and ship — never clicked in the dashboard.
 *
 * Cloudflare never caches HTML on its own, whatever the origin says: without
 * a rule making it eligible, the shell is `DYNAMIC` and every page view
 * crosses to the origin (equin.ai, 2026-11-25 → 2026-12-06: `/` was DYNAMIC
 * while the site block already sent `Cloudflare-CDN-Cache-Control`). The rule
 * carries no policy: everything outside the live paths is eligible, the edge
 * TTL comes from the origin's headers, bypassing when there are none, and the
 * browser TTL is the origin's too — so what is kept, where and for how long,
 * stays the site block's ({@link EDGE_LIVE_PATHS}, `edgeDocumentCacheLines`).
 *
 * The browser TTL must be stated: left out, the zone's Browser Cache TTL
 * applies, and Cloudflare raises any origin `Cache-Control` below it —
 * `no-cache` included — to `max-age=<that TTL>` (equin.ai, 2026-12-08: the
 * shell's `no-cache` reached browsers as `max-age=14400`, so a returning
 * visitor kept a shell up to 4 h old after a ship, out of the purge's reach).
 * Stating it here keeps it in code, under the Cache Rules permission the
 * deploy token already has, rather than in a zone setting it cannot read.
 *
 * The rule is the ZONE's, not one hostname's: every host proxied in the zone
 * becomes eligible, and its own Cache-Control decides. Right while a zone
 * serves only equin sites (equin.ai); a zone shared with another service
 * would need the rule scoped by `http.host`.
 */
import type {
  CloudflareCacheRule,
  CloudflareCacheRuleInput,
} from "@plugins/integrations/plugins/cloudflare/server";
import { EDGE_LIVE_PATHS } from "./converge-script";

/** The rule's own stable name in the zone (Cloudflare's `ref`). */
export const EDGE_CACHE_RULE_REF = "equin_origin_decides";

/**
 * The name the setup checklist told a person to give the rule by hand
 * before converge kept it: a rule so named is this one, adopted and rewritten.
 */
const HAND_MADE_NAME = "origin decides";

/**
 * Cloudflare's expression for "not a live path", from the same list the site
 * block reads: each Caddy `/prefix/*` is a `starts_with` on `/prefix/`.
 */
export function edgeCacheExpression(livePaths: readonly string[]): string {
  const clauses = livePaths.map((pattern) => {
    if (!pattern.endsWith("/*")) {
      throw new Error(
        `edge live path ${pattern} is not a "/prefix/*" pattern — the Cache Rule expression cannot say it`,
      );
    }
    return `not starts_with(http.request.uri.path, ${JSON.stringify(pattern.slice(0, -1))})`;
  });
  return `(${clauses.join(" and ")})`;
}

/** The rule, as converge and ship write it. */
export const EDGE_CACHE_RULE: CloudflareCacheRuleInput = {
  ref: EDGE_CACHE_RULE_REF,
  description: `${HAND_MADE_NAME} (kept by ./equin deploy — edits are overwritten)`,
  expression: edgeCacheExpression(EDGE_LIVE_PATHS),
  action: "set_cache_settings",
  action_parameters: {
    // Eligible for cache…
    cache: true,
    // …for as long as the origin's Cache-Control (here its
    // Cloudflare-CDN-Cache-Control) says; not at all when it says nothing.
    edge_ttl: { mode: "bypass_by_default" },
    // The browser is told what the origin said (the shell's `no-cache`),
    // never the zone's Browser Cache TTL.
    browser_ttl: { mode: "respect_origin" },
  },
  enabled: true,
};

/** What a zone's Cache Rules need, judged against {@link EDGE_CACHE_RULE}. */
export type CacheRulesPlan =
  | { readonly kind: "in-place" }
  /** Absent, drifted or hand-made: the zone's rules become exactly ours. */
  | { readonly kind: "write"; readonly why: string }
  /** Rules nobody here declared: the policy would not be the code's. */
  | {
      readonly kind: "foreign";
      readonly rules: readonly CloudflareCacheRule[];
    };

/** JSON with object keys sorted, so two equal values spell the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : v,
  );
}

function isOurs(rule: CloudflareCacheRule): boolean {
  return (
    rule.ref === EDGE_CACHE_RULE_REF ||
    rule.description?.trim().toLowerCase() === HAND_MADE_NAME
  );
}

function sameAsDeclared(rule: CloudflareCacheRule): boolean {
  const want = EDGE_CACHE_RULE;
  return (
    rule.ref === want.ref &&
    rule.description === want.description &&
    rule.expression === want.expression &&
    rule.action === want.action &&
    rule.enabled === want.enabled &&
    canonical(rule.action_parameters) === canonical(want.action_parameters)
  );
}

/**
 * Judge a zone's Cache Rules. A rule that is neither ours (by ref) nor the
 * hand-made one is refused rather than overwritten or left beside
 * ours: it may be someone's deliberate setting, and a later rule overrides an
 * earlier one, so ours alone would not decide what the edge keeps.
 */
export function planCacheRules(
  rules: readonly CloudflareCacheRule[],
): CacheRulesPlan {
  // Disabled ones too: a write replaces every rule of the zone, so leaving
  // one aside would delete it.
  const foreign = rules.filter((r) => !isOurs(r));
  if (foreign.length > 0) return { kind: "foreign", rules: foreign };
  const [only, ...more] = rules;
  if (only === undefined) return { kind: "write", why: "the zone has none" };
  if (more.length > 0) {
    return { kind: "write", why: `the zone holds ${rules.length} copies` };
  }
  if (only.ref !== EDGE_CACHE_RULE_REF) {
    return { kind: "write", why: "adopting the hand-made rule" };
  }
  if (!sameAsDeclared(only)) {
    return { kind: "write", why: "the zone's copy differs from the code" };
  }
  return { kind: "in-place" };
}

/** A rule in words, for a refusal: its name, else its expression. */
export function describeCacheRule(rule: CloudflareCacheRule): string {
  const name = rule.description?.trim();
  return name ? `"${name}"` : `the unnamed rule ${rule.expression}`;
}
