import type { ComponentType } from "react";
import type { Hint } from "@plugins/hints/core";
import { useHintAnchor, useHintMoment } from "@plugins/hints/web";
import type { IdPresenter } from "@plugins/ids/web";
import type { PaneTarget } from "@plugins/primitives/plugins/pane/web";
import { PaneChip } from "@plugins/primitives/plugins/pane/plugins/pane-chip/web";
import type { Hook } from "@plugins/framework/plugins/hook-value/core";
import { LinkChip } from "@plugins/primitives/plugins/css/plugins/link-chip/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useReadsHeld } from "@plugins/network/plugins/live/plugins/live-state/web";
import { splitIdChipToken } from "../../core";
import type { IdChipQualifier } from "../internal/id-chip";

/**
 * The chip of every id kind: the referent's title, led by the kind's icon,
 * opening its pane through `PaneChip` (a column beside the surface holding the
 * text, marked current while open, a second click closes it, ⌘/middle-click
 * opens the pane on its own in a new browser tab). A family changes only how
 * a found referent LOOKS — its `leading`, `label` and `trailing`
 * (`IdReferentLook`) — never how the chip behaves.
 *
 * - **loading** — the same chip, inert and `aria-busy`, holding the id as
 *   written: not-known-yet is a state, drawn as one, so the chip does not
 *   appear later out of plain text. In a list row off screen its read is
 *   HELD (live-state's `RowReadScope`: nothing is asked until the row scrolls
 *   on screen), so it is the same inert chip but NOT `aria-busy` — nothing is
 *   loading, and a page whose off-screen rows hold chips is not a page still
 *   loading (a capture's readiness wait counted 12 such chips for 60 s).
 * - **missing / failed** — the id exactly as written, unstyled: a chip that
 *   opens nothing is worse than the text the model wrote.
 *
 * With a `qualifier`, a token written with one (`proto-…?pane=floating`)
 * opens the qualifier's pane and reads `<title> · <qualifier label>`; the id
 * alone is the plain chip.
 *
 * With a `hint`, every resolved chip anchors and requests it (the newest
 * rendered chip wins the anchor), so it shows on the first one the user meets.
 *
 * Built once per presenter (at the family's module eval), so the component's
 * identity is a module constant.
 */
export function genericIdChip(
  presenter: IdPresenter,
  hint?: Hint,
  qualifier?: IdChipQualifier,
): ComponentType<{ content: string; attrs: Record<string, string> }> {
  const { useReferent, icon, kind } = presenter;
  // Chosen once per chip family (a module constant), so every render of the
  // chip calls the same hook — and the React Compiler compiles it.
  const useTarget: Hook<(id: string, written: string) => PaneTarget> =
    qualifier?.usePane ?? presenter.usePane;
  function GenericIdChip({ content }: { content: string }) {
    const written = content.trim();
    const { id, qualifier: rest } = splitIdChipToken(kind, written);
    const referent = useReferent(id);
    const target = useTarget(id, rest);
    const anchorRef = useHintAnchor(hint?.anchor);
    useHintMoment(hint, referent.status === "found");
    const held = useReadsHeld();
    const kindIcon = icon ? <Icon icon={icon} /> : undefined;
    if (referent.status === "loading") {
      return (
        <LinkChip leading={kindIcon} mono aria-busy={held ? undefined : true}>
          {written}
        </LinkChip>
      );
    }
    if (referent.status !== "found") return <>{written}</>;
    const suffix =
      qualifier !== undefined && rest !== ""
        ? ` · ${qualifier.label(rest)}`
        : "";
    const title = `${referent.title}${suffix}`;
    return (
      <PaneChip
        ref={anchorRef}
        target={target}
        tooltip={`${title} · ${id}`}
        leading={referent.leading ?? kindIcon}
      >
        {referent.label === undefined ? (
          title
        ) : (
          <>
            {referent.label}
            {suffix}
          </>
        )}
        {referent.trailing}
      </PaneChip>
    );
  }
  GenericIdChip.displayName = `IdChip(${presenter.kind.prefix})`;
  return GenericIdChip;
}
