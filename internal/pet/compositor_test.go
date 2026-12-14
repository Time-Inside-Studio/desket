package pet

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"

	"github.com/egoist/mygo/ui"
)

func TestDynamicRedrawMatchesFullComposite(t *testing.T) {
	dir := t.TempDir()
	write := func(name string, pixel color.RGBA) string {
		t.Helper()
		img := image.NewRGBA(image.Rect(0, 0, 3, 3))
		for y := 0; y < 3; y++ {
			for x := 0; x < 3; x++ {
				img.SetRGBA(x, y, pixel)
			}
		}
		path := filepath.Join(dir, name)
		file, err := os.Create(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := png.Encode(file, img); err != nil {
			_ = file.Close()
			t.Fatal(err)
		}
		if err := file.Close(); err != nil {
			t.Fatal(err)
		}
		return path
	}
	body := write("body.png", color.RGBA{R: 180, A: 255})
	eyes := write("eyes.png", color.RGBA{G: 90, A: 120})
	otherEyes := write("other.png", color.RGBA{B: 100, A: 160})
	foreground := write("foreground.png", color.RGBA{R: 50, G: 50, A: 100})
	for _, centered := range []bool{false, true} {
		t.Run(map[bool]string{false: "scaled", true: "rotated"}[centered], func(t *testing.T) {
			oldOpacity, newOpacity := .8, .4
			dynamic := Layer{Path: eyes, X: 12, Y: 14, Width: 9, Height: 9, Dynamic: true, Opacity: &oldOpacity}
			if centered {
				dynamic.Centered, dynamic.Scale, dynamic.Rotation = true, 3, 35
			}
			frame := Frame{Width: 50, Height: 50, Layers: []Layer{
				{Path: body, Width: 50, Height: 50}, dynamic,
				{Path: foreground, X: 13, Y: 13, Width: 7, Height: 7},
			}}
			renderer := &frameRenderer{}
			before, err := renderer.render(frame)
			if err != nil {
				t.Fatal(err)
			}
			next := frame
			next.Layers = append([]Layer(nil), frame.Layers...)
			next.Layers[1].Path, next.Layers[1].X, next.Layers[1].Y, next.Layers[1].Opacity = otherEyes, 16, 17, &newOpacity
			if centered {
				next.Layers[1].Rotation = -20
			}
			partial, used, err := renderer.renderChanged(next, frame, before)
			if err != nil || !used {
				t.Fatalf("partial composite: used=%v err=%v", used, err)
			}
			if renderer.fullComposites != 1 || renderer.partialComposites != 1 || renderer.partialPixels >= 50*50 || renderer.segmentOrder.Len() != 2 {
				t.Fatalf("unexpected redraw accounting: full=%d partial=%d pixels=%d segments=%d", renderer.fullComposites, renderer.partialComposites, renderer.partialPixels, renderer.segmentOrder.Len())
			}
			full, err := renderer.render(next)
			if err != nil {
				t.Fatal(err)
			}
			for y := 0; y < 50; y++ {
				for x := 0; x < 50; x++ {
					got, want := color.RGBAModel.Convert(partial.At(x, y)), color.RGBAModel.Convert(full.At(x, y))
					if got != want {
						t.Fatalf("pixel (%d,%d): partial=%v full=%v", x, y, got, want)
					}
				}
			}
			oldParts, ok, err := renderer.imageParts(frame)
			if err != nil || !ok {
				t.Fatalf("old layer parts: ok=%v err=%v", ok, err)
			}
			newParts, ok, err := renderer.imageParts(next)
			if err != nil || !ok || len(oldParts) != 3 || len(newParts) != 3 || oldParts[0] != newParts[0] || oldParts[2] != newParts[2] || oldParts[1] == newParts[1] {
				t.Fatalf("static or dynamic part reuse failed: old=%d new=%d ok=%v err=%v", len(oldParts), len(newParts), ok, err)
			}
			parts := make([]spritePart, 0, len(newParts))
			for _, part := range newParts {
				parts = append(parts, spritePart{image: part, bitmap: ui.NewBitmap(bitmapSource(part))})
			}
			bitmap := ui.NewBitmap(bitmapSource(full))
			layered, mirror := false, false
			tester := ui.NewTester(func(c *ui.Context) {
				ui.Box(c).Fill().Background(ui.RGB(0, 0, 0)).Draw(func(p *ui.Painter, _ ui.Rect) {
					if layered {
						paintSpriteParts(p, parts, full.Bounds(), 10, 10, 50, 50, mirror)
					} else {
						paintSpriteImage(p, bitmap, full, 10, 10, 50, 50, mirror)
					}
				})
			}, 70, 70)
			for _, flip := range []bool{false, true} {
				mirror, layered = flip, false
				tester.Frame()
				reference := append([]byte(nil), tester.Image().Pix...)
				layered = true
				tester.Frame()
				for i, value := range tester.Image().Pix {
					if difference := int(value) - int(reference[i]); difference < -2 || difference > 2 {
						t.Fatalf("layered paint differs at byte %d with mirror=%v: got %d want %d", i, flip, value, reference[i])
					}
				}
			}
			without := frame
			without.Layers = []Layer{frame.Layers[0], frame.Layers[2]}
			removed, used, err := renderer.renderChanged(without, frame, before)
			if err != nil || !used {
				t.Fatalf("removed dynamic layer: used=%v err=%v", used, err)
			}
			withoutReference, err := renderer.render(without)
			if err != nil {
				t.Fatal(err)
			}
			for y := 0; y < 50; y++ {
				for x := 0; x < 50; x++ {
					if color.RGBAModel.Convert(removed.At(x, y)) != color.RGBAModel.Convert(withoutReference.At(x, y)) {
						t.Fatalf("removing dynamic layer differs at (%d,%d)", x, y)
					}
				}
			}
		})
	}
}
