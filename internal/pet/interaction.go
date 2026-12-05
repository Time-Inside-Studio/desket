package pet

import (
	"encoding/json"
	"fmt"
	"math"

	"github.com/egoist/mygo"
)

const dragThreshold = 6

type region struct {
	part    string
	polygon [][2]float64
}

func (r *region) UnmarshalJSON(data []byte) error {
	var pair []json.RawMessage
	if err := json.Unmarshal(data, &pair); err != nil {
		return err
	}
	if len(pair) != 2 {
		return fmt.Errorf("invalid pet region")
	}
	if err := json.Unmarshal(pair[0], &r.part); err != nil {
		return err
	}
	return json.Unmarshal(pair[1], &r.polygon)
}

type InteractionRules struct {
	Regions       map[string][]region
	FallbackParts map[string]string
}

func (rules InteractionRules) partAt(u, v, contentTop float64, pose string) string {
	if contentTop >= 1 {
		return ""
	}
	v = (v - contentTop) / (1 - contentTop)
	if u < 0 || u > 1 || v < 0 || v > 1 {
		return ""
	}
	regions, ok := rules.Regions[pose]
	if !ok {
		regions = rules.Regions["standing"]
	}
	legs := rules.FallbackParts[pose] == "legs"
	for _, r := range regions {
		if containsPoint(r.polygon, u, v) {
			return r.part
		}
		legs = legs || ok && r.part == "legs"
	}
	if v >= .7 && legs {
		return "legs"
	}
	return rules.FallbackParts[pose]
}

func containsPoint(polygon [][2]float64, x, y float64) bool {
	inside := false
	for i, j := 0, len(polygon)-1; i < len(polygon); i++ {
		a, b := polygon[i], polygon[j]
		if (a[1] > y) != (b[1] > y) && x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0] {
			inside = !inside
		}
		j = i
	}
	return inside
}

type InputPolicy struct {
	Ignore, LockPosition, InteractionLocked, BodyBlocked, DirectDrag bool
	LockSize, WorldHeld, Sleeping, AllowPeek                         bool
	Height                                                           int
	CharacterID, PeekMode                                            string
	Poses                                                            []string
	DisplayID, ActivityArea                                          string
}

type dragGesture struct {
	start                     Pointer
	initial                   mygo.Rectangle
	grip                      Point
	distance                  float64
	direct, active, bodyPress bool
	edge                      edgeDrag
	peekStart                 *Pointer
}

func (d *dragGesture) track(point Pointer) {
	d.distance = max(d.distance, math.Hypot(float64(point.ScreenX-d.start.ScreenX), float64(point.ScreenY-d.start.ScreenY)))
}

func (d *dragGesture) target(point Pointer, current mygo.Rectangle) mygo.Rectangle {
	next := current
	next.X, next.Y = d.initial.X, d.initial.Y
	next.X += point.ScreenX - d.start.ScreenX + int(math.Round(d.grip.X))
	next.Y += point.ScreenY - d.start.ScreenY + int(math.Round(d.grip.Y))
	return next
}

func (hit Hit) silhouette() hitCanvas {
	left, top, right, bottom := maskSize, maskSize, -1, -1
	for y := range maskSize {
		for x := range maskSize {
			if hit.Mask[y*maskSize+x] > 20 {
				left, top, right, bottom = min(left, x), min(top, y), max(right, x), max(bottom, y)
			}
		}
	}
	r := hit.Canvas
	if right < 0 {
		return hitCanvas{Width: float64(hit.Frame.Width), Height: float64(hit.Frame.Height)}
	}
	return hitCanvas{
		X: r.X + r.Width*float64(left)/maskSize, Y: r.Y + r.Height*float64(top)/maskSize,
		Width: r.Width * float64(right-left+1) / maskSize, Height: r.Height * float64(bottom-top+1) / maskSize,
	}
}
