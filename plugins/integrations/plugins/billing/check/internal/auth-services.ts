/**
 * What one source line's `externalService:` property says, judged against
 * the catalogue's service ids: nothing wrong, an id no service declares, or a
 * value that is not a string literal (a constant or an expression the check
 * cannot read — the id must be spelled where it is checked).
 */
export type ExternalServiceVerdict =
  | { kind: "ok" }
  | { kind: "unknown"; id: string }
  | { kind: "not-literal"; text: string };

/** The `externalService` property's value on `line`, if the line sets one. */
const PROPERTY = /\bexternalService\s*:\s*(.*)$/;
const LITERAL = /^(["'`])([^"'`$]*)\1\s*,?\s*$/;

/** Judge one line's `externalService:` against the catalogue's `ids`; `null` when the line sets none. */
export function judgeExternalService(
  line: string,
  ids: ReadonlySet<string>,
): ExternalServiceVerdict | null {
  const prop = PROPERTY.exec(line);
  if (prop === null) return null;
  const value = prop[1]!.trim();
  // A type annotation (`externalService: string;` in an interface) declares
  // the field, it sets no id.
  if (/^string\s*;?$/.test(value)) return null;
  const lit = LITERAL.exec(value);
  if (lit === null) return { kind: "not-literal", text: value };
  const id = lit[2]!;
  return ids.has(id) ? { kind: "ok" } : { kind: "unknown", id };
}
