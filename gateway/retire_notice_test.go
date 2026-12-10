package main

import (
	"net"
	"net/http"
	"path/filepath"
	"testing"
	"time"
)

// The retire notice reaches the backend's own socket as a POST to its path,
// carrying the header and the owner stamp.
func TestNoticeRetiredPostsToTheBackendSocket(t *testing.T) {
	sock := filepath.Join(shortTempDir(t), "b.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	got := make(chan *http.Request, 1)
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got <- r
		w.WriteHeader(http.StatusNoContent)
	})}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	noticeRetired("alpha", sock)
	select {
	case r := <-got:
		if r.Method != http.MethodPost || r.URL.Path != retireNoticePath {
			t.Fatalf("got %s %s, want POST %s", r.Method, r.URL.Path, retireNoticePath)
		}
		if r.Header.Get(retireNoticeHeader) != "1" {
			t.Fatalf("header %s = %q, want 1", retireNoticeHeader, r.Header.Get(retireNoticeHeader))
		}
		if r.Header.Get(principalHeader) != principalOwner {
			t.Fatalf("principal = %q, want owner", r.Header.Get(principalHeader))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the backend never got the notice")
	}
}
