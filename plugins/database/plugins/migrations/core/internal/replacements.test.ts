import { describe, expect, it } from "bun:test";
import { classifyStatement, fitsPhase, phaseStatements } from "./classify";
import type { SchemaSnapshot } from "./replacements";
import { splitStatements } from "./statements";

// Snapshot builders in drizzle's v7 shape — only what the planner reads.
const col = (expression: string, isExpression = false) => ({
  expression,
  isExpression,
  asc: true,
  nulls: "last",
});
const index = (
  name: string,
  columns: ReturnType<typeof col>[],
  isUnique: boolean,
  extra: Record<string, unknown> = {},
) => ({
  name,
  columns,
  isUnique,
  concurrently: false,
  method: "btree",
  with: {},
  ...extra,
});
const fk = (
  name: string,
  tableFrom: string,
  tableTo: string,
  columnsFrom: string[],
) => ({
  name,
  tableFrom,
  tableTo,
  columnsFrom,
  columnsTo: ["id"],
  onDelete: "cascade",
  onUpdate: "cascade",
});
function table(
  name: string,
  parts: {
    indexes?: ReturnType<typeof index>[];
    foreignKeys?: ReturnType<typeof fk>[];
    uniqueConstraints?: {
      name: string;
      columns: string[];
      nullsNotDistinct: boolean;
    }[];
  },
) {
  const byName = <T extends { name: string }>(xs: T[] = []) =>
    Object.fromEntries(xs.map((x) => [x.name, x]));
  return {
    [`public.${name}`]: {
      name,
      schema: "",
      columns: {},
      indexes: byName(parts.indexes),
      foreignKeys: byName(parts.foreignKeys),
      compositePrimaryKeys: {},
      uniqueConstraints: byName(parts.uniqueConstraints),
      checkConstraints: {},
    },
  };
}
const snap = (...tables: ReturnType<typeof table>[]): SchemaSnapshot => ({
  tables: Object.assign({}, ...tables),
});
const sqlOf = (stmts: string[]) =>
  stmts.join(";--> statement-breakpoint\n") + ";";

// The shape of report-1796872590-xw5cme: ef5aa47ca3 renamed
// supervisor_roles → background_supervisors and supervisor_event_pending →
// background_supervisor_event_pending. drizzle emitted the unique indexes'
// DROP and CREATE, which the statement table alone split across expand and
// contract — the pending table had no unique key while the old backend drained.
describe("a table rename's indexes and constraints (report-1796872590-xw5cme)", () => {
  const prev = snap(
    table("supervisor_roles", {
      indexes: [
        index("supervisor_roles_name_idx", [col('lower("name")', true)], true),
      ],
    }),
    table("supervisor_event_pending", {
      indexes: [
        index(
          "supervisor_event_pending_key_idx",
          [col("role_id"), col("stream_id"), col("key")],
          true,
        ),
      ],
      foreignKeys: [
        fk(
          "supervisor_event_pending_role_id_supervisor_roles_id_fk",
          "supervisor_event_pending",
          "supervisor_roles",
          ["role_id"],
        ),
      ],
    }),
  );
  const next = snap(
    table("background_supervisors", {
      indexes: [
        index(
          "background_supervisors_name_idx",
          [col('lower("name")', true)],
          true,
        ),
      ],
    }),
    table("background_supervisor_event_pending", {
      indexes: [
        index(
          "background_supervisor_event_pending_key_idx",
          [col("role_id"), col("stream_id"), col("key")],
          true,
        ),
      ],
      foreignKeys: [
        fk(
          "background_supervisor_event_pending_role_id_background_supervisors_id_fk",
          "background_supervisor_event_pending",
          "background_supervisors",
          ["role_id"],
        ),
      ],
    }),
  );
  // drizzle-kit's own output for it, in its order (from the landed migration).
  const drizzleSql = sqlOf([
    'ALTER TABLE "supervisor_event_pending" RENAME TO "background_supervisor_event_pending"',
    'ALTER TABLE "supervisor_roles" RENAME TO "background_supervisors"',
    'ALTER TABLE "background_supervisor_event_pending" DROP CONSTRAINT "supervisor_event_pending_role_id_supervisor_roles_id_fk"',
    'DROP INDEX "supervisor_event_pending_key_idx"',
    'DROP INDEX "supervisor_roles_name_idx"',
    'ALTER TABLE "background_supervisor_event_pending" ADD CONSTRAINT "background_supervisor_event_pending_role_id_background_supervisors_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."background_supervisors"("id") ON DELETE cascade ON UPDATE cascade',
    'CREATE UNIQUE INDEX "background_supervisor_event_pending_key_idx" ON "background_supervisor_event_pending" USING btree ("role_id","stream_id","key")',
    'CREATE UNIQUE INDEX "background_supervisors_name_idx" ON "background_supervisors" USING btree (lower("name"))',
  ]);

  it("without the snapshots, the unique index is absent between expand and contract (the incident)", () => {
    const phased = phaseStatements(drizzleSql, { prev: {}, next: {} });
    expect(phased.expand).toContain(
      'DROP INDEX "supervisor_event_pending_key_idx"',
    );
    expect(phased.contract).toContain(
      'CREATE UNIQUE INDEX "background_supervisor_event_pending_key_idx" ON "background_supervisor_event_pending" USING btree ("role_id","stream_id","key")',
    );
  });

  it("with them, every unchanged index and constraint is renamed in expand, and nothing is dropped", () => {
    expect(phaseStatements(drizzleSql, { prev, next })).toEqual({
      expand: [
        'ALTER TABLE "supervisor_event_pending" RENAME TO "background_supervisor_event_pending"',
        'ALTER TABLE "supervisor_roles" RENAME TO "background_supervisors"',
        'ALTER TABLE "background_supervisor_event_pending" RENAME CONSTRAINT "supervisor_event_pending_role_id_supervisor_roles_id_fk" TO "background_supervisor_event_pending_role_id_background_supervisors_id_fk"',
        'ALTER INDEX "supervisor_event_pending_key_idx" RENAME TO "background_supervisor_event_pending_key_idx"',
        'ALTER INDEX "supervisor_roles_name_idx" RENAME TO "background_supervisors_name_idx"',
      ],
      contract: [],
    });
  });
});

describe("planReplacements — what is not a rename", () => {
  const key = [col("a"), col("b")];

  it("an index whose definition changed is dropped and created, not renamed", () => {
    const prev = snap(table("t", { indexes: [index("t_idx", key, false)] }));
    const next = snap(
      table("t", { indexes: [index("t_idx2", [col("a")], false)] }),
    );
    const sql = sqlOf([
      'DROP INDEX "t_idx"',
      'CREATE INDEX "t_idx2" ON "t" USING btree ("a")',
    ]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [
        'DROP INDEX "t_idx"',
        'CREATE INDEX "t_idx2" ON "t" USING btree ("a")',
      ],
      contract: [],
    });
  });

  it("a column rename is followed: the index on it only changed name", () => {
    const prev = snap(
      table("t", { indexes: [index("t_a_idx", [col("a")], true)] }),
    );
    const next = snap(
      table("t", { indexes: [index("t_z_idx", [col("z")], true)] }),
    );
    const sql = sqlOf([
      'ALTER TABLE "t" RENAME COLUMN "a" TO "z"',
      'DROP INDEX "t_a_idx"',
      'CREATE UNIQUE INDEX "t_z_idx" ON "t" USING btree ("z")',
    ]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [
        'ALTER TABLE "t" RENAME COLUMN "a" TO "z"',
        'ALTER INDEX "t_a_idx" RENAME TO "t_z_idx"',
      ],
      contract: [],
    });
  });

  it("an expression index follows its column's rename", () => {
    const prev = snap(
      table("t", {
        indexes: [index("t_lower", [col('lower("a")', true)], true)],
      }),
    );
    const next = snap(
      table("t", {
        indexes: [index("t_lower_z", [col('lower("z")', true)], true)],
      }),
    );
    const sql = sqlOf([
      'ALTER TABLE "t" RENAME COLUMN "a" TO "z"',
      'DROP INDEX "t_lower"',
      'CREATE UNIQUE INDEX "t_lower_z" ON "t" USING btree (lower("z"))',
    ]);
    expect(phaseStatements(sql, { prev, next }).expand).toEqual([
      'ALTER TABLE "t" RENAME COLUMN "a" TO "z"',
      'ALTER INDEX "t_lower" RENAME TO "t_lower_z"',
    ]);
  });

  it("a partial index's predicate follows its table's rename", () => {
    const where = (t: string) => `"${t}"."status" = 'open'`;
    const prev = snap(
      table("old", {
        indexes: [index("old_idx", [col("a")], true, { where: where("old") })],
      }),
    );
    const next = snap(
      table("new", {
        indexes: [index("new_idx", [col("a")], true, { where: where("new") })],
      }),
    );
    const sql = sqlOf([
      'ALTER TABLE "old" RENAME TO "new"',
      'DROP INDEX "old_idx"',
      `CREATE UNIQUE INDEX "new_idx" ON "new" USING btree ("a") WHERE ${where("new")}`,
    ]);
    expect(phaseStatements(sql, { prev, next }).expand).toEqual([
      'ALTER TABLE "old" RENAME TO "new"',
      'ALTER INDEX "old_idx" RENAME TO "new_idx"',
    ]);
  });
});

describe("planReplacements — a replaced unique key is dropped after its replacement", () => {
  const key = [col("a"), col("b")];

  it("a different unique index enforcing the same rule: the old one is dropped in contract, after the new one", () => {
    const prev = snap(table("t", { indexes: [index("t_old", key, true)] }));
    const next = snap(
      table("t", {
        indexes: [index("t_new", key, true, { with: { fillfactor: 70 } })],
      }),
    );
    const create =
      'CREATE UNIQUE INDEX "t_new" ON "t" USING btree ("a","b") WITH (fillfactor=70)';
    const sql = sqlOf(['DROP INDEX "t_old"', create]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [],
      contract: [create, 'DROP INDEX "t_old"'],
    });
  });

  it("a full unique index made partial is another rule: the drop stays in expand", () => {
    const prev = snap(table("t", { indexes: [index("t_old", key, true)] }));
    const next = snap(
      table("t", {
        indexes: [index("t_new", key, true, { where: '"t"."b" IS NOT NULL' })],
      }),
    );
    const create =
      'CREATE UNIQUE INDEX "t_new" ON "t" USING btree ("a","b") WHERE "t"."b" IS NOT NULL';
    const sql = sqlOf(['DROP INDEX "t_old"', create]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: ['DROP INDEX "t_old"'],
      contract: [create],
    });
  });

  it("names equal after Postgres's 63-byte cut are one name: moved aside, never renamed onto itself", () => {
    const stem = "x".repeat(63);
    const prev = snap(table("t", { indexes: [index(`${stem}_a`, key, true)] }));
    const next = snap(
      table("t", {
        indexes: [index(`${stem}_b`, key, true, { method: "hash" })],
      }),
    );
    const create = `CREATE UNIQUE INDEX "${stem}_b" ON "t" USING hash ("a","b")`;
    const sql = sqlOf([`DROP INDEX "${stem}_a"`, create]);
    const aside = `${"x".repeat(54)}_replaced`;
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [`ALTER INDEX "${stem}_a" RENAME TO "${aside}"`],
      contract: [create, `DROP INDEX "${aside}"`],
    });
  });

  it("an identical definition under a name equal after the cut needs nothing", () => {
    const stem = "y".repeat(63);
    const prev = snap(table("t", { indexes: [index(`${stem}_a`, key, true)] }));
    const next = snap(table("t", { indexes: [index(`${stem}_b`, key, true)] }));
    const sql = sqlOf([
      `DROP INDEX "${stem}_a"`,
      `CREATE UNIQUE INDEX "${stem}_b" ON "t" USING btree ("a","b")`,
    ]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [],
      contract: [],
    });
  });

  it("the same name: the old one is moved aside in expand, dropped after the new one", () => {
    const prev = snap(table("t", { indexes: [index("t_key", key, true)] }));
    const next = snap(
      table("t", {
        indexes: [index("t_key", key, true, { method: "hash" })],
      }),
    );
    const create = 'CREATE UNIQUE INDEX "t_key" ON "t" USING hash ("a","b")';
    const sql = sqlOf(['DROP INDEX "t_key"', create]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: ['ALTER INDEX "t_key" RENAME TO "t_key_replaced"'],
      contract: [create, 'DROP INDEX "t_key_replaced"'],
    });
  });

  it("a unique constraint replaced by a unique index on the same columns", () => {
    const prev = snap(
      table("t", {
        uniqueConstraints: [
          {
            name: "t_a_b_unique",
            columns: ["a", "b"],
            nullsNotDistinct: false,
          },
        ],
      }),
    );
    const next = snap(table("t", { indexes: [index("t_ab_idx", key, true)] }));
    const create =
      'CREATE UNIQUE INDEX "t_ab_idx" ON "t" USING btree ("a","b")';
    const sql = sqlOf([
      'ALTER TABLE "t" DROP CONSTRAINT "t_a_b_unique"',
      create,
    ]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: [],
      contract: [create, 'ALTER TABLE "t" DROP CONSTRAINT "t_a_b_unique"'],
    });
  });

  it("a unique key on other columns is not a replacement: the drop stays in expand", () => {
    const prev = snap(table("t", { indexes: [index("t_ab", key, true)] }));
    const next = snap(
      table("t", { indexes: [index("t_a", [col("a")], true)] }),
    );
    const create = 'CREATE UNIQUE INDEX "t_a" ON "t" USING btree ("a")';
    const sql = sqlOf(['DROP INDEX "t_ab"', create]);
    expect(phaseStatements(sql, { prev, next })).toEqual({
      expand: ['DROP INDEX "t_ab"'],
      contract: [create],
    });
  });
});

describe("fitsPhase", () => {
  const cls = (sql: string) => classifyStatement(splitStatements(sql)[0]!);
  it("a drop may wait for contract; nothing else crosses phases", () => {
    expect(fitsPhase(cls('DROP INDEX "i"'), "contract")).toBe(true);
    expect(
      fitsPhase(cls('ALTER TABLE "t" DROP CONSTRAINT "k"'), "contract"),
    ).toBe(true);
    expect(fitsPhase(cls('ALTER TABLE "t" RENAME TO "u"'), "contract")).toBe(
      false,
    );
    expect(
      fitsPhase(cls('CREATE UNIQUE INDEX "i" ON "t" ("a")'), "expand"),
    ).toBe(false);
  });
});
