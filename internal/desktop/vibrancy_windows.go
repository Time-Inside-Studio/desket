//go:build windows

package desktop

import (
	"syscall"
	"unsafe"
)

var procRtlGetNtVersionNumbers = syscall.NewLazyDLL("ntdll.dll").NewProc("RtlGetNtVersionNumbers")

// SupportsVibrancy reports whether this Windows build supports Windows 11 22H2+
// system backdrop materials (Mica / Acrylic), matching mygo's backdrop check.
func SupportsVibrancy() bool {
	if procRtlGetNtVersionNumbers.Find() != nil {
		return false
	}
	var major, minor, build uint32
	procRtlGetNtVersionNumbers.Call(
		uintptr(unsafe.Pointer(&major)),
		uintptr(unsafe.Pointer(&minor)),
		uintptr(unsafe.Pointer(&build)),
	)
	return (build & 0xFFFF) >= 22621
}
