import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { join } from "node:path";
import type { Check } from "@plugins/framework/plugins/tooling/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
// Own plugin, so relative.
import { STANDING_RESPONSE_HEADER } from "../core/standing";
import {
  RETIRE_NOTICE_HEADER,
  RETIRE_NOTICE_PATH,
} from "../core/retire-notice";

const GATEWAY_FILE = "gateway/standing.go";

/** `const standingHeader = "<name>"` — the Go constant's declaration. */
const GO_CONSTANT = /\bstandingHeader\s*=\s*"([^"]+)"/;

/**
 * The standing mark is written by a backend (TypeScript) and read by the
 * gateway (Go), and Go cannot import the TypeScript constant. A drift is
 * silent: the gateway would wait on every standing stream at each hot restart
 * (30 s, every main switch) and pass the mark on to the client. Header names
 * are case-insensitive, so the two spellings are compared that way.
 */
const gatewayInSyncCheck: Check = {
  id: "http-router:gateway-in-sync",
  description:
    "The gateway's standing-response header (standingHeader in gateway/standing.go) must name the header backends mark a standing response with (STANDING_RESPONSE_HEADER in framework/http-router/core)",
  async run() {
    const root = await getWorktreeRoot();
    const text = await readFile(join(root, GATEWAY_FILE), "utf8");
    const go = GO_CONSTANT.exec(text)?.[1];
    if (go?.toLowerCase() === STANDING_RESPONSE_HEADER.toLowerCase()) {
      return { ok: true };
    }
    return {
      ok: false,
      message:
        go === undefined
          ? `${GATEWAY_FILE} declares no \`standingHeader = "…"\` constant`
          : `the gateway's standingHeader is "${go}" but STANDING_RESPONSE_HEADER is "${STANDING_RESPONSE_HEADER}"`,
      hint: `Make ${GATEWAY_FILE}'s standingHeader and STANDING_RESPONSE_HEADER (plugins/framework/plugins/http-router/core/standing.ts) agree — otherwise every hot restart waits out the standing streams.`,
    };
  },
};

const RETIRE_FILE = "gateway/retire_notice.go";
const GO_RETIRE_HEADER = /\bretireNoticeHeader\s*=\s*"([^"]+)"/;
const GO_RETIRE_PATH = /\bretireNoticePath\s*=\s*"([^"]+)"/;

/**
 * The retire notice is sent by the gateway (Go) and read by every backend
 * (TypeScript). A drift is silent: the backend answers the notice 404 (read as
 * an older backend), never learns it was swapped out, and every long tool call
 * holds the old backend the drain's full 30 s again.
 */
const retireNoticeInSyncCheck: Check = {
  id: "http-router:retire-notice-in-sync",
  description:
    "The gateway's retire notice (retireNoticeHeader / retireNoticePath in gateway/retire_notice.go) must be the one backends read (RETIRE_NOTICE_HEADER / RETIRE_NOTICE_PATH in framework/http-router/core)",
  async run() {
    const root = await getWorktreeRoot();
    const text = await readFile(join(root, RETIRE_FILE), "utf8");
    const header = GO_RETIRE_HEADER.exec(text)?.[1];
    const path = GO_RETIRE_PATH.exec(text)?.[1];
    const problems: string[] = [];
    if (header?.toLowerCase() !== RETIRE_NOTICE_HEADER.toLowerCase())
      problems.push(
        header === undefined
          ? `${RETIRE_FILE} declares no \`retireNoticeHeader = "…"\``
          : `the gateway's retireNoticeHeader is "${header}" but RETIRE_NOTICE_HEADER is "${RETIRE_NOTICE_HEADER}"`,
      );
    if (path !== RETIRE_NOTICE_PATH)
      problems.push(
        path === undefined
          ? `${RETIRE_FILE} declares no \`retireNoticePath = "…"\``
          : `the gateway's retireNoticePath is "${path}" but RETIRE_NOTICE_PATH is "${RETIRE_NOTICE_PATH}"`,
      );
    if (problems.length === 0) return { ok: true };
    return {
      ok: false,
      message: problems.join("; "),
      hint: `Make ${RETIRE_FILE} and plugins/framework/plugins/http-router/core/retire-notice.ts agree — otherwise no backend hears it was swapped out.`,
    };
  },
};

export default [gatewayInSyncCheck, retireNoticeInSyncCheck];
