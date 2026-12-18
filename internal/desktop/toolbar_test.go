package desktop

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
)

func TestToolbarBadgeArtworkFallback(t *testing.T) {
	var collection, role, platform bytes.Buffer
	for _, artwork := range []struct {
		buffer *bytes.Buffer
		width  int
	}{{&collection, 32}, {&role, 48}, {&platform, 64}} {
		if err := png.Encode(artwork.buffer, image.NewNRGBA(image.Rect(0, 0, artwork.width, 32))); err != nil {
			t.Fatal(err)
		}
	}
	file := filepath.Join(t.TempDir(), "role.png")
	if err := os.WriteFile(file, role.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	badge := filepath.Join(t.TempDir(), "collection.png")
	if err := os.WriteFile(badge, collection.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	artwork := toolbarArtwork{CollectionBadge: MediaFile{File: badge, Size: int64(collection.Len())}, RoleBadge: file, PlatformBadge: platform.Bytes()}
	if width, _ := ui.ImageSize(artwork.badgeBitmap()); width != 48 {
		t.Fatalf("expected role artwork, got width %v", width)
	}
	if err := os.WriteFile(file, []byte("invalid image"), 0600); err != nil {
		t.Fatal(err)
	}
	if width, _ := ui.ImageSize(artwork.badgeBitmap()); width != 32 {
		t.Fatalf("expected collection artwork, got width %v", width)
	}
	artwork.CollectionBadge.Size++
	if width, _ := ui.ImageSize(artwork.badgeBitmap()); width != 64 {
		t.Fatalf("expected platform artwork, got width %v", width)
	}
	artwork.RoleBadge = file + ".missing"
	if width, _ := ui.ImageSize(artwork.badgeBitmap()); width != 64 {
		t.Fatalf("expected platform artwork for missing role, got width %v", width)
	}
	artwork.PlatformBadge = nil
	if artwork.badgeBitmap() != nil {
		t.Fatal("expected text fallback")
	}
}

func TestToolbarShowsWakeArtworkAndKeepsRestAction(t *testing.T) {
	icon := func(fill color.RGBA) *ui.Bitmap {
		picture := image.NewRGBA(image.Rect(0, 0, 20, 20))
		draw.Draw(picture, picture.Bounds(), image.NewUniform(fill), image.Point{}, draw.Src)
		return ui.NewBitmap(picture)
	}
	red, green := color.RGBA{R: 255, A: 255}, color.RGBA{G: 255, A: 255}
	actions := make(chan string, 1)
	toolbar := &Toolbar{
		icons:   map[string]*ui.Bitmap{"rest": icon(red), "wake": icon(green)},
		visible: true,
		layout: toolbarLayout{
			Expanded: true,
			Badge:    toolbarRect{Width: 52, Height: 52},
			Buttons:  []toolbarRect{{X: 70, Width: 80, Height: 36}, {X: 70, Y: 40, Width: 80, Height: 36}},
			Labels:   map[string]string{"feed": "Feed", "rest": "Rest", "wake": "Wake"},
		},
		status:   toolbarStatus{InteractionEnabled: true},
		onAction: func(action string) { actions <- action },
	}
	view := ui.NewTester(toolbar.view, 160, 85)
	view.Frame()
	view.Advance(toolbarMenuDuration)
	expectColor := func(want color.RGBA) {
		t.Helper()
		picture := view.Image()
		for x := 74; x < 116; x++ {
			if picture.RGBAAt(x, 58) == want {
				return
			}
		}
		t.Fatalf("expected action artwork color %v", want)
	}
	expectColor(red)
	toolbar.status.Sleeping = true
	view.Frame()
	expectColor(green)
	view.ClickAt(96, 58)
	select {
	case got := <-actions:
		if got != "rest" {
			t.Fatalf("expected rest action, got %q", got)
		}
	case <-time.After(time.Second):
		t.Fatal("expected rest action from the illustrated button")
	}
}

func TestToolbarImageBadgeActivatesAndOpensContextMenu(t *testing.T) {
	actions := make(chan string, 2)
	toolbar := &Toolbar{
		badge:   ui.NewBitmap(image.NewNRGBA(image.Rect(0, 0, 32, 16))),
		visible: true,
		layout: toolbarLayout{
			Badge:  toolbarRect{Width: 52, Height: 52},
			Labels: map[string]string{"expand": "Expand"},
		},
		onAction: func(action string) { actions <- action },
	}
	view := ui.NewTester(toolbar.view, 60, 60)
	expectAction := func(want string) {
		t.Helper()
		select {
		case got := <-actions:
			if got != want {
				t.Fatalf("expected action %q, got %q", want, got)
			}
		case <-time.After(time.Second):
			t.Fatalf("expected action %q", want)
		}
	}
	view.Move(26, 26)
	if view.Cursor() != ui.CursorPointer {
		t.Fatal("expected a hand cursor over the image badge")
	}
	view.ClickAt(26, 26)
	expectAction("toggle")
	view.RightClickAt(26, 26)
	expectAction("menu")
}

func TestToolbarImageBadgeHoverPreservesTransparentCorners(t *testing.T) {
	artwork := image.NewRGBA(image.Rect(0, 0, 52, 52))
	for y := range 52 {
		for x := range 52 {
			dx, dy := x-26, y-26
			if dx*dx+dy*dy <= 20*20 {
				artwork.SetRGBA(x, y, color.RGBA{A: 255})
			}
		}
	}
	toolbar := &Toolbar{
		badge:   ui.NewBitmap(artwork),
		visible: true,
		layout:  toolbarLayout{Badge: toolbarRect{Width: 52, Height: 52}},
	}
	view := ui.NewTester(toolbar.view, 60, 60)
	view.Move(26, 26)
	view.Advance(120 * time.Millisecond)
	rendered := view.Image()
	if got := rendered.RGBAAt(6, 6).A; got != 0 {
		t.Fatalf("expected a transparent corner on hover, got alpha %d", got)
	}
	if got := rendered.RGBAAt(26, 26).A; got == 0 || got == 255 {
		t.Fatalf("expected visible artwork with hover opacity, got alpha %d", got)
	}
}

func TestToolbarBadgeAndActionsAnimateOpacity(t *testing.T) {
	artwork := image.NewRGBA(image.Rect(0, 0, 32, 32))
	draw.Draw(artwork, artwork.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	toolbar := &Toolbar{
		badge: ui.NewBitmap(artwork),
		layout: toolbarLayout{
			Badge:   toolbarRect{Width: 52, Height: 52},
			Buttons: []toolbarRect{{X: 70, Y: 8, Width: 80, Height: 36}},
			Labels:  map[string]string{"expand": "Expand", "feed": "Feed"},
		},
		status: toolbarStatus{InteractionEnabled: true},
	}
	view := ui.NewTester(toolbar.view, 160, 60)
	checkFade := func(x, y int, before, after uint8, duration time.Duration) {
		t.Helper()
		view.Frame()
		if opacity := view.Image().RGBAAt(x, y).A; opacity != before {
			t.Fatalf("starting opacity at (%d, %d) = %d, want %d", x, y, opacity, before)
		}
		view.Advance(duration / 2)
		if opacity := view.Image().RGBAAt(x, y).A; opacity == before || opacity == after {
			t.Fatalf("expected intermediate opacity at (%d, %d), got %d", x, y, opacity)
		}
		view.Advance(duration)
		if opacity := view.Image().RGBAAt(x, y).A; opacity != after {
			t.Fatalf("ending opacity at (%d, %d) = %d, want %d", x, y, opacity, after)
		}
	}
	toolbar.visible = true
	toolbar.badgeChanged = view.Now()
	checkFade(26, 26, 0, 255, toolbarBadgeDuration)

	toolbar.layout.Expanded = true
	checkFade(104, 20, 0, 255, toolbarMenuDuration)
	restingColor := view.Image().RGBAAt(104, 20)
	view.Move(104, 20)
	if view.Cursor() != ui.CursorPointer {
		t.Fatal("expected a hand cursor over an enabled action")
	}
	if view.Image().RGBAAt(104, 20) == restingColor {
		t.Fatal("expected an enabled action to highlight on hover")
	}
	view.Move(155, 55)
	toolbar.layout.Expanded = false
	checkFade(104, 20, 255, 0, toolbarMenuDuration)

	toolbar.badgeFrom = 1
	toolbar.badgeChanged = view.Now()
	toolbar.visible = false
	checkFade(26, 26, 255, 0, toolbarBadgeDuration)
}
