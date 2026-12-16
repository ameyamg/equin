/** Where a row is drawn at one end of the fold, relative to where it is laid out. */
export interface RowFrame {
  /** Vertical offset, px. */
  y: number;
  /** Bottom clip inset, px (negative clips nothing). Folding rows only. */
  clip?: number;
  /** Folding rows only. */
  opacity?: number;
}

export interface RowMotion {
  el: HTMLElement;
  from: RowFrame;
  to: RowFrame;
}

/**
 * The fold's motion: its rows', and how far whatever FOLLOWS the host (the
 * next section of a grouped list, a fold line under the rows) sits from its
 * place in the new layout at each end — up by every revealed run at the
 * start, up by every hidden run at the end. The host's box moves it (its
 * bottom margin), so the content below slides with the rows instead of
 * jumping when the hidden rows unmount, or when the revealed ones mount.
 */
export interface FoldPlan {
  rows: RowMotion[];
  /** Offset of what follows the host, px (≤ 0): at the start, at the end. */
  follow: { from: number; to: number };
  /**
   * Per row key read, the slide of a row that stays and sits right after it
   * (every run up to and including that row): what a row the renderer draws
   * only later in the fold — a window scrolled mid-fold — slides by, read
   * from the row before it (`slideAfter`).
   */
  after: ReadonlyMap<string, { from: number; to: number }>;
}

type Kind = "reveal" | "hide" | "stay";

/**
 * The fold's motion, read from the rows as they are laid out NOW — the
 * revealed rows in their place, the hidden ones still in theirs.
 *
 * Each run of consecutive revealed (or hidden) rows is ONE box growing from
 * nothing to its full height (or shrinking to nothing), the way a nested
 * `FoldMotion` box would: its rows stand still inside it and are uncovered
 * top-down, a bottom clip on each row standing in for the box's edge. Every
 * row moves with the runs above it: it starts where the old layout had it (up
 * by the revealed runs above) and ends where the new one does (up by the
 * hidden runs above). Offsets and clips are all linear in the tween's
 * progress, so one easing on every row keeps them in step.
 *
 * Rows are the host's elements carrying `data-row-fold` (their key), in
 * document order — its direct children, or inside a box that lays them out in
 * the same one column (a sticky stack's branch around a nested group); other
 * elements (a windowed body's spacers) are skipped. A row's share of a
 * run is its height plus the host's `row-gap` (a flex column's gap) — never
 * the distance to the next row, which a pinned sticky header misreports. Rows
 * whose path never comes within the fold's travel of the viewport are left
 * alone.
 */
export function planRowFold(
  host: HTMLElement,
  revealed: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
  viewportHeight: number,
): FoldPlan {
  const gap = parseFloat(getComputedStyle(host).rowGap) || 0;
  const rows: { el: HTMLElement; kind: Kind; top: number; height: number }[] =
    [];
  for (const child of host.querySelectorAll<HTMLElement>("[data-row-fold]")) {
    // A row of a fold host nested inside this one is that host's.
    if (child.closest("[data-row-fold-host]") !== host) continue;
    const key = child.dataset.rowFold!;
    const rect = child.getBoundingClientRect();
    rows.push({
      el: child,
      kind: revealed.has(key) ? "reveal" : hidden.has(key) ? "hide" : "stay",
      top: rect.top,
      height: rect.height + gap,
    });
  }

  const candidates: (RowMotion & { lo: number; hi: number })[] = [];
  const after = new Map<string, { from: number; to: number }>();
  const push = (row: (typeof rows)[number], from: RowFrame, to: RowFrame) => {
    candidates.push({
      el: row.el,
      from,
      to,
      lo: row.top + Math.min(from.y, to.y),
      hi: row.top + row.height + Math.max(from.y, to.y),
    });
  };
  // Heights of the revealed / hidden runs above the current row.
  let revealedAbove = 0;
  let hiddenAbove = 0;
  let i = 0;
  while (i < rows.length) {
    const kind = rows[i]!.kind;
    if (kind === "stay") {
      if (revealedAbove !== hiddenAbove)
        push(rows[i]!, { y: -revealedAbove }, { y: -hiddenAbove });
      after.set(rows[i]!.el.dataset.rowFold!, {
        from: -revealedAbove,
        to: -hiddenAbove,
      });
      i++;
      continue;
    }
    let end = i;
    let run = 0;
    while (end < rows.length && rows[end]!.kind === kind) {
      run += rows[end]!.height;
      end++;
    }
    let offset = 0;
    for (let k = i; k < end; k++) {
      const row = rows[k]!;
      // How far the row's bottom sits below the run's top: clipped by that
      // much the row is gone, by that much less the run's height it is whole.
      const bottom = offset + row.height;
      const shut = { clip: bottom, opacity: 0 };
      const open = { clip: bottom - run, opacity: 1 };
      push(
        row,
        { y: -revealedAbove, ...(kind === "reveal" ? shut : open) },
        { y: -hiddenAbove, ...(kind === "reveal" ? open : shut) },
      );
      offset = bottom;
    }
    if (kind === "reveal") revealedAbove += run;
    else hiddenAbove += run;
    for (let k = i; k < end; k++)
      after.set(rows[k]!.el.dataset.rowFold!, {
        from: -revealedAbove,
        to: -hiddenAbove,
      });
    i = end;
  }
  // A row whose path never crosses the viewport is left alone — counting
  // the scroller moving by up to the fold's whole travel meanwhile: a scroll
  // owner keeping what the reader pressed still writes the offset as the
  // rows slide, and brings rows into view that started off it (left alone,
  // they stood at their final place below rows still offset by the slide).
  const reach = Math.abs(revealedAbove - hiddenAbove);
  const out: RowMotion[] = [];
  for (const { el, from, to, lo, hi } of candidates)
    if (hi >= -reach && lo <= viewportHeight + reach)
      out.push({ el, from, to });
  return {
    rows: out,
    follow: { from: -revealedAbove, to: -hiddenAbove },
    after,
  };
}

/** One end of a row's motion as a Web Animations keyframe. */
export function rowKeyframe(frame: RowFrame): Keyframe {
  return {
    transform: `translateY(${frame.y}px)`,
    ...(frame.clip !== undefined && {
      clipPath: `inset(0px 0px ${frame.clip}px 0px)`,
    }),
    ...(frame.opacity !== undefined && { opacity: frame.opacity }),
  };
}
