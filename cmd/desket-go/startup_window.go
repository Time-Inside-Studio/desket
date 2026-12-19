package main

import (
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
)

type startupDisplay struct {
	mu     sync.Mutex
	loaded bool
	show   string
	focus  bool
}

func (display *startupDisplay) deferCommand(method string) bool {
	display.mu.Lock()
	defer display.mu.Unlock()
	if display.loaded {
		return false
	}
	switch method {
	case "show", "showInactive":
		display.show = method
	case "focus":
		display.focus = true
	case "hide", "destroy":
		display.show = ""
		display.focus = false
		return false
	default:
		return false
	}
	return true
}

func (display *startupDisplay) pageLoaded(send func(string) error) error {
	display.mu.Lock()
	defer display.mu.Unlock()
	if display.loaded {
		return nil
	}
	display.loaded = true
	if display.show == "" {
		return nil
	}
	if err := send(display.show); err != nil {
		return err
	}
	if display.focus {
		return send("focus")
	}
	return nil
}

type startupHandoff struct {
	ready             chan struct{}
	admitted          chan struct{}
	navigated         chan struct{}
	active            atomic.Bool
	preloadRequested  atomic.Bool
	navigationClaimed atomic.Bool
	pendingClose      atomic.Bool
	admitOnce         sync.Once
	navigationErr     error
}

func newStartupHandoff(enabled bool) *startupHandoff {
	handoff := &startupHandoff{ready: make(chan struct{}), admitted: make(chan struct{}), navigated: make(chan struct{})}
	if !enabled {
		close(handoff.ready)
	}
	return handoff
}

func (h *startupHandoff) complete(active bool) {
	h.active.Store(active)
	close(h.ready)
}

func (h *startupHandoff) requestPreload() bool {
	return h.preloadRequested.CompareAndSwap(false, true)
}

func (h *startupHandoff) queueClose() bool {
	if !h.active.Load() {
		return false
	}
	select {
	case <-h.admitted:
		return false
	default:
	}
	h.pendingClose.Store(true)
	select {
	case <-h.admitted:
		return !h.pendingClose.Swap(false)
	default:
		return true
	}
}

func (h *startupHandoff) admit() bool {
	h.admitOnce.Do(func() { close(h.admitted) })
	return h.pendingClose.Swap(false)
}

func (h *startupHandoff) claimNavigation() bool {
	return h.active.Load() && h.navigationClaimed.CompareAndSwap(false, true)
}

func (h *startupHandoff) finishNavigation(err error) {
	h.navigationErr = err
	close(h.navigated)
}

func startupWindowOptions(root string) (json.RawMessage, error) {
	contents, err := os.ReadFile(filepath.Join(root, "src", "desktop", "platform-window.json"))
	if err != nil {
		return nil, err
	}
	var options map[string]any
	if err := json.Unmarshal(contents, &options); err != nil {
		return nil, err
	}
	if options == nil {
		return nil, errors.New("startup window options must be an object")
	}
	preload := filepath.Join(root, "dist", "host", "platform-preload.cjs")
	page := filepath.Join(root, "dist", "renderer", "windows", "main", "platform.html")
	for _, file := range []string{preload, page} {
		if _, err := os.Stat(file); err != nil {
			return nil, err
		}
	}
	options["title"] = "Desket"
	options["webPreferences"] = map[string]any{"preload": preload}
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		options["titleBarStyle"] = "hidden"
		options["titleBarOverlay"] = map[string]any{"height": 46}
	}
	return json.Marshal(options)
}

func startupPageURL(root string) string {
	page := filepath.ToSlash(filepath.Join(root, "dist", "renderer", "windows", "main", "platform.html"))
	if runtime.GOOS == "windows" && !strings.HasPrefix(page, "/") {
		page = "/" + page
	}
	return (&url.URL{Scheme: "file", Path: page}).String()
}
