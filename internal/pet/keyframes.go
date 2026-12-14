package pet

import (
	"fmt"
	"math"
	"slices"
	"time"
)

// NumericTrack is the version-independent motion subset of the native
// playback description. A track changes only its named property.
type NumericTrack struct {
	ID, Priority, Property, Mode, Interpolation string
	Revision                                    uint64
	DurationMS, ElapsedMS                       float64
	Keyframes                                   []NumericKeyframe
}

type NumericKeyframe struct{ TimeMS, Value float64 }

type numericTrackPlayer struct {
	definition NumericTrack
	started    time.Time
}

func trackPriority(priority string) int {
	switch priority {
	case "base":
		return 0
	case "expression":
		return 1
	case "action":
		return 2
	case "presentation":
		return 3
	}
	return -1
}

func validateTracks(tracks []NumericTrack) error {
	if len(tracks) > 256 {
		return fmt.Errorf("too many native pet motion tracks")
	}
	ids := make(map[string]bool, len(tracks))
	for _, track := range tracks {
		if track.ID == "" || len(track.ID) > 128 || ids[track.ID] || trackPriority(track.Priority) < 0 ||
			track.Mode != "loop" && track.Mode != "once" && track.Mode != "hold" ||
			track.Interpolation != "step" && track.Interpolation != "linear" ||
			!finiteNonnegative(track.DurationMS) || track.DurationMS <= 0 || track.DurationMS > 86400000 ||
			!finiteNonnegative(track.ElapsedMS) || track.ElapsedMS > 86400000 || len(track.Keyframes) == 0 || len(track.Keyframes) > 256 {
			return fmt.Errorf("invalid native pet motion track")
		}
		switch track.Property {
		case "x", "y", "scale", "breath", "squashX", "squashY":
		default:
			return fmt.Errorf("unsupported native pet motion property")
		}
		ids[track.ID] = true
		for i, key := range track.Keyframes {
			if !finiteNonnegative(key.TimeMS) || key.TimeMS > track.DurationMS || math.IsNaN(key.Value) || math.IsInf(key.Value, 0) || math.Abs(key.Value) > 100000 ||
				i > 0 && key.TimeMS <= track.Keyframes[i-1].TimeMS {
				return fmt.Errorf("invalid native pet motion keyframe")
			}
		}
	}
	return nil
}

func sameTracks(a, b []NumericTrack) bool {
	return slices.EqualFunc(a, b, func(x, y NumericTrack) bool {
		return x.ID == y.ID && x.Revision == y.Revision && x.Priority == y.Priority && x.Property == y.Property &&
			x.Mode == y.Mode && x.Interpolation == y.Interpolation && x.DurationMS == y.DurationMS && x.ElapsedMS == y.ElapsedMS && slices.Equal(x.Keyframes, y.Keyframes)
	})
}

func (p *motionPlayer) setTracks(tracks []NumericTrack, now time.Time) {
	if len(tracks) == 0 {
		p.tracks = nil
		return
	}
	previous := make(map[string]numericTrackPlayer, len(p.tracks))
	for _, track := range p.tracks {
		previous[track.definition.ID] = track
	}
	players := make([]numericTrackPlayer, 0, len(tracks))
	for _, track := range tracks {
		player, exists := previous[track.ID]
		if !exists || player.definition.Revision != track.Revision || player.definition.ElapsedMS != track.ElapsedMS {
			player.started = now.Add(-time.Duration(track.ElapsedMS * float64(time.Millisecond)))
		}
		player.definition = track
		players = append(players, player)
	}
	slices.SortStableFunc(players, func(a, b numericTrackPlayer) int {
		return trackPriority(a.definition.Priority) - trackPriority(b.definition.Priority)
	})
	p.tracks = players
}

func (p numericTrackPlayer) sample(now time.Time) (value float64, applies, continuous bool, next time.Duration) {
	track := p.definition
	elapsed := float64(now.Sub(p.started)) / float64(time.Millisecond)
	if elapsed < 0 {
		return 0, false, false, time.Duration(-elapsed * float64(time.Millisecond))
	}
	if track.Mode == "loop" {
		elapsed = math.Mod(elapsed, track.DurationMS)
	} else if elapsed >= track.DurationMS {
		if track.Mode == "once" {
			return 0, false, false, 0
		}
		elapsed = track.DurationMS
	}
	keys := track.Keyframes
	if elapsed < keys[0].TimeMS {
		return 0, false, false, time.Duration((keys[0].TimeMS - elapsed) * float64(time.Millisecond))
	}
	for i := range keys {
		if i+1 < len(keys) && elapsed >= keys[i+1].TimeMS {
			continue
		}
		value = keys[i].Value
		if i+1 < len(keys) {
			following := keys[i+1]
			if track.Interpolation == "linear" {
				fraction := (elapsed - keys[i].TimeMS) / (following.TimeMS - keys[i].TimeMS)
				value += (following.Value - value) * fraction
				continuous = following.Value != keys[i].Value
			}
			next = time.Duration((following.TimeMS - elapsed) * float64(time.Millisecond))
		} else if track.Mode != "hold" && elapsed < track.DurationMS {
			next = time.Duration((track.DurationMS - elapsed) * float64(time.Millisecond))
		}
		return value, true, continuous, next
	}
	return 0, false, false, 0
}

func (p *motionPlayer) applyTracks(motion *SpriteMotion, now time.Time, first, last int) (continuous bool) {
	for _, track := range p.tracks {
		priority := trackPriority(track.definition.Priority)
		if priority < first || priority > last {
			continue
		}
		value, applies, changing, _ := track.sample(now)
		if !applies {
			continue
		}
		continuous = continuous || changing
		switch track.definition.Property {
		case "x":
			motion.X = value
		case "y":
			motion.Y = value
		case "scale":
			motion.Scale = value
		case "breath":
			motion.Breath = value
		case "squashX":
			motion.SquashX = value
		case "squashY":
			motion.SquashY = value
		}
	}
	return continuous
}

func (p *motionPlayer) nextTrackChange(now time.Time) time.Duration {
	var next time.Duration
	for _, track := range p.tracks {
		_, _, _, due := track.sample(now)
		if due > 0 && (next == 0 || due < next) {
			next = due
		}
	}
	return next
}
