package pet

import (
	"math"
	"testing"
	"time"
)

func TestLayerClockPreservesAuthorFrameRateAndDescription(t *testing.T) {
	start := time.Unix(0, 0)
	var clock layerClock
	description := Frame{Layers: []Layer{
		{Path: "a", Frames: []string{"a", "b", "c"}, FPS: 24},
		{Path: "x", Frames: []string{"x", "y"}, FPS: 8},
	}, MouthLayers: [][]Layer{{{Path: "a", Frames: []string{"a", "b", "c"}, FPS: 24}}}}
	first, next := clock.sample(description, start)
	if first.Layers[0].Path != "a" || first.Layers[1].Path != "x" || next < 41*time.Millisecond || next > 42*time.Millisecond {
		t.Fatalf("first sample = %+v, next = %v", first.Layers, next)
	}
	second, _ := clock.sample(description, start.Add(84*time.Millisecond))
	if second.Layers[0].Path != "c" || second.Layers[1].Path != "x" || second.MouthLayers[0][0].Path != "c" {
		t.Fatalf("84 ms sample = %+v, variants = %+v", second.Layers, second.MouthLayers)
	}
	if description.Layers[0].Path != "a" || description.MouthLayers[0][0].Path != "a" {
		t.Fatal("sampling mutated the reusable description")
	}
}

func TestLayerClockSamplesEffectFadeAndFacePrecedence(t *testing.T) {
	start := time.Unix(100, 0)
	var clock layerClock
	frame := Frame{Layers: []Layer{
		{Path: "face", Effect: &EffectTrack{FaceUntil: 104000, SuppressFaceUntil: 103000}},
		{Path: "body", Effect: &EffectTrack{ActivityUntil: 103000}},
	}}
	atStart, next := clock.sample(frame, start)
	if len(atStart.Layers) != 1 || atStart.Layers[0].Path != "body" || *atStart.Layers[0].Opacity != 1 || next != time.Second {
		t.Fatalf("initial effects = %+v, next = %v", atStart.Layers, next)
	}
	fading, next := clock.sample(frame, start.Add(2*time.Second))
	if len(fading.Layers) != 1 || fading.Layers[0].Path != "body" || math.Abs(*fading.Layers[0].Opacity-.5) > 1e-9 || next != 32*time.Millisecond {
		t.Fatalf("fading effects = %+v, next = %v", fading.Layers, next)
	}
	face, _ := clock.sample(frame, start.Add(3*time.Second))
	if len(face.Layers) != 1 || face.Layers[0].Path != "face" || *face.Layers[0].Opacity != 1 {
		t.Fatalf("face after activity = %+v", face.Layers)
	}
	finished, next := clock.sample(frame, start.Add(4*time.Second))
	if len(finished.Layers) != 0 || next != 0 {
		t.Fatalf("finished effects = %+v, next = %v", finished.Layers, next)
	}
	if frame.Layers[0].Opacity != nil || frame.Layers[1].Opacity != nil {
		t.Fatal("sampling changed the reusable effect description")
	}
}
