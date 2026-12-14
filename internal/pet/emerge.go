package pet

import (
	"math"
	"time"
)

// EmergeTrack describes the destination in the current window's coordinates.
// Window movement and collision decisions remain with the desktop coordinator.
type EmergeTrack struct {
	Character, Side            string
	StartAt                    int64
	TargetX, TargetY, Distance float64
}

type emergePlayer struct {
	track   EmergeTrack
	started time.Time
}

func (p *Window) updateMenuEmerge(peek *Peek, now time.Time) {
	if peek == nil || peek.NativeEmerge == nil {
		p.menuEmerge, p.menuPeek, p.menuEmergeDone = nil, nil, false
		return
	}
	if p.menuEmerge == nil {
		p.menuEmerge = &emergePlayer{}
	}
	p.menuEmerge.set(*peek.NativeEmerge, now)
	sampled, done := p.menuEmerge.sample(*peek, now)
	p.menuPeek, p.menuEmergeDone = &sampled, done
}

func (p *emergePlayer) set(track EmergeTrack, now time.Time) {
	if p.started.IsZero() || p.track.StartAt != track.StartAt || p.track.Character != track.Character || p.track.Side != track.Side {
		p.started = eventStart(track.StartAt, now)
	}
	p.track = track
}

func (p *emergePlayer) sample(base Peek, now time.Time) (Peek, bool) {
	elapsed := float64(now.Sub(p.started)) / float64(time.Millisecond)
	reveal, inward, done := emergeSample(p.track.Character, elapsed)
	offset := (1-reveal)*p.track.Distance - inward
	base.TX, base.TY = p.track.TargetX, p.track.TargetY
	switch p.track.Side {
	case "left":
		base.TX -= offset
	case "right":
		base.TX += offset
	case "bottom":
		base.TY += offset
	}
	return base, done
}

func emergeSample(character string, elapsed float64) (reveal, inward float64, done bool) {
	if elapsed < 180 {
		return 0, 0, false
	}
	t := elapsed - 180
	smooth := func(value float64) float64 {
		value = max(0, min(1, value))
		return value * value * (3 - 2*value)
	}
	switch character {
	case "tojiro":
		reveal = 1 - math.Pow(1-max(0, min(1, t/280)), 3)
		if t >= 280 && t < 530 {
			start, duration, amplitude := 280.0, 140.0, 8.0
			if t >= 420 {
				start, duration, amplitude = 420, 110, 4
			}
			u := max(0, min(1, (t-start)/duration))
			inward = amplitude * 4 * u * (1 - u)
		}
		return reveal, inward, t >= 530
	case "kumade":
		switch {
		case t < 450:
			reveal = .5 * smooth(t/450)
		case t < 630:
			reveal = .5 - .25*smooth((t-450)/180)
		case t < 750:
			reveal = .25
		default:
			reveal = .25 + .75*smooth((t-750)/550)
		}
		return reveal, 0, t >= 1300
	default:
		return smooth(t / 650), 0, t >= 650
	}
}
