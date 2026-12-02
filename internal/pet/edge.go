package pet

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const edgePress = 18

type edgeDrag struct {
	pose, event        string
	lift, bottomAt     int
	changed, hasBottom bool
	latched            [4]bool
}

func (e *edgeDrag) step(point Pointer, requested, bounded mygo.Rectangle, policy InputPolicy) (pose string, motion SpriteMotion) {
	seated := strings.HasSuffix(e.pose, "sitting")
	prefix := ""
	if strings.HasPrefix(e.pose, "back-") {
		prefix = "back-"
	}
	pressure := [4]int{requested.Y - bounded.Y, bounded.X - requested.X, requested.X - bounded.X, bounded.Y - requested.Y}
	event := ""
	if seated {
		e.lift = max(e.lift, point.ScreenY)
		if !policy.Sleeping && e.lift-point.ScreenY > 28 && slices.Contains(policy.Poses, prefix+"standing") {
			pose, event = prefix+"standing", "edge-lift"
		}
	} else if !policy.Sleeping && pressure[0] > edgePress && slices.Contains(policy.Poses, prefix+"sitting") {
		pose, event = prefix+"sitting", "edge-sit"
	}
	if pose != "" {
		e.pose, e.event, e.changed = pose, event, true
		e.lift, e.bottomAt, e.hasBottom = point.ScreenY, point.ScreenY, true
	}
	for i, side := range [...]string{"bottom", "left", "right", "top"} {
		p := pressure[i]
		if p < 10 {
			if i == 0 && e.latched[i] {
				e.hasBottom = false
			}
			e.latched[i] = false
		}
		if p <= edgePress || i == 0 && (!seated || pose != "" || e.hasBottom && point.ScreenY-e.bottomAt <= edgePress) {
			continue
		}
		amount := min(.03, float64(p-edgePress)*.03/120)
		switch side {
		case "bottom":
			motion.SquashY, motion.Bottom = min(.06, float64(p-edgePress)/600), true
		case "top":
			motion.SquashY, motion.Bottom = amount, false
		default:
			if amount >= motion.SquashX {
				motion.SquashX, motion.Right = amount, side == "right"
			}
		}
		if !e.latched[i] {
			e.latched[i] = true
			if event == "" && (i != 0 || !e.changed) {
				event = "edge-" + side
				e.event = event
			}
		}
	}
	return
}

func externalEdge(side string, area mygo.Rectangle, displays []mygo.Display, restricted bool) bool {
	if restricted || side == "bottom" {
		return true
	}
	edge := area.X - 1
	if side == "right" {
		edge = area.X + area.Width + 1
	}
	root := mygo.Point{X: area.X + area.Width/2, Y: area.Y + area.Height/2}
	for _, d := range displays {
		a := d.Bounds
		if displayContains(a, root) {
			continue
		}
		if edge >= a.X && edge < a.X+a.Width && a.Y < area.Y+area.Height && a.Y+a.Height > area.Y {
			return false
		}
	}
	return true
}

func displayContains(area mygo.Rectangle, p mygo.Point) bool {
	return p.X >= area.X && p.X < area.X+area.Width && p.Y >= area.Y && p.Y < area.Y+area.Height
}

type edgePeek struct {
	side, mode              string
	origin, area            mygo.Rectangle
	shape                   hitCanvas
	source, target, current Point
	pivot                   Point
	head, angle, progress   float64
	started                 time.Time
	duration                time.Duration
	power                   float64
	grab                    *peekGrab
	reported                bool
	lastReportedVis         mygo.Rectangle
}

type peekGrab struct {
	point                     Pointer
	local                     Point
	angle, progress, distance float64
}

func newEdgePeek(side, mode, character, pose string, origin, area mygo.Rectangle, shape hitCanvas, anchors map[string]Point, anchorY float64, now time.Time) *edgePeek {
	p := &edgePeek{side: side, mode: mode, origin: origin, area: area, shape: shape, started: now, duration: 1150 * time.Millisecond, power: 2.4}
	head := .23
	if strings.HasSuffix(pose, "sitting") {
		head = .32
	}
	switch {
	case strings.HasSuffix(character, "tojiro"):
		p.duration = 480 * time.Millisecond
		if head == .32 {
			head = .28
		} else {
			head = .20
		}
	case strings.HasSuffix(character, "kumade"):
		p.duration = 1650 * time.Millisecond
	}
	minimumVisible := shape.Height * 0.18
	if side == "bottom" {
		if strings.HasSuffix(pose, "sitting") {
			minimumVisible = shape.Height * 0.34
		} else {
			minimumVisible = shape.Height * 0.28
		}
	}
	p.head = max(shape.Height*head, minimumVisible)
	p.pivot = Point{X: shape.X + shape.Width/2, Y: shape.Y + p.head/2}
	if point, ok := anchors[map[string]string{"left": "edgeLeft", "right": "edgeRight", "bottom": "edgeBottom"}[side]]; ok {
		p.pivot = point
		if side == "bottom" && p.pivot.Y < shape.Y+minimumVisible/2 {
			p.pivot.Y = shape.Y + minimumVisible/2
		}
		p.head = clamp(2*(p.pivot.Y-shape.Y), minimumVisible, shape.Height)
	}
	p.source = Point{X: float64(origin.X) + p.pivot.X, Y: float64(origin.Y) + p.pivot.Y}
	p.current = p.source
	theta := math.Pi / 2
	factor := 1.0
	if mode == "upward" {
		theta, factor = math.Pi/12, 1.2
	}
	p.target.Y = clamp(anchorY, float64(area.Y)+shape.Width/2, float64(area.Y+area.Height)-shape.Width/2)
	switch side {
	case "left":
		p.target.X, p.angle = float64(area.X)+p.head*factor/2-1, theta
	case "right":
		p.target.X, p.angle = float64(area.X+area.Width)-p.head*factor/2+1, -theta
	case "bottom":
		p.target = Point{X: p.source.X, Y: float64(area.Y+area.Height) - p.head/2 + 1}
	}
	return p
}

func (p *edgePeek) advance(now time.Time) {
	if p.started.IsZero() {
		return
	}
	t := clamp(float64(now.Sub(p.started))/float64(p.duration), 0, 1)
	p.progress = math.Pow(t, p.power)
	p.current = Point{X: p.source.X + (p.target.X-p.source.X)*p.progress, Y: p.source.Y + (p.target.Y-p.source.Y)*p.progress}
	if t == 1 {
		p.started = time.Time{}
	}
}

func (p *edgePeek) flip() bool { return p.side == "right" && p.mode == "upward" }

func (p *edgePeek) transform() Peek {
	angle := p.angle * p.progress
	if p.grab != nil && p.grab.progress > 0 {
		angle = p.grab.angle * p.progress / p.grab.progress
	}
	return Peek{TX: p.current.X, TY: p.current.Y, PX: p.pivot.X, PY: p.pivot.Y, Angle: angle, FlipX: p.flip()}
}

func (p *edgePeek) visible() hitCanvas {
	t := p.transform()
	minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	sin, cos := math.Sincos(t.Angle)
	for _, x := range [2]float64{p.shape.X, p.shape.X + p.shape.Width} {
		for _, y := range [2]float64{p.shape.Y, p.shape.Y + p.shape.Height} {
			dx, dy := x-t.PX, y-t.PY
			if t.FlipX {
				dx = -dx
			}
			sx, sy := t.TX+dx*cos-dy*sin, t.TY+dx*sin+dy*cos
			minX, minY, maxX, maxY = min(minX, sx), min(minY, sy), max(maxX, sx), max(maxY, sy)
		}
	}
	x, y := max(minX, float64(p.area.X)), max(minY, float64(p.area.Y))
	return hitCanvas{X: x, Y: y, Width: max(0, min(maxX, float64(p.area.X+p.area.Width))-x), Height: max(0, min(maxY, float64(p.area.Y+p.area.Height))-y)}
}

func (p *edgePeek) bounds() mygo.Rectangle {
	visible := p.visible()
	b := p.origin
	b.X = rounded(clamp(visible.X-8, float64(p.area.X), float64(p.area.X+p.area.Width-b.Width)))
	b.Y = rounded(clamp(visible.Y-64, float64(p.area.Y), float64(p.area.Y+p.area.Height-b.Height)))
	return b
}

func (p *edgePeek) restored() mygo.Rectangle {
	b := p.origin
	b.X, b.Y = rounded(p.current.X-p.pivot.X), rounded(p.current.Y-p.pivot.Y)
	return clampBody(b, p.area, p.shape)
}

func (p *edgePeek) beginGrab(point Pointer) {
	p.started = time.Time{}
	t := p.transform()
	dx, dy := float64(point.ScreenX)-t.TX, float64(point.ScreenY)-t.TY
	sin, cos := math.Sincos(t.Angle)
	lx := dx*cos + dy*sin
	if t.FlipX {
		lx = -lx
	}
	distance := max(80, p.shape.Width+p.head) * max(.01, p.progress)
	if p.side == "bottom" {
		distance = max(40, t.TY-(float64(p.area.Y+p.area.Height)-p.shape.Height+p.head/2))
	}
	p.grab = &peekGrab{point: point, local: Point{X: lx, Y: -dx*sin + dy*cos}, angle: t.Angle, progress: p.progress, distance: distance}
}

func (p *edgePeek) drag(point Pointer) bool {
	g := p.grab
	if g == nil {
		p.beginGrab(point)
		return false
	}
	x, y := float64(point.ScreenX), float64(point.ScreenY)
	dx, dy := x-float64(g.point.ScreenX), y-float64(g.point.ScreenY)
	var inward float64
	switch p.side {
	case "left":
		inward = dx
		x = max(x, float64(g.point.ScreenX))
	case "right":
		inward = -dx
		x = min(x, float64(g.point.ScreenX))
	case "bottom":
		inward = -dy
		y = min(y, float64(g.point.ScreenY))
	}
	amount := 1 - clamp(inward/g.distance, 0, 1)
	p.progress = g.progress * amount
	sin, cos := math.Sincos(g.angle * amount)
	lx, ly := g.local.X, g.local.Y
	if p.flip() {
		lx = -lx
	}
	p.current = Point{X: x - lx*cos + ly*sin, Y: y - lx*sin - ly*cos}
	if p.side == "bottom" {
		p.current.X = clamp(p.current.X, float64(p.area.X)+p.shape.Width/2, float64(p.area.X+p.area.Width)-p.shape.Width/2)
	} else {
		p.current.Y = clamp(p.current.Y, float64(p.area.Y)+p.head/2, float64(p.area.Y+p.area.Height)-p.shape.Height+p.head/2+(p.shape.Height-p.head)*p.progress)
	}
	return p.progress <= 0
}

func (p *edgePeek) endGrab() { p.grab = nil }
