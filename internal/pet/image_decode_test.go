package pet

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// Pillow + libwebp 1.6.0: save as WebP with quality=100, method=6,
// exact=True. Only the 4x4 white, blue and black expressions use lossless=True.
// References below are RGB values read back with libwebp, not Go image.
const (
	webpBlocks = "UklGRpwAAABXRUJQVlA4IJAAAABQBQCdASoxADEAAAAAJYgYoBI+08K4B+AH6AfzPnDNAuwH6AfznP+xAMLUEElHVKm0cAAA/v/fb5JPH98ovX3lEf//lmdes0Lv//+KIFBeOzQa/73Bx3N3WBQGgU0mWGnW///MIk+MPrH6becFduqj66DphSNX7y/LSFDIShze22bs5zv7G29n3Z2zYAAAAAA="
	webpAlpha  = "UklGRnYAAABXRUJQVlA4WAoAAAAQAAAAMAAAEAAAQUxQSBgAAAABIBqGcLrPxVUxIiYgXJ7fqjyO32ocrgNWUDggOAAAAJACAJ0BKjEAEQAAAAAlnAHYA/AD9AP4ABSC+2fgAJv//+q44mR0H/9Vyf//45c9OuOD/+N4AAAA"
	webpWhite  = "UklGRi4AAABXRUJQVlA4ICIAAAAQAgCdASoxADEAAAAAJaQAA8lomNNomMsAAP7/3tzwAAAA"
	webpMouth  = "UklGRhYAAABXRUJQVlA4TAoAAAAvA8AAAIjof/8D"
	webpEyes   = "UklGRhYAAABXRUJQVlA4TAoAAAAvA8AAAEX/I/of"
	webpBlink  = "UklGRhYAAABXRUJQVlA4TAkAAAAvA8AAAIiI/gcA"
	webpWide   = "UklGRp4AAABXRUJQVlA4IJIAAABwDwCdASoBEAEAAAAAJaW7hd2EbR3Bk8abRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabRMabNwAA/v/+9ueAAAAAAAAAAA=="
)

func webpBytes(t testing.TB, encoded string) []byte {
	t.Helper()
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func writePetFile(t testing.TB, dir, name string, data []byte) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func checkPetPixel(t *testing.T, img image.Image, x, y int, want color.NRGBA) color.NRGBA {
	t.Helper()
	got := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
	closeTo := func(a, b byte) bool { return max(a, b)-min(a, b) <= 2 }
	if got.A != want.A || !closeTo(got.R, want.R) || !closeTo(got.G, want.G) || !closeTo(got.B, want.B) {
		t.Errorf("(%d,%d) got %v want %v", x, y, got, want)
	}
	return got
}

func TestPetWebPRuntime(t *testing.T) {
	dir := t.TempDir()
	body := writePetFile(t, dir, "body.png", webpBytes(t, webpWhite))
	eyes := writePetFile(t, dir, "neutral.webp", webpBytes(t, webpEyes))
	blink := writePetFile(t, dir, "blink.webp", webpBytes(t, webpBlink))
	var r frameRenderer
	source, err := r.load(body)
	if err != nil {
		t.Fatal(err)
	}
	white := color.NRGBA{255, 255, 255, 255}
	checkPetPixel(t, source, 9, 9, white)
	frame := Frame{Width: 49, Height: 49, Layers: []Layer{
		{Path: body, Width: 49, Height: 49},
		{Path: eyes, X: 12, Y: 12, Width: 8, Height: 8, Dynamic: true},
	}}
	before, err := r.render(frame)
	if err != nil {
		t.Fatal(err)
	}
	outside := checkPetPixel(t, before, 9, 9, white)
	inside := checkPetPixel(t, before, 16, 16, white)
	t.Logf("body %v expression %v", outside, inside)
	checkPetPixel(t, before, 16, 16, outside)
	next := frame
	next.Layers = append([]Layer(nil), frame.Layers...)
	next.Layers[1].Path = blink
	partial, used, err := r.renderChanged(next, frame, before)
	if err != nil || !used || r.partialComposites != 1 || r.partialPixels >= 49*49 {
		t.Fatalf("incremental redraw: used=%v pixels=%d err=%v", used, r.partialPixels, err)
	}
	full, err := r.render(next)
	if err != nil {
		t.Fatal(err)
	}
	checkPetPixel(t, partial, 16, 16, color.NRGBA{A: 255})
	for y := 0; y < 49; y++ {
		for x := 0; x < 49; x++ {
			if partial.At(x, y) != full.At(x, y) {
				t.Fatalf("incremental mismatch at (%d,%d)", x, y)
			}
		}
	}
}

func petWebPPack(t *testing.T, body []byte) string {
	t.Helper()
	dir := t.TempDir()
	writePetFile(t, dir, "character-pack.json", []byte(`{"entrypoints":{"appearance":"appearance.json","appearanceRules":"rules.json"}}`))
	writePetFile(t, dir, "rules.json", []byte(`{"defaults":{"pose":"stand","outfit":"shirt"}}`))
	writePetFile(t, dir, "appearance.json", []byte(`{"composition":{
 "assets":{
 "body":{"file":"body.webp","width":30,"height":24,"order":2},
 "eyes":{"file":"eyes.webp","x":5,"y":6,"width":12,"height":9,"order":4},
 "mouth":{"file":"mouth.webp","x":10,"y":12,"width":6,"height":8,"order":3}},
 "poses":{"stand":{"width":30,"height":24,"bodies":{"shirt":{"default":"body"}},
 "runtimeEyes":{"neutral":"eyes"},"runtimeMouths":{"neutral":["mouth"]}}}}}`))
	writePetFile(t, dir, "body.webp", body)
	writePetFile(t, dir, "eyes.webp", webpBytes(t, webpBlink))
	writePetFile(t, dir, "mouth.webp", webpBytes(t, webpMouth))
	return dir
}

func TestPetWebPLoadPack(t *testing.T) {
	for name, encoded := range map[string]string{"regular": webpWhite, "4097x1": webpWide} {
		t.Run(name, func(t *testing.T) {
			img, err := LoadPack(petWebPPack(t, webpBytes(t, encoded)))
			if err != nil {
				t.Fatal(err)
			}
			white := color.NRGBA{255, 255, 255, 255}
			t.Logf("scaled body %v", checkPetPixel(t, img, 29, 23, white))
			checkPetPixel(t, img, 4, 6, white)
			checkPetPixel(t, img, 5, 6, color.NRGBA{A: 255})
			checkPetPixel(t, img, 15, 14, color.NRGBA{A: 255})
			checkPetPixel(t, img, 15, 15, color.NRGBA{0, 0, 255, 255})
		})
	}
}

func TestPetWebPPlanes(t *testing.T) {
	data := webpBytes(t, webpBlocks)
	raw, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	planes := raw.(*image.YCbCr)
	if planes.Y[planes.YOffset(8, 8)] != 16 || planes.Y[planes.YOffset(48, 8)] != 235 {
		t.Fatal("missing neutral endpoints")
	}
	img, err := decodePetImage(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := img.(*image.NRGBA); !ok || img.Bounds() != image.Rect(0, 0, 49, 49) {
		t.Fatalf("%T %v", img, img.Bounds())
	}
	// 3x3 tiles, 16px each plus a final row and column in the last tiles.
	red, green, blue := color.NRGBA{255, 1, 0, 255}, color.NRGBA{0, 255, 1, 255}, color.NRGBA{0, 0, 255, 255}
	refs := [][]color.NRGBA{
		{{0, 0, 0, 255}, {128, 128, 128, 255}, {255, 255, 255, 255}},
		{red, green, blue},
		{blue, green, red},
	}
	for _, y := range []int{8, 24, 40, 48} {
		for _, x := range []int{8, 24, 40, 48} {
			checkPetPixel(t, img, x, y, refs[min(2, y/16)][min(2, x/16)])
		}
	}
}

func TestPetWebPAlpha(t *testing.T) {
	// 49x17 solid orange, 16px alpha strips cycled every eight rows.
	data := webpBytes(t, webpAlpha)
	img, err := decodePetImage(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	straight, ok := img.(*image.NRGBA)
	if !ok || img.Bounds() != image.Rect(0, 0, 49, 17) {
		t.Fatalf("%T %v", img, img.Bounds())
	}
	for y := 0; y < 17; y++ {
		for x := 0; x < 49; x++ {
			a := [3]byte{0, 128, 255}[(min(2, x/16)+y/8)%3]
			if got := straight.NRGBAAt(x, y).A; got != a {
				t.Fatalf("alpha (%d,%d) got %d want %d", x, y, got, a)
			}
			if a != 0 {
				checkPetPixel(t, img, x, y, color.NRGBA{220, 100, 40, a})
			}
		}
	}
	dir := t.TempDir()
	layer := writePetFile(t, dir, "orange.webp", data)
	for _, bg := range []byte{0, 255} {
		encoded := webpBlink
		if bg == 255 {
			encoded = webpEyes
		}
		base := writePetFile(t, dir, "base.webp", webpBytes(t, encoded))
		for _, scale := range []int{1, 2} {
			w, h := 49*scale, 17*scale
			var r frameRenderer
			result, err := r.render(Frame{Width: w, Height: h, Layers: []Layer{
				{Path: base, Width: float64(w), Height: float64(h)},
				{Path: layer, Width: float64(w), Height: float64(h), Dynamic: true},
			}})
			if err != nil {
				t.Fatal(err)
			}
			checkPetPixel(t, result, 8*scale, 4*scale, color.NRGBA{bg, bg, bg, 255})
			half := color.NRGBA{110, 50, 20, 255}
			if bg == 255 {
				half = color.NRGBA{237, 177, 147, 255}
			}
			checkPetPixel(t, result, 24*scale, 4*scale, half)
			if scale == 2 {
				// Bilinear samples one quarter and three quarters across the 0→128 alpha edge.
				edge1, edge2 := color.NRGBA{28, 13, 5, 255}, color.NRGBA{83, 38, 15, 255}
				if bg == 255 {
					edge1, edge2 = color.NRGBA{251, 236, 228, 255}, color.NRGBA{242, 197, 174, 255}
				}
				checkPetPixel(t, result, 31, 8, edge1)
				checkPetPixel(t, result, 32, 8, edge2)
			}
			checkPetPixel(t, result, 48*scale, 4*scale, color.NRGBA{220, 100, 40, 255})
		}
	}
}

func TestPetWebPUntouched(t *testing.T) {
	src := image.NewNRGBA(image.Rect(0, 0, 2, 2))
	src.SetNRGBA(0, 0, color.NRGBA{20, 50, 180, 255})
	src.SetNRGBA(1, 1, color.NRGBA{250, 90, 10, 128})
	var p, j bytes.Buffer
	if err := png.Encode(&p, src); err != nil {
		t.Fatal(err)
	}
	if err := jpeg.Encode(&j, src, nil); err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"VP8L": webpBytes(t, webpEyes), "PNG": p.Bytes(), "JPEG": j.Bytes()} {
		t.Run(name, func(t *testing.T) {
			want, _, err := image.Decode(bytes.NewReader(data))
			if err != nil {
				t.Fatal(err)
			}
			path := writePetFile(t, t.TempDir(), "file.webp", data)
			var r frameRenderer
			got, err := r.load(path)
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("%T differs from image.Decode (%T)", got, want)
			}
		})
	}
}

func TestPetWebPRetry(t *testing.T) {
	good := webpBytes(t, webpWhite)
	broken := good[:32]
	if _, _, err := image.DecodeConfig(bytes.NewReader(broken)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := image.Decode(bytes.NewReader(broken)); err == nil {
		t.Fatal("expected pixel stream error")
	}
	dir := petWebPPack(t, broken)
	path := filepath.Join(dir, "body.webp")
	var r frameRenderer
	if _, err := r.load(path); err == nil || len(r.files) != 0 {
		t.Fatalf("load: %v cache=%d", err, len(r.files))
	}
	if _, err := LoadPack(dir); err == nil || !strings.Contains(err.Error(), "decode body.webp") {
		t.Fatalf("LoadPack: %v", err)
	}
	writePetFile(t, dir, "body.webp", good)
	img, err := r.load(path)
	if err != nil {
		t.Fatal(err)
	}
	checkPetPixel(t, img, 0, 0, color.NRGBA{255, 255, 255, 255})
	packed, err := LoadPack(dir)
	if err != nil {
		t.Fatal(err)
	}
	checkPetPixel(t, packed, 0, 0, color.NRGBA{255, 255, 255, 255})
}

func TestPetWebPCache(t *testing.T) {
	dir := t.TempDir()
	path := writePetFile(t, dir, "body.webp", webpBytes(t, webpWhite))
	var r frameRenderer
	first, err := r.load(path)
	if err != nil {
		t.Fatal(err)
	}
	writePetFile(t, dir, "body.webp", webpBytes(t, webpBlocks))
	again, err := r.load(path)
	if err != nil || first != again || r.bytes != 49*49*4 || len(r.files) != 1 || r.order.Len() != 1 {
		t.Fatalf("hit: %v bytes=%d entries=%d", err, r.bytes, len(r.files))
	}
	checkPetPixel(t, again, 8, 8, color.NRGBA{255, 255, 255, 255})
	r.invalidate()
	fresh, err := r.load(path)
	if err != nil {
		t.Fatal(err)
	}
	checkPetPixel(t, fresh, 8, 8, color.NRGBA{A: 255})
	r.invalidate()
	r.setLimits(1, 1)
	small, err := r.load(path)
	if err != nil || len(r.files) != 0 || r.bytes != 0 {
		t.Fatalf("small cache: %v bytes=%d entries=%d", err, r.bytes, len(r.files))
	}
	checkPetPixel(t, small, 8, 24, color.NRGBA{255, 1, 0, 255})
}

func BenchmarkPetWebP(b *testing.B) {
	// Supply a body-sized VP8+ALPH fixture outside the source tree.
	path := os.Getenv("PET_WEBP_BENCH")
	if path == "" {
		b.Skip("set PET_WEBP_BENCH to a lossy WebP file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		b.Fatal(err)
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		b.Fatal(err)
	}
	b.Logf("%dx%d", config.Width, config.Height)
	other := writePetFile(b, b.TempDir(), "other.webp", data)
	b.Run("cold", func(b *testing.B) {
		var r frameRenderer
		for b.Loop() {
			r.invalidate()
			if _, err := r.load(path); err != nil {
				b.Fatal(err)
			}
		}
	})
	b.Run("hot", func(b *testing.B) {
		var r frameRenderer
		first, err := r.load(path)
		if err != nil {
			b.Fatal(err)
		}
		for b.Loop() {
			if img, err := r.load(path); err != nil || img != first {
				b.Fatalf("cache miss: %v", err)
			}
		}
	})
	b.Run("pair", func(b *testing.B) {
		var r frameRenderer
		done := make(chan error)
		for b.Loop() {
			r.invalidate()
			go func() { _, err := r.load(other); done <- err }()
			_, err := r.load(path)
			second := <-done
			if err != nil || second != nil {
				b.Fatalf("load pair: %v / %v", err, second)
			}
		}
	})
}
