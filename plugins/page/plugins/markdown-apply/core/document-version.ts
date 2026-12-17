// The version of a read: what `read_page`'s `<page-meta version="…">` states,
// and what a whole-content write names to say which read it is based on.
//
// It is a digest of the ROOT and of the document the read returned (banner
// included, header excluded), so it changes whenever anything that read would
// show changes — a block written by anyone, a read-only attribute moving — and
// two reads of different roots never share one, even when both are empty.
//
// Emit and compare through this ONE function: the read computes it off the
// document it is about to return, and a writer recomputes it off a fresh read
// with the same options (redaction, reader). If the two ever hashed different
// bytes, every write naming a version would be refused as stale.

import { hashHex } from "@plugins/packages/plugins/string-hash/core";

/** `v` + 12 hex chars of {@link hashHex} over `rootId` and `document`. */
export function documentVersion(rootId: string, document: string): string {
  return `v${hashHex(`${rootId}\n${document}`).slice(0, 12)}`;
}
