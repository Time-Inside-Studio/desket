package pet

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestDragPreservesSeatedPose(t *testing.T) {
	for _, prefix := range []string{"", "back-"} {
		policy := InputPolicy{Poses: []string{prefix + "standing", prefix + "sitting"}}
		for _, alreadySeated := range []bool{false, true} {
			drag := edgeDrag{pose: prefix + "sitting"}
			if !alreadySeated {
				drag.pose = prefix + "standing"
				drag.step(Pointer{ScreenY: 500}, mygo.Rectangle{Y: 500}, mygo.Rectangle{Y: 450}, policy)
			}
			for _, y := range []int{450, 100} {
				r := mygo.Rectangle{Y: y}
				next, _ := drag.step(Pointer{ScreenY: y}, r, r, policy)
				if next != "" || drag.pose != prefix+"sitting" {
					t.Fatalf("drag at %d changed seated pose: %+v", y, drag)
				}
			}
		}
	}
}
