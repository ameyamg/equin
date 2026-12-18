import { Halo } from "@plugins/primitives/plugins/css/plugins/halo/web";
import { StatusDot } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { HealthLevel } from "../../core";
import { DOT_HALO_CLASS, dotTone } from "../internal/tone";

/**
 * The report's dot: painted by its level's tone (`dotTone` — an `info` row
 * transitioning is `live`), pulsing while not known yet or while
 * transitioning. Its diameter is the ambient `ControlSize`, like every
 * `StatusDot` — the region it sits in decides it. `halo` rings it in its own
 * tone (the action bar's dot): a 3px `<Halo>` whose room is held even while
 * the level is not known yet (the ring is then transparent), so the dot does
 * not move when the first verdict lands.
 */
export function HealthDot({
  level,
  pulsing,
  halo = false,
}: {
  level: HealthLevel;
  pulsing: boolean;
  halo?: boolean;
}) {
  // `pulsing` is "not known yet or transitioning"; an `unknown` level is the
  // former, so for any other level it means transitioning.
  const tone = dotTone(level, pulsing && level !== "unknown");
  const pulse = pulsing && "animate-pulse";
  const dot = <StatusDot tone={tone} className={cn(pulse)} />;
  if (!halo) return dot;
  return (
    <Halo
      spread={3}
      ringClassName={cn(
        level === "unknown" ? "outline-transparent" : DOT_HALO_CLASS[tone],
        pulse,
      )}
    >
      {dot}
    </Halo>
  );
}
