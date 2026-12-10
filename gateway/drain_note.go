package main

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// A drain that waits names what it waited on.
//
// drainAndStop holds a swapped-out backend — and, for main, the slot it runs
// from — until its in-flight requests finish (drainTimeout). A slow drain is
// reported by main's slot reclaim (`main-slot-drain-slow`, filed from the
// backend's own lease record), but the backend's process cannot say which
// request kept it: by the time it is stopped, the requests have ended. The
// gateway is the one witness. It used to log only a count, and only at the
// timeout (`httpConns=1`) — while most slow drains end on their own before
// it: on 2026-12-09/10 three drains of 15, 13 and 24 s were held by a
// generate_image call, a project land and a project command, and two left no
// gateway line at all. Each needed a hunt through agent transcripts.
//
// So every drain that waits at least drainNamesAfter logs the requests it
// waited on, and leaves a note for the slot reclaim at
// <registry>/<namespace>/drain-notes/<pid>.json, which it attaches to the
// report it files for that backend (main-slots' reclaim, GatewayDrainNote).
// An MCP call's path carries its conversation (/api/mcp/<conv-…>).

// drainNamesAfter: a drain this long names its requests. Drains take 0.09 s
// at the median and 0.63 s at p90 (44 main switches, Dec 2026), so a second
// is a quiet floor well below the report's threshold (main-slots'
// drainReportAfterSec, 10 s by default, which the gateway does not read).
const drainNamesAfter = time.Second

// drainNotesSubdir is the notes' dir under a namespace's registry dir.
// Mirrored by DRAIN_NOTES_DIR (plugins/infra/plugins/paths/core), pinned by
// the main-slots:drain-notes-in-sync check.
const drainNotesSubdir = "drain-notes"

// drainNotesKept bounds the notes per namespace: one the reclaim never reads
// (a worktree's backend, a drain under the report's threshold) is dropped
// once this many newer ones exist.
const drainNotesKept = 20

// drainNoteHeldMax bounds the requests named, the longest held first.
const drainNoteHeldMax = 10

// heldRequest is one request a drain waited on. Mirrored strictly by
// GatewayDrainNoteSchema (main-slots core).
type heldRequest struct {
	Method     string `json:"method"`
	Path       string `json:"path"`
	UserAgent  string `json:"userAgent"`
	Principal  string `json:"principal"`
	RemoteAddr string `json:"remoteAddr"`
	// OpenedAt: epoch ms. OpenBeforeMs: how long it had run when the drain
	// began; HeldMs: how long the drain waited on it (to its end, or to the
	// drain's end while StillOpen — cut by the stop).
	OpenedAt     int64 `json:"openedAt"`
	OpenBeforeMs int64 `json:"openBeforeMs"`
	HeldMs       int64 `json:"heldMs"`
	StillOpen    bool  `json:"stillOpen"`
}

// drainNote is what one drain waited on.
type drainNote struct {
	Pid       int    `json:"pid"`
	Worktree  string `json:"worktree"`
	StartedAt int64  `json:"startedAt"` // epoch ms
	WaitedMs  int64  `json:"waitedMs"`
	TimedOut  bool   `json:"timedOut"`
	// Requests: how many it waited on; Held names the longest held of them
	// (at most drainNoteHeldMax).
	Requests int           `json:"requests"`
	Held     []heldRequest `json:"held"`
}

// drainedConns lists the requests a drain of b waits on as it begins: every
// in-flight HTTP request but the standing responses (httpCount's set).
func (b *backend) drainedConns() []*openConn {
	b.connMu.Lock()
	defer b.connMu.Unlock()
	var out []*openConn
	for c := range b.httpConns {
		if !c.standing {
			out = append(out, c)
		}
	}
	return out
}

// waitedOn is the requests a drain that began with conns waited on, read at
// its end: conns less the ones marked standing since (their headers came
// after the snapshot — retire cut them, the drain never counted them), plus
// any request that reached b after the snapshot and is still open.
func (b *backend) waitedOn(conns []*openConn) []*openConn {
	b.connMu.Lock()
	defer b.connMu.Unlock()
	seen := make(map[*openConn]bool, len(conns))
	out := make([]*openConn, 0, len(conns))
	for _, c := range conns {
		seen[c] = true
		if !c.standing {
			out = append(out, c)
		}
	}
	for c := range b.httpConns {
		if !seen[c] && !c.standing {
			out = append(out, c)
		}
	}
	return out
}

// noteDrain logs and records what a drain of bk that began at start waited
// on (conns, listed as it began), once it ended with open requests still in
// flight (0: every one finished). Quiet for a drain shorter than
// drainNamesAfter that finished.
func (w *Worktree) noteDrain(bk *backend, start time.Time, conns []*openConn, open int) {
	waited := time.Since(start)
	timedOut := open > 0
	if !timedOut && waited < drainNamesAfter {
		return
	}
	conns = bk.waitedOn(conns)
	note := drainNote{
		Pid:       backendPID(bk),
		Worktree:  w.Name,
		StartedAt: start.UnixMilli(),
		WaitedMs:  waited.Milliseconds(),
		TimedOut:  timedOut,
		Held:      heldRequests(conns, start, waited),
	}
	note.Requests = len(note.Held)
	sort.SliceStable(note.Held, func(i, j int) bool { return note.Held[i].HeldMs > note.Held[j].HeldMs })
	if len(note.Held) > drainNoteHeldMax {
		note.Held = note.Held[:drainNoteHeldMax]
	}
	held := describeHeld(note.Held)
	if timedOut {
		slog.Warn("drain timeout; forcing stop with in-flight HTTP requests",
			"worktree", w.Name, "pid", note.Pid, "httpConns", open, "waitedMs", note.WaitedMs, "held", held)
	} else {
		slog.Info("hot restart: drain waited on in-flight HTTP requests",
			"worktree", w.Name, "pid", note.Pid, "waitedMs", note.WaitedMs, "requests", note.Requests, "held", held)
	}
	if w.cfg.RegistryDir == "" || note.Pid <= 0 {
		return
	}
	if err := writeDrainNote(filepath.Join(w.cfg.RegistryDir, w.Name, drainNotesSubdir), note); err != nil {
		slog.Error("drain note not written", "worktree", w.Name, "pid", note.Pid, "err", err)
	}
}

// heldRequests reads each request a drain began with, as of its end.
func heldRequests(conns []*openConn, start time.Time, waited time.Duration) []heldRequest {
	startNs := int64(start.Sub(connClock))
	out := make([]heldRequest, 0, len(conns))
	for _, c := range conns {
		h := heldRequest{
			Method:       c.method,
			Path:         c.path,
			UserAgent:    c.userAgent,
			Principal:    c.principal,
			RemoteAddr:   c.remoteAddr,
			OpenedAt:     c.openedAt.UnixMilli(),
			OpenBeforeMs: max(start.Sub(c.openedAt), 0).Milliseconds(),
		}
		if closed := c.closedNs.Load(); closed > 0 {
			h.HeldMs = max(time.Duration(closed-startNs), 0).Milliseconds()
		} else {
			h.HeldMs = waited.Milliseconds()
			h.StillOpen = true
		}
		out = append(out, h)
	}
	return out
}

// describeHeld is the log's one-line spelling of the requests held.
func describeHeld(held []heldRequest) string {
	parts := make([]string, 0, len(held))
	for _, h := range held {
		end := "ended"
		if h.StillOpen {
			end = "still open"
		}
		parts = append(parts, fmt.Sprintf("%s %s held %.1fs (%s; open %.1fs before the drain) ua=%q principal=%s client=%s",
			h.Method, h.Path, float64(h.HeldMs)/1000, end, float64(h.OpenBeforeMs)/1000, h.UserAgent, h.Principal, h.RemoteAddr))
	}
	return strings.Join(parts, "; ")
}

// writeDrainNote writes note as <dir>/<pid>.json (temp + rename), then drops
// the oldest notes beyond drainNotesKept.
func writeDrainNote(dir string, note drainNote) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	data, err := json.Marshal(note)
	if err != nil {
		return err
	}
	final := filepath.Join(dir, strconv.Itoa(note.Pid)+".json")
	tmp := final + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, final); err != nil {
		return err
	}
	return pruneDrainNotes(dir)
}

func pruneDrainNotes(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	type aged struct {
		path string
		mod  time.Time
	}
	var notes []aged
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".json") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			if os.IsNotExist(err) {
				continue // read and deleted by the reclaim meanwhile
			}
			return err
		}
		notes = append(notes, aged{filepath.Join(dir, e.Name()), info.ModTime()})
	}
	if len(notes) <= drainNotesKept {
		return nil
	}
	sort.Slice(notes, func(i, j int) bool { return notes[i].mod.After(notes[j].mod) })
	for _, n := range notes[drainNotesKept:] {
		if err := os.Remove(n.path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}
