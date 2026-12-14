/**
 * Tests for `no-hand-hover-reveal`: a class set hidden at rest and shown on
 * hover or focus-within is a hand-built hover reveal, touch path or not.
 */

import {
  createRuleTester,
  lintToolkit,
} from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";
import buildRule from "./no-hand-hover-reveal";

const rule = buildRule(lintToolkit);

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-hand-hover-reveal", rule, {
  valid: [
    // Hover for style only, and a dim that brightens (never hidden).
    `const a = <div className="opacity-50 hover:opacity-100 hover:bg-accent" />;`,
    // The primitive's target is imported: never read as a hand reveal.
    `import { hoverRevealTarget } from "x"; const a = <div className={cn(hoverRevealTarget, "scale-80 group-hover/hover-reveal:scale-100")} />;`,
    // Hidden by a breakpoint or a data state, not by hover.
    `const a = <div className="hidden md:flex" />;`,
    `const a = <div className="invisible group-data-highlighted/menu-row:visible" />;`,
    // Decoration: never a control, shown or not.
    `const a = <div className="pointer-events-none invisible group-hover/scrub:visible" />;`,
    // Hidden only while NOT hovered: no rest-state hide.
    `const a = <div className="group-[:not(:hover)]/x:opacity-0" />;`,
  ],
  invalid: [
    {
      code: `const a = <div className="opacity-0 group-hover:opacity-100" />;`,
      errors: [{ messageId: "handReveal" }],
    },
    {
      // A full hand copy of hoverRevealTarget, touch path included.
      code: `const a = <div className="pointer-events-none opacity-0 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 touch:opacity-100 touch:pointer-events-auto" />;`,
      errors: [{ messageId: "handReveal" }],
    },
    {
      code: `const a = <span className="hidden group-hover/row:inline touch:inline" />;`,
      errors: [{ messageId: "handReveal" }],
    },
    {
      code: `const a = <div className="invisible group-focus-within:visible" />;`,
      errors: [{ messageId: "handReveal" }],
    },
    {
      // A hoisted const is read like an inline literal.
      code: `const R = "opacity-0 peer-hover:opacity-100"; const a = <div className={R} />;`,
      errors: [{ messageId: "handReveal" }],
    },
  ],
});
