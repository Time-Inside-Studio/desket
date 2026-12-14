package pet

import (
	"math"
	"testing"
	"time"
)

func TestMotionTracksPreserveTimeAndPropertyPriority(t *testing.T) {
	start := time.Unix(100, 0)
	var player motionPlayer
	player.set(NativeAnimation{Energy: 100}, start)
	tracks := []NumericTrack{
		{ID: "presentation", Priority: "presentation", Property: "x", Mode: "hold", Interpolation: "step", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 30}}},
		{ID: "breath", Priority: "base", Property: "breath", Mode: "loop", Interpolation: "linear", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 1}, {1000, 1.1}}},
		{ID: "action", Priority: "action", Property: "x", Mode: "hold", Interpolation: "step", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 20}}},
		{ID: "base", Priority: "base", Property: "x", Mode: "hold", Interpolation: "linear", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 0}, {1000, 10}}},
	}
	if err := validateTracks(tracks); err != nil {
		t.Fatal(err)
	}
	player.setTracks(tracks, start)
	player.setTracks(tracks, start.Add(400*time.Millisecond))
	motion, active := player.sample(start.Add(500 * time.Millisecond))
	if active || motion.X != 30 || math.Abs(motion.Breath-1.05) > 1e-9 {
		t.Fatalf("midpoint motion = %+v, active=%v", motion, active)
	}
	if due := player.nextTrackChange(start.Add(500 * time.Millisecond)); due != 500*time.Millisecond {
		t.Fatalf("next keyframe = %v", due)
	}
	motion, _ = player.sample(start.Add(1250 * time.Millisecond))
	if math.Abs(motion.Breath-1.025) > 1e-9 {
		t.Fatalf("looped breath = %v", motion.Breath)
	}
}

func TestOnceAndHoldTracksHaveDistinctEndBehavior(t *testing.T) {
	start := time.Unix(100, 0)
	definition := NumericTrack{ID: "track", Priority: "action", Property: "y", Mode: "once", Interpolation: "step", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 3}, {500, 8}}}
	track := numericTrackPlayer{definition: definition, started: start}
	if value, applies, _, due := track.sample(start.Add(250 * time.Millisecond)); !applies || value != 3 || due != 250*time.Millisecond {
		t.Fatalf("step sample = %v, applies=%v, next=%v", value, applies, due)
	}
	if _, applies, _, _ := track.sample(start.Add(time.Second)); applies {
		t.Fatal("once track remained active after its end")
	}
	track.definition.Mode = "hold"
	if value, applies, _, due := track.sample(start.Add(1100 * time.Millisecond)); !applies || value != 8 || due != 0 {
		t.Fatalf("held sample = %v, applies=%v, next=%v", value, applies, due)
	}
}

func TestTrackLeavesPropertyUnchangedUntilFirstKey(t *testing.T) {
	start := time.Unix(100, 0)
	definition := NumericTrack{ID: "later", Priority: "action", Property: "x", Mode: "once", Interpolation: "step", DurationMS: 120,
		Keyframes: []NumericKeyframe{{40, 5}}}
	if err := validateTracks([]NumericTrack{definition}); err != nil {
		t.Fatal(err)
	}
	track := numericTrackPlayer{definition: definition, started: start}
	if _, applies, _, due := track.sample(start.Add(39 * time.Millisecond)); applies || due != time.Millisecond {
		t.Fatalf("track applied before its first key: applies=%v due=%v", applies, due)
	}
	if value, applies, _, _ := track.sample(start.Add(40 * time.Millisecond)); !applies || value != 5 {
		t.Fatalf("first key = %v, applies=%v", value, applies)
	}
}

func TestTrackMatchesAppearanceFrameInterpolationBoundaries(t *testing.T) {
	start := time.Unix(100, 0)
	track := numericTrackPlayer{started: start, definition: NumericTrack{ID: "example", Priority: "action", Property: "x",
		Mode: "once", Interpolation: "linear", DurationMS: 120, Keyframes: []NumericKeyframe{{40, 1}, {100, .4}}}}
	if _, applies, _, _ := track.sample(start.Add(39 * time.Millisecond)); applies {
		t.Fatal("track changed the property before its first key")
	}
	if value, applies, _, _ := track.sample(start.Add(70 * time.Millisecond)); !applies || math.Abs(value-.7) > 1e-9 {
		t.Fatalf("interpolated value = %v, applies=%v", value, applies)
	}
	if _, applies, _, _ := track.sample(start.Add(120 * time.Millisecond)); applies {
		t.Fatal("once track did not end at its duration")
	}
}

func TestMotionTrackValidationRejectsInvalidKeys(t *testing.T) {
	track := NumericTrack{ID: "track", Priority: "base", Property: "x", Mode: "loop", Interpolation: "linear", DurationMS: 1000, Keyframes: []NumericKeyframe{{0, 0}, {500, 1}}}
	if err := validateTracks([]NumericTrack{track}); err != nil {
		t.Fatal(err)
	}
	if err := validateTracks([]NumericTrack{track, track}); err == nil {
		t.Fatal("duplicate track identifiers were accepted")
	}
	track.Keyframes[1].TimeMS = 0
	if err := validateTracks([]NumericTrack{track}); err == nil {
		t.Fatal("overlapping keyframes were accepted")
	}
}
