//go:build darwin

package desktop

import (
	"fmt"
	"os"
	"structs"
	"sync"
	"sync/atomic"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/egoist/mygo"
)

const (
	captureAXSuccess    = 0
	captureAXPoint      = 1
	captureAXSize       = 2
	captureAXTimeout    = float32(0.2) // seconds, per accessibility request
	captureDisplayLimit = 64
	captureMacPointSlop = 2.0 // display points at the edge of a monitor
)

type capturePoint struct {
	_    structs.HostLayout
	X, Y float64
}
type captureSize struct {
	_             structs.HostLayout
	Width, Height float64
}
type captureBounds struct {
	_      structs.HostLayout
	Origin capturePoint
	Size   captureSize
}

var captureMac struct {
	once            sync.Once
	err             error
	observerCreate  func(int32, uintptr, *uintptr) int32
	addNotification func(uintptr, uintptr, uintptr, uintptr) int32
	observerSource  func(uintptr) uintptr
	createApp       func(int32) uintptr
	copyAttribute   func(uintptr, uintptr, *uintptr) int32
	setTimeout      func(uintptr, float32) int32
	valueGet        func(uintptr, int32, unsafe.Pointer) bool
	trusted         func() bool
	getMainLoop     func() uintptr
	addSource       func(uintptr, uintptr, uintptr)
	removeSource    func(uintptr, uintptr, uintptr)
	retain          func(uintptr) uintptr
	release         func(uintptr)
	equal           func(uintptr, uintptr) bool
	arrayCount      func(uintptr) int
	arrayValue      func(uintptr, int) uintptr
	displayList     func(uint32, *uint32, *uint32) int32
	displayBounds   func(uint32) captureBounds
	callback        uintptr
	commonMode      uintptr
	class           objc.Class
}

// Accessibility and workspace callbacks can arrive from another thread, so
// they schedule process snapshots on the UI thread.
var captureMacObservers sync.Map  // AXObserverRef -> *captureMacApp
var captureMacWorkspaces sync.Map // Objective-C observer -> *darwinCaptureWatcher

func loadCaptureMac() error {
	captureMac.once.Do(func() {
		if _, err := purego.Dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", purego.RTLD_NOW|purego.RTLD_GLOBAL); err != nil {
			captureMac.err = err
			return
		}
		ax, err := purego.Dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			captureMac.err = err
			return
		}
		cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			captureMac.err = err
			return
		}
		cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			captureMac.err = err
			return
		}
		purego.RegisterLibFunc(&captureMac.observerCreate, ax, "AXObserverCreate")
		purego.RegisterLibFunc(&captureMac.addNotification, ax, "AXObserverAddNotification")
		purego.RegisterLibFunc(&captureMac.observerSource, ax, "AXObserverGetRunLoopSource")
		purego.RegisterLibFunc(&captureMac.createApp, ax, "AXUIElementCreateApplication")
		purego.RegisterLibFunc(&captureMac.copyAttribute, ax, "AXUIElementCopyAttributeValue")
		purego.RegisterLibFunc(&captureMac.setTimeout, ax, "AXUIElementSetMessagingTimeout")
		purego.RegisterLibFunc(&captureMac.valueGet, ax, "AXValueGetValue")
		purego.RegisterLibFunc(&captureMac.trusted, ax, "AXIsProcessTrusted")
		purego.RegisterLibFunc(&captureMac.getMainLoop, cf, "CFRunLoopGetMain")
		purego.RegisterLibFunc(&captureMac.addSource, cf, "CFRunLoopAddSource")
		purego.RegisterLibFunc(&captureMac.removeSource, cf, "CFRunLoopRemoveSource")
		purego.RegisterLibFunc(&captureMac.retain, cf, "CFRetain")
		purego.RegisterLibFunc(&captureMac.release, cf, "CFRelease")
		purego.RegisterLibFunc(&captureMac.equal, cf, "CFEqual")
		purego.RegisterLibFunc(&captureMac.arrayCount, cf, "CFArrayGetCount")
		purego.RegisterLibFunc(&captureMac.arrayValue, cf, "CFArrayGetValueAtIndex")
		mode, err := purego.Dlsym(cf, "kCFRunLoopCommonModes")
		if err != nil {
			captureMac.err = err
			return
		}
		captureMac.commonMode = **(**uintptr)(unsafe.Pointer(&mode))
		purego.RegisterLibFunc(&captureMac.displayList, cg, "CGGetActiveDisplayList")
		purego.RegisterLibFunc(&captureMac.displayBounds, cg, "CGDisplayBounds")
		captureMac.callback = purego.NewCallback(func(observer, element, name, _ uintptr) {
			if value, ok := captureMacObservers.Load(observer); ok {
				value.(*captureMacApp).event(element, name)
			}
		})
		captureMac.class, captureMac.err = objc.RegisterClass("DesketCaptureWorkspaceObserver", objc.GetClass("NSObject"), nil, nil, []objc.MethodDef{{
			Cmd: objc.RegisterName("captureWorkspaceNotification:"),
			Fn: func(self objc.ID, _ objc.SEL, _ objc.ID) {
				if value, ok := captureMacWorkspaces.Load(self); ok {
					watcher := value.(*darwinCaptureWatcher)
					mygo.RunOnMain(func() {
						if !watcher.closed.Load() {
							watcher.syncApplications()
						}
					})
				}
			},
		}})
	})
	return captureMac.err
}

func captureSel(name string) objc.SEL { return objc.RegisterName(name) }
func captureString(value string) objc.ID {
	stringObject := objc.ID(objc.GetClass("NSString")).Send(captureSel("stringWithUTF8String:"), value)
	return stringObject.Send(captureSel("copy"))
}

type darwinCaptureWatcher struct {
	apply             func(bool)
	closed            atomic.Bool
	stop              sync.Once
	workspace         objc.ID
	workspaceCenter   objc.ID
	observer          objc.ID
	strings           map[string]objc.ID
	bundleIDs         []objc.ID
	notificationNames []objc.ID
	apps              map[int32]*captureMacApp
	active            bool
	warned            bool
}

type captureMacWindow struct {
	element     uintptr
	fullDisplay bool
}

type captureMacApp struct {
	watcher  *darwinCaptureWatcher
	pid      int32
	element  uintptr
	observer uintptr
	source   uintptr
	windows  []captureMacWindow
}

func startCaptureWatcher(apply func(bool)) captureWatcher {
	w := &darwinCaptureWatcher{apply: apply, apps: make(map[int32]*captureMacApp), strings: make(map[string]objc.ID)}
	if err := loadCaptureMac(); err != nil {
		fmt.Fprintln(os.Stderr, "Desket screenshot window events unavailable")
		return w
	}
	for _, text := range []string{"AXWindowCreated", "AXUIElementDestroyed", "AXResized", "AXMoved", "AXWindows", "AXPosition", "AXSize"} {
		w.strings[text] = captureString(text)
	}
	for _, tool := range captureAllowlist {
		if tool.macBundleID != "" {
			w.bundleIDs = append(w.bundleIDs, captureString(tool.macBundleID))
		}
	}
	w.workspace = objc.ID(objc.GetClass("NSWorkspace")).Send(captureSel("sharedWorkspace"))
	w.workspaceCenter = w.workspace.Send(captureSel("notificationCenter"))
	w.observer = objc.ID(captureMac.class).Send(captureSel("alloc")).Send(captureSel("init"))
	captureMacWorkspaces.Store(w.observer, w)
	for _, name := range []string{"NSWorkspaceDidLaunchApplicationNotification", "NSWorkspaceDidTerminateApplicationNotification", "NSWorkspaceDidActivateApplicationNotification", "NSWorkspaceDidDeactivateApplicationNotification"} {
		notification := captureString(name)
		w.notificationNames = append(w.notificationNames, notification)
		w.workspaceCenter.Send(captureSel("addObserver:selector:name:object:"), w.observer, captureSel("captureWorkspaceNotification:"), notification, objc.ID(0))
	}
	w.syncApplications()
	return w
}

func (w *darwinCaptureWatcher) whitelisted(app objc.ID) bool {
	identifier := app.Send(captureSel("bundleIdentifier"))
	if identifier == 0 {
		return false
	}
	for _, candidate := range w.bundleIDs {
		if identifier.Send(captureSel("isEqualToString:"), candidate) != 0 {
			return true
		}
	}
	return false
}

func (w *darwinCaptureWatcher) syncApplications() {
	if w.closed.Load() || w.workspace == 0 {
		return
	}
	if !captureMac.trusted() {
		for pid, app := range w.apps {
			app.close()
			delete(w.apps, pid)
		}
		w.publish()
		if !w.warned {
			w.warned = true
			fmt.Fprintln(os.Stderr, "Desket screenshot window events require macOS Accessibility access")
		}
		return
	}
	running := w.workspace.Send(captureSel("runningApplications"))
	count := int(running.Send(captureSel("count")))
	seen := make(map[int32]bool)
	for i := 0; i < count; i++ {
		app := running.Send(captureSel("objectAtIndex:"), uintptr(i))
		if !w.whitelisted(app) {
			continue
		}
		pid := int32(app.Send(captureSel("processIdentifier")))
		if pid <= 0 {
			continue
		}
		seen[pid] = true
		if w.apps[pid] == nil {
			if observed := w.observeApp(pid); observed != nil {
				w.apps[pid] = observed
			}
		}
	}
	for pid, app := range w.apps {
		if !seen[pid] {
			app.close()
			delete(w.apps, pid)
		}
	}
	w.publish()
}

func (w *darwinCaptureWatcher) observeApp(pid int32) *captureMacApp {
	app := &captureMacApp{watcher: w, pid: pid, element: captureMac.createApp(pid)}
	if app.element == 0 {
		return nil
	}
	_ = captureMac.setTimeout(app.element, captureAXTimeout)
	if captureMac.observerCreate(pid, captureMac.callback, &app.observer) != captureAXSuccess || app.observer == 0 {
		captureMac.release(app.element)
		return nil
	}
	if captureMac.addNotification(app.observer, app.element, uintptr(w.strings["AXWindowCreated"]), 0) != captureAXSuccess {
		captureMac.release(app.observer)
		captureMac.release(app.element)
		return nil
	}
	app.source = captureMac.observerSource(app.observer)
	captureMacObservers.Store(app.observer, app)
	captureMac.addSource(captureMac.getMainLoop(), app.source, captureMac.commonMode)
	// A screenshot may already be open when Desket starts or when permission is granted.
	var windows uintptr
	if captureMac.copyAttribute(app.element, uintptr(w.strings["AXWindows"]), &windows) == captureAXSuccess && windows != 0 {
		for i, n := 0, captureMac.arrayCount(windows); i < n; i++ {
			app.addWindow(captureMac.arrayValue(windows, i))
		}
		captureMac.release(windows)
	}
	return app
}

func (a *captureMacApp) addWindow(element uintptr) {
	if element == 0 {
		return
	}
	for _, current := range a.windows {
		if captureMac.equal(current.element, element) {
			return
		}
	}
	_ = captureMac.setTimeout(element, captureAXTimeout)
	w := a.watcher
	if captureMac.addNotification(a.observer, element, uintptr(w.strings["AXUIElementDestroyed"]), 0) != captureAXSuccess {
		return
	}
	_ = captureMac.addNotification(a.observer, element, uintptr(w.strings["AXMoved"]), 0)
	_ = captureMac.addNotification(a.observer, element, uintptr(w.strings["AXResized"]), 0)
	captureMac.retain(element)
	a.windows = append(a.windows, captureMacWindow{element: element, fullDisplay: w.fullDisplay(element)})
}

func (a *captureMacApp) event(element, name uintptr) {
	w := a.watcher
	if w.closed.Load() {
		return
	}
	switch {
	case captureMac.equal(name, uintptr(w.strings["AXWindowCreated"])):
		a.addWindow(element)
	case captureMac.equal(name, uintptr(w.strings["AXUIElementDestroyed"])):
		for i, window := range a.windows {
			if captureMac.equal(window.element, element) {
				captureMac.release(window.element)
				a.windows = append(a.windows[:i], a.windows[i+1:]...)
				break
			}
		}
	case captureMac.equal(name, uintptr(w.strings["AXMoved"])), captureMac.equal(name, uintptr(w.strings["AXResized"])):
		for i := range a.windows {
			if captureMac.equal(a.windows[i].element, element) {
				a.windows[i].fullDisplay = w.fullDisplay(element)
				break
			}
		}
	}
	w.publish()
}

func (w *darwinCaptureWatcher) fullDisplay(element uintptr) bool {
	var positionValue, sizeValue uintptr
	if captureMac.copyAttribute(element, uintptr(w.strings["AXPosition"]), &positionValue) != captureAXSuccess || positionValue == 0 {
		return false
	}
	defer captureMac.release(positionValue)
	if captureMac.copyAttribute(element, uintptr(w.strings["AXSize"]), &sizeValue) != captureAXSuccess || sizeValue == 0 {
		return false
	}
	defer captureMac.release(sizeValue)
	var point capturePoint
	var size captureSize
	if !captureMac.valueGet(positionValue, captureAXPoint, unsafe.Pointer(&point)) || !captureMac.valueGet(sizeValue, captureAXSize, unsafe.Pointer(&size)) {
		return false
	}
	var displays [captureDisplayLimit]uint32
	var count uint32
	if captureMac.displayList(captureDisplayLimit, &displays[0], &count) != 0 {
		return false
	}
	if count > captureDisplayLimit {
		count = captureDisplayLimit
	}
	for _, display := range displays[:count] {
		area := captureMac.displayBounds(display)
		if captureCoversDisplay(
			captureArea{point.X, point.Y, point.X + size.Width, point.Y + size.Height},
			captureArea{area.Origin.X, area.Origin.Y, area.Origin.X + area.Size.Width, area.Origin.Y + area.Size.Height}, captureMacPointSlop,
		) {
			return true
		}
	}
	return false
}

func (w *darwinCaptureWatcher) publish() {
	active := false
	for _, app := range w.apps {
		for _, window := range app.windows {
			if window.fullDisplay {
				active = true
				break
			}
		}
		if active {
			break
		}
	}
	if active != w.active {
		w.active = active
		w.apply(active)
	}
}

func (a *captureMacApp) close() {
	captureMacObservers.Delete(a.observer)
	if a.source != 0 {
		captureMac.removeSource(captureMac.getMainLoop(), a.source, captureMac.commonMode)
	}
	for _, window := range a.windows {
		captureMac.release(window.element)
	}
	if a.observer != 0 {
		captureMac.release(a.observer)
	}
	if a.element != 0 {
		captureMac.release(a.element)
	}
	a.windows = nil
}

func (w *darwinCaptureWatcher) Stop() {
	w.stop.Do(func() {
		w.closed.Store(true)
		if w.workspaceCenter != 0 && w.observer != 0 {
			w.workspaceCenter.Send(captureSel("removeObserver:"), w.observer)
		}
		captureMacWorkspaces.Delete(w.observer)
		for _, app := range w.apps {
			app.close()
		}
		if w.observer != 0 {
			w.observer.Send(captureSel("release"))
		}
		for _, value := range w.notificationNames {
			value.Send(captureSel("release"))
		}
		for _, value := range w.strings {
			value.Send(captureSel("release"))
		}
		for _, value := range w.bundleIDs {
			value.Send(captureSel("release"))
		}
	})
}
