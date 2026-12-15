/**
 * Tests for the `no-adhoc-disclosure-trigger` lint rule: a raw
 * `aria-expanded` (attribute, object key, setAttribute, ariaExpanded) and a
 * native `<details>` are rejected; a popup, a spread bag, and every read or
 * selector pass.
 */

import rule from "./no-adhoc-disclosure-trigger";
import { createRuleTester } from "@plugins/framework/plugins/tooling/plugins/lint/core/testing";

const ruleTester = createRuleTester({ jsx: true });

ruleTester.run("no-adhoc-disclosure-trigger", rule, {
  valid: [
    // The prescribed shapes: a bag spread from a fold primitive.
    { code: `const el = <button {...triggerProps}>x</button>;` },
    { code: `const el = <Row {...triggerControlProps} />;` },
    { code: `const el = <button {...fold.disclosure(key)} />;` },
    // A popup is not a fold.
    {
      code: `const el = <button aria-haspopup="menu" aria-expanded={open} />;`,
    },
    {
      code: `const el = <IconButton aria-haspopup="dialog" aria-expanded={open} />;`,
    },
    { code: `const el = <button aria-haspopup aria-expanded={open} />;` },
    {
      code: `const el = <button aria-haspopup={kind} aria-expanded={open} />;`,
    },
    {
      code: `const el = <input role="combobox" aria-expanded={items.length > 0} />;`,
    },
    {
      code: `const bag = { "aria-haspopup": "listbox", "aria-expanded": open };`,
    },
    { code: `const bag = { role: "combobox", "aria-expanded": open };` },
    // Tailwind variants, selectors and reads write no trigger.
    {
      code: `const el = <span className="group-aria-expanded/button:rotate-180 aria-expanded:bg-accent" />;`,
    },
    { code: `const css = '[aria-expanded="true"] { color: red }';` },
    { code: `const open = el.getAttribute("aria-expanded") === "true";` },
    { code: `const open = el.ariaExpanded === "true";` },
    { code: `const open = trigger["aria-expanded"];` },
    { code: `const { "aria-expanded": open, ...rest } = props;` },
    // Type members.
    { code: `interface Bag { "aria-expanded": boolean; onClick(): void }` },
    { code: `type Bag = { "aria-expanded"?: boolean };` },
    // A neighbouring attribute.
    { code: `const el = <button aria-controls={id} aria-pressed={on} />;` },
    { code: `el.setAttribute("aria-pressed", "true");` },
    // The word inside a string is a string.
    { code: `const html = '<details><summary>x</summary></details>';` },
  ],
  invalid: [
    // A raw attribute on a host.
    {
      code: `const el = <button aria-expanded={open} onClick={toggle} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // …and on a component, which forwards it (the deck card's shape).
    {
      code: `const el = <Button variant="ghost" aria-expanded={open} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `const el = <Foo.Bar aria-expanded />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // A false aria-haspopup is not a popup.
    {
      code: `const el = <button aria-haspopup={false} aria-expanded={open} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `const el = <button aria-haspopup="false" aria-expanded={open} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `const el = <button aria-haspopup={undefined} aria-expanded={open} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // Another role is not a combobox.
    {
      code: `const el = <div role="button" aria-expanded={open} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // A hand-built props bag, every key spelling.
    {
      code: `const bag = { "aria-expanded": open, onClick };`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `const bag = { ["aria-expanded"]: open };`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: "const bag = { [`aria-expanded`]: open };",
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `const el = <button {...{ "aria-expanded": open }} />;`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // An imperative scene.
    {
      code: `el.setAttribute("aria-expanded", String(open));`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: "el.setAttribute(`aria-expanded`, String(open));",
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `Object.assign(el, { ariaExpanded: String(open) });`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `el.toggleAttribute("aria-expanded", open);`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    {
      code: `el.ariaExpanded = String(open);`,
      errors: [{ messageId: "adhocTrigger" }],
    },
    // The browser's own disclosure.
    {
      code: `const el = <details><summary>More</summary>{body}</details>;`,
      errors: [{ messageId: "nativeDetails" }],
    },
  ],
});
