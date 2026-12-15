import type { ReactNode, Ref } from "react";
import {
  Collapsible,
  CollapsibleContent,
} from "@plugins/primitives/plugins/collapsible/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { SectionHeaderRow } from "@plugins/primitives/plugins/css/plugins/row/web";
import {
  cn,
  ControlSizeProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/**
 * The chrome a section wears — a closed pair, both painted here, so a stack's
 * sections are uniform whichever one their pane picked.
 *
 * - **`card`** (default) — a `Part.Card` (surface-parts): bordered, rounded,
 *   a leading chevron. The detail-pane look, where each section is an object
 *   of its own. Its distances, heights, radius and fills are the card's skin
 *   tokens (`ui/tokens/surface-parts`), never set here.
 * - **`inspector`** — a flat `<section>` closed by a 1px rule, its header a
 *   full-width row that fills on hover: the collapsed title is muted, the open
 *   one reads at full strength with its icon in the primary colour, and a quiet
 *   chevron sits at the row's far end (`SectionHeaderRow`'s
 *   `disclosure="end"`). For a
 *   side-panel inspector, where the sections are one continuous column and a
 *   card per section would box it into tiles. Its stack carries no gap and no
 *   inset: the rules divide it, and the headers' hover runs edge to edge.
 */
export type SectionCardVariant = "card" | "inspector";

/**
 * The header's one height: an `sm` control (what its `actions` are drawn at)
 * plus `py-sm` above and below, as a floor on the padded row (border-box) —
 * so a title-only header is exactly as tall as one holding a button, a chip
 * or a switch, in every app's density.
 */
const HEADER_HEIGHT =
  "py-sm min-h-[calc(var(--control-height-sm)+2*var(--space-sm))]";

export interface SectionCardProps {
  /** The chrome — see {@link SectionCardVariant}. Default `"card"`. */
  variant?: SectionCardVariant;
  /** The card's identity, and its click target: clicking it toggles the body. */
  title: string;
  /**
   * Leading icon, rendered between the chevron and the title. Pass the raw icon
   * element — the header row owns its size (`icon-auto`) and color.
   */
  icon?: ReactNode;
  /**
   * Header-right controls, laid out as a SIBLING of the title button (never a
   * nested interactive), so they keep their own click and stay reachable while
   * the card is collapsed. Rendered at `sm` control density — a header affordance
   * is chrome, not body content.
   */
  actions?: ReactNode;
  /** Controlled open state. Pair with `onOpenChange`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Uncontrolled initial state. Default: collapsed. Uncontrolled, the open
   *  state is kept per title (view state of the place: survives a reload). */
  defaultOpen?: boolean;
  /**
   * The card's outer element — for a host that scrolls a section into view
   * (`detail-sections`' reveal). Never needed to style or size it.
   */
  ref?: Ref<HTMLElement>;
  /**
   * The collapsible body. Unmounted while collapsed.
   *
   * **Omit it** for a card whose whole content is one line: with no body there
   * is nothing to expand, so the card renders as a single STATIC row — no
   * chevron, no toggle — with the line's content in `actions`. The disclosure
   * affordance is therefore derived, never declared: a chevron exists exactly
   * when a body exists, so a card that opens onto nothing is unrepresentable.
   */
  children?: ReactNode;
}

/**
 * A titled, collapsible card: a `Part.Card` (or, as an `inspector` section, a
 * flat frame around a `SectionHeaderRow` trigger and a `CollapsibleContent`
 * body). Collapsed, it is exactly one row — chevron,
 * icon, title, and whatever header actions the caller keeps reachable. With no
 * `children` it is that one row permanently, and drops the chevron with it.
 *
 * This is the sanctioned home for the "card whose title expands it" shape. It
 * exists so a stack of such cards is uniform BY CONSTRUCTION: the caller supplies
 * a title and a body, never the chrome, so no two cards can drift on padding,
 * radius, title typography, or chevron placement.
 *
 * The body is genuinely unmounted while collapsed (`CollapsibleContent`), so a
 * heavy panel costs nothing until opened. Anything that must keep running while
 * the card is shut (persistence, subscriptions) does not belong in the body —
 * lift it into a headless always-mounted component.
 */
export function SectionCard({ variant = "card", ...props }: SectionCardProps) {
  return variant === "inspector" ? (
    <InspectorSection {...props} />
  ) : (
    <CardSection {...props} />
  );
}

type SectionProps = Omit<SectionCardProps, "variant">;

/**
 * The `card` chrome: a `Part.Card`, which owns the box, the head and the
 * body's inset. What stays here is the open state: controlled by the caller,
 * or kept per title (view state of the place: it survives a reload).
 */
function CardSection(props: SectionProps) {
  const { title, icon, actions, ref, children } = props;
  if (children === undefined) {
    // One line, permanently: nothing to fold, so no chevron and no open state.
    return <Part.Card ref={ref} title={title} icon={icon} actions={actions} />;
  }
  return <FoldingCardSection {...props}>{children}</FoldingCardSection>;
}

function FoldingCardSection({
  title,
  icon,
  actions,
  open: controlledOpen,
  onOpenChange,
  defaultOpen,
  ref,
  children,
}: SectionProps) {
  // The card's own collapsible takes the options: one hook, so its head is
  // the trigger of the fold it draws.
  return (
    <Part.Card
      ref={ref}
      title={title}
      icon={icon}
      actions={actions}
      collapsible={{
        open: controlledOpen,
        onOpenChange,
        defaultOpen,
        keep: `section-card:${title}`,
      }}
    >
      {/* One box around a body this card did not write: a card's body lays its
          blocks out as a column with the card's rhythm between them, and a
          section's body (a slot contribution, any number of root nodes) is
          written as plain flow. */}
      <div>{children}</div>
    </Part.Card>
  );
}

/** The `inspector` chrome: a flat section closed by a rule. */
function InspectorSection({
  title,
  icon,
  actions,
  open,
  onOpenChange,
  defaultOpen,
  ref,
  children,
}: SectionProps) {
  // ONE header expression for both shapes, with `collapsible` DERIVED from the
  // body's presence — so the two can never drift into "a chevron over nothing"
  // or "a body with no way to open it".
  //
  // The row spreads the Collapsible context's trigger bag (state, region, toggle),
  // so the chevron, the aria wiring, and the actions-as-sibling split (no
  // nested <button>) all come for free.
  const header = (
    <SectionHeaderRow
      variant="title"
      // Square corners so the hover fill runs edge to edge, and a tighter
      // trailing pad so the header actions sit near the panel edge. Every
      // header is ONE height, whatever it holds: its line reserves an `sm`
      // control (what its `actions` are drawn at) under `py-sm` — so a row
      // with a button and a row with only its title cannot differ.
      className={cn(HEADER_HEIGHT, "rounded-none pl-lg pr-sm")}
      disclosure="end"
      collapsible={children !== undefined}
      actions={
        actions ? (
          <ControlSizeProvider size="sm">{actions}</ControlSizeProvider>
        ) : undefined
      }
    >
      {open && icon ? (
        // The open section's icon takes the primary colour: the column's one
        // mark of which sections are showing their body.
        <span className="contents text-primary-text">{icon}</span>
      ) : (
        icon
      )}
      {title}
    </SectionHeaderRow>
  );

  if (children === undefined) {
    // One line, permanently: no Collapsible at all, so there is no open state
    // to persist and no body to unmount.
    return (
      <section ref={ref} className="border-b border-border">
        {header}
      </section>
    );
  }

  return (
    <section ref={ref} className="border-b border-border">
      <Collapsible
        open={open}
        onOpenChange={onOpenChange}
        defaultOpen={defaultOpen}
        keep={`section-card:${title}`}
      >
        {header}
        {/* The body OPENS a region rather than merely padding: `part-inspector`
            applies the inset AND says it through the edge protocol, so a
            descendant that follows the edge (a DataView's bands, a DataTable's
            rows) knows the section already paid and adds nothing. Inline-only,
            so `pb-lg` stays. */}
        <CollapsibleContent className="part-inspector pb-lg">
          {children}
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
