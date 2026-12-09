import { describe, expect, test } from "bun:test";
import { landPolicyRefusal } from "./land-policy";

describe("landPolicyRefusal", () => {
  test("never refuses, naming the flag to raise instead", () => {
    expect(landPolicyRefusal("never")).toContain("push policy is Never");
    expect(landPolicyRefusal("never")).toContain("flag_raise");
  });

  test("every other policy (and no mandate) may land", () => {
    for (const policy of ["on-request", "safe", "checks", null] as const)
      expect(landPolicyRefusal(policy)).toBeNull();
  });
});
