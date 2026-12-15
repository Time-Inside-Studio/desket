package main

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sync"
	"testing"
)

func TestStartupDisplayWaitsForFirstSuccessfulNavigation(t *testing.T) {
	var display startupDisplay
	var sent []string
	send := func(method string) error {
		sent = append(sent, method)
		return nil
	}
	for _, method := range []string{"showInactive", "show", "focus"} {
		if !display.deferCommand(method) {
			t.Fatalf("%s passed through before navigation completed", method)
		}
	}
	if display.deferCommand("loadURL") || display.deferCommand("setBackgroundColor") {
		t.Fatal("window preparation must run while hidden")
	}
	for range 2 {
		if err := display.pageLoaded(send); err != nil {
			t.Fatal(err)
		}
	}
	if !slices.Equal(sent, []string{"show", "focus"}) || display.deferCommand("show") {
		t.Fatalf("unexpected display commands: %v", sent)
	}
}

func TestStartupDisplayCancelsPendingShow(t *testing.T) {
	for _, method := range []string{"hide", "destroy"} {
		var display startupDisplay
		display.deferCommand("show")
		display.deferCommand("focus")
		if display.deferCommand(method) {
			t.Fatalf("%s must run immediately", method)
		}
		if err := display.pageLoaded(func(command string) error {
			t.Fatalf("unexpected %s after %s", command, method)
			return nil
		}); err != nil {
			t.Fatal(err)
		}
	}
}

func TestStartupHandoffRequestsPreloadOnce(t *testing.T) {
	handoff := newStartupHandoff(true)
	if !handoff.requestPreload() || handoff.requestPreload() {
		t.Fatal("profile readiness and window creation must schedule one preload")
	}
}

func TestStartupHandoffQueuesOneEarlyClose(t *testing.T) {
	handoff := newStartupHandoff(true)
	handoff.active.Store(true)
	handoff.complete(true)
	if !handoff.queueClose() || !handoff.admit() {
		t.Fatal("early close was not transferred to the runtime")
	}
	if handoff.admit() || handoff.queueClose() {
		t.Fatal("later closes must be delivered directly")
	}
}

func TestDisabledStartupHandoffPassesCloseThrough(t *testing.T) {
	handoff := newStartupHandoff(false)
	select {
	case <-handoff.ready:
	default:
		t.Fatal("disabled preloading must allow the runtime to create the window")
	}
	if handoff.active.Load() || handoff.queueClose() {
		t.Fatal("disabled preloading must pass close events through")
	}
	if handoff.claimNavigation() {
		t.Fatal("disabled preloading must leave navigation to the runtime")
	}
}

func TestStartupHandoffClaimsOnlyInitialNavigation(t *testing.T) {
	handoff := newStartupHandoff(true)
	handoff.complete(true)
	if !handoff.claimNavigation() || handoff.claimNavigation() {
		t.Fatal("only the first navigation may adopt the preloaded page")
	}
}

func TestStartupHandoffDeliversCloseDuringAdmission(t *testing.T) {
	for iteration := 0; iteration < 500; iteration++ {
		handoff := newStartupHandoff(true)
		handoff.complete(true)
		var group sync.WaitGroup
		group.Add(2)
		var queued, admitted bool
		go func() { defer group.Done(); queued = handoff.queueClose() }()
		go func() { defer group.Done(); admitted = handoff.admit() }()
		group.Wait()
		if admitted == !queued {
			t.Fatalf("early close delivered zero or two times: queued=%t admitted=%t", queued, admitted)
		}
	}
}

func TestStartupWindowUsesSharedOptionsAndLocalPage(t *testing.T) {
	root := t.TempDir()
	for _, directory := range []string{"src/desktop", "dist/host", "dist/renderer/windows/main"} {
		if err := os.MkdirAll(filepath.Join(root, directory), 0755); err != nil {
			t.Fatal(err)
		}
	}
	for file, contents := range map[string]string{
		"src/desktop/platform-window.json":         `{"width":1160,"show":false}`,
		"dist/host/platform-preload.cjs":           "preload",
		"dist/renderer/windows/main/platform.html": "page",
	} {
		if err := os.WriteFile(filepath.Join(root, file), []byte(contents), 0600); err != nil {
			t.Fatal(err)
		}
	}
	raw, err := startupWindowOptions(root)
	if err != nil {
		t.Fatal(err)
	}
	var options struct {
		Width          int
		Show           bool
		WebPreferences struct{ Preload string }
	}
	if err := json.Unmarshal(raw, &options); err != nil {
		t.Fatal(err)
	}
	if options.Width != 1160 || options.Show || options.WebPreferences.Preload != filepath.Join(root, "dist/host/platform-preload.cjs") {
		t.Fatalf("unexpected startup window options: %+v", options)
	}
	page, err := url.Parse(startupPageURL(root))
	if err != nil || page.Scheme != "file" || filepath.Base(page.Path) != "platform.html" {
		t.Fatalf("invalid startup page URL: %v, %v", page, err)
	}
	if runtime.GOOS == "windows" && len(page.Path) > 0 && page.Path[0] != '/' {
		t.Fatalf("Windows startup URL lacks an absolute path: %s", page.Path)
	}
	if err := os.Remove(filepath.Join(root, "dist/host/platform-preload.cjs")); err != nil {
		t.Fatal(err)
	}
	if _, err := startupWindowOptions(root); err == nil {
		t.Fatal("missing preload must leave window creation to the runtime")
	}
}
