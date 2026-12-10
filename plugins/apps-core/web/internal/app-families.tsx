import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { AppRef } from "@plugins/primitives/plugins/pane/core";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  foldResource,
  getNotificationsClient,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { appIcon } from "@plugins/apps-core/plugins/app-icon/core";
import {
  appFamilyMembers,
  AppFamilyMembersSchema,
  familyMemberApp,
  familyMemberKey,
  familyMemberPath,
  type AppFamilyMembers,
} from "../../core";
import { Apps, useCompiledApps } from "../slots";

/** One app as every reader sees it: a compiled `Apps.App` contribution, or a family member. */
export type ActiveApp = ReturnType<typeof useCompiledApps>[number];

/** A family as registered: its contribution, with the plugin that made it. */
export type RegisteredAppFamily = ReturnType<
  typeof Apps.AppFamily.useContributions
>[number];

// Every family's members as last read from `apps-core.family-members` — a
// page-global signal, like the focused app: the readers of the app set are
// everywhere (the rail, the theme painter, the tab set — siblings under the
// app root, not one subtree), and they are page chrome a test renders without
// the live stack, so they read this store and never the live layer. Fed by
// the one `AppFamilyFeed` (a `Core.Root`) and, before it has rendered, seeded
// from the value the boot snapshot already put in the page's live cache — so
// the tab set's first render (a reload of a member's URL) has its member.
// `null`: not known yet — a family's members are then absent and a member's
// URL is its host's, which says why (still loading, or the read's error).
// eslint-disable-next-line scoped-store/no-module-mutable-store -- page-global by design: one app set per page, read by chrome outside any surface (rail, theme painter, tab set); written only by the single AppFamilyFeed root mount.
let members: AppFamilyMembers | null = null;
const listeners = new Set<() => void>();

function publishMembers(next: AppFamilyMembers): void {
  if (JSON.stringify(next) === JSON.stringify(members)) return;
  members = next;
  for (const l of listeners) l();
}

function subscribeMembers(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function getMembers(): AppFamilyMembers | null {
  if (members === null) {
    // Read once, never re-parsed on later calls: the snapshot getter must
    // answer the same value while nothing changed.
    const cached = getNotificationsClient()?.getCachedResource(
      appFamilyMembers.key,
    );
    if (cached !== undefined) members = AppFamilyMembersSchema.parse(cached);
  }
  return members;
}

/** Reads the family members live and publishes them (rendered only when a family exists). */
function FamilyMembersReader() {
  const read = useLive(appFamilyMembers);
  const value = foldResource(read, {
    ready: (v) => v,
    loading: () => null,
    // A failed read is the live layer's own loud state; the host page of a
    // member not known yet reads it too and throws it there.
    error: () => null,
  });
  useLayoutEffect(() => {
    if (value !== null) publishMembers(value);
  }, [value]);
  return null;
}

/**
 * `Core.Root`: keeps the app families' members fresh while the page is up.
 * Reads nothing when no family is registered, so a composition without one
 * subscribes to nothing.
 */
export function AppFamilyFeed() {
  const families = Apps.AppFamily.useContributions();
  return families.length > 0 ? <FamilyMembersReader /> : null;
}

/** Reset the page-global members (tests). */
export function resetAppFamilyMembersForTests(): void {
  members = null;
}

function memberEntries(
  families: readonly RegisteredAppFamily[],
  read: AppFamilyMembers | null,
): ActiveApp[] {
  return families.flatMap((family) => {
    // No flaw: `defineApp` returns a plain AppRef (`listed?: false`), so tsc
    // cannot tell an unlisted host from a listed one.
    if (family.host.listed !== false) {
      throw new Error(
        `Apps.AppFamily("${family.id}"): its host app "${family.host.id}" must be unlisted (defineApp({ listed: false })) — lists draw the family's members in its host's place.`,
      );
    }
    if (read === null) return [];
    const listed = read.find((r) => r.family === family.id)?.members ?? [];
    return listed.map((m): ActiveApp => {
      const app = familyMemberApp(family, m);
      return {
        _pluginId: family._pluginId,
        id: app.id,
        app,
        component: family.component,
        icon: appIcon(app.icon, { color: app.iconColor }),
        ...(m.opensContent === true && {
          opensContent: memberContentPage(family, m.key),
        }),
      } as ActiveApp;
    });
  });
}

/**
 * The content page a member marked `opensContent` opens: its family's
 * `contentPage`. No flaw: the mark is data read at run time, the
 * `contentPage` a compiled declaration, so only the pairing at run time can
 * tell a family that forgot to declare it.
 */
function memberContentPage(family: RegisteredAppFamily, key: string) {
  if (family.contentPage === undefined) {
    throw new Error(
      `Apps.AppFamily("${family.id}"): member "${key}" opens content, but the family declares no contentPage.`,
    );
  }
  return family.contentPage(key);
}

/** The union of the compiled apps and every family's members. Pure. */
export function unionApps(
  compiled: readonly ActiveApp[],
  families: readonly RegisteredAppFamily[],
  read: AppFamilyMembers | null,
): readonly ActiveApp[] {
  return [...compiled, ...memberEntries(families, read)];
}

/**
 * Every app of the page: the compiled `Apps.App` contributions and every app
 * family's current members (each its own app: id `<family>.<key>`, base path
 * under its host's, the family's component). THE read of the app set — the
 * compiled entries alone are apps-core's own read (`useCompiledApps`, not
 * exported), so no reader can miss a member.
 * Registration order, for lookups by id or path; a LIST of apps reads
 * `useListedApps()`.
 */
export function useApps(): readonly ActiveApp[] {
  const compiled = useCompiledApps();
  const families = Apps.AppFamily.useContributions();
  const read = useSyncExternalStore(subscribeMembers, getMembers, getMembers);
  return useMemo(
    () => unionApps(compiled, families, read),
    [compiled, families, read],
  );
}

/**
 * Each family's current members, keyed by the family's HOST app id. A list of
 * apps in the rail's order draws a family's members where its (unlisted)
 * host sits in the `Apps.App` layout — so the user places a family by
 * placing its host, and members never need a layout entry of their own.
 */
export function useFamilyMembersByHost(): ReadonlyMap<
  string,
  readonly ActiveApp[]
> {
  const apps = useApps();
  const families = Apps.AppFamily.useContributions();
  return useMemo(() => {
    const byHost = new Map<string, ActiveApp[]>();
    for (const family of families) {
      byHost.set(
        family.host.id,
        apps.filter((a) => familyMemberKey(family.id, a.id) !== undefined),
      );
    }
    return byHost;
  }, [apps, families]);
}

/** The registered app families (for the tab set's re-homing of a member's tab). */
export function useAppFamilies(): readonly RegisteredAppFamily[] {
  return Apps.AppFamily.useContributions();
}

/**
 * Where a tab of `appId` goes when no app of that id is registered: a member
 * of a known family that is gone (a project removed) or not read yet goes to
 * its family's host, at the member's path under it (`rawPath` = the member's
 * key, then the tab's own path). Undefined for any other unknown id.
 */
export function familyFallbackFor(
  appId: string,
  families: readonly { id: string; host: AppRef }[],
): { hostId: string; rawPath: (memberRawPath: string) => string } | undefined {
  for (const family of families) {
    const key = familyMemberKey(family.id, appId);
    if (key === undefined) continue;
    const prefix = familyMemberPath(family.host, key).slice(
      family.host.basePath === "/" ? 1 : family.host.basePath.length + 1,
    );
    return {
      hostId: family.host.id,
      rawPath: (memberRawPath) =>
        memberRawPath === "" ? prefix : `${prefix}/${memberRawPath}`,
    };
  }
  return undefined;
}
