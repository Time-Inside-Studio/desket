package pet

import (
	"math"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

const (
	edgePress = 18

	// Peek drag detent and spring tuning (screen DIPs / seconds / radians).
	peekSnapThreshold         = 0.36                   // Pull ratio required to commit undocking on release.
	peekFlickVelocity         = 420.0                  // Inward velocity (px/s) that commits undocking immediately.
	peekDockDuration          = 280 * time.Millisecond // Default entry settle duration with overshoot.
	peekSnapBackDuration      = 240 * time.Millisecond // Duration when snapping back after a short tug.
	peekReleaseDuration       = 220 * time.Millisecond // Duration when popping out past the detent threshold.
	peekReducedDuration       = 120 * time.Millisecond // Short non-bouncy settle when ReduceMotion is enabled.
	peekOvershootAngle        = 0.06                   // Peak angle wobble (rad ≈ 3.4°) on dock / snap-back.
	peekPopBouncePx           = 10.0                   // Peak inward rebound distance (DIPs) on settle.
	peekMaxSquash             = 0.055                  // Subtle normal-axis squash/stretch peak at impact.
	peekFeedbackPulseDuration = 260 * time.Millisecond // Threshold-crossing indicator pulse duration.
)

func peekIntentThreshold(depth float64) float64 {
	return clamp(depth*.45, 32, 80)
}

func peekIntent(pressure int, depth float64, atLimit bool) bool {
	// A grip close to the leading edge can run out of pointer travel first.
	return float64(pressure) >= peekIntentThreshold(depth) || atLimit && pressure >= dragThreshold
}

func peekTension(pressure int, depth float64) float64 {
	if pressure <= edgePress {
		return 0
	}
	span := max(1.0, peekIntentThreshold(depth)-edgePress)
	return clamp(float64(pressure-edgePress)/span, 0, 1)
}

// springEase is an under-damped spring curve (ζ ≈ 0.72) that starts at exact 0,
// overshoots by ~6% around t≈0.32, and settles cleanly to exact 1 at t=1.
func springEase(t float64) float64 {
	t = clamp(t, 0, 1)
	if t == 0 || t == 1 {
		return t
	}
	raw := 1 - math.Exp(-7.2*t)*math.Cos(7.8*t)
	end := 1 - math.Exp(-7.2)*math.Cos(7.8)
	return raw + (1-end)*t*t
}

// springPulse starts at 0 (t=0), overshoots once around arrival, rebounds
// lightly, and ends at exact 0 (t=1) so interrupted transitions never jump.
func springPulse(t float64) float64 {
	t = clamp(t, 0, 1)
	decay := 1 - t
	return math.Sin(t*math.Pi*2.5) * decay * decay
}

// rubberBandPull applies magnetic resistance below peekSnapThreshold and ramps
// cleanly to 1.0 past the detent so crossing the threshold feels decisive.
func rubberBandPull(raw float64) float64 {
	raw = clamp(raw, 0, 1)
	if raw <= peekSnapThreshold {
		return raw * (0.62 + 0.38*(raw/peekSnapThreshold))
	}
	rest := (raw - peekSnapThreshold) / (1 - peekSnapThreshold)
	return peekSnapThreshold + (1-peekSnapThreshold)*(1-math.Pow(1-rest, 1.35))
}

type edgeDrag struct {
	pose, event        string
	lift, bottomAt     int
	changed, hasBottom bool
	latched            [4]bool
	dockSide           string
	dockTension        float64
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
	e.dockSide, e.dockTension = "", 0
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

func (e *edgeDrag) updateDockTension(side string, tension float64) {
	if tension > e.dockTension {
		e.dockSide, e.dockTension = side, clamp(tension, 0, 1)
	}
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
	return !physicallyAdjacent(side, display, displays, probe)
}

// physicallyAdjacent reports whether another display continues the screen in
// physical pixels across side at the probe's position along the edge.
// Mixed-DPI displays keep a gap between their DIP bounds (each display is
// anchored at its own scale), so the DIP probe above falls into that gap at a
// real monitor seam; reconstructing the physical layout keeps the seam
// crossable instead of docking the pet against it.
func physicallyAdjacent(side string, display mygo.Display, displays []mygo.Display, probe mygo.Point) bool {
	scale := func(d mygo.Display) float64 {
		if d.ScaleFactor > 0 {
			return d.ScaleFactor
		}
		return 1
	}
	minScale := scale(display)
	for _, d := range displays {
		minScale = min(minScale, scale(d))
	}
	physical := func(d mygo.Display) (x, y, w, h float64) {
		s := scale(d)
		return float64(d.Bounds.X) * minScale, float64(d.Bounds.Y) * minScale, float64(d.Bounds.Width) * s, float64(d.Bounds.Height) * s
	}
	x, y, w, h := physical(display)
	// The probe's coordinate along the edge, in physical pixels of display.
	var along float64
	if side == "top" || side == "bottom" {
		along = float64(display.Bounds.X)*minScale + (float64(probe.X)-float64(display.Bounds.X))*scale(display)
	} else {
		along = float64(display.Bounds.Y)*minScale + (float64(probe.Y)-float64(display.Bounds.Y))*scale(display)
	}
	// DIP origins and sizes round to integers, so physical edges agree only
	// within a couple of physical pixels.
	const tolerance = 2
	for _, d := range displays {
		if d.ID == display.ID {
			continue
		}
		dx, dy, dw, dh := physical(d)
		switch side {
		case "left":
			if math.Abs(dx+dw-x) <= tolerance && dy <= along && dy+dh > along {
				return true
			}
		case "right":
			if math.Abs(dx-(x+w)) <= tolerance && dy <= along && dy+dh > along {
				return true
			}
		case "top":
			if math.Abs(dy+dh-y) <= tolerance && dx <= along && dx+dw > along {
				return true
			}
		case "bottom":
			if math.Abs(dy-(y+h)) <= tolerance && dx <= along && dx+dw > along {
				return true
			}
		}
	}
	return false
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
	bounceScale              float64
	bouncePhase              float64
	initialSquash            float64
	reduceMotion             bool
	feedbackAt               time.Time
	feedbackKind             string
	grab                     *peekGrab
	reported                 bool
	lastReportedVis          mygo.Rectangle
}

type peekGrab struct {
	point                     Pointer
	local                     Point
	angle, progress, distance float64
	rawPull                   float64
	crossedDetent             bool
	lastInward                int
	lastTime                  time.Time
	velocity                  float64
}

type popSpring struct {
	side         string
	started      time.Time
	duration     time.Duration
	amplitude    float64
	reduceMotion bool
}

func (s *popSpring) sample(now time.Time) (dx, dy, scale float64, active bool) {
	if s == nil || s.started.IsZero() || s.reduceMotion {
		return 0, 0, 1, false
	}
	t := clamp(float64(now.Sub(s.started))/float64(s.duration), 0, 1)
	if t >= 1 {
		return 0, 0, 1, false
	}
	pulse := springPulse(t)
	shift := s.amplitude * pulse
	switch s.side {
	case "left":
		dx = shift
	case "right":
		dx = -shift
	case "bottom":
		dy = -shift
	}
	scale = 1 + 0.04*pulse
	return dx, dy, scale, true
}

func newEdgePeek(side, mode, character, pose string, origin, area mygo.Rectangle, shape hitCanvas, anchors map[string]Point, anchorY float64, now time.Time) *edgePeek {
	p := &edgePeek{
		side: side, mode: mode, origin: origin, area: area, shape: shape,
		started: now, duration: peekDockDuration, toProgress: 1,
		bounceScale: 1, feedbackAt: now, feedbackKind: "dock",
	}
	head := .23
	if strings.HasSuffix(pose, "sitting") {
		head = .32
	}
	switch {
	case strings.HasSuffix(character, "tojiro"):
		p.duration = 220 * time.Millisecond
		p.bounceScale = 1.25
		if head == .32 {
			head = .28
		} else {
			head = .20
		}
	case strings.HasSuffix(character, "kumade"):
		p.duration = 340 * time.Millisecond
		p.bounceScale = 0.75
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
		p.bouncePhase = 0
		p.initialSquash = 0
		p.started = time.Time{}
		return
	}
	ease := 1 - math.Pow(1-t, 3)
	p.progress = p.fromProgress + (p.toProgress-p.fromProgress)*ease
	p.current = Point{X: p.source.X + (p.target.X-p.source.X)*ease, Y: p.source.Y + (p.target.Y-p.source.Y)*ease}
	if p.reduceMotion {
		p.bouncePhase = 0
		return
	}
	p.bouncePhase = springPulse(t)
}

func (p *edgePeek) animating(now time.Time) bool {
	if !p.started.IsZero() {
		return true
	}
	return !p.feedbackAt.IsZero() && now.Sub(p.feedbackAt) < peekFeedbackPulseDuration
}

func (p *edgePeek) bounceDelta(phase float64) (dx, dy, angleDelta, squash float64) {
	if phase == 0 || p.reduceMotion {
		return 0, 0, 0, 0
	}
	scale := p.bounceScale
	if scale <= 0 {
		scale = 1
	}
	dist := peekPopBouncePx * scale
	dir := 1.0
	if p.returning {
		// On pull-out, recoil gently inward (away from the screen edge).
		dir = -1.0
		dist *= 0.65
	}
	shift := dist * phase * dir
	switch p.side {
	case "left":
		dx = -shift
		angleDelta = peekOvershootAngle * scale * phase * dir
	case "right":
		dx = shift
		angleDelta = -peekOvershootAngle * scale * phase * dir
	case "bottom":
		dy = shift
	}
	squash = (peekMaxSquash*scale + p.initialSquash*0.5) * math.Abs(phase)
	return dx, dy, angleDelta, min(0.08, squash)
}

func (p *edgePeek) flip() bool { return p.side == "right" && p.mode == "upward" }

func (p *edgePeek) transform() Peek {
	return p.transformWithPhase(p.bouncePhase)
}

func (p *edgePeek) transformAt(now time.Time) Peek {
	if p.started.IsZero() {
		return p.transformWithPhase(0)
	}
	t := clamp(float64(now.Sub(p.started))/float64(p.duration), 0, 1)
	if t == 1 {
		return Peek{TX: p.target.X, TY: p.target.Y, PX: p.pivot.X, PY: p.pivot.Y, Angle: p.angleForProgress(p.toProgress), FlipX: p.flip()}
	}
	if p.reduceMotion {
		ease := 1 - math.Pow(1-t, 3)
		progress := p.fromProgress + (p.toProgress-p.fromProgress)*ease
		return Peek{
			TX:    p.source.X + (p.target.X-p.source.X)*ease,
			TY:    p.source.Y + (p.target.Y-p.source.Y)*ease,
			PX:    p.pivot.X,
			PY:    p.pivot.Y,
			Angle: p.angleForProgress(progress),
			FlipX: p.flip(),
		}
	}
	ease := springEase(t)
	progress := p.fromProgress + (p.toProgress-p.fromProgress)*ease
	dx, dy, angleDelta, _ := p.bounceDelta(springPulse(t))
	return Peek{
		TX:    p.source.X + (p.target.X-p.source.X)*ease + dx,
		TY:    p.source.Y + (p.target.Y-p.source.Y)*ease + dy,
		PX:    p.pivot.X,
		PY:    p.pivot.Y,
		Angle: p.angleForProgress(progress) + angleDelta*0.4,
		FlipX: p.flip(),
	}
}

func (p *edgePeek) angleForProgress(progress float64) float64 {
	if p.grab != nil && p.grab.progress > 0 {
		return p.grab.angle * progress / p.grab.progress
	}
	return p.angle * progress
}

func (p *edgePeek) transformWithPhase(phase float64) Peek {
	dx, dy, angleDelta, _ := p.bounceDelta(phase)
	return Peek{
		TX:    p.current.X + dx,
		TY:    p.current.Y + dy,
		PX:    p.pivot.X,
		PY:    p.pivot.Y,
		Angle: p.angleForProgress(p.progress) + angleDelta,
		FlipX: p.flip(),
	}
}

func (p *edgePeek) springScaleAt(now time.Time) float64 {
	if p.started.IsZero() || p.reduceMotion {
		return 1
	}
	t := clamp(float64(now.Sub(p.started))/float64(p.duration), 0, 1)
	if t >= 1 {
		return 1
	}
	_, _, _, squash := p.bounceDelta(springPulse(t))
	return 1 + squash*0.55
}

func (p *edgePeek) indicatorState(now time.Time) (intensity float64, detentReady bool) {
	if p.returning {
		return 0, false
	}
	if p.grab != nil {
		detentReady = p.grab.crossedDetent || p.grab.rawPull >= peekSnapThreshold
		intensity = 0.35 + 0.55*clamp(p.grab.rawPull/peekSnapThreshold, 0, 1)
	}
	if !p.feedbackAt.IsZero() && p.feedbackKind != "release" {
		elapsed := now.Sub(p.feedbackAt)
		if elapsed >= 0 && elapsed < peekFeedbackPulseDuration {
			u := 1 - float64(elapsed)/float64(peekFeedbackPulseDuration)
			intensity = max(intensity, 0.85*u*u)
			if p.feedbackKind == "detent-release" {
				detentReady = true
			}
		}
	}
	return clamp(intensity, 0, 1), detentReady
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
	p.beginGrabAt(point, time.Now())
}

func (p *edgePeek) beginGrabAt(point Pointer, now time.Time) {
	p.returning = false
	p.bouncePhase = 0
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
	p.grab = &peekGrab{
		point: point, local: Point{X: lx, Y: -dx*sin + dy*cos},
		angle: t.Angle, progress: p.progress, distance: distance,
		lastTime: now,
	}
}

func (p *edgePeek) drag(point Pointer) bool {
	return p.dragAt(point, time.Now())
}

func (p *edgePeek) dragAt(point Pointer, now time.Time) bool {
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
	if !g.lastTime.IsZero() {
		dt := now.Sub(g.lastTime).Seconds()
		if dt > 0.002 && dt < 0.25 {
			inst := float64(inward-g.lastInward) / dt
			g.velocity = g.velocity*0.55 + inst*0.45
		} else if dt >= 0.25 {
			g.velocity = 0
		}
	}
	g.lastInward, g.lastTime = inward, now
	raw := clamp(float64(inward)/g.distance, 0, 1)
	wasCrossed := g.crossedDetent
	g.rawPull = raw
	g.crossedDetent = raw >= peekSnapThreshold
	if g.crossedDetent && !wasCrossed {
		p.feedbackAt, p.feedbackKind = now, "detent-release"
	} else if !g.crossedDetent && wasCrossed {
		p.feedbackAt, p.feedbackKind = now, "detent-hold"
	}
	pull := rubberBandPull(raw)
	if raw == 0 {
		pull = 0
	} else if raw >= 1 {
		pull = 1
	}
	x, y := float64(point.ScreenX), float64(point.ScreenY)
	amount := 1 - pull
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

// shouldRelease reports whether releasing the current grab should commit to
// popping the pet off the edge (past the detent threshold or flicked inward).
func (p *edgePeek) shouldRelease() bool {
	if p.grab == nil {
		return false
	}
	if p.grab.rawPull >= peekSnapThreshold {
		return true
	}
	return p.grab.rawPull > 0.04 && p.grab.velocity >= peekFlickVelocity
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
	rawPull := p.grab.rawPull
	p.grab = nil
	if p.side == "bottom" {
		p.docked.X = p.current.X
	} else {
		p.docked.Y = p.current.Y
	}
	p.source, p.fromProgress = p.current, p.progress
	p.target = p.docked
	p.toProgress, p.returning = 1, false
	p.bouncePhase = 0
	if p.progress == 1 {
		p.current = p.docked
		return
	}
	now := time.Now()
	p.bounceScale = clamp(0.45+rawPull*1.4, 0.45, 1.15)
	p.feedbackAt, p.feedbackKind = now, "snap-back"
	if p.reduceMotion {
		p.duration = peekReducedDuration
	} else {
		p.duration = peekSnapBackDuration
	}
	p.started = now
}

func (p *edgePeek) returnFromGrab() {
	b := p.restored()
	p.grab = nil
	p.source, p.fromProgress = p.current, p.progress
	p.target = Point{X: float64(b.X) + p.pivot.X, Y: float64(b.Y) + p.pivot.Y}
	p.toProgress, p.returning = 0, true
	p.bouncePhase = 0
	p.bounceScale = 1
	now := time.Now()
	p.feedbackAt, p.feedbackKind = now, "release"
	if p.reduceMotion {
		p.duration = peekReducedDuration
	} else {
		p.duration = peekReleaseDuration
	}
	p.started = now
}
