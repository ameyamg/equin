/**
 * Tests for the `no-adhoc-overflow-anchor` lint rule. Run with `./equin test`.
 *
 * The planted violations: every spelling of an `overflow-anchor` write a
 * component can reach — a style object key (camel and dashed), a `style`
 * assignment, `setProperty`, a Tailwind arbitrary-property class and CSS text
 * in a template. Reads stay valid.
 */

import rule from "./no-adhoc-overflow-anchor";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-adhoc-overflow-anchor", rule, {
  valid: [
    // A read of the computed value.
    { code: `const a = getComputedStyle(el).overflowAnchor;` },
    // A data key of that name carrying a value read (a trace field).
    { code: `const frame = { overflowAnchor: el.style.overflowAnchor };` },
    // Words about the property, no write.
    { code: `const d = "the inline overflow-anchor";` },
    // An unrelated property.
    { code: `const s = { overflow: "auto" };` },
  ],
  invalid: [
    {
      code: `const s = { overflowAnchor: "none" };`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: `const s = { "overflow-anchor": "none" };`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: `const x = <div style={{ overflowAnchor: mode }} />;`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: `el.style.overflowAnchor = "none";`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: `el.style.setProperty("overflow-anchor", "none");`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: `const c = "h-full [overflow-anchor:none]";`,
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
    {
      code: "const css = `.x { overflow-anchor: none; }`;",
      errors: [{ messageId: "adhocOverflowAnchor" }],
    },
  ],
});
