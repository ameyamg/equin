import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { wholeList } from "@plugins/packages/plugins/list-bound/core";
import { AVATAR_COLOR_NAMES } from "@plugins/primitives/plugins/avatar/core";
import { type AppRef } from "@plugins/primitives/plugins/pane/core";
import type { SymbolRef } from "@plugins/ui/plugins/icons/core";

// An app FAMILY: apps that are data, not code. A family is compiled once — its
// host app (`defineApp`, an ordinary compiled `Apps.App`) and the one
// component every member renders with — and its members are read at run time
// (the registered external projects: each its own app in the rail, Home,
// Isle and the launcher). The seam a later runtime-loaded plugin uses too.
//
// A member says only what is its own: a key, a name, an icon and a colour
// (and whether picking it opens its content page rather than its tab).
// Its id (`<family>.<key>`) and base path (`<host base path>/<key>`) are
// DERIVED here, so a member can never claim another app's id or a path
// outside its host — and a tab of a member that is gone can always be handed
// back to the host, whose base path parents it.

/** A member's key: one URL segment, lowercase letters, digits, single dashes. */
export const AppFamilyMemberKeySchema = z
  .string()
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "A family member's key is lowercase letters, digits and single dashes",
  );

// The icon crosses the wire as a `SymbolRef`; the family checked the name
// against the installed sets where it read it (a member's icon is data, so it
// is never a `symbol("…")` literal).
const SymbolRefSchema: z.ZodType<SymbolRef> = z.custom<SymbolRef>(
  (v) =>
    typeof v === "object" &&
    v !== null &&
    (v as { kind?: unknown }).kind === "symbol" &&
    typeof (v as { name?: unknown }).name === "string",
  "expected a symbol icon ref",
);

/** One member of a family, as the family's server half reads it: pure data. */
export const AppFamilyMemberSchema = z.object({
  key: AppFamilyMemberKeySchema,
  name: z.string().min(1),
  icon: SymbolRefSchema,
  iconColor: z.enum(AVATAR_COLOR_NAMES).optional(),
  /**
   * Picking it opens its family's content page for it (the web half's
   * `contentPage`) top-level in a new browser tab, instead of its tab — an
   * app that is a page served on the content host (a project's game), not an
   * equin surface. Its tab (its URL) still shows the family's component.
   * Absent: a tab app like any other.
   */
  opensContent: z.literal(true).optional(),
});
export type AppFamilyMember = z.infer<typeof AppFamilyMemberSchema>;

/** Every family's members, as served (`apps-core.family-members`). */
export const AppFamilyMembersSchema = wholeList(
  z.object({
    family: z.string(),
    members: wholeList(AppFamilyMemberSchema, {
      reason:
        "one entry per registered external project (added one by one by the user) — a handful",
    }),
  }),
  {
    reason:
      "one entry per Apps.AppFamily the composition declares — fixed at build time, a handful",
  },
);
export type AppFamilyMembers = z.infer<typeof AppFamilyMembersSchema>;

/**
 * Every app family's current members, keyed by family id. Boot-critical: a
 * reload of a member's tab resolves its app before the first paint, instead
 * of showing the host first.
 */
export const appFamilyMembers = liveValue("apps-core.family-members", {
  schema: AppFamilyMembersSchema,
  preload: "boot-and-keep",
});

/** A member's app id: `<family>.<key>`. */
export function familyMemberId(familyId: string, key: string): string {
  return `${familyId}.${key}`;
}

/**
 * The member key an app id names in `familyId` (`project.game` → `game`),
 * or undefined when the id is not of that family.
 */
export function familyMemberKey(
  familyId: string,
  appId: string,
): string | undefined {
  const prefix = `${familyId}.`;
  if (!appId.startsWith(prefix)) return undefined;
  const key = appId.slice(prefix.length);
  return AppFamilyMemberKeySchema.safeParse(key).success ? key : undefined;
}

/** A member's base path: one segment under its host's. */
export function familyMemberPath(host: AppRef, key: string): string {
  return `${host.basePath === "/" ? "" : host.basePath}/${key}`;
}

/**
 * The app a member is: its derived id and base path, its own name and icon.
 * Listed like any app (the host is the unlisted one).
 */
export function familyMemberApp(
  family: { id: string; host: AppRef },
  member: AppFamilyMember,
): AppRef {
  // Not `defineApp`: that call is the static declaration the build reads
  // (declared apps, composition homes), and a member is known only at run
  // time. None of its checks apply — a member has no former paths or category.
  return Object.freeze({
    id: familyMemberId(family.id, member.key),
    name: member.name,
    basePath: familyMemberPath(family.host, member.key),
    icon: member.icon,
    ...(member.iconColor !== undefined && { iconColor: member.iconColor }),
  });
}
