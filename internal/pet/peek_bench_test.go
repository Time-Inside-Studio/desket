package pet

import (
	"image"
	"slices"
	"testing"
	"time"
)

// Exercise the CPU work for projecting the clipped hit-test region during a
// peek drag without allocating a transformed bitmap or uploading to the GPU.
func BenchmarkPeekDrag(b *testing.B) {
	sprite := image.NewRGBA(image.Rect(0, 0, 560, 840))
	for i := range sprite.Pix {
		sprite.Pix[i] = 255
	}
	p := Window{gesture: &dragGesture{active: true}, width: 360, height: 500, image: sprite}
	p.frame.Peek = &Peek{PX: 180, PY: 120, TX: 60, TY: 130, Clip: hitCanvas{Width: 360, Height: 500}}
	samples := make([]time.Duration, 0, b.N)
	b.ResetTimer()
	for i := range b.N {
		p.frame.Peek.Angle = float64(i/2%40) * 0.01
		start := time.Now()
		p.cachedPeekRegion(*p.frame.Peek)
		samples = append(samples, time.Since(start))
	}
	b.StopTimer()
	slices.Sort(samples)
	b.ReportMetric(float64(samples[len(samples)*95/100].Microseconds()), "p95-us")
	b.ReportMetric(float64(samples[len(samples)-1].Microseconds()), "max-us")
}

func TestPeekRegionCacheOnlyReusesIdenticalTransforms(t *testing.T) {
	p := Window{width: 160, height: 240, image: image.NewRGBA(image.Rect(0, 0, 120, 152)), gesture: &dragGesture{active: true}}
	p.frame.Peek = &Peek{TX: 5, Clip: hitCanvas{Width: 500, Height: 500}}
	sample := func() *peekRegionCache { p.cachedPeekRegion(*p.frame.Peek); return p.peekRegion }
	a := sample()
	p.frame.Peek.Clip.Width = 480
	if sample() != a {
		t.Fatal("identical clamped region was recomputed")
	}
	for _, change := range []func(){func() { p.frame.Peek.TX++ }, func() { p.frame.Peek.Clip.Width = 80 }, func() { p.mirror = true }, func() { p.image = image.NewRGBA(p.image.Bounds()) }} {
		change()
		next := sample()
		if next == a {
			t.Fatal("stale region cache reused")
		}
		a = next
	}
}
