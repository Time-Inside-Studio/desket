package pet

import (
	"github.com/egoist/mygo"
	"math"
	"testing"
	"time"
)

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
