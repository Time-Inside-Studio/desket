//go:build !windows

package desktop

import "github.com/egoist/mygo"

func watchWindowScale(*mygo.Window, func()) {}

type displayWatcher struct{}

func startDisplayWatcher(func(uintptr), func(string)) *displayWatcher { return &displayWatcher{} }
func (*displayWatcher) refresh()                                      {}
func (*displayWatcher) stop()                                         {}
func windowMonitor(*mygo.Window) uintptr                              { return 0 }
