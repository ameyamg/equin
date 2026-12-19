/** The row ↑ / ↓ moves to among `count` rows, wrapping at both ends. */
export function stepActive(
  active: number,
  count: number,
  direction: "up" | "down",
): number {
  if (count === 0) return 0;
  return direction === "down"
    ? (active + 1) % count
    : (active + count - 1) % count;
}
