/**
 * Tests for the `no-fold-pair` lint rule: two folds side by side on
 * different open states are a swap (one `FoldSwap`); folds on one state, or
 * apart, pass.
 */

import rule from "./no-fold-pair";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-fold-pair", rule, {
  valid: [
    // The prescribed shape.
    {
      code: `const el = <FoldSwap {...contentProps} closed={<Summary />}><Full /></FoldSwap>;`,
    },
    // One fold.
    {
      code: `const el = <div><FoldMotion {...contentProps}><A /></FoldMotion></div>;`,
    },
    // Regions of one trigger, all spread.
    {
      code: `const el = <><FoldMotion {...partProps("a")}><A /></FoldMotion><FoldMotion {...partProps("b")}><B /></FoldMotion></>;`,
    },
    // Two regions on the same written state.
    {
      code: `const el = <div><FoldMotion open={open}><A /></FoldMotion><FoldMotion open={open}><B /></FoldMotion></div>;`,
    },
    // Folds in different parents.
    {
      code: `const el = <div><p><FoldMotion open={!open}><A /></FoldMotion></p><FoldMotion {...contentProps}><B /></FoldMotion></div>;`,
    },
    // A fold in a list, one per row.
    {
      code: `const el = <div>{rows.map((r) => <FoldMotion key={r.key} open={!leaving(r.key)}><Row /></FoldMotion>)}</div>;`,
    },
  ],
  invalid: [
    // The summary / full pair.
    {
      code: `const el = <div><FoldMotion open={!open}><A /></FoldMotion><FoldMotion {...contentProps}><B /></FoldMotion></div>;`,
      errors: [{ messageId: "foldPair" }],
    },
    // Two states of a flow.
    {
      code: `const el = <form><FoldMotion open={phase === "compose"}><A /></FoldMotion><FoldMotion open={phase === "sent"}><B /></FoldMotion></form>;`,
      errors: [{ messageId: "foldPair" }],
    },
    // A pinned body and the row that stands for it folded.
    {
      code: `const el = <><PinnedFold {...body.contentProps} head={h}><B /></PinnedFold><FoldMotion open={folded}><F /></FoldMotion></>;`,
      errors: [{ messageId: "foldPair" }],
    },
    // A compound's content beside a fold of its own.
    {
      code: `const el = <Collapsible><FoldMotion open={!open}><A /></FoldMotion><CollapsibleContent><B /></CollapsibleContent></Collapsible>;`,
      errors: [{ messageId: "foldPair" }],
    },
  ],
});
