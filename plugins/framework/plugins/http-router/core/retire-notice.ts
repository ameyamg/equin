/**
 * The gateway's word to a backend it has just swapped out: "you are retired —
 * every new request goes to your successor; only the requests you already
 * hold are waited for, at most 30 s, then you are stopped". It is a direct
 * POST to the backend's own socket (`RETIRE_NOTICE_PATH`), carrying
 * `RETIRE_NOTICE_HEADER`, sent the moment of the swap (gateway/retire_notice.go).
 * The gateway strips the header from every request it proxies, so only its own
 * dial can carry it.
 *
 * Why the backend must know: a request whose work outlives the backend (an MCP
 * tool waiting minutes on a run) holds the old backend — and on main, its slot
 * — for the drain's full 30 s, and is cut anyway (report-1795631244-jxa565).
 * Told at once, such a request answers what it has (a run still going and how
 * to wait on it again) and the drain ends.
 *
 * Pinned to the gateway's `retireNoticeHeader` / `retireNoticePath` by
 * `http-router:gateway-in-sync`.
 */
export const RETIRE_NOTICE_HEADER = "X-Equin-Retired";

/** Where the gateway POSTs the retire notice (see RETIRE_NOTICE_HEADER). */
export const RETIRE_NOTICE_PATH = "/api/health/retired";
