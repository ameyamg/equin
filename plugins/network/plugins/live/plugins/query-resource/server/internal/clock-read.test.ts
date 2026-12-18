import { describe, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { assertNoListAggregate } from "./clock-read";

describe("assertNoListAggregate (A42)", () => {
  test("refuses a hand-written list aggregate, nested or not", () => {
    for (const body of [
      sql`array_agg(x ORDER BY y)`,
      sql`(${sql`coalesce(string_agg(x, ',' ORDER BY y), '')`})`,
      sql`JSONB_AGG (x)`,
      sql`${sql.raw("json_agg(x)")}`,
    ]) {
      expect(() => assertNoListAggregate(body, "agg")).toThrow(/arrayAgg/);
    }
  });

  test("accepts order-insensitive aggregates and an object aggregate", () => {
    for (const body of [
      sql`bool_or(x)`,
      sql`count(*)::int`,
      sql`max(my_array_aggregate_col)`,
      sql`jsonb_object_agg(k, v ORDER BY k, v)`,
    ]) {
      expect(() => assertNoListAggregate(body, "agg")).not.toThrow();
    }
  });
});
