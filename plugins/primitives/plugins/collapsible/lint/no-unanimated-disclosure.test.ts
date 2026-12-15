/**
 * Tests for the `no-unanimated-disclosure` lint rule.
 *
 * The `invalid` cases are a content gate on the hooks' own state —
 * `useCollapsible` / `useCollapsibleContext`'s `open`, `useExpandAll`'s set.
 * The `valid` cases are the folded spellings, a trigger's own chrome, and the
 * shapes now owned by other guards: a hand-written `aria-expanded` or
 * `<details>` (`collapsible/no-adhoc-disclosure-trigger`), and whatever a
 * hand-rolled trigger reports (the fold check, at run time).
 */

import rule from "./no-unanimated-disclosure";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

const error = [{ messageId: "unanimatedDisclosure" as const }];

// `RuleTester.run` registers bun:test cases, so it runs at module top level —
// never wrapped in a `test()` callback.
ruleTester.run("no-unanimated-disclosure", rule, {
  valid: [
    // The default spelling: the content bag on a FoldMotion.
    {
      code: `function A() {
          const { open, triggerProps, contentProps } = useCollapsible();
          return <div><button {...triggerProps}>{open ? "Hide" : "Show"}</button>
            <FoldMotion {...contentProps}><Body /></FoldMotion></div>;
        }`,
      },
      // The trigger's own chrome may swap on `open` — an icon, a label.
      {
        code: `function A() {
          const { open, triggerProps, contentProps } = useCollapsible();
          return <button {...triggerProps}>{open ? <Up /> : <Down />}</button>;
        }`,
      },
      {
        code: `function A({ open, onToggle }) {
          return <button aria-expanded={open} onClick={onToggle}>
            {open && <Badge>open</Badge>}
          </button>;
        }`,
      },
      // A popup trigger: the menu is a portal, not a fold.
      {
        code: `function A() {
          const [open, setOpen] = useState(false);
          return <><button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} />
            {open && <Menu />}</>;
        }`,
      },
      // A boolean no trigger reports is not a disclosure (an edit mode).
      {
        code: `function A() {
          const [editing, setEditing] = useState(false);
          return editing ? <Input /> : <Label />;
        }`,
      },
      // A gate on something else in a component that also has a disclosure.
      {
        code: `function A({ rows }) {
          const { contentProps, triggerProps } = useCollapsible();
          return <><button {...triggerProps} />{rows.length > 0 && <List rows={rows} />}
            <FoldMotion {...contentProps} /></>;
        }`,
      },
      // A non-JSX value gated on open.
      {
        code: `function A() {
          const { open } = useCollapsible();
          const label = open && "expanded";
          return <span>{label}</span>;
        }`,
      },
    // Out of scope here — a hand-written trigger and the browser's own
    // disclosure are refused by no-adhoc-disclosure-trigger, so what they
    // report is no longer a source of this rule.
    // A hand-rolled aria-expanded trigger and its gate.
    {
      code: `function A() {
          const [showQuoted, setShowQuoted] = useState(false);
          return <><button aria-expanded={showQuoted} onClick={() => setShowQuoted((v) => !v)} />
            {showQuoted && <Quoted />}</>;
        }`,
    },
    // A chevron over a plain boolean, with no trigger bag: the limit every
    // guard shares (it reports its state nowhere a guard reads).
    {
      code: `function A({ node }) {
          const [legendOpen, setLegendOpen] = useState(false);
          return <><button onClick={() => setLegendOpen((o) => !o)}>
              <CollapsibleChevron open={legendOpen} /></button>
            {legendOpen && <Legend />}</>;
        }`,
    },
    // The browser's own disclosure.
    {
      code: `const el = <details><summary>3 scopes</summary><ul /></details>;`,
    },
    ],
    invalid: [
      // useCollapsible's open, destructured.
      {
        code: `function A() {
          const { open, triggerProps } = useCollapsible();
          return <div><button {...triggerProps} />{open && <Body />}</div>;
        }`,
        errors: error,
      },
      // …renamed, and in a chain.
      {
        code: `function A({ items }) {
          const { open: expanded, toggle } = useCollapsible();
          return <>{expanded && items.length > 0 && items.map((i) => <Row key={i} />)}</>;
        }`,
        errors: error,
      },
      // …read off the result, as a swap.
      {
        code: `function A() {
          const c = useCollapsible();
          return c.open ? <Full /> : <Summary />;
        }`,
        errors: error,
      },
      // useCollapsibleContext.
      {
        code: `function A() {
          const ctx = useCollapsibleContext();
          return <>{ctx?.open && <Body />}</>;
        }`,
        errors: error,
      },
      // useExpandAll's set.
      {
        code: `function A({ paths }) {
          const { expanded, toggle } = useExpandAll(paths);
          return paths.map((p) => <div key={p}>{expanded.has(p) ? <Diff /> : null}</div>);
        }`,
      errors: error,
    },
  ],
});
