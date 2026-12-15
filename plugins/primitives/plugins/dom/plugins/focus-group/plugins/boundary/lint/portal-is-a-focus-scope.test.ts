import rule from "./portal-is-a-focus-scope";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("portal-is-a-focus-scope", rule, {
  valid: [
    `import { createPortal } from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";`,
    `import { flushSync } from "react-dom";`,
    `const a = <P.Portal container={c}><FocusBoundary><Popup /></FocusBoundary></P.Portal>;`,
    `const a = <P.Portal container={c}>
       {/* a comment */}
       <FocusBoundary>{children}</FocusBoundary>
     </P.Portal>;`,
    // A Portal that is not base-ui's (no import from it) is not judged.
    `const a = <Portal>{children}</Portal>;`,
    `import { FloatingPortal } from "@base-ui/react/floating"; const a = <FloatingPortal><FocusBoundary>{x}</FocusBoundary></FloatingPortal>;`,
    // JSX children win over a spread's \`children\`.
    `const a = <P.Portal {...props}><FocusBoundary>{children}</FocusBoundary></P.Portal>;`,
  ],
  invalid: [
    {
      code: `import { createPortal } from "react-dom";`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `import { createPortal as cp, flushSync } from "react-dom";`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `import ReactDOM from "react-dom"; ReactDOM.createPortal(a, b);`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `import * as RD from "react-dom"; RD.createPortal(a, b);`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `import RD from "react-dom"; const { createPortal } = RD;`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `export { createPortal } from "react-dom";`,
      errors: [{ messageId: "rawCreatePortal" }],
    },
    {
      code: `const a = <P.Portal container={c}><Popup /></P.Portal>;`,
      errors: [{ messageId: "unscopedPortal" }],
    },
    {
      code: `const a = <P.Portal {...props} />;`,
      errors: [{ messageId: "unscopedPortal" }],
    },
    {
      code: `const a = <P.Portal><Backdrop /><FocusBoundary>{x}</FocusBoundary></P.Portal>;`,
      errors: [{ messageId: "unscopedPortal" }],
    },
    {
      code: `import { FloatingPortal as Portal } from "@base-ui/react/floating"; const a = <Portal>{x}</Portal>;`,
      errors: [{ messageId: "unscopedPortal" }],
    },
  ],
});
