import { describe, expect, test } from "bun:test";
import { describeSchema } from "@plugins/packages/plugins/zod-introspect/core";
import {
  attemptCheckoutOf,
  conversationsById,
  conversationWorkspaceOf,
} from "./resources";

// The epoch handoff inherits `conversations.by-id:rows` across a backend restart only while
// its row schema is wholly describable (query-resource's point definition is
// none on an opaque part) — a hot read the open agent-manager tabs replay.
describe("conversations.by-id.v2:rows", () => {
  test("its row schema has no opaque part", () => {
    expect(describeSchema(conversationsById.rows.schema).opaque).toEqual([]);
  });
});

describe("the checkout a follower may read", () => {
  const row = { worktreePath: "/wt/att-1", filesPending: false };
  test("an attempt's checkout is its path once its files exist", () => {
    expect(attemptCheckoutOf(row)).toBe("/wt/att-1");
    expect(conversationWorkspaceOf([row])).toBe(row);
  });
  test("no checkout while its files are not written yet", () => {
    const pending = { ...row, filesPending: true };
    expect(attemptCheckoutOf(pending)).toBeNull();
    expect(conversationWorkspaceOf([pending])).toBeNull();
  });
  test("no checkout without a path or a row", () => {
    expect(attemptCheckoutOf({ ...row, worktreePath: "" })).toBeNull();
    expect(conversationWorkspaceOf([])).toBeNull();
  });
});
