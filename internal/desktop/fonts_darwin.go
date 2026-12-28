//go:build darwin

package desktop

import (
	"fmt"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

const cfStringEncodingUTF8 = 0x08000100

var darwinFonts struct {
	once                   sync.Once
	err                    error
	copyAvailableFamilies  func() uintptr
	cfArrayGetCount        func(uintptr) int
	cfArrayGetValueAtIndex func(uintptr, int) uintptr
	cfStringGetCString     func(uintptr, *byte, int, uint32) bool
	cfStringGetLength      func(uintptr) int
	cfStringMaxSize        func(int, uint32) int
	cfRelease              func(uintptr)
}

func loadDarwinFonts() error {
	darwinFonts.once.Do(func() {
		ct, err := purego.Dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			darwinFonts.err = fmt.Errorf("fonts: open CoreText: %w", err)
			return
		}
		cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			darwinFonts.err = fmt.Errorf("fonts: open CoreFoundation: %w", err)
			return
		}
		purego.RegisterLibFunc(&darwinFonts.copyAvailableFamilies, ct, "CTFontManagerCopyAvailableFontFamilyNames")
		purego.RegisterLibFunc(&darwinFonts.cfArrayGetCount, cf, "CFArrayGetCount")
		purego.RegisterLibFunc(&darwinFonts.cfArrayGetValueAtIndex, cf, "CFArrayGetValueAtIndex")
		purego.RegisterLibFunc(&darwinFonts.cfStringGetCString, cf, "CFStringGetCString")
		purego.RegisterLibFunc(&darwinFonts.cfStringGetLength, cf, "CFStringGetLength")
		purego.RegisterLibFunc(&darwinFonts.cfStringMaxSize, cf, "CFStringGetMaximumSizeForEncoding")
		purego.RegisterLibFunc(&darwinFonts.cfRelease, cf, "CFRelease")
	})
	return darwinFonts.err
}

func enumerateSystemFonts() ([]string, error) {
	if err := loadDarwinFonts(); err != nil {
		return nil, err
	}

	families := darwinFonts.copyAvailableFamilies()
	if families == 0 {
		return nil, fmt.Errorf("fonts: CTFontManagerCopyAvailableFontFamilyNames returned null")
	}
	defer darwinFonts.cfRelease(families)

	count := darwinFonts.cfArrayGetCount(families)
	out := make([]string, 0, count)
	var buf []byte
	for i := 0; i < count; i++ {
		item := darwinFonts.cfArrayGetValueAtIndex(families, i)
		if item == 0 {
			continue
		}
		maxBytes := darwinFonts.cfStringMaxSize(darwinFonts.cfStringGetLength(item), cfStringEncodingUTF8) + 1
		if maxBytes < 1 {
			continue
		}
		if cap(buf) < maxBytes {
			buf = make([]byte, maxBytes)
		} else {
			buf = buf[:maxBytes]
		}
		if !darwinFonts.cfStringGetCString(item, (*byte)(unsafe.Pointer(&buf[0])), len(buf), cfStringEncodingUTF8) {
			continue
		}
		end := 0
		for end < len(buf) && buf[end] != 0 {
			end++
		}
		out = append(out, string(buf[:end]))
	}
	return out, nil
}
