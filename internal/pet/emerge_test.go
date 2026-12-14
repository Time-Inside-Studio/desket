package pet

import (
	"math"
	"testing"
	"time"
)

func TestNativeEmergeMatchesCharacterProfiles(t *testing.T) {
	for _, test := range []struct {
		character string
		elapsed   float64
		reveal    float64
		inward    float64
		done      bool
	}{
		{"bunji", 179, 0, 0, false},
		{"bunji", 505, .5, 0, false},
		{"bunji", 830, 1, 0, true},
		{"tojiro", 530, 1, 8, false},
		{"tojiro", 710, 1, 0, true},
		{"kumade", 630, .5, 0, false},
		{"kumade", 810, .25, 0, false},
		{"kumade", 1480, 1, 0, true},
	} {
		reveal, inward, done := emergeSample(test.character, test.elapsed)
		if math.Abs(reveal-test.reveal) > 1e-9 || math.Abs(inward-test.inward) > 1e-9 || done != test.done {
			t.Fatalf("%s at %v: reveal=%v inward=%v done=%v", test.character, test.elapsed, reveal, inward, done)
		}
	}
}

func TestNativeEmergeKeepsPhaseAcrossWindowMovement(t *testing.T) {
	start := time.Unix(100, 0)
	track := EmergeTrack{Character: "bunji", Side: "left", StartAt: start.UnixMilli(), TargetX: 20, TargetY: 30, Distance: 100}
	var player emergePlayer
	player.set(track, start)
	track.TargetX = 30
	player.set(track, start.Add(400*time.Millisecond))
	peek, done := player.sample(Peek{}, start.Add(505*time.Millisecond))
	if done || math.Abs(peek.TX+20) > 1e-9 || peek.TY != 30 {
		t.Fatalf("moving-window sample = %+v, done=%v", peek, done)
	}
	track.Side = "bottom"
	player.set(track, start)
	peek, _ = player.sample(Peek{}, start.Add(505*time.Millisecond))
	if peek.TX != 30 || math.Abs(peek.TY-80) > 1e-9 {
		t.Fatalf("bottom sample = %+v", peek)
	}
}

func TestMenuEmergeSwitchesToNativeSampleAndBack(t *testing.T) {
	start := time.Unix(100, 0)
	track := &EmergeTrack{Character: "bunji", Side: "right", StartAt: start.UnixMilli(), TargetX: 20, TargetY: 30, Distance: 100}
	peek := &Peek{TX: 999, TY: 999, NativeEmerge: track}
	window := &Window{frame: Frame{Peek: peek}}
	window.updateMenuEmerge(peek, start.Add(505*time.Millisecond))
	if got := window.effectivePeek(); got == peek || math.Abs(got.TX-70) > 1e-9 || got.TY != 30 {
		t.Fatalf("native menu sample = %+v", got)
	}
	settled := &Peek{TX: 20, TY: 30}
	window.frame.Peek = settled
	window.updateMenuEmerge(settled, start.Add(time.Second))
	if window.effectivePeek() != settled || window.menuEmerge != nil {
		t.Fatal("completed emergence did not return to its stable peek")
	}
}
