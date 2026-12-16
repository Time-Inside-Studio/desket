//go:build darwin

package desktop

// SupportsVibrancy reports whether macOS supports native NSVisualEffectView vibrancy.
func SupportsVibrancy() bool {
	return true
}
