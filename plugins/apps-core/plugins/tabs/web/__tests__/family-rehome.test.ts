import { describe, expect, it } from "vitest";

import { familyRehomeTarget } from "../internal/use-tabs";

// A family member's tab and its host's tab hand a page between them as the
// member set changes: a member that is gone goes back to its host (under the
// member's own path, so the host can say what is missing), and a host tab
// whose path names a member that is now known moves to that member — the
// boot race (the first render has no members yet) and a project registered
// while its URL is open both land on the member.

type AppList = Parameters<typeof familyRehomeTarget>[2];
const fakeApp = (id: string, basePath: string) => ({
  id,
  app: { id, name: id, basePath },
  component: () => null,
});
const host = { id: "projects", name: "Projects", basePath: "/projects" };
const FAMILIES = [{ id: "project", host }] as unknown as Parameters<
  typeof familyRehomeTarget
>[3];

const withMember = [
  fakeApp("pages", "/pages"),
  fakeApp("projects", "/projects"),
  fakeApp("project.game", "/projects/game"),
] as unknown as AppList;
const withoutMember = withMember.slice(0, 2) as unknown as AppList;

describe("familyRehomeTarget", () => {
  it("hands a gone member's tab to its host, under the member's path", () => {
    expect(
      familyRehomeTarget("project.game", "", withoutMember, FAMILIES),
    ).toEqual({ appId: "projects", rawPath: "game" });
    expect(
      familyRehomeTarget("project.game", "x;k=1", withoutMember, FAMILIES),
    ).toEqual({ appId: "projects", rawPath: "game/x;k=1" });
  });

  it("moves a host tab naming a known member to that member", () => {
    expect(
      familyRehomeTarget("projects", "game", withMember, FAMILIES),
    ).toEqual({ appId: "project.game", rawPath: "" });
  });

  it("leaves a tab that belongs where it is", () => {
    expect(
      familyRehomeTarget("project.game", "", withMember, FAMILIES),
    ).toBeUndefined();
    expect(
      familyRehomeTarget("projects", "", withMember, FAMILIES),
    ).toBeUndefined();
    expect(
      familyRehomeTarget("projects", "game", withoutMember, FAMILIES),
    ).toBeUndefined();
    expect(
      familyRehomeTarget("pages", "a", withMember, FAMILIES),
    ).toBeUndefined();
  });

  it("leaves an unknown app that is no family's member alone", () => {
    expect(
      familyRehomeTarget("gone", "", withoutMember, FAMILIES),
    ).toBeUndefined();
  });
});
