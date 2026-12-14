package pet

import "testing"

func TestExpressionPacingUsesEffectiveDialogueTime(t *testing.T) {
	var player expressionPlayer
	in := ExpressionInput{ID: "line", Version: 1, Seq: 1, Active: true, Dialogue: true, Speaking: true, Policy: true,
		MinimumMS: 800, Enter: "neutral", Settle: "neutral", Elapsed: 100, Offset: 1,
		Segments: []ExpressionSegment{{Start: 0, End: 2, Emotion: "amused"}, {Start: 2, End: 5, Emotion: "concern"}}}
	if got := player.sample(in, false, 100); got.emotion != "amused" || !got.dialogue || !got.speaking {
		t.Fatalf("initial expression = %+v", got)
	}
	in.Seq, in.Elapsed, in.Offset, in.Speaking = 2, 300, 3, false
	if got := player.sample(in, false, 100); got.emotion != "amused" || got.speaking {
		t.Fatalf("paused expression = %+v", got)
	}
	in.Seq = 3
	if got := player.sample(in, false, 100); got.emotion != "amused" {
		t.Fatalf("unchanged progress advanced pacing: %+v", got)
	}
	in.Seq, in.Elapsed, in.Speaking = 4, 900, true
	if got := player.sample(in, false, 100); got.emotion != "concern" || !got.speaking {
		t.Fatalf("resumed expression = %+v", got)
	}
}

func TestExpressionPriorityRevisionsAndSleep(t *testing.T) {
	var player expressionPlayer
	in := ExpressionInput{ID: "line", Version: 1, Seq: 1, Active: true, Dialogue: true, Policy: true,
		MinimumMS: 2000, Enter: "amused", Settle: "amused", Elapsed: 200}
	if got := player.sample(in, false, 100); got.emotion != "amused" {
		t.Fatalf("initial expression = %+v", got)
	}
	in.Seq, in.Offset, in.Priority = 2, 3, "boundary"
	in.Segments = []ExpressionSegment{{Start: 0, End: 4, Emotion: "angry"}}
	if got := player.sample(in, false, 100); got.emotion != "angry" {
		t.Fatalf("priority expression = %+v", got)
	}
	in.Version, in.Seq, in.Active, in.Elapsed = 2, -1, false, 0
	if got := player.sample(in, false, 100); got.emotion != "angry" || !got.active {
		t.Fatalf("same-line replay lost its held expression: %+v", got)
	}
	if got := player.sample(in, true, 100); got.emotion != "sleep" || got.dialogue || got.speaking {
		t.Fatalf("sleep expression = %+v", got)
	}
	in.ID, in.Version, in.Seq, in.Active, in.Elapsed = "next", 1, 1, true, 100
	in.Priority, in.Segments, in.Enter = "", nil, "concern"
	if got := player.sample(in, false, 100); got.emotion != "concern" {
		t.Fatalf("new dialogue inherited an old expression: %+v", got)
	}
}

func TestExpressionSweatFollowsSegmentProgress(t *testing.T) {
	var player expressionPlayer
	in := ExpressionInput{ID: "line", Version: 1, Seq: 1, Active: true, Dialogue: true, Elapsed: 300,
		Offset: 1, Segments: []ExpressionSegment{{Start: 0, End: 4, Emotion: "awkward", Sweat: "face"}}}
	if got := player.sample(in, false, 100); !got.faceSweat {
		t.Fatalf("segment did not start its face effect: %+v", got)
	}
	in.Seq = 2
	if got := player.sample(in, false, 100); !got.faceSweat {
		t.Fatalf("paused progress consumed face effect time: %+v", got)
	}
	in.Seq, in.Elapsed = 3, 3300
	if got := player.sample(in, false, 100); got.faceSweat {
		t.Fatalf("face effect exceeded its effective duration: %+v", got)
	}
}

func TestResolvedExpressionKeepsFaceAndMouthInTheSameFrame(t *testing.T) {
	var player expressionPlayer
	input := &ExpressionInput{ID: "reply", Version: 2, Seq: 1, Active: true, Dialogue: true, Speaking: true,
		Elapsed: 300, Offset: 1, Segments: []ExpressionSegment{{Start: 0, End: 2, Emotion: "awkward", Sweat: "face"}}}
	frame := Frame{Layers: []Layer{{Path: "idle"}}, NativeAnimation: &NativeAnimation{Energy: 100, Expression: input},
		Expressions: map[string]ExpressionVariant{"awkward": {
			Layers: []Layer{{Path: "closed"}}, BlinkLayers: []Layer{{Path: "closed-blink"}},
			SpeakingLayers: []Layer{{Path: "speaking"}}, SpeakingBlinkLayers: []Layer{{Path: "speaking-blink"}},
			MouthLayers: [][]Layer{{{Path: "mouth-1"}}, {{Path: "mouth-2"}}},
		}}}
	speaking := resolveNativeExpression(frame, &player)
	if speaking.Layers[0].Path != "speaking" || speaking.BlinkLayers[0].Path != "speaking-blink" || !speaking.ExpressionSweat ||
		!speaking.NativeAnimation.Mouth.Active || speaking.NativeAnimation.DialogueID != "reply" || speaking.NativeAnimation.DialogueEmotion != "awkward" {
		t.Fatalf("speaking frame = %+v, animation = %+v", speaking, speaking.NativeAnimation)
	}
	input.Seq, input.Speaking = 2, false
	paused := resolveNativeExpression(frame, &player)
	if paused.Layers[0].Path != "closed" || paused.BlinkLayers[0].Path != "closed-blink" || paused.NativeAnimation.Mouth.Active || !paused.ExpressionSweat {
		t.Fatalf("paused frame = %+v, animation = %+v", paused, paused.NativeAnimation)
	}
	if frame.Layers[0].Path != "idle" || frame.NativeAnimation.Expression == nil {
		t.Fatal("expression resolution mutated the shared description")
	}
}
