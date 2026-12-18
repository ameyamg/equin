import {
  ConvertedDocument,
  type FileRendererProps,
} from "@plugins/primitives/plugins/file-viewer/web";
import { docxToHtml } from "../internal/docx-to-html";

/** A Word document laid out as pages, in the isolated preview frame. */
export function WordViewImpl({ file }: FileRendererProps) {
  return <ConvertedDocument file={file} convert={docxToHtml} />;
}
