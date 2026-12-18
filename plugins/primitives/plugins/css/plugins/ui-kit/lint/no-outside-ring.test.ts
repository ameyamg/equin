/**
 * Tests for the `no-outside-ring` lint rule. Run with `./equin test`.
 *
 * The rule reports a ring / outline width drawn outside the box — a focus
 * indicator or a state mark a clipping ancestor cuts. Locked in: every focus
 * variant spelling trips as `focusHalo` (arbitrary ones too), and an
 * unconditional or state-variant ring as `stateHalo` (the browser recording's
 * failed-step `ring-2`); reached through `cn()`, a hoisted const, or any string
 * no class context reaches (an exported constant, a map, a hook's return);
 * arbitrary ring shadows, inline style rings and CSS strings as `styleRing`
 * (or the class ids); zero widths,
 * colours, `outline-none`, inset rings / outlines and the app's own
 * `focus-ring` / `focus-border` / `state-ring` utilities pass.
 */
import {
  createRuleTester,
  lintToolkit,
} from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";
import buildRule from "./no-outside-ring";

const rule = buildRule(lintToolkit);

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-outside-ring", rule, {
  valid: [
    { code: `const el = <button className="focus-ring" />;` },
    { code: `const el = <div className="focus-ring-within rounded-md" />;` },
    { code: `const el = <div className="focus-border-within border" />;` },
    {
      code: `const el = <input className="outline-none focus-visible:ring-0" />;`,
    },
    {
      code: `const el = <input className="focus:outline-none focus:outline-0" />;`,
    },
    {
      code: `const el = <div className="focus-visible:ring-ring focus:border-primary" />;`,
    },
    { code: `const el = <div className="state-ring outline-primary" />;` },
    {
      code: `const el = <div className="state-ring-thin outline-border hover:outline-primary" />;`,
    },
    { code: `const el = <div className="inset-ring inset-ring-border" />;` },
    { code: `const el = <div className="ring-1 ring-inset ring-primary" />;` },
    { code: `const el = <div className="outline-2 -outline-offset-2" />;` },
    {
      code: `const c = cn(buttonVariants({ variant: "outline" }), "gap-xs");`,
    },
    { code: `const s = "ring-1 ring-inset ring-primary";` },
    { code: `const s = "outline-2 -outline-offset-2";` },
    { code: `const v = { variant: "outline", ring: true };` },
    {
      code: `const el = <div className="shadow-[0_8px_24px_rgba(0,0,0,0.2)]" />;`,
    },
    {
      code: `const el = <div className="shadow-[inset_0_0_0_2px_var(--ring)]" />;`,
    },
    {
      code: `const el = <div style={{ boxShadow: "inset 0 0 0 2px red" }} />;`,
    },
    {
      code: `const el = <div style={{ boxShadow: "0 4px 12px rgba(0,0,0,.2)" }} />;`,
    },
    {
      code: `const el = <div style={{ outline: "2px solid red", outlineOffset: -2 }} />;`,
    },
    { code: `const el = <div style={{ outline: "none" }} />;` },
    {
      code: `const el = <div style={{ boxShadow: \`0 0 0 \${w}px red\` }} />;`,
    },
    { code: `const css = "outline: 2px solid red; outline-offset: -2px";` },
    {
      code: `const REST = "0 8px 24px black"; const el = <div style={{ boxShadow: on ? REST : undefined }} />;`,
    },
    {
      code: `const css = "outline: 2px solid transparent; outline-offset: 2px";`,
    },
    {
      code: `const C = "ring-2"; const el = <div className={cn(C, "ring-inset")} />;`,
    },
  ],
  invalid: [
    {
      code: `const el = <div className="rounded-card focus-within:ring-2 focus-within:ring-ring" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <textarea className="focus:outline-none focus:ring-1" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <div className="focus-visible:ring-[3px]" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <div className="focus-visible:ring-offset-2" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <div className="hover:scale-105 focus-visible:outline-2" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <div className="has-[:focus-visible]:ring-2" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <div className="dark:focus-visible:!ring-2" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const C = "focus-visible:ring-2"; const el = <button className={C} />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    {
      code: `const el = <span className={failed ? "rounded-md ring-2 ring-destructive" : undefined} />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const el = <div className="aria-pressed:ring-2 aria-pressed:ring-primary" />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const el = <div className="ring-offset-2 ring-offset-background" />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const el = <div className="outline-2 outline-offset-1 outline-foreground" />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const c = cn("rounded-md", selected && "ring-2 ring-primary");`,
      errors: [{ messageId: "stateHalo" }],
    },
    // A class string no class context reaches: an exported constant, an
    // object property, a hook's return value.
    {
      code: `export const DROP_RING = "ring-1 ring-primary";`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const T = { selected: "ring-2 ring-primary" };`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `function useRing() { return \`rounded focus-visible:ring-2\`; }`,
      errors: [{ messageId: "focusHalo" }],
    },
    // Arbitrary shadows.
    {
      code: `const el = <div className="shadow-[0_0_0_2px_var(--ring)]" />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    {
      code: `const el = <div className="focus-visible:shadow-[0_0_0_3px_rgba(0,0,0,0.2)]" />;`,
      errors: [{ messageId: "focusHalo" }],
    },
    // Inline styles.
    {
      code: `const el = <div style={{ boxShadow: "0 0 0 3px red" }} />;`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const s = { boxShadow: \`0 0 0 2px \${c}, 0 4px 8px black\` };`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const el = <div style={{ outline: "2px solid red" }} />;`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const el = <div style={{ outline: "2px solid red", outlineOffset: 2 }} />;`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const GLOW = "0 0 0 6px red, 0 0 30px red"; const el = <div style={{ boxShadow: on ? GLOW : "none" }} />;`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const el = <div className="outline-2 outline-offset-2" />;`,
      errors: [{ messageId: "stateHalo" }],
    },
    // CSS held in a string.
    {
      code: `const css = \`.x:focus { box-shadow: 0 0 0 2px \${c}; }\`;`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const css = "outline: 2px solid red; outline-offset: 2px";`,
      errors: [{ messageId: "styleRing" }],
    },
    // A comment that once vouched for a ring vouches for nothing.
    {
      code: `const css = \`.a { /* outside-ring: floats over the page */ box-shadow: 0 0 0 2px red; }\`;`,
      errors: [{ messageId: "styleRing" }],
    },
    // Each ring of a CSS string is reported, on its own line.
    {
      code: `const css = \`
.a { box-shadow: 0 0 0 2px red; }
.b { box-shadow: 0 0 0 3px blue; }
\`;`,
      errors: [
        { messageId: "styleRing", line: 2 },
        { messageId: "styleRing", line: 3 },
      ],
    },
    // Escapes are read as the CSS reads them.
    {
      code: `const css = "color: red;\\nbox-shadow: 0 0 0 2px red";`,
      errors: [{ messageId: "styleRing" }],
    },
    {
      code: `const css = "content: \\"x\\"; box-shadow: 0 0 0 2px red";`,
      errors: [{ messageId: "styleRing" }],
    },
  ],
});
