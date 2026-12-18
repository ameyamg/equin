/**
 * The whole shell's digest — every file, the popup's included — as the build
 * wrote it into `shell-digest.txt`: what the popup reports as the shell it
 * runs (its trace, the open it records, which Settings compares with the
 * served digest).
 *
 * The popup's alone: a part outside the popup carrying it would change with
 * every popup change, and reload the extension for it. The build refuses any
 * other bundle that pulls this module in (`cli/internal/stamp-shell.ts`).
 */
declare const __SHELL_DIGEST__: string;

export const SHELL_DIGEST = __SHELL_DIGEST__;
