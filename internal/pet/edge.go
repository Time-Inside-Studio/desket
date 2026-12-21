package pet

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const edgePress = 18

func peekIntent(pressure int, depth float64, atLimit bool) bool {
	// A grip close to the leading edge can run out of pointer travel first.
	return float64(pressure) >= clamp(depth*.45, 32, 80) || atLimit && pressure >= dragThreshold
}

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

func externalEdge(side string, display mygo.Display, displays []mygo.Display, cursor mygo.Point, restricted bool) bool {
	if restricted {
		return true
	}
	a := display.Bounds
	probe := cursor
	switch side {
	case "left":
		probe.X = a.X - 1
	case "right":
		probe.X = a.X + a.Width
	case "top":
		probe.Y = a.Y - 1
	case "bottom":
		probe.Y = a.Y + a.Height
	}
	for _, d := range displays {
		if d.ID != display.ID && displayContains(d.Bounds, probe) {
			return false
		}
	}
	return true
}

func displayContains(area mygo.Rectangle, p mygo.Point) bool {
	return p.X >= area.X && p.X < area.X+area.Width && p.Y >= area.Y && p.Y < area.Y+area.Height
}

type edgePeek struct {
	side, mode               string
	origin, area             mygo.Rectangle
	shape                    hitCanvas
	source, target, current  Point
	docked                   Point
	pivot                    Point
	head, angle, progress    float64
	started                  time.Time
	duration                 time.Duration
	fromProgress, toProgress float64
	returning                bool
	grab                     *peekGrab
	reported                 bool
	lastReportedVis          mygo.Rectangle
}

type peekGrab struct {
	point                     Pointer
	local                     Point
	angle, progress, distance float64
}

func newEdgePeek(side, mode, character, pose string, origin, area mygo.Rectangle, shape hitCanvas, anchors map[string]Point, anchorY float64, now time.Time) *edgePeek {
	p := &edgePeek{side: side, mode: mode, origin: origin, area: area, shape: shape, started: now, duration: 260 * time.Millisecond, toProgress: 1}
	head := .23
	if strings.HasSuffix(pose, "sitting") {
		head = .32
	}
	switch {
	case strings.HasSuffix(character, "tojiro"):
		p.duration = 200 * time.Millisecond
		if head == .32 {
			head = .28
		} else {
			head = .20
		}
	case strings.HasSuffix(character, "kumade"):
		p.duration = 320 * time.Millisecond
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
	p.docked = p.target
	return p
}

func (p *edgePeek) advance(now time.Time) {
	if p.started.IsZero() {
		return
	}
	t := clamp(float64(now.Sub(p.started))/float64(p.duration), 0, 1)
	if t == 1 {
		p.current, p.progress = p.target, p.toProgress
		p.started = time.Time{}
		return
	}
	ease := 1 - math.Pow(1-t, 3)
	p.progress = p.fromProgress + (p.toProgress-p.fromProgress)*ease
	p.current = Point{X: p.source.X + (p.target.X-p.source.X)*ease, Y: p.source.Y + (p.target.Y-p.source.Y)*ease}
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

func (p *edgePeek) tangentDistance(from, to Pointer) int {
	if p.side == "bottom" {
		return to.ScreenX - from.ScreenX
	}
	return to.ScreenY - from.ScreenY
}

// Keep the entrance running while the pointer slides along the edge, even
// when another move arrives before the first animation frame.
func (p *edgePeek) followEntry(start *Pointer, point Pointer) bool {
	if p.started.IsZero() || p.returning {
		return false
	}
	inward := p.inwardDistance(*start, point)
	if inward > edgePress {
		return false
	}
	delta := float64(p.tangentDistance(*start, point))
	if p.side == "bottom" {
		p.target.X = clamp(p.target.X+delta, float64(p.area.X)+p.shape.Width/2, float64(p.area.X+p.area.Width)-p.shape.Width/2)
		start.ScreenX = point.ScreenX
	} else {
		p.target.Y = clamp(p.target.Y+delta, float64(p.area.Y)+p.shape.Width/2, float64(p.area.Y+p.area.Height)-p.shape.Width/2)
		start.ScreenY = point.ScreenY
	}
	p.docked = p.target
	if float64(inward) < math.Abs(delta) {
		*start = point
	}
	return true
}

func (p *edgePeek) beginGrab(point Pointer) {
	p.returning = false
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
		return false
	}
	inward := p.inwardDistance(g.point, point)
	tangent := math.Abs(float64(p.tangentDistance(g.point, point)))
	if inward < dragThreshold || inward <= edgePress && float64(inward) < tangent {
		inward = 0
		if p.side == "bottom" {
			point.ScreenY = g.point.ScreenY
		} else {
			point.ScreenX = g.point.ScreenX
		}
	}
	x, y := float64(point.ScreenX), float64(point.ScreenY)
	amount := 1 - clamp(float64(inward)/g.distance, 0, 1)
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

func (p *edgePeek) inwardDistance(from, to Pointer) int {
	switch p.side {
	case "left":
		return to.ScreenX - from.ScreenX
	case "right":
		return from.ScreenX - to.ScreenX
	default:
		return from.ScreenY - to.ScreenY
	}
}

func (p *edgePeek) endGrab() {
	if p.grab == nil {
		return
	}
	p.grab = nil
	if p.side == "bottom" {
		p.docked.X = p.current.X
	} else {
		p.docked.Y = p.current.Y
	}
	p.source, p.fromProgress = p.current, p.progress
	p.target = p.docked
	p.toProgress = 1
	if p.progress == 1 {
		p.current = p.docked
		return
	}
	p.duration, p.started = 180*time.Millisecond, time.Now()
}

func (p *edgePeek) returnFromGrab() {
	b := p.restored()
	p.grab = nil
	p.source, p.fromProgress = p.current, p.progress
	p.target = Point{X: float64(b.X) + p.pivot.X, Y: float64(b.Y) + p.pivot.Y}
	p.toProgress, p.returning = 0, true
	p.duration, p.started = 160*time.Millisecond, time.Now()
}
