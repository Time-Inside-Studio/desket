package desktop

import (
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestSystemFontsNormalize(t *testing.T) {
	raw := []string{
		"",
		"   ",
		"@Microsoft YaHei",
		"@SimSun",
		".SF NS Text",
		".AppleSystemUIFont",
		"  Segoe UI  ",
		"segoe ui",
		"Arial",
		"arial",
		"Consolas",
		"Microsoft YaHei",
	}

	got := normalizeFontFamilies(raw)
	want := []string{"Arial", "Consolas", "Microsoft YaHei", "Segoe UI"}
	if !slices.Equal(got, want) {
		t.Fatalf("normalizeFontFamilies() = %v, want %v", got, want)
	}

	empty := normalizeFontFamilies(nil)
	if empty == nil || len(empty) != 0 {
		t.Fatalf("normalizeFontFamilies(nil) = %#v, want non-nil empty slice", empty)
	}
}

func TestSystemFontsList(t *testing.T) {
	fonts, err := ListSystemFonts()
	if err != nil {
		t.Fatalf("ListSystemFonts() error = %v", err)
	}
	if (runtime.GOOS == "windows" || runtime.GOOS == "darwin") && len(fonts) == 0 {
		t.Fatalf("ListSystemFonts() returned empty list on %s", runtime.GOOS)
	}
	for _, name := range fonts {
		if strings.TrimSpace(name) == "" {
			t.Fatalf("ListSystemFonts() returned blank font name")
		}
		if strings.HasPrefix(name, "@") || strings.HasPrefix(name, ".") {
			t.Fatalf("ListSystemFonts() leaked filtered font name %q", name)
		}
	}

	// Verify callers receive a defensive copy.
	if len(fonts) > 0 {
		first := fonts[0]
		fonts[0] = "MUTATED"
		again, err := ListSystemFonts()
		if err != nil {
			t.Fatalf("second ListSystemFonts() error = %v", err)
		}
		if again[0] != first {
			t.Fatalf("cache was mutated: got %q, want %q", again[0], first)
		}
	}
}
