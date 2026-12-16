//go:build !windows && !darwin

package desktop

// SupportsVibrancy reports whether this platform supports native window vibrancy.
func SupportsVibrancy() bool {
	return false
}
