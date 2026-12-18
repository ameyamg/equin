# Office file previews: Word, spreadsheets, PowerPoint (in-browser)

## Outcome (2026-12-18)

Only the Word renderer shipped. Spreadsheets were dropped: SheetJS's patched
release is CDN-only and `deps-npm:ranges` accepts registry ranges only (npm's
`xlsx` 0.18.5 has parse-time CVEs). PowerPoint was dropped: pptx-preview is
closed source. Both parked on the Parking page. The "Shared primitive" below
became `IsolatedDocument` + `ConvertedDocument` in `file-viewer/web`.

## Context

A mail attachment (or any file in Files / a checkout) that is a Word document,
a spreadsheet or a deck opens the file viewer's "No preview" with a Download
(task-1797546177-pbmhwq, after eeb05b4832 made every attachment open in the
pane). The user picked in-browser renderers: **docx-preview** (Word),
**SheetJS** (spreadsheets), **pptx-preview** (PowerPoint, accepted as lower
fidelity). No server dependency, works on every composition, nothing leaves the
machine.

The viewer is already built for this: a renderer is a sub-plugin of
`plugins/primitives/plugins/file-viewer/plugins/` contributing
`FileViewer.Renderer({ id, label, supports, component })`; `supports` matches a
`FileFormat` (extensions + content types) with `isFileOfFormat`; the component
reads bytes with `useFileBytes(file)` (`infra/paths/file-systems/web`). Mail,
Files and the conversation file-peek pick the new renderers up with no change.

## Safety model (the one real design point)

A mail attachment is a stranger's file (`contentTrust(file) === "untrusted"`).
The three libraries all turn the file into **DOM in the app's document**, which
must not be shown there: the document's CSS would leak into the app, and any
URL it names (a linked image) would be fetched from the app's origin.

So every renderer follows one pipeline:

1. **Convert off-screen** — the library renders into a detached container; images
   as `data:` URLs (docx-preview `useBase64URL: true`; pptx-preview / SheetJS
   checked the same way); canvases (pptx charts) turned into `<img src=data:…>`.
2. **Serialize** the container to an HTML string.
3. **Show it in the sandboxed frame** the HTML renderer already uses: an
   opaque-origin `srcdoc` `InlineFrame` under the preview CSP. Converted output
   is static, so it **always** runs under the untrusted policy (no script, nothing
   fetched; only inline styles, `data:` images and fonts), whatever the file's
   trust — a docx needs no script to be read.

Step 1 must not fetch either: before relying on it, verify per library
(network log on a fixture that links an external image) that conversion makes
no request; if a library sets a remote `src` on an element of the live
document, render it into `document.implementation.createHTMLDocument()` (an
inert document loads nothing) instead.

### Shared primitive

Move `isolateHtml` / `frameAllowances` out of `file-viewer/plugins/html/web/internal/isolate.ts`
into the file-viewer itself and export one component from `file-viewer/web`:

```ts
/** Static HTML a renderer produced, in the sandboxed preview frame. */
export function IsolatedDocument(props: {
  html: string; trust: ContentTrust; title: string; className?: string;
}): ReactNode
```

The HTML renderer becomes a caller of it (`trust` = the file's); the office
renderers pass `"untrusted"`. `isolate.test.ts` moves with it.

## Renderers (three sub-plugins)

All three: `supports` → `"native"` on their `FileFormat`; component =
`lazyComponent(() => import("./…-impl"))` (`primitives/lazy-component/web`, as
`map/google` does) so the library is fetched only when a preview mounts, never
in the boot wave; loading / unavailable / error states as `HtmlView` does
(`PaneMessage` + `Loading` / `Placeholder`, `fileBytesUnavailableMessage`); a
library that throws on a corrupt file shows "Couldn't read this document"
(the error kept in the message, never swallowed) — the Download stays in the
pane header.

| Plugin | Formats (ext / content type) | Library | Output |
|---|---|---|---|
| `file-viewer/plugins/word` — label "Document" | docx, docm, dotx / `…wordprocessingml.document`, `…template`, `application/vnd.ms-word.document.macroEnabled.12` | `docx-preview` (`renderAsync(bytes, body, style, { useBase64URL: true, inWrapper: true, ignoreLastRenderedPageBreak: true })`) | paged document on a grey backdrop, as Word draws it |
| `file-viewer/plugins/spreadsheet` — label "Sheet" | xlsx, xlsm, xls, ods, csv, tsv / their content types | SheetJS (`read(bytes, { dense: true })`, `utils.sheet_to_html` per sheet) | one table per sheet, sheet names as a tab row (`ToggleChip`s) in our chrome above the frame; a small stylesheet in the frame (grid lines, sticky header row, monospace-free tabular numbers) |
| `file-viewer/plugins/presentation` — label "Slides" | pptx, ppsx, potx / `…presentationml.presentation`, `…slideshow` | `pptx-preview` (`init(container, { width, height })`, `preview(bytes)`) | slides stacked vertically, scaled to the pane width |

- **csv/tsv**: today they fall to the code listing (`fallback`); the sheet
  renderer offers them `native`, so the Sheet tab comes first and Code stays a
  tab.
- **Big sheets**: SheetJS parses the whole workbook, but the frame renders at
  most **5 000 rows × 200 columns per sheet**, saying so above the table
  ("Showing the first 5 000 of 48 210 rows — Download for the rest"). A
  declared bound, not a silent cut. (Virtualising inside the frame is a later
  task if real attachments hit it.)
- **Legacy `.doc` / `.ppt`**: no renderer — still "No preview" + Download.

## Dependencies

Each in its own plugin's `package.json` (as `stats` declares `recharts`):

- `docx-preview` (npm; pulls `jszip`).
- `xlsx` from SheetJS's own CDN tarball (`https://cdn.sheetjs.com/xlsx-0.20.x/xlsx-0.20.x.tgz`):
  the npm `xlsx` package is frozen at 0.18.5 with known CVEs (prototype
  pollution, ReDoS). If the build's dependency rules refuse a tarball URL,
  stop and ask (fallback: ExcelJS, xlsx-only).
- `pptx-preview` (npm). Check its licence and its bundled deps (echarts for
  charts) at install; if it ships a large chart engine, still fine — lazily loaded.

## Files

- `plugins/primitives/plugins/file-viewer/web/components/isolated-document.tsx` (new) + `web/internal/isolate.ts` (moved) + export in `web/index.ts`.
- `plugins/primitives/plugins/file-viewer/plugins/html/web/components/html-view.tsx` — use `IsolatedDocument`.
- New: `plugins/primitives/plugins/file-viewer/plugins/{word,spreadsheet,presentation}/` — each `package.json`, `web/index.ts`, `web/internal/supports.ts` (+ `supports.test.ts`), `web/components/<x>-view.tsx` (lazy shell) and `<x>-impl.tsx`.
- `plugins/primitives/plugins/file-viewer/CLAUDE.md` — list the new renderers and the "converted output is always shown untrusted" rule.
- `plugins/apps/plugins/mail/plugins/reader/CLAUDE.md` — its "such as a Word document, shown as No preview" example becomes `.doc`.

## Verification

- `./equin test` on file-viewer (supports per format, incl. a nameless part
  declared by content type; `isolateHtml` tests after the move; the sheet bound
  as a pure function).
- Fixtures under `file-viewer/plugins/*/e2e/fixtures/` (a docx with an image,
  a table and an **externally linked** image; a 2-sheet xlsx with merged cells;
  a pptx with a chart) and one e2e `file-viewer/e2e/office-previews.ts` opening
  each from the checkout file system in the Files app: the right tab is first,
  the frame shows content, **no network request leaves during conversion**
  (`browser_network`), screenshots for review.
- On the worktree build: the user's mail thread
  (`/mail/thread/thread-1a260ab9bd565d57/attachment/…/1`) shows the Word
  document; `register_before_after` for the user.
- `./equin check`.
