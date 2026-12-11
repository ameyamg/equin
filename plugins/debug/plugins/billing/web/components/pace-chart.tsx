import type { ReactElement } from "react";
import { num } from "../internal/present";

const W = 320;
const H = 90;

/**
 * Cumulative use through the period against its cap (dotted), with the pace
 * to the reset dashed — warning-toned once it passes the cap. equin keeps one
 * count per period, so the line joins the period's start to now: the shape
 * between is not known, and the chart does not invent it.
 */
export function PaceChart({
  used,
  limit,
  unit,
  start,
  now,
  resetsAt,
  pace,
}: {
  used: number;
  limit: number;
  unit: string;
  start: Date;
  now: Date;
  resetsAt: Date;
  pace: number | null;
}): ReactElement {
  const top = Math.max(limit, pace ?? 0, used) * 1.08;
  const span = resetsAt.getTime() - start.getTime();
  const x = (t: Date) => ((t.getTime() - start.getTime()) / span) * W;
  const y = (v: number) => H - (v / top) * H;
  const xn = x(now);
  const yn = y(used);
  const over = pace !== null && pace > limit;
  return (
    <svg
      role="img"
      aria-label={`${num(used)} of ${num(limit)} ${unit} used so far${pace === null ? "" : `, on pace for ${num(pace)} by the reset`}`}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="block h-24 w-full"
    >
      <line
        x1={0}
        x2={W}
        y1={y(limit)}
        y2={y(limit)}
        className="stroke-muted-foreground"
        strokeDasharray="2 3"
        vectorEffect="non-scaling-stroke"
      >
        <title>{`Cap: ${num(limit)} ${unit}`}</title>
      </line>
      <polygon
        points={`0,${H} ${xn},${yn} ${xn},${H}`}
        className="fill-primary/20"
      />
      <line
        x1={0}
        y1={H}
        x2={xn}
        y2={yn}
        className="stroke-primary"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      >
        <title>{`${num(used)} ${unit} so far`}</title>
      </line>
      {pace !== null && (
        <line
          x1={xn}
          y1={yn}
          x2={W}
          y2={y(pace)}
          className={over ? "stroke-warning" : "stroke-faint-foreground"}
          strokeWidth={2}
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        >
          <title>{`On pace for ${num(pace)} ${unit} by the reset`}</title>
        </line>
      )}
    </svg>
  );
}
