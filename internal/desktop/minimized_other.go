//go:build !windows

package desktop

import "github.com/egoist/mygo"

func hideWindow(w *mygo.Window, _ func()) { w.Hide() }

func showMinimizedInactive(w *mygo.Window, _ func()) error {
	mygo.RunOnMain(func() {
		if w.IsDestroyed() {
			return
		}
		w.ShowInactive()
		if !w.IsMinimized() {
			w.Minimize()
		}
	})
	return nil
}
