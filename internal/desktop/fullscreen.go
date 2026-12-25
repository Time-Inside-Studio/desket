package desktop

import (
	"time"

	"desket-go/internal/pet"
	"github.com/egoist/mygo"
)

// The UI thread owns these windows. The runtime keeps the user's requested
// visibility while the native host temporarily suppresses presentation.
type companionSurface interface {
	IsVisible() bool
	IsMinimized() bool
	ShowInactive()
	Hide()
	Invalidate()
}

type companionWindow struct {
	window                                 companionSurface
	monitor                                func() uintptr
	pet                                    *pet.Window
	toolbar                                *Toolbar
	owner                                  int
	covered, suppressed, wanted, restoring bool
}

type fullscreenPolicy struct {
	enabled bool
	monitor uintptr
	windows map[int]*companionWindow
}

func (p *fullscreenPolicy) covered(w *companionWindow) bool {
	if p.monitor == 0 {
		return false
	}
	owner := p.windows[w.owner]
	return w.monitor() == p.monitor || owner != nil && owner.monitor() == p.monitor
}

func (h *Host) manageCompanion(id, owner int, w *mygo.Window, companion *pet.Window, toolbar *Toolbar, requestedTop bool) {
	p := &h.fullscreen
	if p.windows == nil {
		p.windows = make(map[int]*companionWindow)
	}
	item := &companionWindow{
		window: w, pet: companion, toolbar: toolbar, owner: owner,
		wanted: w.IsVisible(), monitor: func() uintptr { return windowMonitor(w) },
	}
	p.windows[id] = item
	h.updateCompanion(id, item)
	h.captureTop.add(id, requestedTop, func(top bool) {
		// Defer attempts to raise a covered window until the game loses focus.
		if !top || !item.covered {
			w.SetAlwaysOnTop(top)
		}
	})
	checkMonitor := func() {
		if p.monitor != 0 {
			h.updateCompanion(id, item)
			for otherID, other := range p.windows {
				if other.owner == id {
					h.updateCompanion(otherID, other)
				}
			}
		}
	}
	w.OnMove(checkMonitor)
	w.OnResize(checkMonitor)
	if companion != nil {
		watchWindowScale(w, h.DisplaysChanged)
	}
}

func (h *Host) updateCompanion(id int, item *companionWindow) {
	w := item.window
	covered := h.fullscreen.covered(item)
	suppress := covered && h.fullscreen.enabled && !w.IsMinimized()
	if covered == item.covered && suppress == item.suppressed {
		return
	}
	item.covered = covered
	wasSuppressed := item.suppressed
	item.suppressed = suppress
	if suppress {
		if item.toolbar != nil {
			item.toolbar.setVisible(false, false)
		}
		if w.IsVisible() {
			w.Hide()
		}
		return
	}
	if wasSuppressed && item.wanted && !w.IsMinimized() {
		item.restoring = true
		if item.toolbar != nil {
			item.toolbar.setVisible(true, false)
		} else {
			w.ShowInactive()
		}
		item.restoring = false
	}
	if top, ok := h.captureTop.windows[id]; !covered && ok && !w.IsMinimized() {
		top.apply(top.requested && !h.captureTop.active)
	}
	if w.IsVisible() && !w.IsMinimized() {
		w.Invalidate()
	}
}

func (h *Host) applyFullscreen(monitor uintptr, enabled bool) {
	p := &h.fullscreen
	if p.enabled == enabled && p.monitor == monitor {
		return
	}
	p.monitor, p.enabled = monitor, enabled
	// Restore companions before their floating controls in the z-order.
	for id, item := range p.windows {
		if item.owner == 0 {
			h.updateCompanion(id, item)
		}
	}
	for id, item := range p.windows {
		if item.owner != 0 {
			h.updateCompanion(id, item)
		}
	}
}

// A mode switch can produce multiple display notifications with temporary
// work areas. Sample the final layout after the last notification.
const displaySettleDelay = 250 * time.Millisecond

func (h *Host) DisplaysChanged() {
	if h.displayWatch == nil {
		return
	}
	h.displayWatch.refresh()
	h.scheduleDisplayUpdate()
}

func (h *Host) scheduleDisplayUpdate() {
	if h.displayTimer != nil {
		h.displayTimer.Stop()
	}
	h.displayVersion++
	version := h.displayVersion
	h.displayTimer = time.AfterFunc(displaySettleDelay, func() {
		mygo.RunOnMain(func() {
			if h.displayVersion != version || h.displayWatch == nil {
				return
			}
			h.displayWatch.refresh()
			h.displayTimer = nil
			h.displayUpdate()
			for id, item := range h.fullscreen.windows {
				h.updateCompanion(id, item)
				if item.pet != nil {
					item.pet.RefreshDisplay()
				} else {
					item.window.Invalidate()
				}
			}
		})
	})
}

func (h *Host) StartDisplayWatch(update func(), report func(string)) {
	if h.displayWatch != nil {
		return
	}
	h.displayUpdate = update
	h.displayWatch = startDisplayWatcher(func(monitor uintptr) {
		previous := h.fullscreen.monitor
		if previous == monitor {
			return
		}
		h.applyFullscreen(monitor, h.fullscreen.enabled)
		if monitor != 0 {
			report("enter")
		} else {
			report("exit")
		}
		if previous != 0 && h.displayTimer == nil {
			h.scheduleDisplayUpdate()
		}
	}, report)
	h.displayWatch.refresh()
}

func (h *Host) StopDisplayWatch() {
	h.displayVersion++
	if h.displayTimer != nil {
		h.displayTimer.Stop()
		h.displayTimer = nil
	}
	if h.displayWatch != nil {
		h.displayWatch.stop()
		h.displayWatch = nil
	}
}
