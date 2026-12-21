package desktop

import (
	"fmt"
	"regexp"
	"sync/atomic"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

const (
	nativeUnit          = 4
	nativeCompactGap    = nativeUnit * 3 / 2
	nativeControlGap    = nativeUnit * 2
	nativeRowPadding    = nativeUnit * 5 / 2
	nativeFieldPadding  = nativeUnit * 3
	nativePanelGap      = nativeUnit * 4
	nativeCompactHeight = 30
	nativeSmallHeight   = 32
	nativeFieldHeight   = 36
	nativePanelRadius   = 9

	nativeDetailSize  = 10
	nativeMicroSize   = 11
	nativeCaptionSize = 12
	nativeBodySize    = 13
	nativeReadingSize = 14
	nativeHeadingSize = 15
)

type nativeTheme struct {
	current atomic.Pointer[ui.Theme]
}

func (theme *nativeTheme) wrap(draw func(*ui.Context)) func(*ui.Context) {
	return func(ctx *ui.Context) {
		if base := theme.current.Load(); base != nil {
			preferences := ctx.Preferences()
			preferences.Accent = ui.Color{}
			ctx.SetTheme(base.WithPreferences(preferences))
		}
		draw(ctx)
	}
}

var paletteHex = regexp.MustCompile(`^#[[:xdigit:]]{3}([[:xdigit:]]{3})?$`)

func (h *Host) setNativeTheme(appearance mygo.ThemeSource, palette map[string]string) error {
	var theme *ui.Theme
	switch appearance {
	case mygo.ThemeLight:
		theme = ui.LightTheme()
	case mygo.ThemeDark:
		theme = ui.DarkTheme()
	default:
		return fmt.Errorf("unsupported native appearance %q", appearance)
	}
	if accent := palette["accent"]; paletteHex.MatchString(accent) {
		theme = theme.WithAccent(ui.Hex(accent))
	}
	for name, target := range map[string]*ui.Color{
		"background": &theme.Background, "surface": &theme.Surface,
		"surfaceHover": &theme.SurfaceHover, "surfacePressed": &theme.SurfacePressed,
		"border": &theme.Border, "text": &theme.Text, "textMuted": &theme.TextMuted,
		"accentText": &theme.AccentText, "accentHover": &theme.AccentHover,
		"focus": &theme.Focus, "selection": &theme.Selection, "danger": &theme.Danger,
	} {
		if value := palette[name]; paletteHex.MatchString(value) {
			*target = ui.Hex(value)
		}
	}
	theme.Radius = nativePanelRadius - 2
	h.theme.current.Store(theme)
	h.mu.RLock()
	windows := make([]*mygo.Window, 0, len(h.toolbars)+len(h.wardrobes))
	for _, toolbar := range h.toolbars {
		windows = append(windows, toolbar.Native())
	}
	for _, wardrobe := range h.wardrobes {
		windows = append(windows, wardrobe.Native())
	}
	for _, panel := range h.conversations {
		windows = append(windows, panel.window)
	}
	h.mu.RUnlock()
	for _, window := range windows {
		window.Invalidate()
	}
	return nil
}
