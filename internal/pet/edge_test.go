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
