// Index and constraint REPLACEMENTS in a generated schema migration: drizzle
// cannot rename an index or a constraint, so a table rename (or a renamed
// index / constraint) comes out as `DROP <old>` + `CREATE <new>` of the same
// definition. Phased by the statement table alone, the drop is expand and a
// unique index's or any constraint's (re)creation is contract — deferred until
// the old backend drains — so for those seconds the table has NO unique key:
// the new code's `INSERT … ON CONFLICT` finds no arbiter, and a uniqueness or
// foreign-key rule is not enforced (2026-12-10, report-1796872590-xw5cme: a
// table rename's unique index split this way, 526 failed inserts).
//
// So the generator plans them from the two snapshots (the tip drizzle diffed
// against, and the one it emitted) before phasing:
//
// - a drop and a create of the SAME definition — compared with the migration's
//   own table and column renames applied to the old one — are one object that
//   only changed name: `ALTER INDEX … RENAME TO …` / `ALTER TABLE …
//   RENAME CONSTRAINT … TO …` in expand (nothing at all when the name is also
//   unchanged). The object is never absent, and nothing is rebuilt.
// - a dropped unique key (unique index or unique constraint) replaced by a new
//   unique key enforcing the SAME rule (same table, key columns, predicate and
//   NULLS NOT DISTINCT — it differs in name, method, storage) is dropped in
//   CONTRACT, right after its replacement is created — so the key the new code
//   conflicts on always has an arbiter. A replacement under the same name first
//   moves the old one aside in expand (`… RENAME … TO "<name>_replaced"`).
//
// Names are compared as Postgres stores them: cut to 63 bytes.
//
// Anything else keeps the statement table's phases — including a unique key
// replaced by one enforcing a DIFFERENT rule (a full index made partial, other
// columns): keeping the old one longer would refuse writes the new code and its
// backfill are entitled to, and creating the new one in expand could fail on
// rows the backfill has not fixed yet. Such a change has the drain-window gap,
// by its nature: there is no key both the old and the new code agree on.
// Pure: no DB, no I/O.

import type { Statement } from "./statements";

/** A drizzle snapshot, as far as this module reads it. */
export interface SchemaSnapshot {
  tables?: Record<string, unknown>;
}

/** Both sides of the diff drizzle-kit generated the migration from. */
export interface SnapshotDiff {
  /** The tip snapshot drizzle-kit diffed against. */
  prev: SchemaSnapshot;
  /** The snapshot it emitted beside the migration. */
  next: SchemaSnapshot;
}

/** The plan for one migration's statements, by statement index. */
export interface ReplacementPlan {
  /** Statements replaced by `expand` text (empty: dropped from the migration). */
  rewrite: Map<number, string[]>;
  /** Drops moved to contract: index of the creating statement → drops after it. */
  deferAfter: Map<number, string[]>;
  /** Statements removed from their place (a deferred drop). */
  removed: Set<number>;
}

const QID = String.raw`"((?:[^"]|"")*)"`;
const unquote = (s: string) => s.replace(/""/g, '"');
const quote = (s: string) => `"${s.replace(/"/g, '""')}"`;
// `"schema"."name"` or `"name"`: group 1 the schema (optional), group 2 the name.
const QNAME = String.raw`(?:${QID}\s*\.\s*)?${QID}`;

const TABLE_RENAME = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${QNAME}\s+RENAME\s+TO\s+${QID}\s*$`,
  "i",
);
const COLUMN_RENAME = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${QNAME}\s+RENAME\s+(?:COLUMN\s+)?${QID}\s+TO\s+${QID}\s*$`,
  "i",
);
const DROP_INDEX = new RegExp(
  String.raw`^DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?(${QNAME})\s*(?:CASCADE|RESTRICT)?\s*$`,
  "i",
);
const CREATE_INDEX = new RegExp(
  String.raw`^CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?${QID}\s+ON\b`,
  "i",
);
const DROP_CONSTRAINT = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${QNAME})\s+DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?${QID}\s*(?:CASCADE|RESTRICT)?\s*$`,
  "i",
);
// Plain, or inside drizzle's `DO $$ BEGIN … EXCEPTION … $$` foreign-key form.
const ADD_CONSTRAINT = new RegExp(
  String.raw`^(?:DO\s+\$\$\s*BEGIN\s+)?ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?${QNAME}\s+ADD\s+CONSTRAINT\s+${QID}\s`,
  "i",
);

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const isObject = (v: unknown): v is Record<string, Json> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Canonical text of a JSON value: object keys sorted, so key order never matters. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (isObject(v)) {
    const keys = Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

interface TableEntry {
  key: string;
  name: string;
  schema: string;
  body: Record<string, Json>;
}

function tablesOf(s: SchemaSnapshot): TableEntry[] {
  const out: TableEntry[] = [];
  for (const [key, body] of Object.entries(s.tables ?? {})) {
    if (!isObject(body) || typeof body.name !== "string") continue;
    const schema = typeof body.schema === "string" ? body.schema : "";
    out.push({ key, name: body.name, schema: schema || "public", body });
  }
  return out;
}

const CONSTRAINT_KINDS = [
  "foreignKeys",
  "uniqueConstraints",
  "compositePrimaryKeys",
  "checkConstraints",
] as const;
type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];

/** One index or constraint, its definition carried to the NEW names. */
interface SchemaObject {
  kind: "index" | ConstraintKind;
  name: string;
  /** The (new) table it belongs to, schema-qualified. */
  table: string;
  /** Its definition minus its name, as canonical text. */
  definition: string;
  /** For a unique key: table + key columns, as canonical text; else null. */
  uniqueKey: string | null;
}

/** The migration's own renames: old → new names. */
class Renames {
  // "schema.old" → new table name
  readonly tables = new Map<string, string>();
  // "schema.newTable" → (old column → new column)
  readonly columns = new Map<string, Map<string, string>>();

  /** The new name of `schema.table` (an old name), or itself. */
  table(schema: string, table: string): string {
    return this.tables.get(`${schema}.${table}`) ?? table;
  }

  /** The new name of column `col` of (new) table `schema.table`. */
  column(schema: string, table: string, col: string): string {
    return this.columns.get(`${schema}.${table}`)?.get(col) ?? col;
  }

  /** The old name of a table this migration renamed to `table`, or itself. */
  oldTable(schema: string, table: string): string {
    for (const [from, to] of this.tables)
      if (to === table && from.startsWith(`${schema}.`))
        return from.slice(schema.length + 1);
    return table;
  }
}

function readRenames(stmts: readonly Statement[]): Renames {
  const r = new Renames();
  for (const st of stmts) {
    const raw = st.raw.trim();
    const t = TABLE_RENAME.exec(raw);
    if (t) {
      const schema = t[1] === undefined ? "public" : unquote(t[1]);
      r.tables.set(`${schema}.${unquote(t[2]!)}`, unquote(t[3]!));
      continue;
    }
    const c = COLUMN_RENAME.exec(raw);
    if (c) {
      const schema = c[1] === undefined ? "public" : unquote(c[1]);
      // drizzle renames tables first, so the statement names the new table;
      // an old name is carried forward all the same.
      const table = r.table(schema, unquote(c[2]!));
      const key = `${schema}.${table}`;
      const cols = r.columns.get(key) ?? new Map<string, string>();
      cols.set(unquote(c[3]!), unquote(c[4]!));
      r.columns.set(key, cols);
    }
  }
  return r;
}

/**
 * Every index and constraint of `snap`, its definition spelled in the new
 * names (`renames` applied when `side` is the old snapshot).
 */
function objectsOf(
  snap: SchemaSnapshot,
  side: "prev" | "next",
  renames: Renames,
): SchemaObject[] {
  const out: SchemaObject[] = [];
  const fwdTable = (schema: string, t: string) =>
    side === "prev" ? renames.table(schema, t) : t;
  const fwdCol = (schema: string, newTable: string, c: string) =>
    side === "prev" ? renames.column(schema, newTable, c) : c;

  for (const t of tablesOf(snap)) {
    const table = fwdTable(t.schema, t.name);
    const qualified = `${t.schema}.${table}`;
    const cols = (v: Json | undefined, schema = t.schema, on = table): Json =>
      Array.isArray(v)
        ? v.map((c) => (typeof c === "string" ? fwdCol(schema, on, c) : c))
        : (v ?? null);

    // A SQL text of this table's (an expression, a predicate) in new names:
    // `"old".` → the table's new name, any other `"old"` → its column's.
    const fwdSql = (text: Json | undefined): Json => {
      if (typeof text !== "string" || side === "next") return text ?? null;
      return text.replace(
        new RegExp(`${QID}(\\s*\\.)?`, "g"),
        (whole, inner: string, dot: string | undefined) => {
          const ident = unquote(inner);
          const to =
            dot !== undefined
              ? ident === t.name
                ? table
                : ident
              : fwdCol(t.schema, table, ident);
          return to === ident ? whole : `${quote(to)}${dot ?? ""}`;
        },
      );
    };

    const indexes = isObject(t.body.indexes) ? t.body.indexes : {};
    for (const [name, def] of Object.entries(indexes)) {
      if (!isObject(def)) continue;
      const columns = Array.isArray(def.columns)
        ? def.columns.map((c) =>
            !isObject(c) || typeof c.expression !== "string"
              ? c
              : c.isExpression === false
                ? { ...c, expression: fwdCol(t.schema, table, c.expression) }
                : { ...c, expression: fwdSql(c.expression) },
          )
        : null;
      // A predicate names its table and columns (`"t"."c"`); renames carry them.
      const where = fwdSql(def.where);
      const { name: _name, ...rest } = def;
      const definition = canonical({
        ...rest,
        columns,
        where,
        table: qualified,
      });
      const keyColumns = Array.isArray(columns)
        ? columns.map((c) =>
            isObject(c) ? [c.expression ?? null, c.isExpression ?? null] : null,
          )
        : null;
      out.push({
        kind: "index",
        name,
        table: qualified,
        definition,
        uniqueKey:
          def.isUnique === true
            ? canonical({
                table: qualified,
                keyColumns,
                where,
                nullsNotDistinct: def.nullsNotDistinct ?? false,
              })
            : null,
      });
    }

    for (const kind of CONSTRAINT_KINDS) {
      const group = isObject(t.body[kind]) ? t.body[kind] : {};
      for (const [name, def] of Object.entries(group)) {
        if (!isObject(def)) continue;
        const { name: _name, ...rest } = def;
        let shaped: Record<string, Json> = {
          ...rest,
          columns: cols(def.columns),
        };
        if (kind === "foreignKeys") {
          const schemaTo =
            typeof def.schemaTo === "string" && def.schemaTo !== ""
              ? def.schemaTo
              : "public";
          const tableTo =
            typeof def.tableTo === "string"
              ? fwdTable(schemaTo, def.tableTo)
              : null;
          shaped = {
            ...rest,
            tableFrom: table,
            tableTo,
            columnsFrom: cols(def.columnsFrom),
            columnsTo:
              tableTo === null ? null : cols(def.columnsTo, schemaTo, tableTo),
          };
        }
        out.push({
          kind,
          name,
          table: qualified,
          definition: canonical({ kind, table: qualified, ...shaped }),
          uniqueKey:
            kind === "uniqueConstraints"
              ? canonical({
                  table: qualified,
                  keyColumns: Array.isArray(shaped.columns)
                    ? shaped.columns.map((c) => [c, false])
                    : null,
                  where: null,
                  nullsNotDistinct: def.nullsNotDistinct ?? false,
                })
              : null,
        });
      }
    }
  }
  return out;
}

/** Postgres's identifier limit in bytes: a longer name is truncated silently. */
const NAMEDATALEN = 63;
const utf8 = new TextEncoder();

/** `name` cut to `bytes` UTF-8 bytes on a character boundary, as Postgres stores it. */
function truncateName(name: string, bytes = NAMEDATALEN): string {
  let out = "";
  let used = 0;
  for (const ch of name) {
    const n = utf8.encode(ch).length;
    if (used + n > bytes) break;
    out += ch;
    used += n;
  }
  return out;
}

/** Whether two names are one name in Postgres (equal after truncation). */
const sameName = (a: string, b: string) => truncateName(a) === truncateName(b);

const SUFFIX = "_replaced";
const replacedName = (name: string) =>
  `${truncateName(name, NAMEDATALEN - SUFFIX.length)}${SUFFIX}`;

/**
 * Plan the index and constraint replacements of one generated migration (see
 * the header). `stmts` are drizzle's statements in order.
 */
export function planReplacements(
  stmts: readonly Statement[],
  diff: SnapshotDiff,
): ReplacementPlan {
  const plan: ReplacementPlan = {
    rewrite: new Map(),
    deferAfter: new Map(),
    removed: new Set(),
  };
  const renames = readRenames(stmts);
  const prev = objectsOf(diff.prev, "prev", renames);
  const next = objectsOf(diff.next, "next", renames);

  // The drops and creates, each resolved to its snapshot object.
  interface Drop {
    at: number;
    obj: SchemaObject;
    /** How the drop names its target, for a rename: `ALTER INDEX <this>` / the table. */
    target: string;
  }
  interface Create {
    at: number;
    obj: SchemaObject;
  }
  const drops: Drop[] = [];
  const creates: Create[] = [];

  stmts.forEach((st, at) => {
    const raw = st.raw.trim();
    const di = DROP_INDEX.exec(raw);
    if (di) {
      const schema = di[2] === undefined ? "public" : unquote(di[2]);
      const name = unquote(di[3]!);
      const obj = prev.find(
        (o) =>
          o.kind === "index" &&
          o.name === name &&
          o.table.startsWith(`${schema}.`),
      );
      if (obj) drops.push({ at, obj, target: di[1]! });
      return;
    }
    const ci = CREATE_INDEX.exec(raw);
    if (ci) {
      const obj = next.find(
        (o) => o.kind === "index" && o.name === unquote(ci[1]!),
      );
      if (obj) creates.push({ at, obj });
      return;
    }
    const dc = DROP_CONSTRAINT.exec(raw);
    if (dc) {
      const schema = dc[2] === undefined ? "public" : unquote(dc[2]);
      // The statement names the table as it is when it runs: the new name.
      const table = `${schema}.${renames.table(schema, unquote(dc[3]!))}`;
      const name = unquote(dc[4]!);
      const obj = prev.find(
        (o) => o.kind !== "index" && o.name === name && o.table === table,
      );
      if (obj) drops.push({ at, obj, target: dc[1]! });
      return;
    }
    const ac = ADD_CONSTRAINT.exec(raw);
    if (ac) {
      const schema = ac[1] === undefined ? "public" : unquote(ac[1]);
      const table = `${schema}.${unquote(ac[2]!)}`;
      const name = unquote(ac[3]!);
      const obj = next.find(
        (o) => o.kind !== "index" && o.name === name && o.table === table,
      );
      if (obj) creates.push({ at, obj });
    }
  });

  const rename = (d: Drop, to: string): string =>
    d.obj.kind === "index"
      ? `ALTER INDEX ${d.target} RENAME TO ${quote(to)}`
      : `ALTER TABLE ${d.target} RENAME CONSTRAINT ${quote(d.obj.name)} TO ${quote(to)}`;
  const dropOf = (d: Drop, name: string): string =>
    d.obj.kind === "index"
      ? `DROP INDEX ${d.target.replace(new RegExp(`${QID}\\s*$`), quote(name))}`
      : `ALTER TABLE ${d.target} DROP CONSTRAINT ${quote(name)}`;

  // 1. Same definition: the object only changed name (or nothing at all).
  const usedCreates = new Set<number>();
  const unpaired: Drop[] = [];
  for (const d of drops) {
    const c = creates.find(
      (c) =>
        !usedCreates.has(c.at) &&
        c.obj.kind === d.obj.kind &&
        c.obj.definition === d.obj.definition,
    );
    if (!c) {
      unpaired.push(d);
      continue;
    }
    usedCreates.add(c.at);
    plan.rewrite.set(
      d.at,
      sameName(d.obj.name, c.obj.name) ? [] : [rename(d, c.obj.name)],
    );
    plan.rewrite.set(c.at, []);
  }

  // 2. A unique key replaced by another on the same key: dropped after it.
  for (const d of unpaired) {
    if (d.obj.uniqueKey === null) continue;
    const c = creates.find(
      (c) => !usedCreates.has(c.at) && c.obj.uniqueKey === d.obj.uniqueKey,
    );
    if (!c) continue;
    usedCreates.add(c.at);
    let dropName = d.obj.name;
    // The replacement takes the old one's name (a unique constraint is backed
    // by an index of its name, so either kind collides with either): move the
    // old one aside first.
    if (sameName(d.obj.name, c.obj.name)) {
      dropName = replacedName(d.obj.name);
      plan.rewrite.set(d.at, [rename(d, dropName)]);
    } else {
      plan.removed.add(d.at);
    }
    const after = plan.deferAfter.get(c.at) ?? [];
    after.push(dropOf(d, dropName));
    plan.deferAfter.set(c.at, after);
  }
  return plan;
}
