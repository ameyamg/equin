import { defineIdKind, type IdOf } from "@plugins/ids/core";
import { LEGACY_ID_PREFIX } from "./legacy-names";

/** A background supervisor (`background_supervisors.id`), minted when the user creates one. */
export const backgroundSupervisorIdKind = defineIdKind({
  prefix: LEGACY_ID_PREFIX,
  label: "Background supervisor",
});

export type BackgroundSupervisorId = IdOf<typeof backgroundSupervisorIdKind>;
