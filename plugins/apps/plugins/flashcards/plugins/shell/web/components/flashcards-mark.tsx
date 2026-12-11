import {
  Placed,
  pct,
} from "@plugins/primitives/plugins/css/plugins/coords/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/**
 * The prototype's brand mark (`.brand-mark`, 20px): a card in the theme's
 * ink (6px corners — cream on the dark theme, near-black on the light one)
 * with the persimmon card (the theme's primary; inset 4.6px, 2.3px corners)
 * lifted 2.3px up and right on it — as fractions of the mark, so it scales
 * with the box the launcher gives it. The app's brand mark (`Apps.App`
 * `mark`): the launcher draws it inside the app's own theme boundary wherever
 * it sits (the header, the floating launcher in the chrome), so it takes the
 * app's theme.
 * Two painted boxes, as the mock builds it, so the compare reads its paint.
 */
export function FlashcardsMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      // eslint-disable-next-line radius/no-adhoc-radius -- a logo's fixed geometry: corners that are the mark's own proportion (30% of it), never the theme's radius scale
      className={cn(
        rigidClass(),
        "relative inline-block rounded-[30%] bg-foreground",
        className,
      )}
    >
      <Placed
        as="span"
        x={{ start: pct(0.345), size: pct(0.54) }}
        y={{ start: pct(0.115), size: pct(0.54) }}
        // eslint-disable-next-line radius/no-adhoc-radius -- the mark's inner card: 2.3px of its 10.8px, its own proportion, never the theme's radius scale
        className="rounded-[21%] bg-primary"
      />
    </span>
  );
}
