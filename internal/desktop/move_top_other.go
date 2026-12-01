//go:build !windows

package desktop

import "github.com/egoist/mygo"

func moveTop(window *mygo.Window) error {
	mygo.RunOnMain(func() {
		if window.IsVisible() && !window.IsMinimized() {
			window.ShowInactive()
		}
	})
	return nil
}
