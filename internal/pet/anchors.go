package pet

import (
	"image"
	"maps"
)

type anchorSelection struct {
	Pose     string `json:"pose"`
	Outfit   string `json:"outfit"`
	Substate string `json:"substate"`
}

type Anchors struct {
	Selection anchorSelection  `json:"selection"`
	Settled   bool             `json:"settled"`
	Head      hitCanvas        `json:"head"`
	Toolbar   hitCanvas        `json:"toolbar"`
	Frame     hitFrame         `json:"frame"`
	Points    map[string]Point `json:"points"`
}

func (a Anchors) equal(b Anchors) bool {
	return a.Selection == b.Selection && a.Settled == b.Settled && a.Head == b.Head &&
		a.Toolbar == b.Toolbar && a.Frame == b.Frame && maps.Equal(a.Points, b.Points)
}

func projectAnchors(sprite image.Rectangle, width, height int, frame Frame) Anchors {
	x, y, w, h := displaySpriteRect(sprite, width, height, frame.Motion)
	points := make(map[string]Point, len(frame.Anchors))
	for name, p := range frame.Anchors {
		if frame.Mirror {
			p.X = 1 - p.X
		}
		points[name] = Point{X: x + w*p.X, Y: y + h*p.Y}
	}
	top := min(1, max(0, frame.ContentTop))
	return Anchors{
		Selection: anchorSelection{Pose: frame.Pose, Outfit: frame.Outfit, Substate: frame.Substate},
		Settled:   !frame.Cover,
		Head:      hitCanvas{X: x + w*.32, Y: y + h*top, Width: w * .36, Height: h * (1 - top) * .22},
		Frame:     hitFrame{Width: width, Height: height},
		Points:    points,
	}
}
