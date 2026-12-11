import {
  CONVERSATION_TRAILER,
  PUSH_TRAILER,
  firstTrailerValue,
  trailerPlaceholder,
} from "@plugins/infra/plugins/git/plugins/commit-trailers/core";

// The pure half of reading the history: the `git log` format asked for and
// the parse of its output.

/** One commit as every series reads it: when, and which push / conversation. */
export interface CommitHeader {
  sha: string;
  iso: string;
  pushId: string | null;
  conversationId: string | null;
}

/** A commit with its line stats (`git log --numstat`). */
export interface CommitInfo extends CommitHeader {
  added: number;
  removed: number;
  byExt: Record<string, { added: number; removed: number }>;
}

/** The `--format` every read asks for: `parseLog` reads exactly it. */
// A trailer carried twice (under its old and new key) prints both values,
// joined by a record separator; the first one is read.
export const LOG_FORMAT = `--format=__C__%H\x1f%cI\x1f${trailerPlaceholder(PUSH_TRAILER, { separator: "%x1e" })}\x1f${trailerPlaceholder(CONVERSATION_TRAILER, { separator: "%x1e" })}`;

interface ParsedChunk {
  header: CommitHeader;
  /** The numstat lines after the header (empty without `--numstat`). */
  statLines: string[];
}

function parseChunks(text: string): ParsedChunk[] {
  // Split on __C__ markers — each chunk is one commit's header + numstat.
  // Trailer values append newlines, so the \x1f-delimited header may span
  // multiple lines; splitting on __C__ captures the full record.
  return text
    .split("__C__")
    .filter(Boolean)
    .map((chunk) => {
      const fields = chunk.split("\x1f");
      const restLines = (fields[3] ?? "").split("\n");
      return {
        header: {
          sha: (fields[0] ?? "").trim(),
          iso: (fields[1] ?? "").trim(),
          pushId: firstTrailerValue(fields[2] ?? "", "\x1e"),
          conversationId: firstTrailerValue(restLines[0] ?? "", "\x1e"),
        },
        statLines: restLines.slice(1),
      };
    });
}

/** The commits of a `git log LOG_FORMAT` (no `--numstat`), in output order. */
export function parseHeaders(text: string): CommitHeader[] {
  return parseChunks(text).map((c) => c.header);
}

/** One file a commit changed, as `git log --numstat` prints it. */
export interface FileStat {
  path: string;
  added: number;
  removed: number;
}

/** A commit's sha and the files it changed. */
export interface CommitFiles {
  sha: string;
  files: FileStat[];
}

/** The commits of a `git log LOG_FORMAT --numstat`, each with its files, in output order. */
export function parseNumstatFiles(text: string): CommitFiles[] {
  return parseChunks(text).map(({ header, statLines }) => {
    const files: FileStat[] = [];
    for (const line of statLines) {
      if (!line.trim()) continue;
      const parts = line.split("\t");
      if (parts.length < 3) continue;
      // A binary file prints `-`: it counts no lines.
      const added = parts[0] === "-" ? 0 : parseInt(parts[0]!, 10) || 0;
      const removed = parts[1] === "-" ? 0 : parseInt(parts[1]!, 10) || 0;
      // A path holding a tab is the rest of the line.
      const path = parts.slice(2).join("\t");
      files.push({ path, added, removed });
    }
    return { sha: header.sha, files };
  });
}
