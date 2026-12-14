package pet

import (
	"image/color"
	"math"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
)

func TestBreathingIsContinuousAcrossSleepChanges(t *testing.T) {
	start := time.Unix(10, 0)
	var player breathPlayer
	player.setSleeping(false, start)
	before := player.sample(start.Add(740 * time.Millisecond))
	player.setSleeping(true, start.Add(740*time.Millisecond))
	after := player.sample(start.Add(740 * time.Millisecond))
	if math.Abs(before-after) > 1e-12 {
		t.Fatalf("sleep transition changed the breath: %v -> %v", before, after)
	}
	if got := player.sample(start.Add(840 * time.Millisecond)); got == after {
		t.Fatalf("breathing did not advance after the transition: %v", got)
	}
}

func TestSpritePaintKeepsFractionalEdges(t *testing.T) {
	img, sprite := newSpriteCanvas(100, 390)
	for y := 0; y < 390; y++ {
		for x := 0; x < 100; x++ {
			img.SetRGBA(x, y, color.RGBA{R: 255, G: 255, B: 255, A: 255})
		}
	}
	bitmap := ui.NewBitmap(bitmapSource(sprite))
	top := 20.0
	tester := ui.NewTester(func(c *ui.Context) {
		ui.Box(c).Fill().Background(ui.RGB(0, 0, 0)).Draw(func(p *ui.Painter, _ ui.Rect) {
			paintSpriteImage(p, bitmap, sprite, 50, top, 100, 410-top, false)
		})
	}, 200, 440)
	for _, scale := range []float32{1, 1.25, 1.5, 2} {
		tester.SetScale(scale)
		seen := map[uint8]bool{}
		footMin, footMax := uint8(255), uint8(0)
		for i := 0; i <= 20; i++ {
			top = 20 - float64(i)*.0475
			tester.Frame()
			picture := tester.Image()
			x, headY := int(100*scale), int(20*scale)-1
			seen[picture.RGBAAt(x, headY).R] = true
			foot := picture.RGBAAt(x, int(410*scale)-1).R
			footMin, footMax = min(footMin, foot), max(footMax, foot)
		}
		if len(seen) < 8 {
			t.Fatalf("scale %v produced only %d edge coverage values: %v", scale, len(seen), seen)
		}
		if int(footMax)-int(footMin) > 2 {
			t.Fatalf("scale %v changed the fixed foot edge: %d..%d", scale, footMin, footMax)
		}
	}
}

func TestBreathingIsNotQuantized(t *testing.T) {
	start := time.Unix(10, 0)
	var player breathPlayer
	player.setSleeping(false, start)
	seen := map[float64]bool{}
	for i := 0; i < 100; i++ {
		seen[player.sample(start.Add(time.Duration(i)*32*time.Millisecond))] = true
	}
	if len(seen) < 90 {
		t.Fatalf("expected continuously sampled breathing, got %d values", len(seen))
	}
}

func TestMotionPlayerSamplesActionsAndDragRelease(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	player.set(NativeAnimation{Interaction: &AnimationInteraction{Type: "jump", Start: start.UnixMilli()}}, start)
	jump, active := player.sample(start.Add(225 * time.Millisecond))
	if !active || math.Abs(jump.Y+8) > 1e-9 {
		t.Fatalf("jump at quarter second = %+v, active %v", jump, active)
	}
	player.set(NativeAnimation{Dragging: true, Edge: AnimationEdge{X: .2, Horizontal: "right"}}, start.Add(time.Second))
	pressed, _ := player.sample(start.Add(1180 * time.Millisecond))
	if pressed.Y != -4 || math.Abs(pressed.SquashX-.2) > 1e-9 || !pressed.Right {
		t.Fatalf("drag motion = %+v", pressed)
	}
	player.set(NativeAnimation{}, start.Add(1200*time.Millisecond))
	dropped, active := player.sample(start.Add(1360 * time.Millisecond))
	if !active || math.Abs(dropped.Y-2) > 1e-9 {
		t.Fatalf("drop rebound = %+v, active %v", dropped, active)
	}
}

func TestBlinkUsesNativeClockEvenDuringOtherMotion(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	player.set(NativeAnimation{Walking: true}, start)
	if player.blinking(start.Add(4949*time.Millisecond)) || !player.blinking(start.Add(5000*time.Millisecond)) || player.blinking(start.Add(5100*time.Millisecond)) {
		t.Fatal("blink did not follow its native interval")
	}
	player.set(NativeAnimation{Sleeping: true}, start.Add(5000*time.Millisecond))
	if player.blinking(start.Add(5000 * time.Millisecond)) {
		t.Fatal("sleeping characters should retain their sleeping eyes")
	}
}

func TestMouthSamplesProgressAndStopsOnPause(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	state := NativeAnimation{Mouth: AnimationMouth{ID: "line", Version: 1, Seq: 1, Active: true, Elapsed: 130}}
	player.set(state, start)
	if got := player.mouthFrame(start.Add(116 * time.Millisecond)); got != 1 {
		t.Fatalf("mouth frame = %d, want 1", got)
	}
	if due := player.nextFaceChange(start.Add(116*time.Millisecond), false, true, false); due <= 0 || due > 115*time.Millisecond {
		t.Fatalf("next mouth change = %v", due)
	}
	state.Mouth = AnimationMouth{ID: "line", Version: 1, Seq: 2, Active: false}
	player.set(state, start.Add(120*time.Millisecond))
	if got := player.mouthFrame(start.Add(time.Second)); got != 0 {
		t.Fatalf("paused mouth frame = %d, want 0", got)
	}
}

func TestIdleGazeReturnsAndResetsOnActivity(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	player.set(NativeAnimation{Energy: 100}, start)
	if player.gazeFrame(start.Add(11999*time.Millisecond)) != 0 || player.gazeFrame(start.Add(12*time.Second)) != 6 || player.gazeFrame(start.Add(12600*time.Millisecond)) != 0 || player.gazeFrame(start.Add(24*time.Second)) != 7 {
		t.Fatal("idle gaze sequence does not follow its planned timing")
	}
	player.set(NativeAnimation{Energy: 100, FaceActive: true}, start.Add(24*time.Second))
	if player.gazeFrame(start.Add(24*time.Second)) != 0 {
		t.Fatal("dialogue should suspend idle gaze")
	}
}

func TestAnimationIntervals(t *testing.T) {
	for _, test := range []struct {
		name      string
		animation NativeAnimation
		want      time.Duration
	}{
		{"default idle", NativeAnimation{}, time.Second / 30},
		{"economy idle", NativeAnimation{PerformanceMode: "economy"}, time.Second / 15},
		{"economy walking", NativeAnimation{PerformanceMode: "economy", Walking: true}, time.Second / 30},
		{"economy dragging", NativeAnimation{PerformanceMode: "economy", Dragging: true}, time.Second / 60},
		{"balanced action", NativeAnimation{PerformanceMode: "balanced", Animating: true}, time.Second / 60},
		{"smooth idle", NativeAnimation{PerformanceMode: "smooth"}, time.Second / 60},
		{"smooth action", NativeAnimation{PerformanceMode: "smooth", Animating: true}, 0},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := frameInterval(test.animation); got != test.want {
				t.Fatalf("interval = %v, want %v", got, test.want)
			}
		})
	}
}

func TestContinuousCadenceSurvivesInterveningLayerChanges(t *testing.T) {
	start := time.Unix(100, 0)
	interval := time.Second / 15
	if got := nextContinuousSample(start, start, interval); got != interval {
		t.Fatalf("first deadline = %v", got)
	}
	textureChange := start.Add(time.Second / 24)
	if got, want := nextContinuousSample(start, textureChange, interval), interval-time.Second/24; got != want {
		t.Fatalf("breath deadline after texture change = %v, want %v", got, want)
	}
	if got := nextContinuousSample(start, start.Add(interval), interval); got != interval {
		t.Fatalf("next breath deadline = %v", got)
	}
}

func TestChangingPerformanceModePreservesMotionAndSpeechPhase(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	state := NativeAnimation{Energy: 100, Walking: true, Speed: 20, PerformanceMode: "balanced",
		Mouth: AnimationMouth{Active: true, ID: "line", Version: 1, Seq: 1, Elapsed: 160}}
	player.set(state, start)
	at := start.Add(430 * time.Millisecond)
	before, _ := player.sample(at)
	mouth := player.mouthFrame(at)
	for _, mode := range []string{"economy", "smooth", "balanced"} {
		state.PerformanceMode = mode
		player.set(state, at)
		after, _ := player.sample(at)
		if after != before || player.mouthFrame(at) != mouth {
			t.Fatalf("mode %s changed playback phase: before=%+v after=%+v", mode, before, after)
		}
	}
}
