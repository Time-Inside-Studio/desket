package desktop

import (
	"fmt"
	"syscall"

	"github.com/egoist/mygo"
)

var setWindowPos = syscall.NewLazyDLL("user32.dll").NewProc("SetWindowPos")

func moveTop(window *mygo.Window) error {
	const (
		hwndTop       = 0
		swpNoSize     = 0x0001
		swpNoMove     = 0x0002
		swpNoActivate = 0x0010
	)
	var err error
	mygo.RunOnMain(func() {
		if !window.IsVisible() || window.IsMinimized() {
			return
		}
		result, _, callErr := setWindowPos.Call(window.NativeHandle(), hwndTop, 0, 0, 0, 0, swpNoSize|swpNoMove|swpNoActivate)
		if result == 0 {
			err = fmt.Errorf("raise window: %w", callErr)
		}
	})
	return err
}
