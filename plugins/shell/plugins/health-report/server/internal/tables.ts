import {
  defaultNow,
  defineEntity,
} from "@plugins/infra/plugins/entities/server";
import { healthAcknowledgementEntityRef } from "../../core";

/**
 * One row per acknowledged health row, keyed by the row's id in the report
 * (the single-column text pk IS the collection's row id). Not config: config
 * forks per worktree and never syncs back. No parent table: a health row is a
 * code declaration.
 */
export const healthAcknowledgementEntity = defineEntity(
  healthAcknowledgementEntityRef,
  {
    primaryKey: "rowId",
    columns: {
      acknowledgedAt: { default: defaultNow() },
    },
  },
);

export const _healthAcknowledgement = healthAcknowledgementEntity.table;
