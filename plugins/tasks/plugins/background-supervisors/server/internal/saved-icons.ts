import { isNotNull } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { defineSavedIconSource } from "@plugins/ui/plugins/icons/plugins/saved-sources/server";
import { _backgroundSupervisors } from "./tables";
import { LEGACY_ICONS_SOURCE_ID } from "../../core";

/** Every role's icon (Haiku's pick or a person's), drawable at first paint. */
export const backgroundSupervisorIconsSource = defineSavedIconSource({
  code: import.meta,
  id: LEGACY_ICONS_SOURCE_ID,
  kind: "tables",
  tables: [_backgroundSupervisors],
  names: async () =>
    (
      await db
        .selectDistinct({ icon: _backgroundSupervisors.icon })
        .from(_backgroundSupervisors)
        .where(isNotNull(_backgroundSupervisors.icon))
    ).flatMap((r) => (r.icon === null ? [] : [r.icon])),
});
