package desktop

import (
	"strings"
	"sync/atomic"

	"github.com/egoist/mygo"
)

// Add tools after validating that their screenshot overlays cover a display and
// emit the platform events used by the watcher. Names are identifiers only;
// no window titles, paths or captured screen contents are retained.
type captureTool struct {
	windowsExecutable string
	macBundleID       string
}

var captureAllowlist = []captureTool{{windowsExecutable: "Snipaste.exe", macBundleID: "com.Snipaste"}}

func captureExecutableAllowed(name string) bool {
	for _, tool := range captureAllowlist {
		if tool.windowsExecutable != "" && strings.EqualFold(tool.windowsExecutable, name) {
			return true
		}
	}
	return false
}

type captureArea struct{ left, top, right, bottom float64 }

func captureCoversDisplay(window, display captureArea, slop float64) bool {
	return window.right > window.left && window.bottom > window.top &&
		display.right > display.left && display.bottom > display.top &&
		window.left <= display.left+slop && window.top <= display.top+slop &&
		window.right >= display.right-slop && window.bottom >= display.bottom-slop
}

// captureTopPolicy is owned by the native UI thread. A window's requested
// state remains independent of temporary screenshot-tool interference.
type captureTopPolicy struct {
	active  bool
	windows map[int]captureTopWindow
}

type captureWatcher interface {
	Stop()
}

type captureTopWindow struct {
	requested bool
	apply     func(bool)
}

func (p *captureTopPolicy) add(id int, requested bool, apply func(bool)) {
	if p.windows == nil {
		p.windows = make(map[int]captureTopWindow)
	}
	p.windows[id] = captureTopWindow{requested: requested, apply: apply}
	apply(requested && !p.active)
}

func (p *captureTopPolicy) remove(id int) { delete(p.windows, id) }

func (p *captureTopPolicy) set(id int, requested bool) bool {
	window, ok := p.windows[id]
	if !ok {
		return false
	}
	window.requested = requested
	p.windows[id] = window
	window.apply(requested && !p.active)
	return true
}

func (p *captureTopPolicy) setActive(active bool) {
	if p.active == active {
		return
	}
	p.active = active
	for _, window := range p.windows {
		window.apply(window.requested && !active)
	}
}

func (p *captureTopPolicy) canRaise(id int) bool {
	_, managed := p.windows[id]
	return !managed || !p.active
}

// StartCaptureWatch installs the platform event hook once the native event
// loop is ready. The hook only reports allowlisted screenshot applications;
// it never samples the desktop on a timer.
func (h *Host) StartCaptureWatch() {
	if h.captureWatch != nil {
		return
	}
	guard := &atomic.Bool{}
	h.captureWatchGuard = guard
	h.captureWatch = startCaptureWatcher(func(active bool) {
		if guard.Load() {
			return
		}
		mygo.RunOnMain(func() {
			if !guard.Load() {
				h.captureTop.setActive(active)
			}
		})
	})
}

func (h *Host) StopCaptureWatch() {
	if h.captureWatch == nil {
		return
	}
	h.captureWatchGuard.Store(true)
	h.captureWatch.Stop()
	h.captureWatch = nil
	h.captureWatchGuard = nil
}
