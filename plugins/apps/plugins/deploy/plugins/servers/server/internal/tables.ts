import { check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { nullable } from "@plugins/fields/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import { deployServersEntityRef } from "../../core/entity-ref";

const deployServersEntity = defineEntity(
  deployServersEntityRef,
  {
    // Public half of the keypair whose private half lives in the secrets store.
    // Non-null whenever we hold a usable key — generated here, or derived from a
    // private key the user pasted. Null means we cannot name a key for this
    // server, which is the only honest way to say "no key".
    sshPublicKey: nullable(textField()),
  },
  {
    primaryKey: "id",
    // No `status` column: reachability is probe-written state owned by the
    // `health` sub-plugin's `deploy_servers_ext_health` side-table, not registry
    // data. See `../../shared/schemas.ts`.
    columns: {
      port: { default: 22 },
      sshUser: { default: "root" },
      createdAt: { default: defaultNow() },
      updatedAt: { default: defaultNow() },
    },
    // An enrolled machine holds no deploy key, whoever writes the row: the
    // key endpoints refuse first with a message, this is the floor under every
    // other writer (a fixture, a script, `box enroll` itself).
    indexes: (t) => [
      check(
        "deploy_servers_enrolled_has_no_deploy_key",
        sql`${t.boxEnrolledAt} IS NULL OR ${t.sshPublicKey} IS NULL`,
      ),
    ],
    updatedAt: {
      touchedBy: {
        name: true,
        host: true,
        port: true,
        sshUser: true,
        consoleUrl: true,
        boxEnrolledAt: true,
        sshPublicKey: true,
        id: false,
        createdAt: false,
      },
    },
  },
);

export const _deployServers = deployServersEntity.table;
