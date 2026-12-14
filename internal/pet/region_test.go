package pet

import (
	"image"
	"image/color"
	"testing"
)

func TestLatestFrameReplacesBacklog(t *testing.T) {
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{})}
	for revision := range 100 {
		window.SubmitFrame(Frame{PoseRevision: 1, Motion: SpriteMotion{X: float64(revision)}})
	}
	if len(window.pendingFrames) != 1 || window.pendingFrames[0].frame.Motion.X != 99 {
		t.Fatal("expected the queue to retain only the latest frame")
	}
}

func TestFrameQueuePreservesDragAndSpeechTransitions(t *testing.T) {
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{})}
	frame := func(dragging, speaking bool, seq int64, x float64) Frame {
		return Frame{NativeAnimation: &NativeAnimation{Dragging: dragging, Mouth: AnimationMouth{ID: "line", Version: 1, Seq: seq, Active: speaking}}, Motion: SpriteMotion{X: x}}
	}
	window.SubmitFrame(frame(false, true, 1, 0))
	window.SubmitFrame(frame(false, true, 1, 1))
	window.SubmitFrame(frame(true, true, 1, 2))
	window.SubmitFrame(frame(false, true, 1, 3))
	window.SubmitFrame(frame(false, false, 2, 4))
	window.SubmitFrame(frame(false, true, 3, 5))
	if len(window.pendingFrames) != 5 {
		t.Fatalf("got %d frames, want five ordered transitions", len(window.pendingFrames))
	}
	if window.pendingFrames[0].frame.Motion.X != 1 || !window.pendingFrames[1].frame.NativeAnimation.Dragging ||
		window.pendingFrames[2].frame.NativeAnimation.Dragging || window.pendingFrames[3].frame.NativeAnimation.Mouth.Active ||
		!window.pendingFrames[4].frame.NativeAnimation.Mouth.Active {
		t.Fatalf("unexpected queued transitions: %+v", window.pendingFrames)
	}
}

func TestFrameQueuePreservesActivityBoundaries(t *testing.T) {
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{})}
	window.SubmitFrame(Frame{Pose: "standing"})
	window.submitActivity(false)
	window.SubmitFrame(Frame{Pose: "sitting"})
	window.submitActivity(true)
	if len(window.pendingFrames) != 4 || *window.pendingFrames[1].activity || !*window.pendingFrames[3].activity {
		t.Fatalf("activity boundaries were lost: %+v", window.pendingFrames)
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

func BenchmarkCachedContourProjection(b *testing.B) {
	sprite := image.NewRGBA(image.Rect(0, 0, 1200, 1400))
	for y := 0; y < 1400; y++ {
		inset := y / 4
		for x := inset; x < 1200-inset; x++ {
			sprite.SetRGBA(x, y, color.RGBA{A: 255})
		}
	}
	contour := traceAlphaContour(sprite)
	b.ResetTimer()
	for b.Loop() {
		contour.project(500, 600, 43.5, 64, 413, 482, false)
	}
}
