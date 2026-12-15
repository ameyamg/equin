/**
 * Tests for the `no-view-activation-props` lint rule: a DataView view child
 * importing `activationProps` / `activationKeyDown` is flagged; the same
 * import elsewhere, or `runActivation`, is not.
 */

import rule from "./no-view-activation-props";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

const VIEW =
  "/repo/plugins/primitives/plugins/data-view/plugins/list/web/components/x.tsx";
const OTHER = "/repo/plugins/apps/plugins/mail/web/components/x.tsx";

ruleTester.run("no-view-activation-props", rule, {
  valid: [
    {
      code: `import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";`,
      filename: OTHER,
    },
    {
      code: `import { runActivation } from "@plugins/primitives/plugins/link-gesture/core";`,
      filename: VIEW,
    },
    {
      code: `import { gestureOf } from "@plugins/primitives/plugins/link-gesture/web";`,
      filename: VIEW,
    },
  ],
  invalid: [
    {
      code: `import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";`,
      filename: VIEW,
      errors: [{ messageId: "viewActivationProps" }],
    },
    {
      code: `import { activationKeyDown, activationProps as a } from "@plugins/primitives/plugins/link-gesture/web";`,
      filename: VIEW,
      errors: [
        { messageId: "viewActivationProps" },
        { messageId: "viewActivationProps" },
      ],
    },
  ],
});
