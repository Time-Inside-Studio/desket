package desktop

import (
	"slices"
	"strings"
	"sync"
)

var (
	systemFontsMu     sync.Mutex
	systemFontsCache  []string
	systemFontsCached bool
)

// ListSystemFonts returns normalized, deduplicated font family names installed
// on the current machine. Successful results are cached in memory; failures do
// not poison the cache so callers can retry.
func ListSystemFonts() ([]string, error) {
	systemFontsMu.Lock()
	defer systemFontsMu.Unlock()

	if systemFontsCached {
		return slices.Clone(systemFontsCache), nil
	}

	raw, err := enumerateSystemFonts()
	if err != nil {
		return nil, err
	}

	normalized := normalizeFontFamilies(raw)
	systemFontsCache = normalized
	systemFontsCached = true
	return slices.Clone(normalized), nil
}

func normalizeFontFamilies(raw []string) []string {
	if len(raw) == 0 {
		return []string{}
	}

	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, entry := range raw {
		name := strings.TrimSpace(entry)
		if name == "" {
			continue
		}
		// Skip Windows vertical fonts (@...) and macOS private UI fonts (....)
		if strings.HasPrefix(name, "@") || strings.HasPrefix(name, ".") {
			continue
		}
		key := strings.ToLower(name)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, name)
	}

	slices.SortFunc(out, func(a, b string) int {
		la, lb := strings.ToLower(a), strings.ToLower(b)
		if cmp := strings.Compare(la, lb); cmp != 0 {
			return cmp
		}
		return strings.Compare(a, b)
	})
	return out
}
