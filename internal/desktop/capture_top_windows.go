//go:build windows

package desktop

import (
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"
)

// syscall.NewCallback allocations live for the process lifetime. Reuse two
// callbacks across watcher restarts, and resolve their current owner by token.
var captureWindowsHooks sync.Map
var captureWindowsEnums sync.Map
var captureWindowsNext atomic.Uint64
var captureWindowsHookCallback = syscall.NewCallback(func(hook, event, hwnd, object, child, thread, timestamp uintptr) uintptr {
	if value, ok := captureWindowsHooks.Load(hook); ok {
		return value.(*windowsCaptureWatcher).onEvent(hook, event, hwnd, object, child, thread, timestamp)
	}
	return 0
})
var captureWindowsEnumCallback = syscall.NewCallback(func(hwnd, token uintptr) uintptr {
	if value, ok := captureWindowsEnums.Load(token); ok {
		return value.(*windowsCaptureWatcher).onEnumerated(hwnd, token)
	}
	return 1
})

const (
	captureForeground     = 0x0003
	captureDestroy        = 0x8001
	captureShow           = 0x8002
	captureHide           = 0x8003
	captureLocation       = 0x800b
	captureCloaked        = 0x8017
	captureUncloaked      = 0x8018
	captureObjectWindow   = 0
	captureChildSelf      = 0
	captureSkipOwn        = 0x0002
	captureQuit           = 0x0012
	captureQueryLimited   = 0x1000
	captureMonitorNearest = 2
	capturePixelSlop      = 2 // physical/virtualized pixels at the monitor edge
)

var (
	captureUser32      = syscall.NewLazyDLL("user32.dll")
	captureKernel32    = syscall.NewLazyDLL("kernel32.dll")
	captureSetHook     = captureUser32.NewProc("SetWinEventHook")
	captureUnhook      = captureUser32.NewProc("UnhookWinEvent")
	capturePeek        = captureUser32.NewProc("PeekMessageW")
	captureGetMessage  = captureUser32.NewProc("GetMessageW")
	captureTranslate   = captureUser32.NewProc("TranslateMessage")
	captureDispatch    = captureUser32.NewProc("DispatchMessageW")
	capturePostThread  = captureUser32.NewProc("PostThreadMessageW")
	captureWindowPID   = captureUser32.NewProc("GetWindowThreadProcessId")
	captureVisible     = captureUser32.NewProc("IsWindowVisible")
	captureIconic      = captureUser32.NewProc("IsIconic")
	captureWindowRect  = captureUser32.NewProc("GetWindowRect")
	captureMonitor     = captureUser32.NewProc("MonitorFromWindow")
	captureMonitorInfo = captureUser32.NewProc("GetMonitorInfoW")
	captureEnumWindows = captureUser32.NewProc("EnumWindows")
	captureThreadID    = captureKernel32.NewProc("GetCurrentThreadId")
	captureOpenProcess = captureKernel32.NewProc("OpenProcess")
	captureCloseHandle = captureKernel32.NewProc("CloseHandle")
	captureImageName   = captureKernel32.NewProc("QueryFullProcessImageNameW")
)

// MSG layout from WinUser.h, including lPrivate on 32- and 64-bit builds.
type captureMessage struct {
	Window  uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Point   struct{ X, Y int32 }
	Private uint32
}

type captureRect struct{ Left, Top, Right, Bottom int32 }
type captureDisplay struct {
	Size    uint32
	Monitor captureRect
	Work    captureRect
	Flags   uint32
}

type windowsCaptureWatcher struct {
	threadID uint32
	hooks    []uintptr
	tracked  map[uintptr]struct{}
	active   bool
	updates  chan bool
	stop     chan struct{}
	ready    chan struct{}
	done     chan struct{}
	once     sync.Once
}

func startCaptureWatcher(apply func(bool)) captureWatcher {
	w := &windowsCaptureWatcher{
		tracked: make(map[uintptr]struct{}), updates: make(chan bool, 1),
		stop: make(chan struct{}), ready: make(chan struct{}), done: make(chan struct{}),
	}
	// Never block the system hook while the UI thread is handling an event.
	go func() {
		for {
			select {
			case active := <-w.updates:
				apply(active)
			case <-w.stop:
				return
			}
		}
	}()
	go w.run()
	return w
}

func (w *windowsCaptureWatcher) run() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(w.done)
	thread, _, _ := captureThreadID.Call()
	w.threadID = uint32(thread)
	var msg captureMessage
	// Create the thread's queue before allowing Stop to post WM_QUIT.
	capturePeek.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0, 0)
	close(w.ready)
	for _, pair := range [][2]uintptr{
		{captureForeground, captureForeground}, {captureDestroy, captureHide},
		{captureLocation, captureLocation}, {captureCloaked, captureUncloaked},
	} {
		hook, _, _ := captureSetHook.Call(pair[0], pair[1], 0, captureWindowsHookCallback, 0, 0, captureSkipOwn)
		if hook != 0 {
			captureWindowsHooks.Store(hook, w)
			w.hooks = append(w.hooks, hook)
		}
	}
	defer func() {
		for _, hook := range w.hooks {
			captureUnhook.Call(hook)
			captureWindowsHooks.Delete(hook)
		}
	}()
	if len(w.hooks) == 0 {
		return
	}
	token := uintptr(captureWindowsNext.Add(1))
	captureWindowsEnums.Store(token, w)
	captureEnumWindows.Call(captureWindowsEnumCallback, token)
	captureWindowsEnums.Delete(token)
	for {
		result, _, _ := captureGetMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(result) <= 0 {
			return
		}
		captureTranslate.Call(uintptr(unsafe.Pointer(&msg)))
		captureDispatch.Call(uintptr(unsafe.Pointer(&msg)))
	}
}

func (w *windowsCaptureWatcher) Stop() {
	w.once.Do(func() {
		close(w.stop)
		select {
		case <-w.ready:
			capturePostThread.Call(uintptr(w.threadID), captureQuit, 0, 0)
		case <-w.done:
		}
	})
	<-w.done
}

func (w *windowsCaptureWatcher) onEnumerated(hwnd, _ uintptr) uintptr {
	w.update(hwnd)
	return 1
}

// WinEvent hooks receive a pointer-sized argument for each callback value.
func (w *windowsCaptureWatcher) onEvent(_, event, hwnd, object, child, _, _ uintptr) uintptr {
	if hwnd == 0 || int32(object) != captureObjectWindow || int32(child) != captureChildSelf {
		return 0
	}
	switch event {
	case captureDestroy, captureHide, captureCloaked:
		delete(w.tracked, hwnd)
		w.publish()
	case captureForeground, captureShow, captureLocation, captureUncloaked:
		w.update(hwnd)
	}
	return 0
}

func (w *windowsCaptureWatcher) update(hwnd uintptr) {
	if isCaptureOverlay(hwnd) {
		w.tracked[hwnd] = struct{}{}
	} else {
		delete(w.tracked, hwnd)
	}
	w.publish()
}

func (w *windowsCaptureWatcher) publish() {
	active := len(w.tracked) > 0
	if active == w.active {
		return
	}
	w.active = active
	// Coalesce bursts while keeping the last state. Only the hook thread sends.
	select {
	case w.updates <- active:
	default:
		select {
		case <-w.updates:
		default:
		}
		select {
		case w.updates <- active:
		default:
		}
	}
}

func isCaptureOverlay(hwnd uintptr) bool {
	visible, _, _ := captureVisible.Call(hwnd)
	iconic, _, _ := captureIconic.Call(hwnd)
	if visible == 0 || iconic != 0 {
		return false
	}
	var bounds captureRect
	if ok, _, _ := captureWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&bounds))); ok == 0 {
		return false
	}
	monitor, _, _ := captureMonitor.Call(hwnd, captureMonitorNearest)
	info := captureDisplay{Size: uint32(unsafe.Sizeof(captureDisplay{}))}
	if monitor == 0 {
		return false
	}
	if ok, _, _ := captureMonitorInfo.Call(monitor, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return false
	}
	area := info.Monitor
	if !captureCoversDisplay(
		captureArea{float64(bounds.Left), float64(bounds.Top), float64(bounds.Right), float64(bounds.Bottom)},
		captureArea{float64(area.Left), float64(area.Top), float64(area.Right), float64(area.Bottom)}, capturePixelSlop,
	) {
		return false
	}
	var pid uint32
	if thread, _, _ := captureWindowPID.Call(hwnd, uintptr(unsafe.Pointer(&pid))); thread == 0 || pid == 0 {
		return false
	}
	process, _, _ := captureOpenProcess.Call(captureQueryLimited, 0, uintptr(pid))
	if process == 0 {
		return false
	}
	defer captureCloseHandle.Call(process)
	var name [32768]uint16
	length := uint32(len(name))
	if ok, _, _ := captureImageName.Call(process, 0, uintptr(unsafe.Pointer(&name[0])), uintptr(unsafe.Pointer(&length))); ok == 0 {
		return false
	}
	return captureExecutableAllowed(filepath.Base(syscall.UTF16ToString(name[:length])))
}
