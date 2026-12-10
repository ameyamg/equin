import { describe, expect, test } from "bun:test";
import {
  WORKSPACE_KINDS,
  WorkspaceKindSchema,
  hasCapability,
} from "./workspace";

describe("workspace kinds", () => {
  test("`git` is held exactly by the kinds that are a checkout of some repository", () => {
    for (const kind of WorkspaceKindSchema.options) {
      expect(hasCapability(kind, "git")).toBe(
        WORKSPACE_KINDS[kind].repository !== null,
      );
    }
  });

  test("`equin-source` is held exactly by checkouts of equin that land by push", () => {
    for (const kind of WorkspaceKindSchema.options) {
      const equin =
        WORKSPACE_KINDS[kind].repository === "equin" &&
        WORKSPACE_KINDS[kind].lands === "equin-push";
      expect(hasCapability(kind, "equin-source")).toBe(equin);
    }
  });
});
