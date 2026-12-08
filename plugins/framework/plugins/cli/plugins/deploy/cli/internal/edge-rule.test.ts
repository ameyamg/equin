import { describe, expect, test } from "bun:test";
import type { CloudflareCacheRule } from "@plugins/integrations/plugins/cloudflare/server";
import {
  EDGE_CACHE_RULE,
  edgeCacheExpression,
  planCacheRules,
} from "./edge-rule";

/** The declared rule as Cloudflare echoes it back: an id, everything else as written. */
function asStored(
  over: Partial<CloudflareCacheRule> = {},
): CloudflareCacheRule {
  return {
    id: "r1",
    ref: EDGE_CACHE_RULE.ref,
    description: EDGE_CACHE_RULE.description,
    expression: EDGE_CACHE_RULE.expression,
    action: EDGE_CACHE_RULE.action,
    action_parameters: { ...EDGE_CACHE_RULE.action_parameters },
    enabled: true,
    ...over,
  };
}

describe("edgeCacheExpression", () => {
  test("every live path is excluded by prefix, the way the site block matches it", () => {
    expect(edgeCacheExpression(["/api/*", "/ws/*"])).toBe(
      '(not starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/ws/"))',
    );
  });

  test("the declared rule excludes the site block's live paths, gateway and its hold routes included", () => {
    expect(EDGE_CACHE_RULE.expression).toBe(
      '(not starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/ws/") and not starts_with(http.request.uri.path, "/gateway/") and not starts_with(http.request.uri.path, "/_gateway/hold/"))',
    );
  });

  test("a pattern that is not a prefix cannot be said, and says so", () => {
    expect(() => edgeCacheExpression(["/health"])).toThrow(/prefix/);
  });
});

describe("EDGE_CACHE_RULE", () => {
  test("eligible for cache, edge TTL from the origin, bypass when it says nothing, browser TTL from the origin", () => {
    expect(EDGE_CACHE_RULE.action).toBe("set_cache_settings");
    expect(EDGE_CACHE_RULE.action_parameters).toEqual({
      cache: true,
      edge_ttl: { mode: "bypass_by_default" },
      browser_ttl: { mode: "respect_origin" },
    });
  });
});

describe("planCacheRules", () => {
  test("a zone with no rules gets ours", () => {
    expect(planCacheRules([]).kind).toBe("write");
  });

  test("ours as declared is left in place, whatever key order Cloudflare echoes", () => {
    expect(
      planCacheRules([
        asStored({
          action_parameters: {
            browser_ttl: { mode: "respect_origin" },
            edge_ttl: { mode: "bypass_by_default" },
            cache: true,
          },
        }),
      ]),
    ).toEqual({ kind: "in-place" });
  });

  test("ours as kept before the browser TTL was stated is rewritten, so the zone's Browser Cache TTL stops applying", () => {
    expect(
      planCacheRules([
        asStored({
          action_parameters: {
            cache: true,
            edge_ttl: { mode: "bypass_by_default" },
          },
        }),
      ]),
    ).toEqual({ kind: "write", why: "the zone's copy differs from the code" });
  });

  test("ours drifted (edited in the dashboard, disabled) is rewritten", () => {
    expect(
      planCacheRules([
        asStored({
          action_parameters: {
            cache: true,
            edge_ttl: { mode: "respect_origin" },
          },
        }),
      ]).kind,
    ).toBe("write");
    expect(planCacheRules([asStored({ enabled: false })]).kind).toBe("write");
    expect(planCacheRules([asStored({ expression: "true" })]).kind).toBe(
      "write",
    );
  });

  test("the hand-made `origin decides` of earlier setups is adopted", () => {
    expect(
      planCacheRules([
        asStored({
          ref: "abc123",
          description: "origin decides",
          expression: "x",
        }),
      ]),
    ).toEqual({ kind: "write", why: "adopting the hand-made rule" });
  });

  test("two copies of ours collapse into one", () => {
    expect(planCacheRules([asStored(), asStored({ id: "r2" })]).kind).toBe(
      "write",
    );
  });

  test("a rule nobody here declared is refused, never overwritten", () => {
    const other = asStored({
      id: "x",
      ref: "theirs",
      description: "cache images 1y",
    });
    const plan = planCacheRules([asStored(), other]);
    expect(plan).toEqual({ kind: "foreign", rules: [other] });
  });
});

describe("planCacheRules on disabled rules", () => {
  test("a disabled foreign rule is refused too: writing would delete it", () => {
    const other = asStored({ id: "x", ref: "theirs", enabled: false });
    expect(planCacheRules([asStored(), other])).toEqual({
      kind: "foreign",
      rules: [other],
    });
  });
});
