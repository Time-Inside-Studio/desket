package pet

import (
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestCanvasTracksDisplaySwitchAndKeepsWholeSprite(t *testing.T) {
	p := &Window{}
	for _, size := range []image.Point{{672, 715}, {523, 582}, {380, 454}, {672, 715}} {
		if !p.setCanvasSize(size.X, size.Y) || p.setCanvasSize(0, 0) {
			t.Fatal("expected a new canvas followed by a skipped empty frame")
		}
		for _, pose := range []image.Rectangle{image.Rect(0, 0, 460, 920), image.Rect(0, 0, 790, 510)} {
			x, y, width, height := displaySpriteRect(pose, p.width, p.height, SpriteMotion{})
			if x < 0 || y < 0 || x+width > float64(size.X) || rounded(y+height) != size.Y-51 {
				t.Fatalf("sprite clipped for canvas %v, pose %v", size, pose)
			}
		}
	}
}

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
	region := projectPeekRegion(sprite, 100, 200, peek, false)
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

func TestSpritePaddingPreservesLogicalPixelsAndHitRegion(t *testing.T) {
	canvas, sprite := newSpriteCanvas(40, 50)
	plain := image.NewRGBA(image.Rect(0, 0, 40, 50))
	for y := 0; y < 50; y++ {
		for x := y / 4; x < 40-y/4; x++ {
			pixel := color.RGBA{R: 100, G: 50, A: 255}
			canvas.SetRGBA(x, y, pixel)
			plain.SetRGBA(x, y, pixel)
		}
	}
	if sprite.Bounds() != plain.Bounds() || spritePadding(sprite) != 16 {
		t.Fatalf("logical canvas changed: bounds=%v padding=%d", sprite.Bounds(), spritePadding(sprite))
	}
	pixels := bitmapSource(sprite)
	if _, _, _, alpha := pixels.At(0, 0).RGBA(); alpha != 0 {
		t.Fatal("transparent sampling border contains painted pixels")
	}
	for _, mirror := range []bool{false, true} {
		got := inputRegion(sprite, 300, 400, mirror)
		want := inputRegion(plain, 300, 400, mirror)
		if !slices.Equal(got, want) {
			t.Fatalf("padding changed the hit region, mirror=%v", mirror)
		}
	}
}

func TestStaticSegmentsReuseLayersAndPreserveStacking(t *testing.T) {
	dir := t.TempDir()
	write := func(name string, c color.RGBA) string {
		t.Helper()
		img := image.NewRGBA(image.Rect(0, 0, 2, 2))
		for y := 0; y < 2; y++ {
			for x := 0; x < 2; x++ {
				img.SetRGBA(x, y, c)
			}
		}
		path := filepath.Join(dir, name)
		file, err := os.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := png.Encode(file, img); err != nil {
			t.Fatal(err)
		}
		if err := file.Close(); err != nil {
			t.Fatal(err)
		}
		return path
	}
	body := write("body.png", color.RGBA{R: 255, A: 255})
	eyes := write("eyes.png", color.RGBA{B: 255, A: 255})
	otherEyes := write("eyes2.png", color.RGBA{G: 255, A: 255})
	fringe := write("fringe.png", color.RGBA{R: 128, G: 128, A: 255})
	frame := Frame{Width: 4, Height: 4, Layers: []Layer{
		{Path: body, X: 0, Y: 0, Width: 4, Height: 4},
		{Path: eyes, X: 1, Y: 1, Width: 2, Height: 2, Dynamic: true},
		{Path: fringe, X: 1, Y: 1, Width: 1, Height: 1},
	}}
	renderer := &frameRenderer{}
	first, err := renderer.render(frame)
	if err != nil {
		t.Fatal(err)
	}
	if got := color.RGBAModel.Convert(first.At(1, 1)); got != (color.RGBA{R: 128, G: 128, A: 255}) {
		t.Fatalf("foreground should cover the eyes, got %v", got)
	}
	if renderer.segmentOrder.Len() != 2 {
		t.Fatalf("expected two static segments, got %d", renderer.segmentOrder.Len())
	}
	frame.Layers[1].Path = otherEyes
	second, err := renderer.render(frame)
	if err != nil {
		t.Fatal(err)
	}
	if renderer.segmentOrder.Len() != 2 {
		t.Fatalf("changing eyes rebuilt static segments: %d", renderer.segmentOrder.Len())
	}
	if got := color.RGBAModel.Convert(second.At(2, 2)); got != (color.RGBA{G: 255, A: 255}) {
		t.Fatalf("updated eye not visible: %v", got)
	}
	if got := color.RGBAModel.Convert(second.At(1, 1)); got != (color.RGBA{R: 128, G: 128, A: 255}) {
		t.Fatalf("foreground order changed: %v", got)
	}
	renderer.invalidate()
	if renderer.segmentOrder.Len() != 0 || renderer.order.Len() != 0 || renderer.segmentBytes != 0 || renderer.bytes != 0 {
		t.Fatal("resource invalidation did not release cached entries")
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
