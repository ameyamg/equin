import {
  type FileFormat,
  isFileOfFormat,
} from "@plugins/primitives/plugins/file-viewer/core";
import type { FileSource } from "@plugins/infra/plugins/paths/plugins/file-systems/core";

/**
 * Word's Office Open XML documents: `.docx`, the macro-enabled `.docm` and
 * the template `.dotx`, or a part declared as one (a mail attachment named
 * by its type only). The binary `.doc` of Word 97–2003 is not one.
 */
const WORD: FileFormat = {
  extensions: new Set(["docx", "docm", "dotx"]),
  contentTypes: new Set([
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.template",
    "application/vnd.ms-word.document.macroenabled.12",
  ]),
};

export function supportsWord(file: FileSource): "native" | false {
  return isFileOfFormat(file, WORD) ? "native" : false;
}
