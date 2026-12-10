import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import { serveValue } from "@plugins/network/plugins/live/server";
import type { AppRef } from "@plugins/primitives/plugins/pane/core";
import {
  AppFamilyMemberSchema,
  appFamilyMembers,
  familyMemberApp,
  familyMemberKey,
  type AppDeclaration,
  type AppFamilyMember,
  type AppFamilyMembers,
} from "../../core";
import { declaredApps } from "./declared-apps";

/**
 * A family's server half: where its members come from. `host` is the
 * family's compiled host app (the same `AppRef` its web half names), so a
 * member's id and base path derive from it alone.
 */
export interface AppFamilyEntry {
  /** The family id: every member's app id is `<id>.<key>`. */
  id: string;
  /** The compiled, unlisted app every member's base path sits under. */
  host: AppRef;
  /**
   * The members as they are now. A member whose own data cannot be read
   * (a project whose manifest is broken) is still a member, drawn plainly:
   * throw only for what makes the whole set unknowable.
   */
  members: () => Promise<readonly AppFamilyMember[]>;
  /**
   * Hear every change to the members (the config listing them, the files
   * branding them); returns the disposer. Called while someone reads the
   * family members value.
   */
  watch: (onChange: () => void) => () => void;
}

const AppFamilyToken = defineServerContribution<AppFamilyEntry>("appFamily", {
  docLabel: (f) => f.id,
  partial: {
    reason:
      "a host that boots no family's server half has no members of it: every member path is then answered by the family's compiled host app",
  },
});

/**
 * `Apps.AppFamily` — the server half of an app family (its web half is the
 * web `Apps.AppFamily`, same id): `{ id, host, members, watch }`.
 */
export const Apps = { AppFamily: AppFamilyToken };

/** One family's members, checked against the schema and among themselves. */
async function membersOf(family: AppFamilyEntry): Promise<AppFamilyMember[]> {
  const members = (await family.members()).map((m) =>
    AppFamilyMemberSchema.parse(m),
  );
  const seen = new Set<string>();
  for (const m of members) {
    if (seen.has(m.key)) {
      throw new Error(
        `[apps-core] app family "${family.id}" lists the member "${m.key}" twice`,
      );
    }
    seen.add(m.key);
  }
  return members;
}

/** Every family's current members, in contribution order. */
async function readFamilyMembers(): Promise<AppFamilyMembers> {
  return Promise.all(
    AppFamilyToken.getContributions().map(async (family) => ({
      family: family.id,
      members: await membersOf(family),
    })),
  );
}

// External: the truth is each family's own source (a config, files on disk),
// and each family says when it changed.
export const appFamilyMembersServed = serveValue(appFamilyMembers, {
  source: "external",
  changes: "notified",
  loader: readFamilyMembers,
  whileSubscribed: (_params, notify) => {
    const disposers = AppFamilyToken.getContributions().map((f) =>
      f.watch(() => notify()),
    );
    return () => {
      for (const dispose of disposers) dispose();
    };
  },
});

/**
 * Every app this backend knows: the compiled ones ({@link declaredApps}) and
 * every app family's current members (tab apps). For a reader listing every
 * app (the menu-bar catalog); one app's lookup — a category write, an app's
 * web manifest and icons — is {@link knownApp}. A reader of the compiled set alone (a document head
 * keyed by base path, which a member's host answers) keeps `declaredApps`.
 */
export async function knownApps(): Promise<readonly AppDeclaration[]> {
  const families = AppFamilyToken.getContributions();
  const members = await Promise.all(families.map(memberDeclarations));
  return [...declaredApps(), ...members.flat()];
}

async function memberDeclarations(
  family: AppFamilyEntry,
): Promise<AppDeclaration[]> {
  return (await membersOf(family)).map((m) => ({
    app: familyMemberApp(family, m),
    launch: "tab",
  }));
}

/**
 * The one app of `appId` among {@link knownApps}, reading only what it must:
 * a compiled app never reads a family's members, and a member reads only its
 * own family's — so one family that cannot be read fails its own members'
 * lookups, not every app's.
 */
export async function knownApp(
  appId: string,
): Promise<AppDeclaration | undefined> {
  const declared = declaredApps().find((d) => d.app.id === appId);
  if (declared !== undefined) return declared;
  const family = AppFamilyToken.getContributions().find(
    (f) => familyMemberKey(f.id, appId) !== undefined,
  );
  if (family === undefined) return undefined;
  return (await memberDeclarations(family)).find((d) => d.app.id === appId);
}
