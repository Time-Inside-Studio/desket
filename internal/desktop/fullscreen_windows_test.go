package desktop

import (
	"runtime"
	"testing"
	"time"
)

func TestFullscreenPhysicalBounds(t *testing.T) {
	for _, display := range []captureRect{{0, 0, 1280, 960}, {0, 0, 3840, 2160}, {-2560, -150, 0, 1290}} {
		if !fullscreenClient(display, display) {
			t.Errorf("missed display %v", display)
		}
		for _, taskbar := range []int32{48, 60, 72, 84, 96} {
			maximized := display
			maximized.Bottom -= taskbar
			if fullscreenClient(maximized, display) {
				t.Errorf("maximized window %v classified as fullscreen", maximized)
			}
		}
	}
	screen := captureRect{0, 0, 1920, 1080}
	if !fullscreenClient(captureRect{1, 1, 1919, 1079}, screen) || fullscreenClient(captureRect{2, 0, 1920, 1080}, screen) {
		t.Fatal("expected one physical pixel of tolerance")
	}
}

func TestFullscreenUnknownAndTransientDesktopKeepLastMonitor(t *testing.T) {
	var h Host
	role := addTestCompanion(&h, 1, 0, 5)
	watcher := displayWatcher{apply: func(monitor uintptr) { h.applyFullscreen(monitor, true) }, report: func(string) {}}
	now := time.Now()
	if watcher.observe(5, true, now) != 0 {
		t.Fatal("stable state should wait for an event")
	}
	if watcher.observe(0, false, now) != foregroundRetry || role.visible {
		t.Fatal("lost foreground manufactured an exit")
	}
	watcher.observe(0, true, now)
	watcher.observe(5, true, now.Add(displaySettleDelay/2))
	if role.shows != 0 {
		t.Fatal("transient desktop raised the role over the game")
	}
	watcher.observe(0, false, now)
	if watcher.observe(0, true, now) != displaySettleDelay {
		t.Fatal("expected a second reading before restore")
	}
	watcher.observe(0, true, now.Add(displaySettleDelay))
	watcher.observe(0, true, now.Add(time.Second))
	if role.shows != 1 || !role.visible {
		t.Fatal("expected a single restore after a failed read")
	}
}

func TestFullscreenWatcherLifecycle(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if _, known := fullscreenMonitor(0); known {
		t.Fatal("a missing foreground should be unknown")
	}
	for range 2 {
		watcher := startDisplayWatcher(func(uintptr) {}, func(string) {})
		watcher.stop()
		watcher.schedule(foregroundDelay)
		if watcher.timer != nil || len(displayHooks) != 0 {
			t.Fatal("late event survived shutdown")
		}
		if watcher.fallback {
			t.Log("system event hook unavailable, using fallback")
		}
	}
}
