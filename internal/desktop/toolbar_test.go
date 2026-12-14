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
	var collection, role bytes.Buffer
	for _, artwork := range []struct {
		buffer *bytes.Buffer
		width  int
	}{{&collection, 32}, {&role, 48}} {
		if err := png.Encode(artwork.buffer, image.NewNRGBA(image.Rect(0, 0, artwork.width, 32))); err != nil {
			t.Fatal(err)
		}
	}
	file := filepath.Join(t.TempDir(), "role.png")
	if err := os.WriteFile(file, role.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	artwork := toolbarArtwork{CollectionBadge: collection.Bytes(), RoleBadge: file}
	bitmap := artwork.bitmap()
	if width, _ := ui.ImageSize(bitmap); width != 32 {
		t.Fatalf("expected collection artwork, got width %v", width)
	}
	artwork.CollectionBadge = []byte("invalid image")
	bitmap = artwork.bitmap()
	if width, _ := ui.ImageSize(bitmap); width != 48 {
		t.Fatalf("expected role artwork, got width %v", width)
	}
	artwork.RoleBadge = file + ".missing"
	if artwork.bitmap() != nil {
		t.Fatal("expected generic badge")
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
