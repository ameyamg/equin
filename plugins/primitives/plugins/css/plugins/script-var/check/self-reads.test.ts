import { describe, expect, test } from "bun:test";
import {
  combineParts,
  judgeSelfReads,
  scanStylesheet,
  type SelfVars,
} from "./self-reads";
import { scanScript } from "./self-reads.scan";
import { elsewhereVariant, enclosingSelectors, subjectOf } from "./selectors";

const VARS: SelfVars = { names: ["--x"], prefixes: ["--slot-"] };

/** A declaring module writing `--x` with `.style()` on a `.host` element. */
const HOST = [
  `const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
  `export function Host() {`,
  `  return <div className="host" style={xVar.style("1px")}><span className="child" /></div>;`,
  `}`,
].join("\n");

function judge(files: Record<string, string>): string[] {
  return judgeSelfReads(
    combineParts(
      Object.entries(files).map(([rel, src]) =>
        rel.endsWith(".css")
          ? scanStylesheet(src, rel, VARS)
          : scanScript(src, rel, VARS),
      ),
    ),
  );
}

describe("script-var:self-reads", () => {
  test("a rule on the element it is written on passes, nested states included", () => {
    expect(
      judge({
        "a/web/host.tsx": HOST,
        "a/web/host.css": `.host { translate: 0 var(--x, 0); &:hover { height: var(--x); } }\n@media (x) { .wrap .host { top: var(--x); } }`,
      }),
    ).toEqual([]);
  });

  test("a sibling's rule is refused (the lyrics-hud halo)", () => {
    const lines = judge({
      "a/web/host.tsx": HOST,
      "a/web/host.css": `.halo { opacity: var(--x, 0); }`,
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      "`.halo` reads --x on an element it is not written on",
    );
  });

  test("a descendant's rule is refused", () => {
    expect(
      judge({
        "a/web/host.tsx": HOST,
        "a/web/host.css": `.host .child { width: var(--x); }`,
      }),
    ).toHaveLength(1);
  });

  test("a pseudo-element is refused, written on the element or not", () => {
    const lines = judge({
      "a/web/host.tsx": HOST,
      "a/web/host.css": `.host::before { width: var(--x); }\n.host:after { width: var(--x); }`,
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("pseudo-element");
  });

  test("a keyframe read is not judged (the animated element is not named)", () => {
    expect(
      judge({
        "a/web/host.tsx": HOST,
        "a/web/host.css": `@keyframes k { from { width: var(--x); } }`,
      }),
    ).toEqual([]);
  });

  test("a Tailwind variant that styles another element is refused", () => {
    const lines = judge({
      "a/web/k.ts": [
        `const A = "before:w-[var(--x)]";`,
        `const B = "[&_.y]:h-(--x)";`,
        `const C = "*:top-(--x)";`,
        `const OK = "hover:w-[var(--x)] [.dark_&]:h-(--x) data-[open]:top-(--x)";`,
      ].join("\n"),
    });
    expect(lines).toHaveLength(3);
  });

  test("an element of the declaring module reading it without writing it is refused", () => {
    const src = [
      `const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
      `export function Host() {`,
      `  return (`,
      `    <div className="host w-(--x)" style={xVar.style("1px")}>`,
      `      <span className="h-[var(--x)]" />`,
      `    </div>`,
      `  );`,
      `}`,
      `export function Other() { return <i className="top-(--x)" />; }`,
    ].join("\n");
    const lines = judge({ "a/web/host.tsx": src });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(
      "<span> reads --x below the element it is written on",
    );
    expect(lines[1]).toContain(
      "<i> reads --x on an element it is not written on",
    );
  });

  test("an exported self handle is refused", () => {
    const lines = judge({
      "a/web/v.ts": `export const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
    });
    expect(lines[0]).toContain("exported");
  });

  test("a .set() is tied through a ref, a callback ref that assigns it, or a literal lookup", () => {
    const viaRef = [
      `const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
      `function Sheet() {`,
      `  const ref = useRef(null);`,
      `  const setRefs = useCallback((node) => { ref.current = node; }, []);`,
      `  const move = () => { const el = ref.current; if (el) xVar.set(el, "1px"); };`,
      `  return <section ref={setRefs} className="sheet" />;`,
      `}`,
    ].join("\n");
    expect(
      judge({
        "a/web/s.tsx": viaRef,
        "a/web/s.css": `.sheet { top: var(--x); }`,
      }),
    ).toEqual([]);
    expect(
      judge({
        "a/web/s.tsx": viaRef,
        "a/web/s.css": `.other { top: var(--x); }`,
      }),
    ).toHaveLength(1);

    const viaLookup = [
      `const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
      `function lay(root) { const row = root.querySelector(".row"); xVar.set(row, "1px"); }`,
    ].join("\n");
    expect(
      judge({
        "a/web/l.ts": viaLookup,
        "a/web/l.css": `.scene .row { top: var(--x); }`,
      }),
    ).toEqual([]);
    expect(
      judge({
        "a/web/l.ts": viaLookup,
        "a/web/l.css": `.row > .cell { top: var(--x); }`,
      }),
    ).toHaveLength(1);
  });

  test("a write the check cannot tie to an element leaves its rules judged for pseudo-elements only", () => {
    const src = [
      `const xVar = defineScriptVar({ name: "--x", reach: "self" });`,
      `function f(el) { xVar.set(find(el), "1px"); }`,
    ].join("\n");
    expect(
      judge({
        "a/web/f.ts": src,
        "a/web/f.css": `.anything { top: var(--x); }`,
      }),
    ).toEqual([]);
  });

  test("a family member's read is keyed by its prefix", () => {
    const src = [
      `const slot = defineScriptVarFamily({ prefix: "--slot-", reach: "self" });`,
      `export const C = () => <div className="cell" style={slot.of(1).style("2px")} />;`,
    ].join("\n");
    expect(
      judge({
        "a/web/c.tsx": src,
        "a/web/c.css": `.cell { width: var(--slot-1); }`,
      }),
    ).toEqual([]);
    expect(
      judge({
        "a/web/c.tsx": src,
        "a/web/c.css": `.cell > b { width: var(--slot-1); }`,
      }),
    ).toHaveLength(1);
  });
});

describe("selectors", () => {
  test("the subject is the last compound", () => {
    expect(subjectOf(".a > .b:is(.c .d) ~ .e[data-x='a b']")).toBe(
      ".e[data-x='a b']",
    );
  });

  test("nesting resolves against the parent", () => {
    expect(
      enclosingSelectors([".a, .b", "&:hover", "@media (x)", ".c"]),
    ).toEqual([".a:hover .c", ".b:hover .c"]);
    expect(enclosingSelectors(["@keyframes k", "from"])).toBe("keyframes");
  });

  test("variants", () => {
    expect(elsewhereVariant("md:hover:w-1")).toBeNull();
    expect(elsewhereVariant("[&:not(.a_.b)]:w-1")).toBeNull();
    expect(elsewhereVariant("[&>li]:w-1")).toBe("[&>li]:");
    expect(elsewhereVariant("[&::after]:w-1")).toBe("[&::after]:");
    expect(elsewhereVariant("after:w-1")).toBe("after:");
  });
});
