//go:build windows

package desktop

import (
	"fmt"
	"sync"
	"syscall"
	"unsafe"
)

const (
	lfFaceSize     = 32
	defaultCharSet = 1 // DEFAULT_CHARSET
)

// logFontW matches the Win32 LOGFONTW prefix of ENUMLOGFONTEXW.
type logFontW struct {
	Height         int32
	Width          int32
	Escapement     int32
	Orientation    int32
	Weight         int32
	Italic         byte
	Underline      byte
	StrikeOut      byte
	CharSet        byte
	OutPrecision   byte
	ClipPrecision  byte
	Quality        byte
	PitchAndFamily byte
	FaceName       [lfFaceSize]uint16
}

var (
	fontsUser32          = syscall.NewLazyDLL("user32.dll")
	fontsGdi32           = syscall.NewLazyDLL("gdi32.dll")
	procGetDC            = fontsUser32.NewProc("GetDC")
	procReleaseDC        = fontsUser32.NewProc("ReleaseDC")
	procEnumFontFamilies = fontsGdi32.NewProc("EnumFontFamiliesExW")

	enumFontsCallbackOnce sync.Once
	enumFontsCallbackPtr  uintptr
	enumFontsCollected    []string
)

func getEnumFontsCallback() uintptr {
	enumFontsCallbackOnce.Do(func() {
		enumFontsCallbackPtr = syscall.NewCallback(func(lpelfe, _, _, _ uintptr) uintptr {
			if lpelfe == 0 {
				return 1
			}
			// EnumFontFamiliesExW supplies an OS-owned ENUMLOGFONTEXW whose first member is LOGFONTW.
			lf := (*logFontW)(unsafe.Pointer(lpelfe))
			enumFontsCollected = append(enumFontsCollected, syscall.UTF16ToString(lf.FaceName[:]))
			return 1
		})
	})
	return enumFontsCallbackPtr
}

// enumerateSystemFonts must be called while systemFontsMu is held.
func enumerateSystemFonts() ([]string, error) {
	hdc, _, callErr := procGetDC.Call(0)
	if hdc == 0 {
		return nil, fmt.Errorf("fonts: GetDC failed: %w", callErr)
	}
	defer procReleaseDC.Call(0, hdc)

	var lf logFontW
	lf.CharSet = defaultCharSet

	enumFontsCollected = enumFontsCollected[:0]
	defer func() {
		enumFontsCollected = nil
	}()

	procEnumFontFamilies.Call(
		hdc,
		uintptr(unsafe.Pointer(&lf)),
		getEnumFontsCallback(),
		0,
		0,
	)

	out := make([]string, len(enumFontsCollected))
	copy(out, enumFontsCollected)
	return out, nil
}
