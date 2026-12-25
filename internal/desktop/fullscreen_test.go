package desktop

import "testing"

type testCompanionSurface struct {
	visible, minimized, top bool
	shows, hides, repaints  int
	monitor                 uintptr
}

func (w *testCompanionSurface) IsVisible() bool   { return w.visible }
func (w *testCompanionSurface) IsMinimized() bool { return w.minimized }
func (w *testCompanionSurface) ShowInactive() {
	w.shows++
	w.visible = true
}
func (w *testCompanionSurface) Hide() {
	w.hides++
	w.visible = false
}
func (w *testCompanionSurface) Invalidate() { w.repaints++ }

func addTestCompanion(h *Host, id, owner int, monitor uintptr) *testCompanionSurface {
	if h.fullscreen.windows == nil {
		h.fullscreen.windows = make(map[int]*companionWindow)
	}
	w := &testCompanionSurface{visible: true, monitor: monitor}
	h.fullscreen.windows[id] = &companionWindow{window: w, owner: owner, wanted: true, monitor: func() uintptr { return w.monitor }}
	h.captureTop.add(id, true, func(top bool) { w.top = top })
	return w
}

func TestFullscreenVisibilityFollowsMonitorAndLatestUserIntent(t *testing.T) {
	var h Host
	role := addTestCompanion(&h, 1, 0, 11)
	bubble := addTestCompanion(&h, 2, 1, 22)
	other := addTestCompanion(&h, 3, 0, 22)
	h.applyFullscreen(11, false)
	if !role.visible || !bubble.visible {
		t.Fatal("auto-hide should be opt-in")
	}
	h.applyFullscreen(11, true)
	h.applyFullscreen(11, true)
	if role.visible || bubble.visible || !other.visible || role.hides != 1 {
		t.Fatal("only the active monitor and its dependent windows should hide once")
	}
	h.fullscreen.windows[2].wanted = false
	h.captureTop.set(1, false)
	h.applyFullscreen(0, true)
	h.applyFullscreen(0, true)
	if !role.visible || role.shows != 1 || role.top || bubble.visible || other.shows != 0 {
		t.Fatal("exit overwrote the latest request")
	}
	h.applyFullscreen(11, true)
	h.applyFullscreen(11, false)
	if !role.visible || bubble.visible {
		t.Fatal("disabling the setting must restore only requested windows")
	}
}

func TestFullscreenMoveCloseAndCapture(t *testing.T) {
	var h Host
	a := addTestCompanion(&h, 1, 0, 11)
	b := addTestCompanion(&h, 2, 0, 22)
	c := addTestCompanion(&h, 3, 0, 22)
	c.minimized = true
	h.applyFullscreen(11, true)
	a.monitor = 22
	h.updateCompanion(1, h.fullscreen.windows[1])
	if !a.visible {
		t.Fatal("leaving the covered display should restore visibility")
	}
	h.applyFullscreen(22, true)
	if a.visible || b.visible || c.hides != 0 {
		t.Fatal("monitor change or minimized handling failed")
	}
	delete(h.fullscreen.windows, 2)
	h.captureTop.remove(2)
	h.captureTop.setActive(true)
	h.applyFullscreen(0, true)
	if a.top || b.visible || c.shows != 0 {
		t.Fatal("screenshot, closed or minimized windows were raised")
	}
	h.captureTop.setActive(false)
	if !a.top || a.repaints == 0 {
		t.Fatal("desktop companion was not restored")
	}
}
