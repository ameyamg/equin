import {
  createRuleTester,
  lintToolkit,
} from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";
import buildRule from "./no-spacing-in-feature";

const rule = buildRule(lintToolkit);
const ruleTester = createRuleTester({ jsx: true });
const spacing = [{ messageId: "spacing" as const }];

ruleTester.run("no-spacing-in-feature", rule, {
  valid: [
    // Gap is the container's, and stays.
    { code: `const el = <Stack gap="md" className="gap-sm" />;` },
    // Not spacing: classes that merely start like a spacing prefix.
    {
      code: `const el = <div className="pointer-events-none peer prose min-w-0 max-w-reading relative" />;`,
    },
    // A string outside a class-name context.
    { code: `const DOC = "px-md is banned here";` },
    // Other style keys.
    { code: `const el = <div style={{ width: 12, top: 4 }} />;` },
    // A rail class is rail/no-rail-in-feature's, not this rule's.
    { code: `const el = <div className="rail-follow" />;` },
    { code: `const c = railClass({ rail: "md" });` },
    // Parts state no inset.
    {
      code: `const el = <Part.Card title="A"><Part.Full>x</Part.Full></Part.Card>;`,
    },
  ],
  invalid: [
    { code: `const el = <div className="px-md" />;`, errors: spacing },
    { code: `const el = <div className="p-card" />;`, errors: spacing },
    { code: `const el = <div className="hover:pl-lg" />;`, errors: spacing },
    { code: `const el = <div className="mx-auto" />;`, errors: spacing },
    { code: `const el = <div className="-mt-2" />;`, errors: spacing },
    { code: `const el = <div className="space-y-2" />;`, errors: spacing },
    // A placement of the edge protocol pads: a primitive's, not feature code's.
    { code: `const el = <div className="part-at-text" />;`, errors: spacing },
    { code: `const el = <div className="part-inset-md" />;`, errors: spacing },
    { code: `const el = <div className="part-owed-keep" />;`, errors: spacing },
    {
      code: `const el = <div className={cn("flex", "py-sm")} />;`,
      errors: spacing,
    },
    { code: `const el = <Row itemClassName="pr-xs" />;`, errors: spacing },
    { code: `const el = <Inset pad="md">x</Inset>;`, errors: spacing },
    { code: `const c = insetClass("md");`, errors: spacing },
    { code: `const c = spacingKit.insetClass("md");`, errors: spacing },
    { code: `const el = <S.Inset pad="md">x</S.Inset>;`, errors: spacing },
    { code: `const el = <div className="[padding:4px]" />;`, errors: spacing },
    {
      code: `const el = <div className="[margin-inline:auto]" />;`,
      errors: spacing,
    },
    {
      code: `const el = <div className="pbs-2 mbe-4" />;`,
      errors: [...spacing, ...spacing],
    },
    { code: `const el = <div style={{ paddingLeft: 4 }} />;`, errors: spacing },
    {
      code: `const el = <div style={{ margin: "0 auto" }} />;`,
      errors: spacing,
    },
    {
      code: `const el = <div className="px-md py-sm" />;`,
      errors: [...spacing, ...spacing],
    },
  ],
});
