package pet

import (
	"encoding/json"
	"image"
	"os"
	"testing"
	"time"
)

func TestPlayerV1Conformance(t *testing.T) {
	data, err := os.ReadFile("testdata/player-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var sample struct {
		Faces []struct {
			PlayerMS, SpeechMS, IdleMS int
			Speaking, Sleeping, Blink  bool
			Mouth                      int
			Gaze                       string
		}
		Anchors []struct {
			X, Y, ScreenX, ScreenY float64
			Mirror                 bool
		}
	}
	if err := json.Unmarshal(data, &sample); err != nil {
		t.Fatal(err)
	}
	start := time.Unix(100, 0)
	for _, face := range sample.Faces {
		now := start.Add(time.Duration(face.PlayerMS) * time.Millisecond)
		player := motionPlayer{started: start, idleSince: now.Add(-time.Duration(face.IdleMS) * time.Millisecond)}
		player.set(NativeAnimation{Sleeping: face.Sleeping, Energy: 100, FaceActive: face.Speaking, Mouth: AnimationMouth{Active: face.Speaking, Elapsed: float64(face.SpeechMS)}}, now)
		gaze := map[int]string{0: "center", 6: "left", 7: "right"}[player.gazeFrame(now)]
		if player.mouthFrame(now) != face.Mouth || player.blinking(now) != face.Blink || gaze != face.Gaze {
			t.Fatalf("face timing mismatch at %dms", face.PlayerMS)
		}
	}
	for _, point := range sample.Anchors {
		frame := Frame{Mirror: point.Mirror, Anchors: map[string]Point{"speech": {X: point.X, Y: point.Y}}}
		result := projectAnchors(image.Rect(0, 0, 100, 200), 116, 315, frame)
		if result.Points["speech"] != (Point{X: point.ScreenX, Y: point.ScreenY}) {
			t.Fatalf("anchor projection mismatch: %+v", point)
		}
	}
}

func TestPlanV1Conformance(t *testing.T) {
	data, err := os.ReadFile("testdata/plan-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var messages []PlaybackMessage
	if err := json.Unmarshal(data, &messages); err != nil {
		t.Fatal(err)
	}
	if len(messages) != 2 {
		t.Fatalf("got %d fixture messages, want 2", len(messages))
	}
	requests := 0
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{}), onPlaybackResync: func() { requests++ }}
	for index, message := range messages {
		if err := window.SubmitPlayback(message); err != nil {
			t.Fatalf("message %d (%s): %v", index, message.Kind, err)
		}
	}
	if len(window.pendingFrames) == 0 {
		t.Fatal("plan produced no frame")
	}
	frame := window.pendingFrames[len(window.pendingFrames)-1].frame
	if len(frame.Layers) != 1 || frame.Layers[0].Path != "body.png" || !frame.Mirror || len(frame.Tracks) != 1 {
		t.Fatalf("plan did not preserve and update the description: %+v", frame)
	}
	start := time.Unix(100, 0)
	var player motionPlayer
	player.setTracks(frame.Tracks, start)
	motion, _ := player.sample(start.Add(100 * time.Millisecond))
	if motion.Y != 4 {
		t.Fatalf("track midpoint = %v, want 4", motion.Y)
	}
	var plan map[string]json.RawMessage
	if err := json.Unmarshal(messages[1].Payload, &plan); err != nil {
		t.Fatal(err)
	}
	plan["baseSeq"] = json.RawMessage(`2`)
	invalidPayload, err := json.Marshal(plan)
	if err != nil {
		t.Fatal(err)
	}
	invalid := PlaybackMessage{ProtocolVersion: 1, Generation: "plan-v1", Seq: 3, Kind: "plan", Payload: invalidPayload}
	previousCount := len(window.pendingFrames)
	if err := window.SubmitPlayback(invalid); err != nil {
		t.Fatal(err)
	}
	if requests != 1 || window.playbackSeq != 2 || len(window.pendingFrames) != previousCount {
		t.Fatalf("invalid base was accepted: requests=%d seq=%d updates=%d", requests, window.playbackSeq, len(window.pendingFrames))
	}
	snapshot, err := json.Marshal(struct {
		Active bool            `json:"active"`
		Frame  json.RawMessage `json:"frame"`
	}{Active: true, Frame: messages[0].Payload})
	if err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(PlaybackMessage{ProtocolVersion: 1, Generation: "plan-v1", Seq: 4, Kind: "resync", Payload: snapshot}); err != nil {
		t.Fatal(err)
	}
	plan["baseSeq"] = json.RawMessage(`4`)
	continuedPayload, err := json.Marshal(plan)
	if err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(PlaybackMessage{ProtocolVersion: 1, Generation: "plan-v1", Seq: 5, Kind: "plan", Payload: continuedPayload}); err != nil {
		t.Fatal(err)
	}
	frame = window.pendingFrames[len(window.pendingFrames)-1].frame
	if requests != 1 || window.playbackSeq != 5 || window.playbackResyncing || !frame.Mirror || len(frame.Layers) != 1 || frame.Layers[0].Path != "body.png" || len(frame.Tracks) != 1 {
		t.Fatalf("playback did not resume after resync: requests=%d seq=%d frame=%+v", requests, window.playbackSeq, frame)
	}
}

func TestPlanUsesSegmentsFromTheMatchingLineOnly(t *testing.T) {
	requests := 0
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{}), onPlaybackResync: func() { requests++ }}
	submit := func(seq uint64, kind, payload string) {
		t.Helper()
		if err := window.SubmitPlayback(PlaybackMessage{ProtocolVersion: 1, Generation: "line", Seq: seq, Kind: kind, Payload: json.RawMessage(payload)}); err != nil {
			t.Fatal(err)
		}
	}
	submit(1, "describe", `{"width":40,"height":40,"nativeAnimation":{"expression":{"id":"line","version":1,"segments":[{"start":0,"end":2,"emotion":"amused","sweat":"none"}]}}}`)
	submit(2, "plan", `{"version":1,"baseSeq":1,"baseSegments":true,"mirror":false,"tracks":[],"animation":{"sleeping":false,"energy":100,"expression":{"id":"line","version":1,"offset":2,"active":true,"segments":[]}}}`)
	track := window.pendingFrames[len(window.pendingFrames)-1].frame.NativeAnimation.Expression
	var player expressionPlayer
	if track.Offset != 2 || player.sample(*track, false, 100).emotion != "amused" || window.playbackBase.NativeAnimation.Expression.Offset != 0 {
		t.Fatal("plan did not resolve the cue independently of the base")
	}
	submit(3, "plan", `{"version":1,"baseSeq":1,"baseSegments":true,"mirror":false,"tracks":[],"animation":{"sleeping":false,"energy":100,"expression":{"id":"line","version":2,"segments":[]}}}`)
	if window.playbackSeq != 2 || requests != 1 {
		t.Fatal("reused segments after a line version change")
	}
}
