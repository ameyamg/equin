/**
 * The fork's rules about its own exclusion set, checked against a hand-built
 * catalog.
 *
 * No database: `planForkExclusions` is pure precisely so this suite can exist
 * here. `admin` cannot import `db-test-fixture` — the fixture imports `admin`,
 * so a test edge back would close an R6 cycle — and the rules are about the
 * SHAPE of a catalog, which a literal states more legibly than a live database
 * ever could. `readSchemaCatalog`'s one SQL statement is exercised by every
 * real fork.
 *
 * The catalog below is main's real `graphile_worker` and `public` schemas, plus
 * a hypothetical `ext*` family standing in for any service that owns a set of
 * schemas: its mixed-case table names and the `/` inside a schema name are why
 * the emitted patterns have to be quoted.
 *
 * KNOW WHAT THIS SUITE CANNOT SEE. A hand-built catalog is a well-formed one, so
 * nothing here can catch `readSchemaCatalog` handing the planner the wrong SHAPE
 * — and it did exactly that once: `array_agg(relname)` produces `name[]`, which
 * `pg` has no decoder for, so `tables` arrived as the raw literal string
 * `"{_private_jobs,…}"` and the planner iterated it one character at a time.
 * Every emitted pattern matched nothing, `pg_dump` said nothing, and the fork
 * copied the whole `graphile_worker` schema. It took a real fork to find. The
 * `::text` casts and the `CatalogRowSchema` parse in `catalog-plan.ts` are the
 * standing answer; verification of that half is a real fork, not this file.
 *
 * Run: `./equin test plugins/database/plugins/admin`
 */

import { describe, test, expect } from "bun:test";
import {
  describeLeftOutForLink,
  describeUndeclaredCopy,
  describeUndeclaredSchema,
  planForkExclusions,
  type SchemaCatalog,
} from "./fork-plan";
import type { CatalogForeignKey } from "./catalog-plan";

function schema(
  name: string,
  tables: string[],
  extra: {
    bytes?: number;
    fromExtension?: boolean;
    partitions?: Record<string, string[]>;
    foreignKeys?: CatalogForeignKey[];
    tableBytes?: Record<string, number>;
  } = {},
) {
  return {
    name,
    tables,
    partitions: extra.partitions ?? {},
    foreignKeys: extra.foreignKeys ?? [],
    tableBytes: extra.tableBytes ?? {},
    bytes: extra.bytes ?? 1_000_000,
    fromExtension: extra.fromExtension ?? false,
  };
}

/**
 * Main's schemas, trimmed to the tables the assertions talk about, plus the
 * hypothetical `ext*` family.
 */
const CATALOG: SchemaCatalog = {
  schemas: [
    schema("graphile_worker", [
      "_private_job_queues",
      "_private_jobs",
      "_private_known_crontabs",
      "_private_tasks",
      "migrations",
    ]),
    schema("public", ["tasks", "traces", "mail_messages"]),
    schema("ext", ["permissions"]),
    schema("ext_0", ["clients", "publishedSchema", "versionHistory"]),
    schema("ext_0/log", ["changeLog", "replicationState"]),
    schema("ext_0/state", ["rowsVersion"]),
  ],
};

/**
 * The declarations this repo ships, plus one for the `ext*` family that keeps
 * nothing.
 */
const DECLARED = {
  kept: [],
  settled: [],
  tables: ["traces", "mail_messages"],
  schemas: [
    { schema: "graphile_worker", keep: ["migrations"] },
    { schema: "ext*", keep: [] },
  ],
};

describe("planForkExclusions — what it emits", () => {
  test("a keep-list is enumerated; keeping nothing is one dump-time wildcard", () => {
    const plan = planForkExclusions(CATALOG, DECLARED);
    expect(plan.unmatched).toEqual([]);
    expect(plan.undeclaredSchemas).toEqual([]);
    expect([...plan.excludeTableData].sort()).toEqual(
      [
        // graphile keeps `migrations`, so its tables are named one by one.
        '"graphile_worker"."_private_job_queues"',
        '"graphile_worker"."_private_jobs"',
        '"graphile_worker"."_private_known_crontabs"',
        '"graphile_worker"."_private_tasks"',
        // `ext*` keeps nothing, so each MATCHED schema collapses to `.*` — the
        // schema name still comes from the catalog, but the relation set is
        // resolved by pg_dump at dump time, closing the window in which a
        // service creates a table after we read the catalog.
        '"ext".*',
        '"ext_0".*',
        '"ext_0/log".*',
        '"ext_0/state".*',
        '"public"."mail_messages"',
        '"public"."traces"',
      ].sort(),
    );
  });

  test("the kept table is the one thing absent from the arguments", () => {
    const plan = planForkExclusions(CATALOG, DECLARED);
    expect(plan.excludeTableData).not.toContain(
      '"graphile_worker"."migrations"',
    );
  });

  test("mixed-case and slashed names are quoted, so pg_dump does not case-fold them", () => {
    // Unquoted, `ext_0.changeLog` folds to `ext_0.changelog` and matches
    // nothing at all — the silent miss this design exists to remove.
    const plan = planForkExclusions(CATALOG, {
      kept: [],
      settled: [],
      tables: [],
      schemas: [{ schema: "ext_0/log", keep: ["replicationState"] }],
    });
    expect(plan.excludeTableData).toEqual(['"ext_0/log"."changeLog"']);
  });

  test("a declared table that is partitioned expands to its leaves", () => {
    // `--exclude-table-data` does not cascade to partitions, and a partition's
    // rows are dumped under the LEAF's name — so naming only the parent would
    // exclude nothing at all.
    const partitioned: SchemaCatalog = {
      schemas: [
        schema("public", ["traces", "traces_2026_07", "traces_2026_08"], {
          partitions: { traces: ["traces_2026_07", "traces_2026_08"] },
        }),
      ],
    };
    const plan = planForkExclusions(partitioned, {
      kept: [],
      settled: [],
      tables: ["traces"],
      schemas: [],
    });
    expect([...plan.excludeTableData].sort()).toEqual([
      '"public"."traces"',
      '"public"."traces_2026_07"',
      '"public"."traces_2026_08"',
    ]);
  });

  test("every name in an emitted argument came from the catalog", () => {
    // The property the whole design rests on: no author-written pattern reaches
    // pg_dump, so a stale or over-narrow pattern cannot silently match nothing.
    const schemas = new Set(CATALOG.schemas.map((s) => `"${s.name}"`));
    const relations = new Set(
      CATALOG.schemas.flatMap((s) => s.tables.map((t) => `"${s.name}"."${t}"`)),
    );
    for (const arg of planForkExclusions(CATALOG, DECLARED).excludeTableData) {
      const wildcard = arg.endsWith(".*");
      expect(
        wildcard ? schemas.has(arg.slice(0, -2)) : relations.has(arg),
      ).toBe(true);
    }
  });
});

describe("planForkExclusions — what it refuses", () => {
  test("two declarations matching one schema are fatal", () => {
    const overlapping = {
      ...DECLARED,
      schemas: [
        { schema: "graphile_worker", keep: ["migrations"] },
        { schema: "ext*", keep: [] },
        { schema: "ext_0", keep: ["clients"] },
      ],
    };
    expect(() => planForkExclusions(CATALOG, overlapping)).toThrow(/ambiguous/);
  });

  test("a keep entry naming no table is fatal", () => {
    const typo = {
      ...DECLARED,
      schemas: [
        { schema: "graphile_worker", keep: ["migration"] },
        { schema: "ext*", keep: [] },
      ],
    };
    expect(() => planForkExclusions(CATALOG, typo)).toThrow(/"migration"/);
  });

  test("both refusals name only mistakes in THIS repo, never source drift", () => {
    // The rules that throw are about the declarations disagreeing with
    // themselves or with a table they claim to preserve. Neither can be caused
    // by main's database growing a schema this checkout has not heard of —
    // that case is reported instead, below.
    expect(() => planForkExclusions(CATALOG, DECLARED)).not.toThrow();
  });
});

describe("planForkExclusions — a kept table linking to a left-out one", () => {
  function fk(table: string, references: string): CatalogForeignKey {
    return { table, constraint: `${table}_${references}_fk`, references };
  }
  function withLinks(
    foreignKeys: CatalogForeignKey[],
    partitions: Record<string, string[]> = {},
  ): SchemaCatalog {
    return {
      schemas: [
        schema(
          "public",
          [
            "tasks",
            "traces",
            "traces_2026_09",
            "mail_messages",
            "mail_threads",
            "mail_drafts",
          ],
          { foreignKeys, partitions },
        ),
      ],
    };
  }
  const MAIL = {
    kept: [],
    settled: [],
    tables: ["mail_messages", "mail_threads"],
    schemas: [],
  };

  test("leaves the linking table out too, and reports it (drift, not a bad declaration)", () => {
    // The 2026-11-30 incident: main added mail_drafts' twin with a FK into the
    // left-out mail_threads, and a branch cut before it does not declare it.
    const catalog = withLinks([fk("mail_drafts", "mail_threads")]);
    const plan = planForkExclusions(catalog, MAIL);
    expect(plan.excludeTableData).toContain('"public"."mail_drafts"');
    expect(plan.leftOutForLinks).toEqual([fk("mail_drafts", "mail_threads")]);
    expect(describeLeftOutForLink(plan.leftOutForLinks[0]!)).toMatch(
      /table "mail_drafts" is left out of the fork too: it links to the left-out "mail_threads" through "mail_drafts_mail_threads_fk"/,
    );
  });

  test("a table with two links into left-out tables is reported once", () => {
    const catalog = withLinks([
      fk("mail_drafts", "mail_threads"),
      fk("mail_drafts", "mail_messages"),
    ]);
    expect(
      planForkExclusions(catalog, MAIL).leftOutForLinks.map((l) => l.table),
    ).toEqual(["mail_drafts"]);
  });

  test("follows links to a fixed point", () => {
    const catalog = withLinks([
      fk("mail_drafts", "mail_threads"),
      fk("tasks", "mail_drafts"),
    ]);
    const plan = planForkExclusions(catalog, MAIL);
    expect(plan.leftOutForLinks.map((l) => l.table)).toEqual([
      "mail_drafts",
      "tasks",
    ]);
    expect(plan.excludeTableData).toContain('"public"."tasks"');
  });

  test("left out → left out, left out → kept and self-references are allowed", () => {
    const catalog = withLinks([
      fk("mail_messages", "mail_threads"),
      fk("mail_threads", "tasks"),
      fk("tasks", "tasks"),
      fk("mail_threads", "mail_threads"),
    ]);
    expect(planForkExclusions(catalog, MAIL).leftOutForLinks).toEqual([]);
  });

  test("a partition leaf of a left-out table counts as left out", () => {
    const catalog = withLinks([fk("tasks", "traces_2026_09")], {
      traces: ["traces_2026_09"],
    });
    expect(
      planForkExclusions(catalog, {
        kept: [],
        settled: [],
        tables: ["traces"],
        schemas: [],
      }).leftOutForLinks,
    ).toEqual([fk("tasks", "traces_2026_09")]);
  });
});

describe("planForkExclusions — the schema nobody claimed", () => {
  test("is reported with its size, and does NOT stop the fork", () => {
    // The mistake this exists for: narrowing `ext*` to `ext_*` reads as safer
    // and silently drops the bare `ext` schema out of the exclusion set.
    const narrowed = {
      ...DECLARED,
      schemas: [
        { schema: "graphile_worker", keep: ["migrations"] },
        { schema: "ext_*", keep: [] },
      ],
    };
    const plan = planForkExclusions(CATALOG, narrowed);
    expect(plan.undeclaredSchemas.map((s) => s.schema)).toEqual(["ext"]);
    expect(
      plan.undeclaredSchemas.map(describeUndeclaredSchema).join("\n"),
    ).toContain("1.0 MB");
    // …and the fork still runs, with the schemas that ARE claimed excluded.
    expect(plan.excludeTableData).toContain('"ext_0".*');
    expect(plan.excludeTableData).not.toContain('"ext".*');
  });

  test("public and an extension's own schema are never reported", () => {
    const withExtension: SchemaCatalog = {
      schemas: [
        ...CATALOG.schemas,
        schema("cron", ["job", "job_run_details"], { fromExtension: true }),
      ],
    };
    expect(
      planForkExclusions(withExtension, DECLARED).undeclaredSchemas,
    ).toEqual([]);
  });

  test("a schema with no data-bearing relation is not reported either", () => {
    // Functions, types and enums only: nothing to copy, so nothing was decided
    // and nobody needs telling.
    const withTypesOnly: SchemaCatalog = {
      schemas: [...CATALOG.schemas, schema("app_enums", [])],
    };
    expect(
      planForkExclusions(withTypesOnly, DECLARED).undeclaredSchemas,
    ).toEqual([]);
  });
});

describe("planForkExclusions — what it merely reports", () => {
  test("a declaration matching nothing is reported, not fatal", () => {
    // Legitimate: a branch that adds a table together with its ExcludeFromFork
    // forks from a main whose database has not run that migration yet.
    const ahead = {
      kept: [],
      settled: [],
      tables: [...DECLARED.tables, "table_this_branch_adds"],
      schemas: [...DECLARED.schemas, { schema: "not_yet_started*", keep: [] }],
    };
    const plan = planForkExclusions(CATALOG, ahead);
    expect(plan.unmatched).toEqual([
      'schema pattern "not_yet_started*" matches no schema in the source database',
      'table "public.table_this_branch_adds" does not exist in the source database',
    ]);
    // …and the declarations that DO match are unaffected.
    expect(plan.excludeTableData).toContain('"public"."traces"');
  });

  test("a keep on a schema that is not there is reported, not fatal", () => {
    // Raising the keep rule here would be unactionable — the schema's absence
    // is the whole story, and the line above already says it.
    const plan = planForkExclusions(CATALOG, {
      kept: [],
      settled: [],
      tables: [],
      schemas: [
        { schema: "graphile_worker", keep: ["migrations"] },
        { schema: "ext*", keep: [] },
        { schema: "gone", keep: ["also_gone"] },
      ],
    });
    expect(plan.unmatched).toEqual([
      'schema pattern "gone" matches no schema in the source database',
    ]);
  });
});

describe("planForkExclusions — a big table copied with nobody deciding", () => {
  const MB = 1024 * 1024;
  const sized: SchemaCatalog = {
    schemas: [
      schema(
        "public",
        [
          "tasks",
          "traces",
          "test_file_results",
          "small",
          "events",
          "events_2026_12",
        ],
        {
          tableBytes: {
            tasks: 39 * MB,
            traces: 196 * MB,
            test_file_results: 230 * MB,
            small: 9 * MB,
            events: 0,
            events_2026_12: 50 * MB,
          },
          partitions: { events: ["events_2026_12"] },
        },
      ),
    ],
  };

  test("an undeclared copy over the budget is reported, largest first, and still copied", () => {
    const plan = planForkExclusions(sized, {
      kept: [],
      settled: [],
      tables: ["traces"],
      schemas: [],
    });
    expect(plan.undeclaredCopies).toEqual([
      { table: "test_file_results", bytes: 230 * MB },
      // A leaf is reported under its root, the name a declaration takes.
      { table: "events", bytes: 50 * MB },
      { table: "tasks", bytes: 39 * MB },
    ]);
    // Reported, not left out: the rows still come across.
    expect(plan.excludeTableData).toEqual(['"public"."traces"']);
    expect(describeUndeclaredCopy(plan.undeclaredCopies[0]!)).toContain(
      "241.2 MB",
    );
  });

  test("KeepInFork and ExcludeFromFork both settle it; a kept parent covers its leaves", () => {
    const plan = planForkExclusions(sized, {
      kept: ["tasks", "events"],
      settled: [],
      tables: ["traces", "test_file_results"],
      schemas: [],
    });
    expect(plan.undeclaredCopies).toEqual([]);
  });

  test("a table left out for its link is not a copy", () => {
    const linked: SchemaCatalog = {
      schemas: [
        schema("public", ["runs", "run_results"], {
          tableBytes: { runs: 1 * MB, run_results: 80 * MB },
          foreignKeys: [
            {
              table: "run_results",
              constraint: "rr_runs_fk",
              references: "runs",
            },
          ],
        }),
      ],
    };
    const plan = planForkExclusions(linked, {
      kept: [],
      settled: [],
      tables: ["runs"],
      schemas: [],
    });
    expect(plan.leftOutForLinks.map((l) => l.table)).toEqual(["run_results"]);
    expect(plan.undeclaredCopies).toEqual([]);
  });
});
