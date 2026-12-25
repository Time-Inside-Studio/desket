package desktop

import (
	"os"
	"syscall"
	"time"
	"unsafe"

	"github.com/egoist/mygo"
)

var (
	foregroundWindow = captureUser32.NewProc("GetForegroundWindow")
	desktopWindow    = captureUser32.NewProc("GetDesktopWindow")
	shellWindow      = captureUser32.NewProc("GetShellWindow")
	windowClass      = captureUser32.NewProc("GetClassNameW")
	clientRect       = captureUser32.NewProc("GetClientRect")
	clientToScreen   = captureUser32.NewProc("ClientToScreen")
	windowDPI        = captureUser32.NewProc("GetDpiForWindow")
)

// Scaling can change without WM_DISPLAYCHANGE. The frameless window may
// receive a move only when Windows retains its physical rectangle.
func watchWindowScale(w *mygo.Window, changed func()) {
	if windowDPI.Find() != nil {
		return
	}
	handle := w.NativeHandle()
	dpi, _, _ := windowDPI.Call(handle)
	check := func() {
		next, _, _ := windowDPI.Call(handle)
		if next != 0 && dpi != next {
			dpi = next
			changed()
		}
	}
	w.OnMove(check)
	w.OnResize(check)
}

func windowMonitor(w *mygo.Window) uintptr {
	monitor, _, _ := captureMonitor.Call(w.NativeHandle(), captureMonitorNearest)
	return monitor
}

// Compare the client area and monitor in the same per-monitor-aware thread.
// GetWindowRect includes invisible resize borders on maximized windows.
func fullscreenMonitor(hwnd uintptr) (uintptr, bool) {
	if hwnd == 0 {
		return 0, false
	}
	desktop, _, _ := desktopWindow.Call()
	shell, _, _ := shellWindow.Call()
	if hwnd == desktop || hwnd == shell {
		return 0, true
	}
	var pid uint32
	if thread, _, _ := captureWindowPID.Call(hwnd, uintptr(unsafe.Pointer(&pid))); thread == 0 {
		return 0, false
	}
	if pid == uint32(os.Getpid()) {
		return 0, true
	}
	var class [256]uint16
	windowClass.Call(hwnd, uintptr(unsafe.Pointer(&class[0])), uintptr(len(class)))
	switch syscall.UTF16ToString(class[:]) {
	case "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd":
		return 0, true
	}
	visible, _, _ := captureVisible.Call(hwnd)
	iconic, _, _ := captureIconic.Call(hwnd)
	if visible == 0 || iconic != 0 {
		return 0, false
	}
	var r captureRect
	if ok, _, _ := clientRect.Call(hwnd, uintptr(unsafe.Pointer(&r))); ok == 0 || r.Right <= 0 || r.Bottom <= 0 {
		return 0, false
	}
	var origin struct{ X, Y int32 }
	if ok, _, _ := clientToScreen.Call(hwnd, uintptr(unsafe.Pointer(&origin))); ok == 0 {
		return 0, false
	}
	monitor, _, _ := captureMonitor.Call(hwnd, captureMonitorNearest)
	info := captureDisplay{Size: uint32(unsafe.Sizeof(captureDisplay{}))}
	if monitor == 0 {
		return 0, false
	}
	if ok, _, _ := captureMonitorInfo.Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return 0, false
	}
	client := captureRect{origin.X, origin.Y, origin.X + r.Right, origin.Y + r.Bottom}
	if fullscreenClient(client, info.Monitor) {
		return monitor, true
	}
	return 0, true
}

func fullscreenClient(client, area captureRect) bool {
	const roundingPixels = 1
	return captureCoversDisplay(
		captureArea{float64(client.Left), float64(client.Top), float64(client.Right), float64(client.Bottom)},
		captureArea{float64(area.Left), float64(area.Top), float64(area.Right), float64(area.Bottom)}, roundingPixels,
	)
}

// Out-of-context WinEvents run on the installing UI thread's message loop.
// Share one callback across restarts; only the current foreground HWND's
// location and lifecycle can change the classification without a focus event.
var displayHooks = make(map[uintptr]*displayWatcher)
var displayCallback = syscall.NewCallback(func(hook, event, hwnd, object, child, thread, timestamp uintptr) uintptr {
	w := displayHooks[hook]
	if w == nil || int32(object) != captureObjectWindow || child != captureChildSelf {
		return 0
	}
	if !w.eventPending && (event == captureForeground || hwnd != 0 && hwnd == w.foreground) {
		w.schedule(foregroundDelay)
		w.eventPending = true
	}
	return 0
})

const (
	foregroundDelay = 50 * time.Millisecond  // coalesce focus, move and resize events
	foregroundRetry = 200 * time.Millisecond // no foreground during a mode switch
	slowRetry       = 3 * time.Second        // missing hooks or prolonged loss of foreground
	quickRetries    = 5
)

type displayWatcher struct {
	hooks             []uintptr
	foreground        uintptr
	monitor           uintptr
	exitAfter         time.Time
	apply             func(uintptr)
	report            func(string)
	timer             *time.Timer
	eventPending      bool
	version           uint64
	retries           int
	fallback, stopped bool
}

func startDisplayWatcher(apply func(uintptr), report func(string)) *displayWatcher {
	w := &displayWatcher{apply: apply, report: report}
	for _, events := range [][2]uintptr{{captureForeground, captureForeground}, {captureLocation, captureLocation}, {captureDestroy, captureHide}, {captureCloaked, captureUncloaked}} {
		hook, _, _ := captureSetHook.Call(events[0], events[1], 0, displayCallback, 0, 0, 0)
		if hook == 0 {
			w.fallback = true
			continue
		}
		displayHooks[hook] = w
		w.hooks = append(w.hooks, hook)
	}
	if w.fallback {
		report("hook-fallback")
	}
	return w
}

func (w *displayWatcher) cancel() {
	w.version++
	w.eventPending = false
	if w.timer != nil {
		w.timer.Stop()
		w.timer = nil
	}
}

func (w *displayWatcher) schedule(delay time.Duration) {
	if w.stopped {
		return
	}
	w.cancel()
	version := w.version
	w.timer = time.AfterFunc(delay, func() {
		mygo.RunOnMain(func() {
			if version == w.version {
				w.refresh()
			}
		})
	})
}

func (w *displayWatcher) refresh() {
	if w.stopped {
		return
	}
	w.cancel()
	w.foreground, _, _ = foregroundWindow.Call()
	monitor, known := fullscreenMonitor(w.foreground)
	if delay := w.observe(monitor, known, time.Now()); delay > 0 && !w.eventPending {
		w.schedule(delay)
	}
}

// Keep the last confirmed monitor through black frames. Confirm an exit
// again after the display settles before restoring topmost windows.
func (w *displayWatcher) observe(monitor uintptr, known bool, now time.Time) time.Duration {
	if !known {
		w.exitAfter = time.Time{}
		if w.retries == 0 {
			w.report("foreground-unavailable")
		}
		w.retries++
		if w.retries <= quickRetries {
			return foregroundRetry
		}
		return slowRetry
	}
	w.retries = 0
	if w.monitor != 0 && monitor == 0 {
		if w.exitAfter.IsZero() {
			w.exitAfter = now.Add(displaySettleDelay)
		}
		if now.Before(w.exitAfter) {
			return w.exitAfter.Sub(now)
		}
	}
	w.exitAfter = time.Time{}
	w.monitor = monitor
	w.apply(monitor)
	if w.fallback {
		return slowRetry
	}
	return 0
}

func (w *displayWatcher) stop() {
	w.stopped = true
	w.cancel()
	for _, hook := range w.hooks {
		delete(displayHooks, hook)
		captureUnhook.Call(hook)
	}
}
