package pet

import (
	"testing"
	"time"
)

func TestVisibleReactionCountsOnlyDisplayedTime(t *testing.T) {
	var reaction visibleReaction
	start := time.Unix(100, 0)
	if got := reaction.draw("one", time.Second, true, start); got != "" {
		t.Fatal("reaction completed at its first draw")
	}
	reaction.pause(start.Add(400 * time.Millisecond))
	if got := reaction.draw("one", time.Second, true, start.Add(10*time.Second)); got != "" {
		t.Fatal("hidden time counted towards the reaction")
	}
	if got := reaction.draw("one", time.Second, true, start.Add(10500*time.Millisecond)); got != "" {
		t.Fatal("reaction completed before one second of visible time")
	}
	if got := reaction.draw("one", time.Second, true, start.Add(10600*time.Millisecond)); got != "one" {
		t.Fatalf("completion = %q, want one", got)
	}
	if got := reaction.draw("one", time.Second, true, start.Add(11*time.Second)); got != "" {
		t.Fatal("reaction reported twice")
	}
	if got := reaction.draw("two", time.Second, true, start.Add(20*time.Second)); got != "" {
		t.Fatal("a new reaction inherited the previous token's time")
	}
}

func TestVisibleReactionPausesWhenCovered(t *testing.T) {
	var reaction visibleReaction
	start := time.Unix(100, 0)
	reaction.draw("one", time.Second, true, start)
	reaction.draw("one", time.Second, false, start.Add(300*time.Millisecond))
	reaction.draw("one", time.Second, true, start.Add(10*time.Second))
	if got := reaction.draw("one", time.Second, true, start.Add(10700*time.Millisecond)); got != "one" {
		t.Fatalf("completion = %q, want one after resuming", got)
	}
}

func TestNativeStageResumesAndIgnoresStaleCancellation(t *testing.T) {
	var stage nativeStage
	start := time.Unix(100, 0)
	stage.apply(stageAction{Token: "stage", Operation: "start", DurationMS: 1000})
	stage.draw(true, start)
	stage.pause(start.Add(400 * time.Millisecond))
	stage.apply(stageAction{Token: "stage", Operation: "start", DurationMS: 1000})
	stage.apply(stageAction{Token: "old", Operation: "cancel"})
	if got := stage.draw(true, start.Add(10*time.Second)); got != "" {
		t.Fatal("stage included time while it was paused")
	}
	if got := stage.draw(true, start.Add(10600*time.Millisecond)); got != "stage" {
		t.Fatalf("stage completion = %q, want stage", got)
	}
	if got := stage.draw(true, start.Add(11*time.Second)); got != "" {
		t.Fatal("stage emitted a duplicate completion")
	}
	stage.apply(stageAction{Operation: "cancel"})
	if stage.token != "" {
		t.Fatal("resynchronization did not clear the prior stage")
	}
}
