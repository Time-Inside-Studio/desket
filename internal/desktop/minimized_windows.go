package desktop

import (
	"errors"
	"syscall"

	"github.com/egoist/mygo"
)

var showWindow = syscall.NewLazyDLL("user32.dll").NewProc("ShowWindow")

func hideWindow(w *mygo.Window, onHide func()) {
	// SW_HIDE may activate another window. Keep an iconic window out of
	// activation and z-order changes during a quick hide (WinUser.h).
	const (
		swpNoSize     = 0x0001
		swpNoMove     = 0x0002
		swpNoZOrder   = 0x0004
		swpNoActivate = 0x0010
		swpHideWindow = 0x0080
	)
	mygo.RunOnMain(func() {
		if w.IsMinimized() && w.IsVisible() {
			flags := uintptr(swpHideWindow | swpNoActivate | swpNoZOrder | swpNoMove | swpNoSize)
			if ok, _, _ := setWindowPos.Call(w.NativeHandle(), 0, 0, 0, 0, 0, flags); ok != 0 {
				onHide()
				return
			}
		}
		w.Hide()
	})
}

func showMinimizedInactive(w *mygo.Window, onShow func()) error {
	// SW_SHOWNOACTIVATE would first restore the contents of a minimized chat.
	const swShowMinNoActive = 7 // WinUser.h, SW_SHOWMINNOACTIVE
	var err error
	mygo.RunOnMain(func() {
		if w.IsDestroyed() {
			return
		}
		// ShowWindow returns the previous visibility, not a success flag.
		wasVisible, _, _ := showWindow.Call(w.NativeHandle(), swShowMinNoActive)
		if !w.IsVisible() || !w.IsMinimized() {
			err = errors.New("could not show minimized window")
			return
		}
		if wasVisible == 0 {
			onShow() // Direct Win32 calls bypass mygo's OnShow callback.
		}
	})
	return err
}
