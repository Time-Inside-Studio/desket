package desktop

import (
	"bytes"
	"image"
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
		badge: ui.NewBitmap(image.NewNRGBA(image.Rect(0, 0, 32, 16))),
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
	view.ClickAt(26, 26)
	expectAction("toggle")
	view.RightClickAt(26, 26)
	expectAction("menu")
}
