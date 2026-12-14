package pet

import (
	"encoding/json"
	"math"
	"testing"
)

func TestPlaybackRequestsFullSnapshotOnGap(t *testing.T) {
	requests := 0
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{}), onPlaybackResync: func() { requests++ }}
	message := func(generation string, seq uint64, pose string) PlaybackMessage {
		payload, err := json.Marshal(Frame{Width: 10, Height: 10, Pose: pose})
		if err != nil {
			t.Fatal(err)
		}
		return PlaybackMessage{ProtocolVersion: 1, Generation: generation, Seq: seq, Kind: "describe", Payload: payload}
	}
	if err := window.SubmitPlayback(message("first", 1, "standing")); err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(message("first", 3, "sitting")); err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(message("first", 4, "newer")); err != nil {
		t.Fatal(err)
	}
	if requests != 1 || len(window.pendingFrames) != 1 || window.pendingFrames[0].frame.Pose != "standing" {
		t.Fatalf("gap did not pause updates and request resynchronization: requests=%d queue=%+v", requests, window.pendingFrames)
	}
	payload, err := json.Marshal(map[string]any{"active": false, "frame": Frame{Width: 10, Height: 10, Pose: "sitting"}})
	if err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(PlaybackMessage{ProtocolVersion: 1, Generation: "first", Seq: 5, Kind: "resync", Payload: payload}); err != nil {
		t.Fatal(err)
	}
	if len(window.pendingFrames) != 4 || *window.pendingFrames[1].activity || window.pendingFrames[2].frame.Pose != "sitting" || window.pendingFrames[3].action.Operation != "cancel" {
		t.Fatalf("resynchronization did not restore activity and description: %+v", window.pendingFrames)
	}
	if err := window.SubmitPlayback(message("first", 2, "old")); err != nil {
		t.Fatal(err)
	}
	if len(window.pendingFrames) != 4 || window.pendingFrames[2].frame.Pose != "sitting" {
		t.Fatalf("stale frame replaced the synchronized description: %+v", window.pendingFrames)
	}
	if err := window.SubmitPlayback(message("different", 6, "old")); err == nil {
		t.Fatal("different generation was accepted")
	}
	invalid := message("first", 6, "old")
	invalid.ProtocolVersion = 2
	if err := window.SubmitPlayback(invalid); err == nil {
		t.Fatal("unsupported protocol was accepted")
	}
}

func TestDescriptionRejectsNonFiniteAndUnboundedGeometry(t *testing.T) {
	frame := Frame{Width: 10, Height: 10, Layers: []Layer{{Path: "body", Width: 10, Height: 10}}}
	if err := validateDescription(frame); err != nil {
		t.Fatal(err)
	}
	frame.Layers[0].X = math.Inf(1)
	if err := validateDescription(frame); err == nil {
		t.Fatal("infinite layer coordinates were accepted")
	}
	frame.Layers[0].X = 0
	frame.NativeAnimation = &NativeAnimation{SilentHoldMS: 1e30}
	if err := validateDescription(frame); err == nil {
		t.Fatal("unbounded reaction duration was accepted")
	}
}

func TestPlaybackStateReusesOnlyMatchingExpressionRevision(t *testing.T) {
	requests := 0
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{}), onPlaybackResync: func() { requests++ }}
	message := func(kind string, seq uint64, frame Frame) PlaybackMessage {
		payload, err := json.Marshal(frame)
		if err != nil {
			t.Fatal(err)
		}
		return PlaybackMessage{ProtocolVersion: 1, Generation: "one", Seq: seq, Kind: kind, Payload: payload}
	}
	description := Frame{Width: 10, Height: 10, ExpressionRevision: 7,
		Expressions: map[string]ExpressionVariant{"amused": {Layers: []Layer{{Path: "smile"}}}}}
	if err := window.SubmitPlayback(message("describe", 1, description)); err != nil {
		t.Fatal(err)
	}
	if err := window.SubmitPlayback(message("state", 2, Frame{Width: 10, Height: 10, ExpressionRevision: 7})); err != nil {
		t.Fatal(err)
	}
	if got := window.pendingFrames[len(window.pendingFrames)-1].frame.Expressions["amused"].Layers[0].Path; got != "smile" {
		t.Fatalf("state did not reuse its candidate: %q", got)
	}
	if err := window.SubmitPlayback(message("state", 3, Frame{Width: 10, Height: 10, ExpressionRevision: 8})); err != nil {
		t.Fatal(err)
	}
	if requests != 1 || window.playbackSeq != 2 {
		t.Fatalf("revision mismatch was accepted: requests=%d seq=%d", requests, window.playbackSeq)
	}
}

func TestPlaybackPreservesPreparationAndDiscardBoundaries(t *testing.T) {
	window := &Window{frameReady: make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), closed: make(chan struct{})}
	transaction := appearanceTransaction{SessionID: "session", Epoch: 2, Revision: 3, EventID: "event", Token: "token"}
	send := func(kind string, seq uint64, payload any) {
		t.Helper()
		encoded, err := json.Marshal(payload)
		if err != nil {
			t.Fatal(err)
		}
		if err := window.SubmitPlayback(PlaybackMessage{ProtocolVersion: 1, Generation: "one", Seq: seq, Kind: kind, Payload: encoded}); err != nil {
			t.Fatal(err)
		}
	}
	frame := Frame{Width: 10, Height: 10, Layers: []Layer{{Path: "body"}}}
	send("describe", 1, frame)
	send("prepare", 2, appearancePreparation{Transaction: transaction, Frame: frame})
	send("preview", 3, appearancePreparation{Transaction: transaction, Frame: frame})
	send("activate", 4, appearancePreparation{Transaction: transaction, Frame: frame})
	send("discard", 5, map[string]any{"transaction": transaction})
	if len(window.pendingFrames) != 5 || window.pendingFrames[1].prepare.Transaction != transaction ||
		window.pendingFrames[2].preview.Transaction != transaction || window.pendingFrames[3].activate.Transaction != transaction || *window.pendingFrames[4].discard != transaction {
		t.Fatalf("preparation boundaries were lost: %+v", window.pendingFrames)
	}
}
