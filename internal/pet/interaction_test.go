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
