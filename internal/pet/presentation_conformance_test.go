package pet

import (
	"encoding/json"
	"os"
	"testing"
)

func TestPresentationV1Conformance(t *testing.T) {
	data, err := os.ReadFile("testdata/presentation-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	var messages []PlaybackMessage
	if err := json.Unmarshal(data, &messages); err != nil {
		t.Fatal(err)
	}
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{})}
	for index, message := range messages {
		if err := window.SubmitPlayback(message); err != nil {
			t.Fatalf("message %d (%s): %v", index, message.Kind, err)
		}
	}
	if window.playbackGeneration != "conformance-v1" || window.playbackSeq != 3 || window.playbackResyncing || window.playbackBase == nil {
		t.Fatalf("unexpected playback state: generation=%q seq=%d resyncing=%t hasFrame=%t", window.playbackGeneration, window.playbackSeq, window.playbackResyncing, window.playbackBase != nil)
	}
	if len(window.pendingFrames) != 5 {
		t.Fatalf("got %d queued updates, want 5", len(window.pendingFrames))
	}
	updates := window.pendingFrames
	if updates[0].frame.Pose != "standing" ||
		updates[1].activity == nil || !*updates[1].activity ||
		updates[2].activity == nil || *updates[2].activity ||
		updates[3].frame.Pose != "sitting" ||
		updates[4].action == nil || updates[4].action.Operation != "cancel" {
		t.Fatalf("unexpected queued updates: %+v", updates)
	}
}
