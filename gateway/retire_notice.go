package main

import (
	"context"
	"io"
	"log/slog"
	"net"
	"net/http"
	"time"
)

// A RETIRE NOTICE tells a backend the gateway has just swapped it out: from
// now on no new request reaches it, and the requests it already holds are
// waited for (drainTimeout) before it is stopped. Sent once, at the swap, as a
// direct POST to the backend's socket carrying retireNoticeHeader — the
// header ServeHTTP strips from every request it proxies, so no client can
// send it.
//
// A request whose work outlives any backend (an MCP tool waiting minutes on a
// run that is not the backend's) used to hold the old backend — on main, its
// slot — for the drain's full 30 s and then be cut, its answer lost
// (report-1795631244-jxa565: run_project_command calls held two main switches
// 30 s each on 2026-12-10). Told at once, the backend answers such a request
// with what it has (the run still going, and how to wait on it again), and
// the drain ends as soon as the answers are out.
//
// Fire-and-forget, like postBootReport: it never delays the swap or the
// drain. A 404 is a backend from before the notice — its long requests are
// waited for as before.
//
// Mirrored by RETIRE_NOTICE_HEADER / RETIRE_NOTICE_PATH
// (plugins/framework/plugins/http-router/core), pinned by the
// http-router:gateway-in-sync check.
const (
	retireNoticeHeader = "X-Equin-Retired"
	retireNoticePath   = "/api/health/retired"
)

// retireNoticeTimeout bounds the notice's round trip: the backend answers it
// without any I/O of its own, so a slow answer only means a loaded loop.
const retireNoticeTimeout = 5 * time.Second

// noticeRetired POSTs the retire notice to the backend listening on
// socketPath (see retireNoticeHeader). Runs in its own goroutine.
func noticeRetired(worktree, socketPath string) {
	client := &http.Client{
		Timeout: retireNoticeTimeout,
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				var d net.Dialer
				return d.DialContext(ctx, "unix", socketPath)
			},
		},
	}
	req, err := http.NewRequest(http.MethodPost, "http://backend"+retireNoticePath, nil)
	if err != nil {
		slog.Warn("retire notice: build request failed", "worktree", worktree, "socket", socketPath, "err", err)
		return
	}
	req.Header.Set(retireNoticeHeader, "1")
	req.Header.Set(principalHeader, principalOwner)
	resp, err := client.Do(req)
	if err != nil {
		slog.Warn("retire notice: post failed", "worktree", worktree, "socket", socketPath, "err", err)
		return
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound:
		slog.Info("retire notice: endpoint absent (older backend)", "worktree", worktree, "socket", socketPath)
	case resp.StatusCode < 200 || resp.StatusCode >= 300:
		slog.Warn("retire notice: non-2xx response", "worktree", worktree, "socket", socketPath, "status", resp.StatusCode)
	}
}
