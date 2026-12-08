import {
  asNamespace,
  namespaceParts,
} from "@plugins/infra/plugins/namespace/core";

/**
 * The checkout a backend's namespace is served from — what an account window
 * is scoped to (an agent checkout is named after its attempt): the second half
 * of `<composition>.<checkout>`, or the lone label itself (the main
 * composition on that checkout; a composition served from the main checkout
 * reads as a checkout of its own name, which no window names).
 */
export function checkoutOfNamespace(namespace: string): string {
  const parts = namespaceParts(asNamespace(namespace));
  return parts.kind === "pair" ? parts.checkout : parts.label;
}
