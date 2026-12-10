import { z } from "zod";

export interface BrowserCallBody {
  code: string;
  lang: "javascript" | null;
}

export interface BrowserCallView {
  summary: string;
  /** What the agent said the action is for (Chrome's `action_summary`). */
  purpose?: string;
  /** The page the call goes to, when it is a web address: an Open link. */
  url?: string;
  body?: BrowserCallBody;
}

/**
 * A browser_* call's input, as its card reads it: an object, every field read
 * for itself by the tool's row below — one schema for the finished and the
 * still-streaming input alike.
 */
export const BrowserCallInputSchema = z.record(z.string(), z.unknown());
export type BrowserCallInput = z.infer<typeof BrowserCallInputSchema>;

/** Readers of one field of a call's input, each tolerating a missing, mistyped or cut-short value. */

export function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

export function num(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}

export function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .find((l) => l.trim() !== "")
      ?.trim() ?? ""
  );
}

export function pair(v: unknown): string | undefined {
  return Array.isArray(v) && v.length === 2 ? `${v[0]}, ${v[1]}` : undefined;
}

/** `url` when it is an absolute http(s) address (not `back`, not `/agents`). */
export function webUrl(url: unknown): string | undefined {
  return typeof url === "string" && /^https?:\/\/[^\s]+$/.test(url)
    ? url
    : undefined;
}
