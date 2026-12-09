import { useEffect, useMemo, useState } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { mailUpcoming } from "@plugins/apps/plugins/mail/plugins/sorting/core";

/** The start of the browser's day, moved on at each midnight (a timer to the next one, never a tick). */
export function useToday(): number {
  const start = () => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  const [today, setToday] = useState(start);
  useEffect(() => {
    const next = new Date(today);
    next.setDate(next.getDate() + 1);
    const id = setTimeout(() => setToday(start()), next.getTime() - Date.now());
    return () => clearTimeout(id);
  }, [today]);
  return today;
}

/**
 * Upcoming's count beside its view in the sidebar (the prototype counts all
 * its rows): the dated things from today on — what its view lists (its
 * locked rule "on or after Today"). Undefined while not known, and for none.
 */
export function useUpcomingCount(): number | undefined {
  const read = useLive(mailUpcoming);
  const today = useToday();
  return useMemo(
    () =>
      foldResource(read, {
        loading: () => undefined,
        // The view itself says why its read failed; the sidebar counts nothing.
        error: () => undefined,
        ready: (rows) => {
          const n = rows.filter((r) => r.when.getTime() >= today).length;
          return n === 0 ? undefined : n;
        },
      }),
    [read, today],
  );
}
