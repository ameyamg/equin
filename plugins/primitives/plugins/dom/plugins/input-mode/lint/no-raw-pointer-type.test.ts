/**
 * Tests for `no-raw-pointer-type`: comparing a `pointerType` to "touch" or
 * "mouse" (either side, any equality, a switch case) is refused; "pen",
 * other fields and the input-mode readers are left alone.
 */

import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";
import rule from "./no-raw-pointer-type";

const ruleTester = createRuleTester();

ruleTester.run("no-raw-pointer-type", rule, {
  valid: [
    `if (isFingerPointer(e.pointerType)) go();`,
    `if (isPhysicalTouch(e.pointerType)) go();`,
    `if (e.pointerType === "pen") go();`,
    `if (e.kind === "touch") go();`,
    `const init = { pointerType: "touch" };`,
    `switch (e.kind) { case "touch": break; }`,
  ],
  invalid: [
    {
      code: `if (e.pointerType === "touch") go();`,
      errors: [{ messageId: "raw" }],
    },
    {
      code: `if ("mouse" !== e.pointerType) go();`,
      errors: [{ messageId: "raw" }],
    },
    {
      code: `const t = native?.pointerType == "touch";`,
      errors: [{ messageId: "raw" }],
    },
    {
      code: `if (pointerType !== "mouse") go();`,
      errors: [{ messageId: "raw" }],
    },
    {
      code: `switch (e.pointerType) { case "touch": break; case "pen": break; }`,
      errors: [{ messageId: "raw" }],
    },
  ],
});
