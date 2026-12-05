package pet

import (
	"math"
	"strconv"

	"github.com/egoist/mygo"
)

func clamp(v, a, b float64) float64 { return math.Max(a, math.Min(v, b)) }
func rounded(v float64) int         { return int(math.Floor(v + .5)) }
func displayForBounds(ds []mygo.Display, b mygo.Rectangle, preferred string) mygo.Display {
	var best mygo.Display
	score, dist := -1, math.Inf(1)
	cx, cy := float64(b.X+b.Width/2), float64(b.Y+b.Height/2)
	for _, d := range ds {
		if preferred != "" && strconv.FormatInt(d.ID, 10) == preferred {
			return d
		}
		a := d.Bounds
		o := max(0, min(b.X+b.Width, a.X+a.Width)-max(b.X, a.X)) * max(0, min(b.Y+b.Height, a.Y+a.Height)-max(b.Y, a.Y))
		dd := math.Hypot(cx-clamp(cx, float64(a.X), float64(a.X+a.Width)), cy-clamp(cy, float64(a.Y), float64(a.Y+a.Height)))
		if o > score || o == score && dd < dist {
			best, score, dist = d, o, dd
		}
	}
	return best
}

func dragDisplay(displays []mygo.Display, current mygo.Display, cursor mygo.Point, preferred string) mygo.Display {
	if preferred == "" || preferred == "auto" {
		for _, display := range displays {
			if displayContains(display.Bounds, cursor) {
				return display
			}
		}
	}
	return current
}

func spriteBounds(bounds mygo.Rectangle, shape hitCanvas) mygo.Rectangle {
	return mygo.Rectangle{X: bounds.X + rounded(shape.X), Y: bounds.Y + rounded(shape.Y),
		Width: rounded(shape.Width), Height: rounded(shape.Height)}
}
func clampBody(b, a mygo.Rectangle, s hitCanvas) mygo.Rectangle {
	b.X = rounded(clamp(float64(b.X), float64(a.X)-s.X, float64(a.X+a.Width)-s.X-s.Width))
	b.Y = rounded(clamp(float64(b.Y), float64(a.Y)-s.Y, float64(a.Y+a.Height)-s.Y-s.Height))
	return b
}
func sizeForHeight(h int, a mygo.Rectangle) (int, int) {
	h = min(h, max(120, a.Height-125))
	return min(a.Width, max(240, rounded(float64(h)*1.12))), h + 115
}
func anchoredResize(b, a mygo.Rectangle, w, h int, s hitCanvas, f *Point, bottom bool) (mygo.Rectangle, hitCanvas) {
	sx, sy := float64(w)/float64(b.Width), float64(h)/float64(b.Height)
	n := mygo.Rectangle{X: b.X, Y: b.Y, Width: w, Height: h}
	if f != nil {
		n.X = rounded(float64(b.X) + f.X*(1-sx))
		n.Y = rounded(float64(b.Y) + f.Y*(1-sy))
	} else {
		n.X = rounded(float64(b.X) + float64(b.Width-w)/2)
		n.Y += b.Height - h
	}
	s = hitCanvas{X: s.X * sx, Y: s.Y * sy, Width: s.Width * sx, Height: s.Height * sy}
	if bottom {
		n.Y = rounded(float64(a.Y+a.Height) - s.Y - s.Height)
	}
	return clampBody(n, a, s), s
}

type body struct {
	bounds, area mygo.Rectangle
	shape        hitCanvas
	movable      bool
}

func (b body) box() hitCanvas {
	return hitCanvas{X: float64(b.bounds.X) + b.shape.X, Y: float64(b.bounds.Y) + b.shape.Y, Width: b.shape.Width, Height: b.shape.Height}
}
func overlaps(a, b hitCanvas) bool {
	return a.X < b.X+b.Width && a.X+a.Width > b.X && a.Y < b.Y+b.Height && a.Y+a.Height > b.Y
}
func settleBody(t, a mygo.Rectangle, s hitCanvas, o []body) (mygo.Rectangle, bool) {
	if s.Width > float64(a.Width) || s.Height > float64(a.Height) {
		return t, false
	}
	best, d := t, math.Inf(1)
	xs, ys := []int{t.X}, []int{t.Y}
	for _, r := range o {
		x := r.box()
		xs = append(xs, rounded(x.X-s.X-s.Width), rounded(x.X+x.Width-s.X))
		ys = append(ys, rounded(x.Y-s.Y-s.Height), rounded(x.Y+x.Height-s.Y))
	}
	for _, x := range xs {
		for _, y := range ys {
			n := clampBody(mygo.Rectangle{X: x, Y: y, Width: t.Width, Height: t.Height}, a, s)
			blocked := false
			for _, r := range o {
				if overlaps((body{bounds: n, shape: s}).box(), r.box()) {
					blocked = true
					break
				}
			}
			if blocked {
				continue
			}
			dd := math.Hypot(float64(n.X-t.X), float64(n.Y-t.Y))
			if dd < d {
				best, d = n, dd
			}
		}
	}
	return best, !math.IsInf(d, 1)
}
func moveBodies(b []body, t mygo.Rectangle) {
	if len(b) > 0 {
		moveAxis(b, t.X-b[0].bounds.X, true)
		moveAxis(b, t.Y-b[0].bounds.Y, false)
	}
}
func moveAxis(b []body, req int, horizontal bool) {
	if req == 0 {
		return
	}
	sign, amount := 1, req
	if amount < 0 {
		sign, amount = -1, -amount
	}
	cur := b[0].box()
	limit := amount
	a := b[0].area
	if horizontal {
		if sign > 0 {
			limit = min(limit, a.X+a.Width-rounded(cur.X+cur.Width))
		} else {
			limit = min(limit, rounded(cur.X)-a.X)
		}
	} else {
		if sign > 0 {
			limit = min(limit, a.Y+a.Height-rounded(cur.Y+cur.Height))
		} else {
			limit = min(limit, rounded(cur.Y)-a.Y)
		}
	}
	hit, gap := -1, limit
	for i := 1; i < len(b); i++ {
		o := b[i].box()
		if horizontal && (cur.Y >= o.Y+o.Height || cur.Y+cur.Height <= o.Y) || !horizontal && (cur.X >= o.X+o.Width || cur.X+cur.Width <= o.X) {
			continue
		}
		d := 0
		if horizontal {
			if sign > 0 {
				d = rounded(o.X - cur.X - cur.Width)
			} else {
				d = rounded(cur.X - o.X - o.Width)
			}
		} else {
			if sign > 0 {
				d = rounded(o.Y - cur.Y - cur.Height)
			} else {
				d = rounded(cur.Y - o.Y - o.Height)
			}
		}
		if d >= 0 && d < gap {
			hit, gap = i, d
		}
	}
	if hit >= 0 {
		amount = min(amount, gap)
	}
	if horizontal {
		b[0].bounds.X += sign * amount
	} else {
		b[0].bounds.Y += sign * amount
	}
}
