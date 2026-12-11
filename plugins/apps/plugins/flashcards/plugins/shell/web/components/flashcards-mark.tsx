import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/**
 * The prototype's brand mark (`.brand-mark`): a 26px dark card with 8px
 * corners, a persimmon card (inset 6px, 3px corners) lifted 3px up and right
 * on it. Fixed colours — it is the app's identity, drawn the same in the rail
 * and the launcher whatever theme paints around it. The app's brand mark
 * (`Apps.App` `mark`), sized by the launcher that draws it.
 */
export function FlashcardsMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 26 26"
      aria-hidden="true"
      className={cn(rigidClass(), className)}
    >
      <rect width="26" height="26" rx="8" fill="#1c1a17" />
      <rect x="9" y="3" width="14" height="14" rx="3" fill="#e4572e" />
    </svg>
  );
}
