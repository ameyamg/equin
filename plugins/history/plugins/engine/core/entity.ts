import { z } from "zod";
import type { FieldsRecord } from "@plugins/fields/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { versionIdKind, type VersionId } from "./id-kind";
import { VERSION_CARRIED, VERSION_LISTED } from "./schemas";

/**
 * A stored version's fields — the `entity_versions` table is built from them
 * (`server/internal/tables.ts`): the metadata a timeline lists, plus the
 * opaque per-source `snapshot`. The engine hands the snapshot back to that
 * source's own `restore(entityId, snapshot: unknown)` and looks inside only
 * to apply a delta (`bases`),
 * so `unknown` is its true type and the column carries no decoder — narrowing
 * it would have to happen per source, which is where the shape is known. No
 * list picks it.
 */
/**
 * The most versions a delta builds on: past it the next version is stored
 * whole. Bounds what reading one version costs (one keyframe and at most this
 * many deltas).
 */
export const VERSION_CHAIN_MAX = 100;

export const versionFields = {
  ...VERSION_CARRIED,
  id: idKindField(versionIdKind),
  ...VERSION_LISTED,
  snapshot: jsonField<unknown>({ schema: z.unknown(), default: null }),
  // The versions this one builds on, the stored-whole one (keyframe) first
  // and the one it is a delta on last: `snapshot` then holds a delta, not the
  // state. Empty: `snapshot` is the whole state. Read a version's state
  // through the engine, never `snapshot` alone.
  bases: jsonField<VersionId[]>({
    schema: cappedList(versionIdKind.schema, { max: VERSION_CHAIN_MAX }),
    default: [],
  }),
} satisfies FieldsRecord;

/** The `entity_versions` entity — every stored version, of every source. */
export const entityVersionsEntityRef = entityRef(
  "entity_versions",
  versionFields,
);
