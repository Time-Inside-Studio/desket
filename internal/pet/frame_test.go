package pet

import (
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestPointerAndAnchorsMatchMirroredSprite(t *testing.T) {
	sprite := image.NewRGBA(image.Rect(0, 0, 2, 2))
	sprite.SetRGBA(0, 0, color.RGBA{A: 255})
	x, y, w, h := spriteRect(sprite.Bounds(), 200, 300)
	u, v, opaque := spritePoint(sprite, 200, 300, x+w*.75, y+h*.25, true, SpriteMotion{})
	if !opaque || u != .25 || v != .25 {
		t.Fatalf("mirrored pointer = (%v, %v), opaque = %t", u, v, opaque)
	}
	if _, _, opaque := spritePoint(sprite, 200, 300, x+w*.75, y+h*.25, false, SpriteMotion{}); opaque {
		t.Fatal("transparent pixel accepted")
	}
	frame := Frame{Pose: "standing", Mirror: true, ContentTop: .1, Anchors: map[string]Point{"head": {X: .25, Y: .25}}}
	anchors := projectAnchors(sprite.Bounds(), 200, 300, frame)
	if got := anchors.Points["head"]; got != (Point{X: x + w*.75, Y: y + h*.25}) {
		t.Fatalf("projected head = %+v", got)
	}
	if !anchors.Settled || anchors.Head.Y != y+h*.1 {
		t.Fatalf("unexpected head geometry: %+v", anchors)
	}
}

func TestNativeMotionKeepsContactEdgeAndReusesCompositedLayers(t *testing.T) {
	bounds := image.Rect(0, 0, 2, 2)
	x, y, w, h := spriteRect(bounds, 200, 300)
	left, top, width, height := displaySpriteRect(bounds, 200, 300, SpriteMotion{
		SquashX: .25, SquashY: .5, Right: true, Bottom: true, Y: -4,
	})
	if left+width != x+w || top+height != y+h-4 || width != .75*w || height != .5*h {
		t.Fatalf("motion rectangle = %v, %v, %v, %v", left, top, width, height)
	}
	firstOpacity, secondOpacity := .5, .5
	first := Frame{Width: 2, Height: 2, Layers: []Layer{{Path: "body.png", Opacity: &firstOpacity}}}
	next := Frame{Width: 2, Height: 2, Motion: SpriteMotion{X: 4}, Layers: []Layer{{Path: "body.png", Opacity: &secondOpacity}}}
	if !first.sameImage(next) {
		t.Fatal("motion alone should reuse the composited image")
	}
	secondOpacity = .8
	if first.sameImage(next) {
		t.Fatal("changed layer opacity should invalidate the image")
	}
}

func TestPeekClipsSpriteAndItsInputRegion(t *testing.T) {
	sprite := image.NewRGBA(image.Rect(0, 0, 1, 1))
	sprite.SetRGBA(0, 0, color.RGBA{R: 255, A: 255})
	peek := Peek{TX: 10, TY: 30, PX: 8, PY: 64, Clip: hitCanvas{X: 20, Y: 40, Width: 15, Height: 12}}
	picture := drawPeek(sprite, 100, 200, peek, false)
	region := inputRegionAt(picture, 100, 200, 0, 0, 100, 200, false)
	if len(region) != 1 || region[0].X != 20 || region[0].Y != 40 || region[0].Width != 15 || region[0].Height != 12 {
		t.Fatalf("expected a single rectangle with the clipped pixels, got %v", region)
	}
}

func TestHitPayloadUsesRuntimeKeysAndNumericMask(t *testing.T) {
	sprite := image.NewRGBA(image.Rect(0, 0, 1, 1))
	sprite.SetRGBA(0, 0, color.RGBA{A: 255})
	payload, err := json.Marshal(sampleHit(sprite, 100, 200, Frame{Pose: "standing", PoseRevision: 3}))
	if err != nil {
		t.Fatal(err)
	}
	var decoded map[string]json.RawMessage
	if err := json.Unmarshal(payload, &decoded); err != nil {
		t.Fatal(err)
	}
	var mask []int
	if err := json.Unmarshal(decoded["mask"], &mask); err != nil || len(mask) != maskSize*maskSize || mask[0] != 255 {
		t.Fatalf("invalid hit mask payload: %s", decoded["mask"])
	}
	if string(decoded["poseRevision"]) != "3" || string(decoded["regions"]) != "[]" {
		t.Fatalf("invalid hit metadata: %s", payload)
	}
}

func TestFrameCompositingPreservesTransparency(t *testing.T) {
	source := image.NewRGBA(image.Rect(0, 0, 1, 1))
	source.SetRGBA(0, 0, color.RGBA{R: 255, A: 255})
	file, err := os.Create(filepath.Join(t.TempDir(), "layer.png"))
	if err != nil {
		t.Fatal(err)
	}
	if err := png.Encode(file, source); err != nil {
		_ = file.Close()
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	renderer := &frameRenderer{}
	opacity := 0.5
	frame, err := renderer.render(Frame{
		Width: 3, Height: 3,
		Layers: []Layer{{Path: file.Name(), X: 1, Y: 1, Width: 1, Height: 1, Opacity: &opacity}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, alpha := frame.At(0, 0).RGBA(); alpha != 0 {
		t.Fatalf("background alpha = %d", alpha)
	}
	red, green, blue, alpha := frame.At(1, 1).RGBA()
	if red != alpha || green != 0 || blue != 0 || alpha < 32000 || alpha > 33000 {
		t.Fatalf("blended red = (%d, %d, %d, %d)", red, green, blue, alpha)
	}
}

func TestInputRegionMirrorsOnlyOpaquePixels(t *testing.T) {
	sprite := image.NewRGBA(image.Rect(0, 0, 2, 1))
	sprite.SetRGBA(0, 0, color.RGBA{R: 255, A: 255})
	normal := inputRegion(sprite, 100, 200, false)
	mirrored := inputRegion(sprite, 100, 200, true)
	if len(normal) == 0 || len(normal) != len(mirrored) {
		t.Fatalf("region counts = %d and %d", len(normal), len(mirrored))
	}
	for i, left := range normal {
		right := mirrored[i]
		if left.X+left.Width != 50 || right.X != 50 || right.Width != left.Width ||
			left.Y != right.Y || left.X < 8 || left.Y < 64 || left.Y+left.Height > 149 {
			t.Fatalf("unexpected regions: %+v and %+v", left, right)
		}
	}
}
