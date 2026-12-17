package pet

import (
	"encoding/json"
	"testing"

	"github.com/egoist/mygo"
)

func TestInteractionRegionsUsePoseContentAndFallback(t *testing.T) {
	var rules InteractionRules
	if err := json.Unmarshal([]byte(`{
		"regions": {"standing": [["crown", [[0,0],[1,0],[1,0.25],[0,0.25]]], ["legs", []]]},
		"fallbackParts": {"standing": "torso", "sitting": "torso"}
	}`), &rules); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		v, contentTop float64
		pose, want    string
	}{
		{.1, .2, "standing", ""},
		{.3, .2, "standing", "crown"},
		{.5, 0, "standing", "torso"},
		{.8, 0, "standing", "legs"},
		{.1, 0, "sitting", "crown"},
		{.8, 0, "sitting", "torso"},
	} {
		if got := rules.partAt(.5, test.v, test.contentTop, test.pose); got != test.want {
			t.Errorf("part at y=%v in %s = %q, want %q", test.v, test.pose, got, test.want)
		}
	}
}

func TestDirectDragTracksGripAndDefersAtWorkAreaEdge(t *testing.T) {
	bounds := mygo.Rectangle{X: -400, Y: 100, Width: 120, Height: 140}
	drag := dragGesture{
		start: Pointer{ScreenX: -340, ScreenY: 150}, initial: bounds, grip: Point{X: 10, Y: -3},
	}
	point := Pointer{ScreenX: -280, ScreenY: 160}
	drag.track(point)
	drag.track(drag.start)
	if drag.distance < 60 {
		t.Fatalf("drag distance reset on return: %f", drag.distance)
	}
	target := drag.target(point, bounds)
	if target.X != -330 || target.Y != 107 {
		t.Fatalf("direct position = %+v", target)
	}
}

func TestDragFollowsPointerAcrossDisplays(t *testing.T) {
	main := mygo.Display{ID: 1, Bounds: mygo.Rectangle{Width: 1920, Height: 1080}}
	right := mygo.Display{ID: 2, Bounds: mygo.Rectangle{X: 1920, Y: 240, Width: 1080, Height: 840}}
	above := mygo.Display{ID: 3, Bounds: mygo.Rectangle{X: 200, Y: -900, Width: 1600, Height: 900}}
	displays := []mygo.Display{main, right, above}
	for _, tc := range []struct {
		cursor    mygo.Point
		preferred string
		want      int64
	}{
		{mygo.Point{X: 1920, Y: 500}, "auto", right.ID},
		{mygo.Point{X: 1920, Y: 500}, "1", main.ID},
		{mygo.Point{X: 1920, Y: 100}, "auto", main.ID},
		{mygo.Point{X: 900, Y: -1}, "auto", above.ID},
	} {
		if got := dragDisplay(displays, main, tc.cursor, tc.preferred).ID; got != tc.want {
			t.Errorf("cursor %v with preference %q selected %v, want %v", tc.cursor, tc.preferred, got, tc.want)
		}
	}
	if externalEdge("right", main, displays, mygo.Point{Y: 500}, false) ||
		!externalEdge("right", main, displays, mygo.Point{Y: 100}, false) ||
		externalEdge("top", main, displays, mygo.Point{X: 900}, false) {
		t.Fatal("edge pressure must be enabled only outside display seams")
	}
}

func TestDragTargetPreservesDimensionsAcrossNegativeCoordinates(t *testing.T) {
	initial := mygo.Rectangle{X: -1800, Y: 120, Width: 401, Height: 599}
	drag := dragGesture{start: Pointer{ScreenX: -1600, ScreenY: 300}, initial: initial, grip: Point{X: 2.5, Y: -1.5}}
	target := drag.target(Pointer{ScreenX: 250, ScreenY: -40}, initial)
	if target != (mygo.Rectangle{X: 53, Y: -222, Width: 401, Height: 599}) {
		t.Fatalf("drag target = %+v", target)
	}
}

func TestDisplaySelectionUsesSpriteIntersectionAndRefreshedBounds(t *testing.T) {
	left := mygo.Display{ID: 1, Bounds: mygo.Rectangle{X: -1600, Y: -200, Width: 1600, Height: 1000}}
	right := mygo.Display{ID: 2, Bounds: mygo.Rectangle{X: 0, Y: 0, Width: 1920, Height: 1080}}
	displays := []mygo.Display{left, right}
	for _, tc := range []struct {
		bounds mygo.Rectangle
		want   int64
	}{
		{mygo.Rectangle{X: -300, Y: 100, Width: 400, Height: 500}, left.ID},
		{mygo.Rectangle{X: -100, Y: 100, Width: 400, Height: 500}, right.ID},
		{mygo.Rectangle{X: -2200, Y: -100, Width: 200, Height: 200}, left.ID},
	} {
		if got := displayForBounds(displays, tc.bounds, "auto"); got.ID != tc.want {
			t.Errorf("display for %+v = %d, want %d", tc.bounds, got.ID, tc.want)
		}
	}
	left.Bounds = mygo.Rectangle{X: -800, Y: 0, Width: 800, Height: 800}
	if got := displayForBounds([]mygo.Display{left, right}, mygo.Rectangle{X: -1200, Y: 20, Width: 100, Height: 100}, "auto"); got.ID != left.ID {
		t.Fatalf("refreshed display = %d", got.ID)
	}
}
