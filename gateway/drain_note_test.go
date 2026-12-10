package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"testing"
	"time"
)

func drainNoteWorktree(t *testing.T) *Worktree {
	t.Helper()
	cfg := &Config{SocketsDir: shortTempDir(t), RegistryDir: t.TempDir()}
	wt, err := NewWorktree("main", &Spec{Server: "/tmp/server"}, cfg)
	if err != nil {
		t.Fatal(err)
	}
	return wt
}

func readDrainNote(t *testing.T, wt *Worktree, pid int) drainNote {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(wt.cfg.RegistryDir, wt.Name, drainNotesSubdir, strconv.Itoa(pid)+".json"))
	if err != nil {
		t.Fatal(err)
	}
	var n drainNote
	if err := json.Unmarshal(data, &n); err != nil {
		t.Fatal(err)
	}
	return n
}

// A drain that waited names each request it began with: the one that ended
// by how long it held, the one still open at the end as still open — the
// longest held first.
func TestDrainNoteNamesTheRequestsItWaitedOn(t *testing.T) {
	wt := drainNoteWorktree(t)
	bk := &backend{proc: &child{Pid: 4242}}
	now := time.Now()
	quick := &openConn{kind: connHTTP, method: "POST", path: "/api/mcp/conv-a", userAgent: "claude-code", principal: "owner", openedAt: now.Add(-10 * time.Second)}
	slow := &openConn{kind: connHTTP, method: "POST", path: "/api/mcp/conv-b", openedAt: now.Add(-40 * time.Second)}
	stream := &openConn{kind: connHTTP, method: "POST", path: "/api/mcp/conv-c"}
	for _, c := range []*openConn{quick, slow, stream} {
		bk.openHTTP(c)
	}
	bk.markStanding(stream)

	// The drain began now (after connClock, which closedNs counts from).
	start := now
	conns := bk.drainedConns()
	if len(conns) != 2 {
		t.Fatalf("drainedConns = %d, want 2 (the standing response is not waited on)", len(conns))
	}
	// quick ended 4 s into the drain; slow is still open when it ends.
	quick.closedNs.Store(int64(start.Add(4 * time.Second).Sub(connClock)))
	// A listen stream whose headers came after the snapshot: the drain never
	// waited on it, so it is not named.
	late := &openConn{kind: connHTTP, method: "POST", path: "/api/mcp/conv-d"}
	bk.openHTTP(late)
	conns = append(conns, late)
	bk.markStanding(late)
	// A request that reached the backend after the snapshot, still open: named.
	after := &openConn{kind: connHTTP, method: "GET", path: "/api/x", openedAt: now.Add(time.Second)}
	bk.openHTTP(after)
	wt.noteDrain(bk, start, conns, 1)

	n := readDrainNote(t, wt, 4242)
	if n.Worktree != "main" || !n.TimedOut || n.Requests != 3 || len(n.Held) != 3 {
		t.Fatalf("note = %+v", n)
	}
	if h := n.Held[0]; h.Path != "/api/mcp/conv-a" || h.StillOpen || h.HeldMs != 4000 || h.OpenBeforeMs != 10000 || h.UserAgent != "claude-code" || h.Principal != "owner" {
		t.Fatalf("held[0] = %+v, want conv-a, ended 4 s into the drain", h)
	}
	if h := n.Held[1]; h.Path != "/api/mcp/conv-b" || !h.StillOpen || h.OpenBeforeMs != 40000 {
		t.Fatalf("held[1] = %+v, want conv-b still open", h)
	}
	if h := n.Held[2]; h.Path != "/api/x" || !h.StillOpen || h.OpenBeforeMs != 0 {
		t.Fatalf("held[2] = %+v, want the request opened after the snapshot", h)
	}
}

// A quick drain that finished leaves nothing.
func TestQuickDrainLeavesNoNote(t *testing.T) {
	wt := drainNoteWorktree(t)
	bk := &backend{proc: &child{Pid: 7}}
	wt.noteDrain(bk, time.Now().Add(-100*time.Millisecond), nil, 0)
	if _, err := os.Stat(filepath.Join(wt.cfg.RegistryDir, wt.Name, drainNotesSubdir)); !os.IsNotExist(err) {
		t.Fatalf("notes dir exists after a quick drain (err %v)", err)
	}
}

// The notes a reclaim never reads are bounded: the oldest beyond
// drainNotesKept go.
func TestDrainNotesAreBounded(t *testing.T) {
	dir := t.TempDir()
	base := time.Now().Add(-time.Hour)
	for pid := 1; pid <= drainNotesKept+3; pid++ {
		if err := writeDrainNote(dir, drainNote{Pid: pid}); err != nil {
			t.Fatal(err)
		}
		mod := base.Add(time.Duration(pid) * time.Second)
		if err := os.Chtimes(filepath.Join(dir, strconv.Itoa(pid)+".json"), mod, mod); err != nil {
			t.Fatal(err)
		}
	}
	if err := pruneDrainNotes(dir); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != drainNotesKept {
		t.Fatalf("%d notes kept, want %d", len(entries), drainNotesKept)
	}
	for pid := 1; pid <= 3; pid++ {
		if _, err := os.Stat(filepath.Join(dir, strconv.Itoa(pid)+".json")); !os.IsNotExist(err) {
			t.Fatalf("oldest note %d kept", pid)
		}
	}
}

// testdata/drain-note.json is parsed by main-slots' GatewayDrainNoteSchema
// (its reports test): the note's shape is a cross-language contract.
func TestDrainNoteMatchesTheGolden(t *testing.T) {
	n := drainNote{
		Pid: 98028, Worktree: "website", StartedAt: 1796876255897, WaitedMs: 30004, TimedOut: true, Requests: 1,
		Held: []heldRequest{{
			Method: "POST", Path: "/api/mcp/conv-1796876211-hu5ktd", UserAgent: "claude-code/2.1.0", Principal: "owner",
			RemoteAddr: "127.0.0.1:61234", OpenedAt: 1796876217099, OpenBeforeMs: 38798, HeldMs: 30004, StillOpen: true,
		}},
	}
	got, err := json.Marshal(n)
	if err != nil {
		t.Fatal(err)
	}
	want, err := os.ReadFile(filepath.Join("testdata", "drain-note.json"))
	if err != nil {
		t.Fatal(err)
	}
	var g, w any
	if err := json.Unmarshal(got, &g); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(want, &w); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(g, w) {
		t.Fatalf("note drifted from testdata/drain-note.json:\n got %s", got)
	}
}
