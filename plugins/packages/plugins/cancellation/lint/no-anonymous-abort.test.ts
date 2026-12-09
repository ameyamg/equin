/**
 * Tests for `no-anonymous-abort`: a `new AbortController()` in browser code is
 * reported in code the page runs (`web/`, `core/`); elsewhere it is not.
 */

import rule from "./no-anonymous-abort";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester();

const WEB = "/repo/plugins/foo/web/internal/a.ts";
const SERVER = "/repo/plugins/foo/server/internal/a.ts";
const CORE = "/repo/plugins/foo/core/internal/a.ts";
const TSX = "/repo/plugins/foo/web/components/a.tsx";
const err = [{ messageId: "anonymousAbort" as const }];

ruleTester.run("no-anonymous-abort", rule, {
  valid: [
    { code: `const c = createCancellation("watch");`, filename: WEB },
    { code: `const c = new AbortController();`, filename: SERVER },
    { code: `const t = new Thing();`, filename: WEB },
  ],
  invalid: [
    { code: `const c = new AbortController();`, filename: WEB, errors: err },
    {
      code: `const c = new globalThis.AbortController();`,
      filename: WEB,
      errors: err,
    },
    { code: `const c = new AbortController();`, filename: CORE, errors: err },
    { code: `const c = new AbortController();`, filename: TSX, errors: err },
  ],
});
