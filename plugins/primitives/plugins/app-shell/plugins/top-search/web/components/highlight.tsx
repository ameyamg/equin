import type { ReactNode } from "react";

/**
 * `text` with each word of `query` found in it marked (`<mark>`, drawn by the
 * top search's `topSearchMark`), case-insensitively; the first match of each
 * word only, overlapping matches merged.
 */
export function Highlight({
  text,
  query,
}: {
  text: string;
  query: string;
}): ReactNode {
  const ranges = matchRanges(text, query);
  if (ranges.length === 0) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) out.push(text.slice(at, start));
    out.push(<mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** The [start, end) ranges of `text` the words of `query` match, sorted and
 *  merged. */
export function matchRanges(text: string, query: string): [number, number][] {
  const lower = text.toLowerCase();
  const found: [number, number][] = [];
  for (const word of query.toLowerCase().split(/\s+/)) {
    if (word === "") continue;
    const i = lower.indexOf(word);
    if (i >= 0) found.push([i, i + word.length]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged.at(-1);
    if (last !== undefined && r[0] <= last[1])
      last[1] = Math.max(last[1], r[1]);
    else merged.push([r[0], r[1]]);
  }
  return merged;
}
