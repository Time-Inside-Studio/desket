//go:build !windows && !darwin

package desktop

type noCaptureWatcher struct{}

func startCaptureWatcher(func(bool)) captureWatcher { return noCaptureWatcher{} }
func (noCaptureWatcher) Stop()                      {}
