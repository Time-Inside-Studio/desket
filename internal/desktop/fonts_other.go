//go:build !windows && !darwin

package desktop

func enumerateSystemFonts() ([]string, error) {
	return []string{}, nil
}
