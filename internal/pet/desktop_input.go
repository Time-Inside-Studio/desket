package pet

import (
	"math"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

func (p *Window) nearbyPets() []*Window {
	if p.peers == nil {
		return nil
	}
	return p.peers()
}

func (p *Window) hasVisiblePeer() bool {
	for _, peer := range p.nearbyPets() {
		if !peer.hidden && peer.native.IsVisible() && !peer.native.IsMinimized() {
			return true
		}
	}
	return false
}

func (p *Window) peerBodies(area mygo.Rectangle, displays []mygo.Display) ([]*Window, []body) {
	var windows []*Window
	var bodies []body
	screen := hitCanvas{X: float64(area.X), Y: float64(area.Y), Width: float64(area.Width), Height: float64(area.Height)}
	for _, other := range p.nearbyPets() {
		if other.hidden || !other.native.IsVisible() || other.native.IsMinimized() || other.lastHit.Pose == "" {
			continue
		}
		b := other.native.Bounds()
		shape := other.lastHit.silhouette()
		row := body{bounds: b, area: displayForBounds(displays, spriteBounds(b, shape), other.input.DisplayID).WorkArea, shape: shape,
			movable: !other.input.LockPosition && !other.input.WorldHeld && !other.input.InteractionLocked && other.gesture == nil && other.localPeek == nil && other.resize == nil}
		if other.localPeek != nil {
			row.bounds, row.shape = mygo.Rectangle{}, other.localPeek.visible()
		}
		if overlaps(row.box(), screen) {
			windows, bodies = append(windows, other), append(bodies, row)
		}
	}
	return windows, bodies
}

func (p *Window) moveLocalDrag(d *dragGesture, point Pointer) {
	if peek := p.localPeek; peek != nil {
		now := time.Now()
		if peek.grab == nil && d.peekStart != nil {
			if peek.followEntry(d.peekStart, point) {
				return
			}
			start := *d.peekStart
			if peek.inwardDistance(start, point) < dragThreshold && math.Abs(float64(peek.tangentDistance(start, point))) < dragThreshold {
				return
			}
			p.stopPeekTimer()
			peek.beginGrabAt(start, now)
		}
		previous, progress := peek.current, peek.progress
		done := peek.dragAt(point, now)
		if !done && previous == peek.current && progress == peek.progress {
			return
		}
		if p.hasVisiblePeer() {
			_, others := p.peerBodies(peek.area, mygo.Screen.Displays())
			if peekBlocked(peek.visible(), others) {
				peek.current, peek.progress = previous, progress
				return
			}
		}
		if done {
			p.restoreLocalPeek()
			d.initial, d.start, d.grip = p.native.Bounds(), point, Point{}
		} else {
			p.applyLocalPeek()
		}
		return
	}
	current := p.native.Bounds()
	next := d.target(point, current)
	displays := mygo.Screen.Displays()
	shape := p.lastHit.silhouette()
	previous := displayForBounds(displays, spriteBounds(current, shape), p.input.DisplayID)
	cursor := mygo.Point{X: point.ScreenX, Y: point.ScreenY}
	display := dragDisplay(displays, previous, cursor, p.input.DisplayID)
	area := display.WorkArea
	if area.Width <= 0 || area.Height <= 0 {
		return
	}
	measured := next
	if p.input.ActivityArea == "bottom" {
		next.Y = rounded(float64(area.Y+area.Height) - shape.Y - shape.Height)
		measured.Y = next.Y + point.ScreenY - d.start.ScreenY
	}
	bounded := clampBody(measured, area, shape)
	next = clampBody(next, area, shape)
	peers, others := p.peerBodies(area, displays)
	crossed := previous.ID != display.ID
	origin := current
	if crossed {
		var found bool
		origin, found = settleBody(next, area, shape, others)
		if !found {
			return
		}
	}
	bodies := append([]body{{bounds: origin, area: area, shape: shape}}, others...)
	moveBodies(bodies, next)
	for i, peer := range peers {
		if bodies[i+1].bounds != others[i].bounds {
			b := bodies[i+1].bounds
			peer.native.SetPosition(b.X, b.Y)
		}
	}
	next = bodies[0].bounds
	if next != current {
		p.native.SetPosition(next.X, next.Y)
		if len(p.nearbyPets()) != 0 {
			bounds := p.native.Bounds()
			point.Bounds = &bounds
			p.onPointer("move", point)
		}
	}
	// A pet blocking the drag takes pressure before the work-area edge.
	target := clampBody(measured, area, shape)
	if next.X != target.X {
		measured.X, bounded.X = next.X, next.X
	}
	if p.input.ActivityArea != "bottom" && next.Y != target.Y {
		measured.Y, bounded.Y = next.Y, next.Y
	}
	restricted := p.input.DisplayID != "auto" && p.input.DisplayID != ""
	horizontalSide := "left"
	if measured.X > bounded.X {
		horizontalSide = "right"
	}
	if !externalEdge(horizontalSide, display, displays, cursor, restricted) {
		measured.X = bounded.X
	}
	verticalSide := "top"
	if measured.Y > bounded.Y {
		verticalSide = "bottom"
	}
	if !externalEdge(verticalSide, display, displays, cursor, restricted) {
		measured.Y = bounded.Y
	}
	pose, motion := d.edge.step(point, measured, bounded, p.input)
	if pose != "" {
		d.initial, d.start, d.grip = next, point, Point{}
		point.Pose = pose
		p.onPointer("pose", point)
	}
	if motion != p.edgeMotion {
		p.edgeMotion = motion
		p.refreshInputRegion()
		p.native.Invalidate()
	}
	if pose == "" && p.input.AllowPeek && !p.input.Sleeping {
		sides := []struct {
			side     string
			pressure int
			depth    float64
			atLimit  bool
		}{
			{"left", bounded.X - measured.X, shape.Width, cursor.X <= area.X},
			{"right", measured.X - bounded.X, shape.Width, cursor.X >= area.X+area.Width-1},
			{"bottom", measured.Y - bounded.Y, shape.Height, cursor.Y >= area.Y+area.Height-1},
		}
		for _, candidate := range sides {
			if candidate.side == "bottom" && (!strings.HasSuffix(d.edge.pose, "sitting") || !strings.HasSuffix(p.frame.Pose, "sitting") || d.edge.hasBottom && point.ScreenY-d.edge.bottomAt <= edgePress) {
				continue
			}
			tension := peekTension(candidate.pressure, candidate.depth)
			if candidate.atLimit && candidate.pressure >= 1 {
				tension = max(tension, clamp(float64(candidate.pressure)/float64(dragThreshold), 0, 1))
			}
			d.edge.updateDockTension(candidate.side, tension)
			if !peekIntent(candidate.pressure, candidate.depth, candidate.atLimit) {
				continue
			}
			peek := newEdgePeek(candidate.side, p.input.PeekMode, p.input.CharacterID, d.edge.pose, next, area, shape, p.lastAnchors.Points, float64(point.ScreenY), time.Now())
			peek.reduceMotion = p.reduceMotion
			if p.reduceMotion {
				peek.duration = peekReducedDuration
			}
			if candidate.side == "bottom" {
				peek.initialSquash = p.edgeMotion.SquashY
			} else {
				peek.initialSquash = p.edgeMotion.SquashX
			}
			for step := 0; step <= 20; step++ {
				sample := *peek
				sample.advance(peek.started.Add(peek.duration * time.Duration(step) / 20))
				if peekBlocked(sample.visible(), others) {
					return
				}
			}
			p.localPeek, p.edgeMotion = peek, SpriteMotion{}
			p.dockSide, p.dockTension, p.dockArea = "", 0, mygo.Rectangle{}
			d.peekStart = &point
			p.applyLocalPeek()
			p.schedulePeek()
			return
		}
	}
	if d.edge.dockSide != p.dockSide || math.Abs(d.edge.dockTension-p.dockTension) > 0.005 || (d.edge.dockTension > 0 && p.dockArea != area) {
		p.dockSide, p.dockTension = d.edge.dockSide, d.edge.dockTension
		if p.dockTension > 0 {
			p.dockArea = area
		} else {
			p.dockArea = mygo.Rectangle{}
		}
		p.native.Invalidate()
	}
}

func peekBlocked(visible hitCanvas, peers []body) bool {
	for _, peer := range peers {
		if overlaps(visible, peer.box()) {
			return true
		}
	}
	return false
}

func (p *Window) spriteMotion() SpriteMotion {
	motion := p.frame.Motion
	if p.frame.NativeAnimation != nil && p.effectivePeek() == nil {
		motion = p.sampledMotion
	}
	return p.localSpriteMotion(motion)
}

func (p *Window) localSpriteMotion(motion SpriteMotion) SpriteMotion {
	if p.gesture != nil && p.gesture.direct {
		motion.SquashX, motion.SquashY = p.edgeMotion.SquashX, p.edgeMotion.SquashY
		motion.Right, motion.Bottom = p.edgeMotion.Right, p.edgeMotion.Bottom
	}
	return motion
}

func (p *Window) effectivePeek() *Peek {
	if p.localPeek == nil {
		if p.menuPeek != nil && p.frame.Peek != nil && p.frame.Peek.NativeEmerge != nil {
			return p.menuPeek
		}
		return p.frame.Peek
	}
	t := p.localPeek.transform()
	b, a := p.localPeek.bounds(), p.localPeek.area
	t.TX, t.TY = t.TX-float64(b.X), t.TY-float64(b.Y)
	t.Clip = hitCanvas{X: float64(a.X - b.X), Y: float64(a.Y - b.Y), Width: float64(a.Width), Height: float64(a.Height)}
	return &t
}

func (p *Window) applyLocalPeek() {
	peek := p.localPeek
	b := peek.bounds()
	if p.native.Bounds() != b {
		p.native.SetBounds(b)
	}
	p.refreshInputRegion()
	p.native.Invalidate()
	rawVis := peek.visible()
	vis := mygo.Rectangle{X: rounded(rawVis.X), Y: rounded(rawVis.Y), Width: rounded(rawVis.Width), Height: rounded(rawVis.Height)}
	if !peek.reported || (peek.started.IsZero() && vis != peek.lastReportedVis) {
		peek.reported = true
		peek.lastReportedVis = vis
		restore := peek.restored()
		p.onPointer("peek", Pointer{Bounds: &b, Restore: &restore, Visible: &vis, Side: peek.side})
	}
}

func (p *Window) RestorePeek() {
	mygo.RunOnMain(p.restoreLocalPeek)
}

func (p *Window) restoreLocalPeek() {
	if p.localPeek == nil {
		return
	}
	side := p.localPeek.side
	b := p.localPeek.restored()
	p.stopPeekTimer()
	p.native.SetBounds(b)
	p.localPeek = nil
	p.edgeMotion = SpriteMotion{}
	p.dockSide, p.dockTension, p.dockArea = "", 0, mygo.Rectangle{}
	if !p.reduceMotion {
		p.popSpring = &popSpring{side: side, started: time.Now(), duration: peekReleaseDuration, amplitude: 7, reduceMotion: false}
	} else {
		p.popSpring = nil
	}
	p.refreshInputRegion()
	p.native.Invalidate()
	p.onPointer("unpeek", Pointer{Bounds: &b})
}

func (p *Window) stopPeekTimer() {
	p.peekEpoch++
	if p.peekTimer != nil {
		p.peekTimer.Stop()
		p.peekTimer = nil
	}
}

func (p *Window) schedulePeek() {
	peek := p.localPeek
	if peek == nil || peek.started.IsZero() {
		return
	}
	p.peekEpoch++
	epoch := p.peekEpoch
	p.peekTimer = time.AfterFunc(16*time.Millisecond, func() {
		mygo.RunOnMain(func() {
			if epoch != p.peekEpoch || p.localPeek != peek || p.native.IsDestroyed() {
				return
			}
			peek.advance(time.Now())
			if peek.returning && peek.started.IsZero() {
				p.restoreLocalPeek()
				return
			}
			if p.hasVisiblePeer() {
				_, others := p.peerBodies(peek.area, mygo.Screen.Displays())
				if peekBlocked(peek.visible(), others) {
					p.restoreLocalPeek()
					return
				}
			}
			p.applyLocalPeek()
			p.schedulePeek()
		})
	})
}

type wheelResize struct {
	from, to mygo.Rectangle
	height   int
	start    time.Time
	timer    *time.Timer
}

func (p *Window) scroll(delta int) {
	now := time.Now()
	if p.gesture != nil || p.input.LockSize || p.input.Ignore || p.input.InteractionLocked ||
		p.input.Height <= 0 || now.Sub(p.lastWheel) < 65*time.Millisecond {
		return
	}
	p.lastWheel = now
	height := p.input.Height
	if p.resize != nil {
		height = p.resize.height
	}
	nextHeight := max(220, min(600, height+delta))
	if nextHeight == height {
		return
	}
	p.restoreLocalPeek()
	b := p.native.Bounds()
	displays := mygo.Screen.Displays()
	area := displayForBounds(displays, b, p.input.DisplayID).WorkArea
	if area.Width <= 0 || area.Height <= 0 || b.Width <= 0 || b.Height <= 0 {
		return
	}
	width, outerHeight := sizeForHeight(nextHeight, area)
	var feet *Point
	if point, ok := p.lastAnchors.Points["feet"]; ok {
		feet = &point
	}
	next, shape := anchoredResize(b, area, width, outerHeight, p.lastHit.silhouette(), feet, p.input.ActivityArea == "bottom")
	_, others := p.peerBodies(area, displays)
	next, ok := settleBody(next, area, shape, others)
	if !ok {
		return
	}
	p.cancelResize()
	job := &wheelResize{from: b, to: next, height: nextHeight, start: now}
	p.resize = job
	p.stepResize(job)
}

func (p *Window) stepResize(job *wheelResize) {
	t := clamp(float64(time.Since(job.start))/float64(180*time.Millisecond), 0, 1)
	if t == 1 {
		p.finishResize()
		return
	}
	ease := 1 - math.Pow(1-t, 3)
	lerp := func(a, b int) int { return rounded(float64(a) + float64(b-a)*ease) }
	p.native.SetBounds(mygo.Rectangle{
		X: lerp(job.from.X, job.to.X), Y: lerp(job.from.Y, job.to.Y),
		Width: lerp(job.from.Width, job.to.Width), Height: lerp(job.from.Height, job.to.Height),
	})
	job.timer = time.AfterFunc(16*time.Millisecond, func() {
		mygo.RunOnMain(func() {
			if p.resize == job && !p.native.IsDestroyed() {
				p.stepResize(job)
			}
		})
	})
}

func (p *Window) cancelResize() {
	if p.resize != nil {
		if p.resize.timer != nil {
			p.resize.timer.Stop()
		}
		p.resize = nil
	}
}

func (p *Window) finishResize() {
	job := p.resize
	if job == nil {
		return
	}
	p.native.SetBounds(job.to)
	p.cancelResize()
	p.input.Height = job.height
	p.onScroll(job.height, p.native.Bounds())
}
