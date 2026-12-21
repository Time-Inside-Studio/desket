package pet

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
)

func TestWardrobePreviewIsolationAndAuthorization(t *testing.T) {
	file := filepath.Join(t.TempDir(), "body.png")
	output, err := os.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	picture := image.NewRGBA(image.Rect(0, 0, 4, 4))
	for y := range 4 {
		for x := range 4 {
			picture.SetRGBA(x, y, color.RGBA{R: 255, A: 255})
		}
	}
	if err := png.Encode(output, picture); err != nil {
		t.Fatal(err)
	}
	if err := output.Close(); err != nil {
		t.Fatal(err)
	}
	frame := Frame{Width: 4, Height: 4, AssetRevision: 7, Layers: []Layer{{Path: file, Width: 4, Height: 4}}}
	var renderer WardrobeRenderer
	renderer.Reset([]string{file}, 7, false)
	first, err := renderer.Render(frame, 40, 60, image.Rectangle{})
	if err != nil || first.RGBAAt(20, 40).R != 255 || first.RGBAAt(20, 0).A != 0 {
		t.Fatalf("unexpected preview: %v", err)
	}
	second, err := renderer.Render(frame, 40, 60, image.Rectangle{})
	if err != nil || first != second {
		t.Fatalf("expected cached preview: %v", err)
	}
	frame.PoseRevision = 2
	frame.NativeAnimation = &NativeAnimation{Walking: true, SpeechStartedAt: 123}
	frame.Layers[0].FPS = 24
	frame.Layers[0].Frames = []string{"unrelated-animation.png"}
	metadataOnly, err := renderer.Render(frame, 40, 60, image.Rectangle{})
	if err != nil || metadataOnly != first {
		t.Fatalf("animation metadata should reuse the same static preview: %v", err)
	}
	cropped, err := renderer.Render(frame, 40, 60, image.Rect(0, 0, 2, 2))
	if err != nil || cropped == first {
		t.Fatalf("changing the crop should render a new preview: %v", err)
	}
	frame.AllowRestricted = true
	if _, err := renderer.Render(frame, 40, 60, image.Rectangle{}); err == nil {
		t.Fatal("restricted frame should require authorization")
	}
	frame.AllowRestricted = false
	renderer.Reset(nil, 8, false)
	if _, err := renderer.Render(frame, 40, 60, image.Rectangle{}); err == nil {
		t.Fatal("stale frame should not remain available")
	}
	frame.AssetRevision = 8
	if _, err := renderer.Render(frame, 40, 60, image.Rectangle{}); err == nil {
		t.Fatal("removed resources should not remain available")
	}
}

func TestEndingTryOnLeavesTheLiveFrameAndInvalidatesTheToken(t *testing.T) {
	live := image.NewRGBA(image.Rect(0, 0, 4, 4))
	preview := image.NewRGBA(image.Rect(0, 0, 4, 4))
	window := &Window{image: live, wardrobeImage: preview, wardrobeHolding: true, wardrobeGeneration: 3}
	window.endWardrobePreview()
	if window.image != live || window.wardrobeImage != nil || window.wardrobeHolding || window.wardrobeGeneration != 4 {
		t.Fatal("ending try-on must preserve the live frame and expire the token")
	}
}

func TestTryOnKeepsLiveDrawingReceiptsAdvancing(t *testing.T) {
	live := image.NewRGBA(image.Rect(0, 0, 40, 60))
	preview := image.NewRGBA(image.Rect(0, 0, 40, 60))
	window := &Window{image: live, bitmap: ui.NewBitmap(live), wardrobeImage: preview, wardrobeBitmap: ui.NewBitmap(preview), wardrobeHolding: true, playbackActive: true, width: 40, height: 60, drawReady: make(chan struct{}, 1)}
	view := ui.NewTester(window.view, 40, 60)
	view.Frame()
	select {
	case <-window.drawReady:
	case <-time.After(time.Second):
		t.Fatal("expected a live playback draw receipt while the preview is visible")
	}
	if window.image != live {
		t.Fatal("try-on replaced the live playback image")
	}
}

func TestWardrobeRendererCachesLargeDecodedSpritesAndRendersConcurrently(t *testing.T) {
	file := filepath.Join(t.TempDir(), "large-body.png")
	output, err := os.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	// 512x512 RGBA = 1 MiB (> old 512 KiB limit).
	picture := image.NewRGBA(image.Rect(0, 0, 512, 512))
	picture.SetRGBA(256, 256, color.RGBA{R: 200, G: 100, B: 50, A: 255})
	if err := png.Encode(output, picture); err != nil {
		_ = output.Close()
		t.Fatal(err)
	}
	if err := output.Close(); err != nil {
		t.Fatal(err)
	}
	var renderer WardrobeRenderer
	renderer.Reset([]string{file}, 1, false)
	frame := Frame{Width: 512, Height: 512, AssetRevision: 1, Layers: []Layer{{Path: file, Width: 512, Height: 512}}}
	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for i := range 4 {
		wg.Add(1)
		go func(offset int) {
			defer wg.Done()
			f := frame
			f.Layers = []Layer{{Path: file, X: float64(offset), Width: 512, Height: 512}}
			if _, err := renderer.Render(f, 96, 112, image.Rectangle{}); err != nil {
				errs <- err
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	renderer.renderer.mu.Lock()
	cachedFiles := renderer.renderer.order.Len()
	renderer.renderer.mu.Unlock()
	if cachedFiles != 1 {
		t.Fatalf("expected large decoded sprite to remain in file cache, got %d entries", cachedFiles)
	}
	renderer.Reset(nil, 2, false)
	renderer.renderer.mu.Lock()
	cleared := renderer.renderer.order.Len()
	renderer.renderer.mu.Unlock()
	if cleared != 0 {
		t.Fatalf("expected Reset to clear decoded file cache, got %d entries", cleared)
	}
}
