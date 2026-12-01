package pet

import (
	"image"
	"image/color"
	"testing"
)

func TestLatestFrameReplacesBacklog(t *testing.T) {
	window := &Window{pendingFrames: make(chan Frame, 1)}
	for revision := range 100 {
		window.SubmitFrame(Frame{PoseRevision: revision})
	}
	if len(window.pendingFrames) != 1 || (<-window.pendingFrames).PoseRevision != 99 {
		t.Fatal("expected the queue to retain only the latest frame")
	}
}

func BenchmarkInputRegion(b *testing.B) {
	sprite := image.NewRGBA(image.Rect(0, 0, 1200, 1400))
	for y := 0; y < 1400; y++ {
		inset := y / 4
		for x := inset; x < 1200-inset; x++ {
			sprite.SetRGBA(x, y, color.RGBA{A: 255})
		}
	}
	for b.Loop() {
		inputRegionAt(sprite, 500, 600, 43.5, 64, 413, 482, false)
	}
}
