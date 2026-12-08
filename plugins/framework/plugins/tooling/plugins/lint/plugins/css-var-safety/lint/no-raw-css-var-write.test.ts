/**
 * Tests for `css-var-safety/no-raw-css-var-write`. Run with `./equin test`.
 *
 * A custom property written from script — `setProperty`/`removeProperty`, or a
 * `"--…"` key in a style object — is reported; a literal non-custom property
 * and a declared var's handle pass.
 */

import rule from "./no-raw-css-var-write";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-raw-css-var-write", rule, {
  valid: [
    { code: `el.style.setProperty("transform", "none");` },
    { code: `el.style.removeProperty("translate");` },
    // A template literal's `${…}` written as "$" + "{…}": a `${` in a plain
    // string reads as a forgotten template to the repo's lint.
    { code: "el.style.setProperty(`padding-$" + "{side}`, v);" },
    { code: `const P = "opacity"; el.style.setProperty(P, "1");` },
    { code: `offset.set(el, "4px"); offset.clear(el);` },
    {
      code: `const x = <div style={{ ...offset.style("4px"), color: "red" }} />;`,
    },
    // A computed key holding a standard property.
    { code: `const K = "color"; const x = <div style={{ [K]: "red" }} />;` },
    // An object that is not a style keeps its keys.
    { code: `const tokens = { "--background": "white" };` },
  ],
  invalid: [
    {
      code: `const x = <div style={{ ["--kp-hue" as string]: 340 }} />;`,
      errors: [{ messageId: "rawStyleKey" }],
    },
    {
      code: `const K = "--a"; const x = <div style={{ [K]: 1 }} />;`,
      errors: [{ messageId: "rawStyleKey" }],
    },
    {
      code: `el.style.setProperty("--x", "1px");`,
      errors: [{ messageId: "rawSetProperty" }],
    },
    {
      code: `style.removeProperty("--sheet-drag");`,
      errors: [{ messageId: "rawSetProperty" }],
    },
    {
      code: "el.style.setProperty(`--slot-$" + "{i}`, w);",
      errors: [{ messageId: "rawSetProperty" }],
    },
    {
      code: `const V = "--rail-h"; el.style.setProperty(V, "2px");`,
      errors: [{ messageId: "rawSetProperty" }],
    },
    {
      code: `function f(k: string) { el.style.setProperty(k, "1"); }`,
      errors: [{ messageId: "unknownName" }],
    },
    {
      code: `const x = <div style={{ "--tile": "4px" }} />;`,
      errors: [{ messageId: "rawStyleKey" }],
    },
    {
      code: `const x = <div style={{ "--tile": "4px" } as CSSProperties} />;`,
      errors: [{ messageId: "rawStyleKey" }],
    },
    {
      code: `const s = { "--a": 1 } as React.CSSProperties;`,
      errors: [{ messageId: "rawStyleKey" }],
    },
    {
      code: `const s: CSSProperties = { "--a": 1, color: "red" };`,
      errors: [{ messageId: "rawStyleKey" }],
    },
  ],
});
