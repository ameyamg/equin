import type { CSSProperties } from "react";

/**
 * A CSS custom property that SCRIPT writes — imperatively (a drag, a scroll,
 * a resize observer) or through a React `style` object — declared with its
 * REACH: who reads it.
 *
 * Why: custom properties inherit. A write on an element restyles every
 * element below it, whether or not one of them reads the var. Written per
 * frame on a container, that is the whole container per frame: the Places
 * phone sheet's `--sheet-offset` restyled ~16,600 elements per touch move
 * (frames of 117 ms at a 4× CPU throttle, 33 ms once non-inherited); a
 * floating panel's `--available-*` ~63k per reposition.
 *
 * - `reach: "self"` — only the element the var is written on reads it (its
 *   own `translate`, `height`, …). app.css declares it
 *   `@property --x { syntax: "*"; inherits: false; }` (its SCRIPT-VARS
 *   block, held in step with the declarations by `script-var:declarations`),
 *   so a write restyles that element alone. Static, never registered from
 *   script: `CSS.registerProperty` restyles the whole document, and at a
 *   var's first write that was mid-gesture (the Places sheet's first drag:
 *   every element of the page). Universal syntax and no initial value: an
 *   unset var is still the guaranteed-invalid value, so every
 *   `var(--x, fallback)` reads exactly as it did inherited.
 * - `reach: "subtree"` — descendants read it on purpose (a scene's progress
 *   read by its pieces, a library's input vars). It stays inherited — each
 *   write restyles the subtree — and the declaration says why.
 *
 * Declare each var once (`script-var:declarations` refuses two declarations
 * of one name, and a non-literal name): its owner's module, exported if
 * another plugin writes it. Write it only through the handle —
 * `css-var-safety/no-raw-css-var-write` refuses `style.setProperty("--…")`
 * and a `"--…"` key in a JSX `style` object.
 */
export type CssVarName = `--${string}`;

export type ScriptVarReach =
  | { reach: "self" }
  | {
      reach: "subtree";
      /** Who below reads it, and why it cannot be written on them instead. */
      why: string;
    };

export type ScriptVarDeclaration = { name: CssVarName } & ScriptVarReach;

/** A value a custom property takes: a number is written as is (unitless). */
export type ScriptVarValue = string | number;

/**
 * Write, clear and read the var — no `name` getter, so a raw write cannot be
 * built from the handle out of the lint's sight.
 */
export interface ScriptVar {
  /** Set it on `el` (inline style). */
  set(el: HTMLElement | SVGElement, value: ScriptVarValue): void;
  /** Remove it from `el`'s inline style. */
  clear(el: HTMLElement | SVGElement): void;
  /** `{ "--x": value }`, to spread into a JSX `style`. */
  style(value: ScriptVarValue): CSSProperties;
  /** Its computed value on `el` ("" when unset). */
  read(el: Element): string;
}

/** A family of vars named `<prefix><key>` (a column per index), one reach. */
export interface ScriptVarFamily {
  of(key: string | number): ScriptVar;
}

function handle(name: CssVarName): ScriptVar {
  return {
    set(el, value) {
      el.style.setProperty(name, String(value));
    },
    clear(el) {
      el.style.removeProperty(name);
    },
    style(value) {
      // React writes a `--` key through `style.setProperty`; CSSProperties
      // does not list custom properties, hence the cast.
      return { [name]: value } as CSSProperties;
    },
    read(el) {
      return getComputedStyle(el).getPropertyValue(name).trim();
    },
  };
}

/** Declare a script-written custom property and its reach. See {@link CssVarName}. */
export function defineScriptVar(declaration: ScriptVarDeclaration): ScriptVar {
  return handle(declaration.name);
}

/**
 * Declare a family of script-written custom properties named
 * `<prefix><key>` — one per column, per slot — read by the subtree they are
 * written on. A family has no `self` reach: a `self` var is declared by name
 * in app.css, and a family's names are only known at runtime.
 */
export function defineScriptVarFamily(declaration: {
  prefix: CssVarName;
  reach: "subtree";
  /** Who below reads them, and why they cannot be written on them instead. */
  why: string;
}): ScriptVarFamily {
  const members = new Map<string, ScriptVar>();
  return {
    of(key) {
      const name: CssVarName = `${declaration.prefix}${key}`;
      let member = members.get(name);
      if (member === undefined) {
        member = handle(name);
        members.set(name, member);
      }
      return member;
    },
  };
}
