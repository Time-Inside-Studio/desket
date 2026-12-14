package pet

import (
	"image"
	"image/color"
	"math/rand"
	"slices"
	"testing"
)

func TestContourProjectionMatchesPixelScan(t *testing.T) {
	random := rand.New(rand.NewSource(19))
	for sample := 0; sample < 200; sample++ {
		img := image.NewRGBA(image.Rect(3, 5, 3+random.Intn(25)+1, 5+random.Intn(30)+1))
		for y := img.Bounds().Min.Y; y < img.Bounds().Max.Y; y++ {
			for x := img.Bounds().Min.X; x < img.Bounds().Max.X; x++ {
				img.SetRGBA(x, y, color.RGBA{A: uint8(random.Intn(256))})
			}
		}
		contour := traceAlphaContour(img)
		for range 20 {
			x, y := random.Float64()*30-10, random.Float64()*30-10
			w, h := random.Float64()*50+.1, random.Float64()*50+.1
			mirror := random.Intn(2) == 1
			want := inputRegionAt(img, 50, 50, x, y, w, h, mirror)
			got := contour.project(50, 50, x, y, w, h, mirror)
			if !slices.Equal(got, want) {
				t.Fatalf("projection differs for (%v,%v %vx%v), mirror %v\ngot: %v\nwant: %v", x, y, w, h, mirror, got, want)
			}
		}
	}
}
