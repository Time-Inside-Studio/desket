package pet

import (
	"math"
	"testing"
	"time"

	"github.com/egoist/mygo"
)

func TestPeekSlideStaysAtDropPosition(t *testing.T) {
	for _, side := range []string{"left", "right", "bottom"} {
		now := time.Now()
		p := newEdgePeek(side, "upward", "bunji", "sitting",
			mygo.Rectangle{X: -850, Y: 180, Width: 300, Height: 400},
			mygo.Rectangle{X: -1200, Y: 20, Width: 1200, Height: 900},
			hitCanvas{X: 40, Y: 50, Width: 220, Height: 320}, nil, 360, now)
		p.advance(now.Add(p.duration))
		for _, delta := range []int{240, -160} {
			start := Pointer{ScreenX: rounded(p.current.X) + 10, ScreenY: rounded(p.current.Y) - 15}
			p.beginGrab(start)
			end, want := start, p.current
			if side == "bottom" {
				end.ScreenX += delta
				end.ScreenY -= 9
				want.X += float64(delta)
			} else {
				end.ScreenY += delta
				want.Y += float64(delta)
			}
			p.drag(end)
			if p.progress != 1 {
				t.Fatalf("%s slide triggered an inward pull", side)
			}
			p.endGrab()
			p.advance(now.Add(time.Second))
			if math.Hypot(p.current.X-want.X, p.current.Y-want.Y) > 1e-6 || p.progress != 1 || !p.started.IsZero() {
				t.Fatalf("%s slide by %d settled at %+v, want %+v", side, delta, p.current, want)
			}
		}
	}
}

func TestPeekIntentAtPointerLimit(t *testing.T) {
	if !peekIntent(12, 220, true) || peekIntent(12, 220, false) || peekIntent(0, 220, true) || !peekIntent(80, 220, false) {
		t.Fatal("short pushes should only trigger at the pointer limit with actual edge pressure")
	}
}

func TestPeekEntryFollowsSlideBeforeFirstFrame(t *testing.T) {
	for _, side := range []string{"left", "right", "bottom"} {
		now := time.Now()
		p := newEdgePeek(side, "upward", "bunji", "sitting",
			mygo.Rectangle{X: 200, Y: 180, Width: 300, Height: 400},
			mygo.Rectangle{Width: 1200, Height: 900},
			hitCanvas{X: 40, Y: 50, Width: 220, Height: 320}, nil, 360, now)
		start := Pointer{ScreenX: 350, ScreenY: 360}
		slide, want := start, p.target
		if side == "bottom" {
			slide.ScreenX += 80
			want.X += 80
		} else {
			slide.ScreenY += 80
			want.Y += 80
		}
		if !p.followEntry(&start, slide) || !p.followEntry(&start, slide) {
			t.Fatalf("%s slide interrupted entry", side)
		}
		p.advance(now.Add(p.duration))
		if p.current != want || p.docked != want || p.progress != 1 {
			t.Fatalf("%s entry settled at %+v, want %+v", side, p.current, want)
		}
	}
}

func TestPeekReturnContinuesFromDraggedTransform(t *testing.T) {
	for _, side := range []string{"left", "right", "bottom"} {
		start := time.Now()
		p := newEdgePeek(side, "horizontal", "bunji", "sitting",
			mygo.Rectangle{X: 120, Y: 180, Width: 300, Height: 400},
			mygo.Rectangle{Width: 1200, Height: 900}, hitCanvas{X: 40, Y: 50, Width: 220, Height: 320}, nil, 360, start)
		p.advance(start.Add(p.duration))
		point := Pointer{ScreenX: rounded(p.current.X), ScreenY: rounded(p.current.Y)}
		p.beginGrab(point)
		moved := point
		switch side {
		case "left":
			moved.ScreenX += 15
		case "right":
			moved.ScreenX -= 15
		default:
			moved.ScreenY -= 15
		}
		p.drag(moved)
		before := p.transform()
		p.returnFromGrab()
		p.advance(p.started)
		after := p.transform()
		if math.Abs(before.TX-after.TX)+math.Abs(before.TY-after.TY)+math.Abs(before.Angle-after.Angle) > .0001 {
			t.Fatalf("%s return jumped: %+v -> %+v", side, before, after)
		}
		p.advance(p.started.Add(p.duration))
		if p.progress != 0 || !p.started.IsZero() || !p.returning {
			t.Fatalf("%s return did not settle", side)
		}
	}
}

func TestPeekRespondsImmediatelyAndCanReverseDuringReturn(t *testing.T) {
	now := time.Now()
	p := newEdgePeek("left", "horizontal", "bunji", "standing",
		mygo.Rectangle{Width: 300, Height: 400}, mygo.Rectangle{Width: 1200, Height: 900},
		hitCanvas{Width: 200, Height: 300}, nil, 350, now)
	p.advance(now.Add(p.duration / 4))
	if p.progress < .5 {
		t.Fatalf("peek starts too slowly: %v", p.progress)
	}
	p.returnFromGrab()
	p.advance(p.started.Add(p.duration / 2))
	p.beginGrab(Pointer{ScreenX: rounded(p.current.X), ScreenY: rounded(p.current.Y)})
	before := p.transform()
	p.endGrab()
	p.advance(p.started)
	if before != p.transform() {
		t.Fatal("interrupted return jumped")
	}
	p.advance(p.started.Add(p.duration))
	if p.progress != 1 || p.current != p.docked || p.returning {
		t.Fatal("interrupted return did not dock")
	}
}

func TestPeekSpringOvershootsAndSettlesCleanly(t *testing.T) {
	now := time.Now()
	p := newEdgePeek("left", "horizontal", "bunji", "standing",
		mygo.Rectangle{X: 100, Y: 100, Width: 300, Height: 400},
		mygo.Rectangle{Width: 1200, Height: 900},
		hitCanvas{Width: 200, Height: 300}, nil, 350, now)
	if start := p.transformAt(now); start.TX != p.source.X || start.TY != p.source.Y {
		t.Fatalf("entry jumped at t=0: got %+v, source %+v", start, p.source)
	}
	sawOvershoot := false
	for step := 1; step < 20; step++ {
		at := now.Add(p.duration * time.Duration(step) / 20)
		sample := p.transformAt(at)
		if sample.Angle > p.angle {
			sawOvershoot = true
		}
	}
	if !sawOvershoot {
		t.Fatal("expected subtle angle overshoot during dock spring")
	}
	end := p.transformAt(now.Add(p.duration))
	if math.Abs(end.TX-p.target.X) > 1e-6 || math.Abs(end.Angle-p.angle) > 1e-6 {
		t.Fatalf("dock spring did not settle exactly: got %+v, want target %+v angle %v", end, p.target, p.angle)
	}

	// ReduceMotion disables overshoot and shortens settle duration.
	rm := newEdgePeek("left", "horizontal", "bunji", "standing",
		mygo.Rectangle{X: 100, Y: 100, Width: 300, Height: 400},
		mygo.Rectangle{Width: 1200, Height: 900},
		hitCanvas{Width: 200, Height: 300}, nil, 350, now)
	rm.reduceMotion = true
	rm.duration = peekReducedDuration
	for step := 1; step < 20; step++ {
		sample := rm.transformAt(now.Add(rm.duration * time.Duration(step) / 20))
		if sample.Angle > rm.angle+1e-9 {
			t.Fatalf("ReduceMotion produced overshoot angle %v > %v", sample.Angle, rm.angle)
		}
	}
}

func TestPeekDetentSnapBackFlickAndFeedback(t *testing.T) {
	now := time.Now()
	p := newEdgePeek("left", "horizontal", "bunji", "standing",
		mygo.Rectangle{X: 100, Y: 100, Width: 300, Height: 400},
		mygo.Rectangle{Width: 1200, Height: 900},
		hitCanvas{Width: 200, Height: 300}, nil, 350, now)
	p.advance(now.Add(p.duration))

	start := Pointer{ScreenX: rounded(p.current.X), ScreenY: rounded(p.current.Y)}
	p.beginGrabAt(start, now)

	// Small slow tug stays below detent threshold and snaps back.
	small := start
	small.ScreenX += 20
	p.dragAt(small, now.Add(200*time.Millisecond))
	if p.shouldRelease() {
		t.Fatalf("small slow tug committed release (raw=%v vel=%v)", p.grab.rawPull, p.grab.velocity)
	}
	if _, ready := p.indicatorState(now.Add(200 * time.Millisecond)); ready {
		t.Fatal("indicator reported detent ready before crossing threshold")
	}

	// Crossing the threshold triggers release commitment and detent feedback.
	past := start
	past.ScreenX += int(math.Ceil(p.grab.distance * (peekSnapThreshold + 0.05)))
	p.dragAt(past, now.Add(400*time.Millisecond))
	if !p.shouldRelease() {
		t.Fatalf("pull past detent did not commit release (raw=%v)", p.grab.rawPull)
	}
	if intensity, ready := p.indicatorState(now.Add(400 * time.Millisecond)); !ready || intensity < 0.7 {
		t.Fatalf("expected strong detent-ready feedback, got intensity=%v ready=%v", intensity, ready)
	}

	// Fast inward flick commits even below distance threshold.
	p.endGrab()
	p.advance(p.started.Add(p.duration))
	p.beginGrabAt(start, now.Add(time.Second))
	flick := start
	flick.ScreenX += 30
	p.dragAt(flick, now.Add(time.Second+30*time.Millisecond))
	if !p.shouldRelease() {
		t.Fatalf("fast inward flick did not commit release (raw=%v vel=%v)", p.grab.rawPull, p.grab.velocity)
	}
}

func TestPeekTensionAndPopSpringBounds(t *testing.T) {
	if peekTension(10, 200) != 0 {
		t.Fatal("expected zero tension below edgePress")
	}
	if peekTension(80, 200) != 1 {
		t.Fatal("expected full tension at peek intent threshold")
	}
	mid := peekTension(49, 200)
	if mid <= 0 || mid >= 1 {
		t.Fatalf("expected partial tension mid-way, got %v", mid)
	}
	start := time.Now()
	s := &popSpring{side: "left", started: start, duration: peekReleaseDuration, amplitude: 7}
	if dx, _, _, active := s.sample(start.Add(30 * time.Millisecond)); !active || dx == 0 {
		t.Fatalf("expected active popSpring recoil, got dx=%v active=%v", dx, active)
	}
	if dx, dy, scale, active := s.sample(start.Add(peekReleaseDuration)); active || dx != 0 || dy != 0 || scale != 1 {
		t.Fatalf("expected settled popSpring, got (%v, %v, %v, %v)", dx, dy, scale, active)
	}
}

func TestEdgeIndicatorStaysAnchoredToScreenEdge(t *testing.T) {
	// Floating away from left edge (clip.X < -tolerance) must not clamp to window x=0.
	if _, _, _, ok := edgeIndicatorRects(300, 400, "left", hitCanvas{X: -180, Y: 0, Width: 1440, Height: 900}, 0.8, false); ok {
		t.Fatal("left indicator floated mid-screen while window left the edge")
	}
	if _, _, _, ok := edgeIndicatorRects(300, 400, "right", hitCanvas{X: -900, Y: 0, Width: 1440, Height: 900}, 0.8, false); ok {
		t.Fatal("right indicator floated mid-screen while window left the edge")
	}
	if _, _, _, ok := edgeIndicatorRects(300, 400, "bottom", hitCanvas{X: 0, Y: -200, Width: 1440, Height: 900}, 0.8, false); ok {
		t.Fatal("bottom indicator floated mid-screen while window left the edge")
	}
	// Actually touching left screen edge draws cleanly at x=0.
	if _, bar, _, ok := edgeIndicatorRects(300, 400, "left", hitCanvas{X: 0, Y: 0, Width: 1440, Height: 900}, 0.8, false); !ok || bar.X != 1 {
		t.Fatalf("expected left edge bar at x=1, got ok=%v bar=%+v", ok, bar)
	}
	// Touching left edge with window partially offscreen (clip.X > 0) anchors at clip.X.
	if _, bar, _, ok := edgeIndicatorRects(300, 400, "left", hitCanvas{X: 16, Y: 0, Width: 1440, Height: 900}, 0.8, false); !ok || bar.X != 17 {
		t.Fatalf("expected clipped left edge bar at x=17, got ok=%v bar=%+v", ok, bar)
	}

	// Returning from grab suppresses the indicator immediately so no bar lingers mid-release.
	now := time.Now()
	p := newEdgePeek("left", "horizontal", "bunji", "standing",
		mygo.Rectangle{X: 100, Y: 100, Width: 300, Height: 400},
		mygo.Rectangle{Width: 1200, Height: 900},
		hitCanvas{Width: 200, Height: 300}, nil, 350, now)
	p.advance(now.Add(p.duration))
	p.returnFromGrab()
	if intensity, ready := p.indicatorState(now.Add(p.duration + 10*time.Millisecond)); intensity != 0 || ready {
		t.Fatalf("expected suppressed indicator while returning, got intensity=%v ready=%v", intensity, ready)
	}
}
