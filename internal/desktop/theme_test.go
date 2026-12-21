package desktop

import (
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

func TestNativeMetricsMatchRenderer(t *testing.T) {
	css, err := os.ReadFile("../../src/renderer/main/theme.css")
	if err != nil {
		t.Fatal(err)
	}
	for name, value := range map[string]int{
		"ui-unit": nativeUnit, "radius": nativePanelRadius,
		"ui-compact-height": nativeCompactHeight, "ui-small-height": nativeSmallHeight, "ui-field-height": nativeFieldHeight,
		"ui-detail": nativeDetailSize, "ui-micro": nativeMicroSize, "ui-caption": nativeCaptionSize,
		"ui-body": nativeBodySize, "ui-reading": nativeReadingSize, "ui-heading": nativeHeadingSize,
	} {
		declaration := fmt.Sprintf("--%s: %dpx;", name, value)
		if !strings.Contains(string(css), declaration) {
			t.Errorf("expected renderer token %s", declaration)
		}
	}
}

func TestNativeThemeFollowsMainWindow(t *testing.T) {
	host := &Host{}
	var rendered *ui.Theme
	draw := host.theme.wrap(func(ctx *ui.Context) { rendered = ctx.Theme() })
	view := ui.NewTester(draw, 100, 100)
	view.SetPreferences(ui.Preferences{Accent: ui.Hex("#ff0000"), TextScale: 1.5})
	palette := map[string]string{
		"background": "#18181c", "accent": "#59aaff", "accentText": "#123", "border": "invalid", "danger": "#ff9ba6",
	}
	if err := host.setNativeTheme(mygo.ThemeDark, palette); err != nil {
		t.Fatal(err)
	}
	view.Frame()
	if !rendered.Dark || rendered.Accent != ui.Hex("#59aaff") || rendered.AccentText != ui.Hex("#112233") || rendered.Background != ui.Hex("#18181c") {
		t.Fatalf("unexpected dark palette: %+v", rendered)
	}
	if rendered.Danger != ui.Hex("#ff9ba6") {
		t.Fatal("expected the renderer's destructive color")
	}
	if rendered.Border != ui.DarkTheme().Border || rendered.FontSize != ui.DarkTheme().FontSize*1.5 {
		t.Fatal("expected default border and desktop text scaling")
	}
	if err := host.setNativeTheme(mygo.ThemeLight, map[string]string{"surface": "#fff", "accent": "#006abb"}); err != nil {
		t.Fatal(err)
	}
	view.Frame()
	if rendered.Dark || rendered.Surface != ui.Hex("#fff") || rendered.Accent != ui.Hex("#006abb") {
		t.Fatalf("unexpected light palette: %+v", rendered)
	}
	toolbar := &Toolbar{}
	view = ui.NewTester(host.theme.wrap(func(ctx *ui.Context) {
		toolbar.view(ctx)
		rendered = ctx.Theme()
	}), 100, 100)
	view.Frame()
	if rendered.Background.A != 0 || rendered.Accent != ui.Hex("#006abb") || host.theme.current.Load().Background.A == 0 {
		t.Fatal("expected the new toolbar alone to have a transparent background")
	}
}
