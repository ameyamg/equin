import { parseAsync, renderDocument, type HElement } from "docx-preview";

/**
 * A Word document as one static page, as docx-preview lays it out (pages on a
 * grey backdrop, Word's styles, numbering, headers and footers, images).
 *
 * Built in an inert document (`createHTMLDocument`): an element made there
 * loads nothing — not an image, not a font — so a document that names a URL
 * reaches no server while it is converted, whatever docx-preview sets on it.
 * Images and embedded fonts come out as `data:` URLs (`useBase64URL`), the
 * only kind the stranger's frame policy shows. An `altChunk` (HTML a document
 * carries inside) would be its own unsandboxed frame: not rendered.
 */
export async function docxToHtml(bytes: ArrayBuffer): Promise<string> {
  const inert = document.implementation.createHTMLDocument("");
  const options = {
    className: "docx",
    inWrapper: true,
    useBase64URL: true,
    renderAltChunks: false,
    renderComments: false,
    experimental: false,
    ignoreLastRenderedPageBreak: true,
    h: inertFactory(inert),
  };
  const parsed: unknown = await parseAsync(bytes, options);
  const nodes = await renderDocument(parsed, options);
  const styles: string[] = [];
  const body: string[] = [];
  for (const node of nodes) {
    // Comments docx-preview leaves between its style blocks carry nothing.
    if (!(node instanceof Element)) continue;
    (node.tagName === "STYLE" ? styles : body).push(node.outerHTML);
  }
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    ...styles,
    // After docx-preview's own: its wrapper centres pages with
    // `align-items: center`, which pushes a page wider than the pane off its
    // left edge, out of scroll reach. Auto margins centre without that.
    "<style>html,body{margin:0}body{background:#e8e8e8}",
    ".docx-wrapper{min-height:100vh;box-sizing:border-box;width:max-content;min-width:100%;align-items:flex-start;background:#e8e8e8}",
    ".docx-wrapper>section.docx{margin-left:auto;margin-right:auto}</style>",
    "</head><body>",
    ...body,
    "</body></html>",
  ].join("");
}

/**
 * docx-preview's own element factory (`h`), creating in `doc` instead of the
 * page's document.
 */
function inertFactory(doc: Document): (elem: HElement | Node | string) => Node {
  const h = (elem: HElement | Node | string): Node => {
    if (typeof elem === "string") return doc.createTextNode(elem);
    if (elem instanceof Node) return elem;
    const { ns, tagName, className, style, children, ...props } = elem;
    if (tagName === "#fragment") {
      const fragment = doc.createDocumentFragment();
      children?.forEach((c) => fragment.appendChild(h(c)));
      return fragment;
    }
    if (tagName === "#comment") {
      return doc.createComment(
        typeof children?.[0] === "string" ? children[0] : "",
      );
    }
    const result = ns
      ? doc.createElementNS(ns, tagName)
      : doc.createElement(tagName);
    if (className) result.setAttribute("class", className);
    if (typeof style === "string") result.setAttribute("style", style);
    else if (style) Object.assign((result as HTMLElement).style, style);
    for (const [key, value] of Object.entries(props)) {
      if (value !== undefined)
        (result as unknown as Record<string, unknown>)[key] = value;
    }
    children?.forEach((c) => result.appendChild(h(c)));
    return result;
  };
  return h;
}
