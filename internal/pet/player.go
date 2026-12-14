package pet

import (
	"math"
	"time"
)

// breathPlayer keeps its phase when a character falls asleep or wakes up.
// The caller supplies monotonic frame times, which also makes sampling testable.
type breathPlayer struct {
	started  time.Time
	phase    float64
	sleeping bool
}

type motionPlayer struct {
	breath               breathPlayer
	started, droppedAt   time.Time
	edgeAt               time.Time
	edgeFrom, edgeTarget AnimationEdge
	state                NativeAnimation
	mouthAt              time.Time
	mouthElapsed         float64
	idleSince            time.Time
	interactionAt        time.Time
	speechAt             time.Time
	worldActionAt        time.Time
	worldActionPhase     float64
	tracks               []numericTrackPlayer
}

var mouthCycle = [...]int{0, 1, 0, 2, 0, 0, 1, 0}

func (p *motionPlayer) mouthTime(now time.Time) float64 {
	if !p.state.Mouth.Active || p.mouthAt.IsZero() {
		return 0
	}
	return p.mouthElapsed + max(0, float64(now.Sub(p.mouthAt))/float64(time.Millisecond))
}

func (p *motionPlayer) mouthFrame(now time.Time) int {
	if !p.state.Mouth.Active || p.state.Sleeping {
		return 0
	}
	elapsed := max(0, p.mouthTime(now)-130)
	return mouthCycle[int(elapsed/115)%len(mouthCycle)]
}

// nextFaceChange keeps discrete face changes independent of the idle rate.
func (p *motionPlayer) nextFaceChange(now time.Time, hasBlink, hasMouth, hasGaze bool) time.Duration {
	var next time.Duration
	if hasBlink && !p.state.Sleeping && !p.started.IsZero() {
		phase := now.Sub(p.started) % (5100 * time.Millisecond)
		if phase < 0 {
			phase = 0
		}
		if phase < 4950*time.Millisecond {
			next = 4950*time.Millisecond - phase
		} else {
			next = 5100*time.Millisecond - phase
		}
	}
	if hasMouth && p.state.Mouth.Active && !p.state.Sleeping {
		elapsed := p.mouthTime(now)
		step := math.Floor(max(0, elapsed-130)/115) + 1
		wait := time.Duration((130 + step*115 - elapsed) * float64(time.Millisecond))
		if wait < time.Millisecond {
			wait = time.Millisecond
		}
		if next == 0 || wait < next {
			next = wait
		}
	}
	if hasGaze && !p.idleSince.IsZero() {
		idle := now.Sub(p.idleSince)
		phase := idle % (12 * time.Second)
		wait := 12*time.Second - phase
		if idle >= 12*time.Second && phase < 600*time.Millisecond {
			wait = 600*time.Millisecond - phase
		}
		if next == 0 || wait < next {
			next = wait
		}
	}
	return next
}

func (p *motionPlayer) gazeFrame(now time.Time) int {
	if p.idleSince.IsZero() {
		return 0
	}
	idle := now.Sub(p.idleSince)
	if idle < 12*time.Second || idle%(12*time.Second) >= 600*time.Millisecond {
		return 0
	}
	if (idle/(12*time.Second))%2 == 1 {
		return 6
	}
	return 7
}

func (p *motionPlayer) blinking(now time.Time) bool {
	if p.started.IsZero() || p.state.Sleeping {
		return false
	}
	elapsed := now.Sub(p.started)
	return elapsed >= 0 && elapsed%(5100*time.Millisecond) >= 4950*time.Millisecond
}

func (p *motionPlayer) set(state NativeAnimation, now time.Time) {
	if p.started.IsZero() {
		p.started = now
	}
	p.breath.setSleeping(state.Sleeping, now)
	if state.Sleeping || state.FaceActive || state.Energy < 18 {
		p.idleSince = time.Time{}
	} else if p.idleSince.IsZero() {
		p.idleSince = now
	}
	if state.Mouth.Active && (!p.state.Mouth.Active || state.Mouth.ID != p.state.Mouth.ID || state.Mouth.Version != p.state.Mouth.Version || state.Mouth.Seq != p.state.Mouth.Seq || state.Mouth.Elapsed != p.state.Mouth.Elapsed) {
		p.mouthElapsed, p.mouthAt = max(0, state.Mouth.Elapsed), now
	}
	if state.Interaction == nil {
		p.interactionAt = time.Time{}
	} else if p.state.Interaction == nil || *state.Interaction != *p.state.Interaction {
		p.interactionAt = eventStart(state.Interaction.Start, now)
	}
	if state.SpeechStartedAt <= 0 {
		p.speechAt = time.Time{}
	} else if state.SpeechStartedAt != p.state.SpeechStartedAt {
		p.speechAt = eventStart(state.SpeechStartedAt, now)
	}
	if state.WorldAction != p.state.WorldAction {
		p.worldActionAt = now
		p.worldActionPhase = float64(now.UnixMilli()) / 180
	}
	if p.state.Dragging && !state.Dragging {
		p.droppedAt = now
	}
	if state.Edge.X != p.edgeTarget.X || state.Edge.Y != p.edgeTarget.Y {
		p.edgeFrom, p.edgeAt = p.edge(now), now
	}
	if state.Edge.Horizontal == "" {
		state.Edge.Horizontal = p.edgeTarget.Horizontal
	}
	if state.Edge.Vertical == "" {
		state.Edge.Vertical = p.edgeTarget.Vertical
	}
	p.edgeTarget, p.state = state.Edge, state
}

// eventStart converts a wall-clock event timestamp once; subsequent sampling
// advances from the monotonic component of the local frame clock.
func eventStart(timestamp int64, now time.Time) time.Time {
	delta := float64(now.UnixMilli()) - float64(timestamp)
	delta = max(-86400000, min(86400000, delta))
	return now.Add(-time.Duration(delta * float64(time.Millisecond)))
}

func (p *motionPlayer) edge(now time.Time) AnimationEdge {
	progress := 1.0
	if !p.edgeAt.IsZero() {
		t := min(1, max(0, float64(now.Sub(p.edgeAt))/float64(180*time.Millisecond)))
		progress = 1 - math.Pow(1-t, 3)
	}
	return AnimationEdge{X: p.edgeFrom.X + (p.edgeTarget.X-p.edgeFrom.X)*progress,
		Y:          p.edgeFrom.Y + (p.edgeTarget.Y-p.edgeFrom.Y)*progress,
		Horizontal: p.edgeTarget.Horizontal, Vertical: p.edgeTarget.Vertical}
}

func (p *motionPlayer) sample(now time.Time) (SpriteMotion, bool) {
	state := p.state
	edge := p.edge(now)
	motion := SpriteMotion{Scale: 1, Breath: p.breath.sample(now), SquashX: edge.X, SquashY: edge.Y,
		Right: edge.Horizontal == "right", Bottom: edge.Vertical == "bottom"}
	p.applyTracks(&motion, now, 0, 1)
	elapsed := float64(now.Sub(p.started)) / float64(time.Millisecond)
	active := state.Walking || state.Dragging || !p.edgeAt.IsZero() && now.Sub(p.edgeAt) < 180*time.Millisecond
	if event := state.Interaction; event != nil && !p.interactionAt.IsZero() {
		t := float64(now.Sub(p.interactionAt)) / float64(time.Millisecond)
		switch {
		case event.Type == "jump" && t >= 0 && t < 900:
			motion.Y = -8 * math.Pow(math.Sin(t/450*math.Pi), 2)
			active = true
		case event.Type == "hug" && t >= 0 && t < 2000:
			progress := 1.0
			if t < 350 {
				progress = 1 - math.Pow(1-t/350, 3)
			} else if t >= 1450 {
				progress = math.Pow(1-(t-1450)/550, 3)
			}
			motion.Scale = 1 + .08*progress
			if shake := t - 350; shake >= 0 && shake < 180 {
				motion.X = math.Sin(shake/180*math.Pi*6) * 2 * (1 - shake/180)
				motion.Y = motion.X * .45
			}
			active = true
		}
	}
	switch {
	case state.EdgePose:
	case state.Dragging:
		motion.Y -= 4
	case state.Walking:
		motion.Y += math.Sin(elapsed/160) * 1.3 * min(1, max(0, state.Speed)/28)
	case !p.droppedAt.IsZero() && now.Sub(p.droppedAt) >= 0 && now.Sub(p.droppedAt) < 320*time.Millisecond:
		motion.Y += math.Sin(float64(now.Sub(p.droppedAt))/float64(320*time.Millisecond)*math.Pi) * 2
		active = true
	case state.WorldAction == "bounce":
		phase := p.worldActionPhase + float64(now.Sub(p.worldActionAt))/float64(180*time.Millisecond)
		motion.Y -= 5 * math.Abs(math.Sin(phase))
		active = true
	case state.SpeechAnimation == "bounce" && !p.speechAt.IsZero() && now.Sub(p.speechAt) >= 0 && now.Sub(p.speechAt) < 6*time.Second:
		motion.Y -= 5 * math.Abs(math.Sin(elapsed/150))
		active = true
	}
	trackContinuous := p.applyTracks(&motion, now, 2, 3)
	return motion, active || trackContinuous
}

func (p *breathPlayer) setSleeping(sleeping bool, now time.Time) {
	if p.started.IsZero() {
		p.started, p.sleeping = now, sleeping
		return
	}
	if p.sleeping != sleeping {
		p.phase = p.phaseAt(now)
		p.started, p.sleeping = now, sleeping
	}
}

func (p *breathPlayer) phaseAt(now time.Time) float64 {
	if p.started.IsZero() {
		return p.phase
	}
	period := 1300.0
	if p.sleeping {
		period = 900
	}
	return p.phase + math.Max(0, float64(now.Sub(p.started))/float64(time.Millisecond))/period
}

func (p *breathPlayer) sample(now time.Time) float64 {
	return 1 + math.Sin(p.phaseAt(now))*.0025
}

// frameInterval returns zero when the current activity should follow vsync.
func frameInterval(animation NativeAnimation) time.Duration {
	active := animation.Walking || animation.Animating
	if animation.Dragging {
		if animation.PerformanceMode == "smooth" {
			return 0
		}
		return time.Second / 60
	}
	switch animation.PerformanceMode {
	case "economy":
		if active {
			return time.Second / 30
		}
		return time.Second / 15
	case "smooth":
		if active {
			return 0
		}
		return time.Second / 60
	default:
		if active {
			return time.Second / 60
		}
		return time.Second / 30
	}
}

// nextContinuousSample keeps a separate cadence from discrete layer changes;
// an intervening blink or 24 FPS texture does not restart the breath timer.
func nextContinuousSample(start, now time.Time, interval time.Duration) time.Duration {
	if interval <= 0 || start.IsZero() {
		return interval
	}
	elapsed := now.Sub(start)
	if elapsed < 0 {
		return -elapsed
	}
	wait := interval - elapsed%interval
	return max(time.Millisecond, wait)
}
