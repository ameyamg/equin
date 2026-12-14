import { createContext, useContext, type ReactNode } from "react";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

const PrimaryActionLookContext = createContext(false);

/**
 * The look of a view's ONE primary action (a song's Play over a card's cover
 * or a list thumbnail): every `IconButton` inside is drawn as the round,
 * filled, raised `lg` button. The region that hosts the primary action wraps
 * it in this, so the action itself is a plain `IconButton` (icon, label,
 * handler) and cannot draw the round button differently per app — its
 * `variant` is overridden here, as its size is by the density.
 */
export function PrimaryActionLook({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return (
    <PrimaryActionLookContext.Provider value={true}>
      <ControlSizeProvider size="lg">{children}</ControlSizeProvider>
    </PrimaryActionLookContext.Provider>
  );
}

/** Is this button inside a {@link PrimaryActionLook}? */
export function usePrimaryActionLook(): boolean {
  return useContext(PrimaryActionLookContext);
}
