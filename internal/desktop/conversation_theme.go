package desktop

import (
	"math"

	"github.com/egoist/mygo/ui"
)

type conversationColors struct {
	Accent, Background, Foreground, Muted string
}

func luminance(c ui.Color) float64 {
	linear := func(v uint8) float64 {
		x := float64(v) / 255
		if x <= 0.04045 {
			return x / 12.92
		}
		return math.Pow((x+0.055)/1.055, 2.4)
	}
	return .2126*linear(c.R) + .7152*linear(c.G) + .0722*linear(c.B)
}

func readableOn(color, surface ui.Color, ratio float64) ui.Color {
	a, b := luminance(color), luminance(surface)
	if (max(a, b)+.05)/(min(a, b)+.05) >= ratio {
		return color
	}
	if b > .179 {
		return ui.RGB(0, 0, 0)
	}
	return ui.RGB(255, 255, 255)
}

func (colors conversationColors) apply(t ui.Theme) ui.Theme {
	if colors == (conversationColors{}) {
		return t
	}
	tint := func(value string, fallback ui.Color) ui.Color {
		if len(value) == 7 && paletteHex.MatchString(value) {
			return ui.Hex(value)
		}
		return fallback
	}
	surface := tint(colors.Background, t.Surface)
	text := readableOn(tint(colors.Foreground, t.Text), surface, 4.5)
	if surface != t.Surface || text != t.Text {
		t.Dark = luminance(surface) < .179
		t.Surface, t.Text = surface, text
		t.SurfaceHover = surface.Mix(text, .08)
		t.SurfacePressed = surface.Mix(text, .14)
		t.Border = surface.Mix(text, .18)
		t.TextMuted = surface.Mix(text, .72)
		t.Danger = readableOn(t.Danger, surface, 3)
	}
	t.TextMuted = readableOn(tint(colors.Muted, t.TextMuted), surface, 3)
	accent := readableOn(tint(colors.Accent, t.Accent), surface, 3)
	t = *t.WithAccent(accent)
	t.AccentText = readableOn(t.AccentText, accent, 4.5)
	t.InactiveAccent = accent
	return t
}
