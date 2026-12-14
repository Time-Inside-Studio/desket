package pet

import (
	"image"
	"math"
	"slices"

	"github.com/egoist/mygo"
)

// alphaContour scans the source once. Animation then projects its opaque runs
// into the window instead of rescanning every destination pixel each frame.
type alphaContour struct {
	width, height int
	rows          [][]contourRun
}

type contourRun struct{ start, end int }

func traceAlphaContour(img image.Image) *alphaContour {
	bounds := img.Bounds()
	contour := &alphaContour{width: bounds.Dx(), height: bounds.Dy(), rows: make([][]contourRun, bounds.Dy())}
	runs := 0
	for y := 0; y < contour.height; y++ {
		start := -1
		for x := 0; x <= contour.width; x++ {
			visible := x < contour.width && alphaAt(img, bounds.Min.X+x, bounds.Min.Y+y) > 20*257
			if visible && start < 0 {
				start = x
			} else if !visible && start >= 0 {
				runs++
				// Very fragmented images fall back to the reference scanner.
				if runs > (4<<20)/16 {
					return nil
				}
				contour.rows[y] = append(contour.rows[y], contourRun{start, x})
				start = -1
			}
		}
	}
	return contour
}

func (c *alphaContour) project(width, height int, offsetX, offsetY, drawnWidth, drawnHeight float64, mirror bool) []mygo.Rectangle {
	rects := make([]mygo.Rectangle, 0, min(height, 64))
	if c == nil || c.width == 0 || c.height == 0 || drawnWidth <= 0 || drawnHeight <= 0 {
		return rects
	}
	scaleX, scaleY := drawnWidth/float64(c.width), drawnHeight/float64(c.height)
	firstX, lastX := max(0, int(offsetX)), min(width, int(math.Ceil(offsetX+drawnWidth)))
	firstY, lastY := max(0, int(offsetY)), min(height, int(math.Ceil(offsetY+drawnHeight)))
	if firstX >= lastX || firstY >= lastY {
		return rects
	}
	row := make([]mygo.Rectangle, 0, 8)
	previousStart, previousCount := 0, 0
	for y := firstY; y < lastY; y++ {
		sy := int((float64(y) + .5 - offsetY) / scaleY)
		if float64(y)+.5 < offsetY || sy < 0 || sy >= c.height {
			continue
		}
		row = row[:0]
		runs := c.rows[sy]
		for i := range runs {
			run := runs[i]
			if mirror {
				run = runs[len(runs)-1-i]
				run.start, run.end = c.width-run.end, c.width-run.start
			}
			start := max(firstX, int(math.Ceil(offsetX+float64(run.start)*scaleX-.5)))
			end := min(lastX, int(math.Ceil(offsetX+float64(run.end)*scaleX-.5)))
			if start < end {
				if n := len(row); n > 0 && row[n-1].X+row[n-1].Width >= start {
					row[n-1].Width = max(row[n-1].X+row[n-1].Width, end) - row[n-1].X
				} else {
					row = append(row, mygo.Rectangle{X: start, Y: y, Width: end - start, Height: 1})
				}
			}
		}
		previous := rects[previousStart : previousStart+previousCount]
		if slices.EqualFunc(previous, row, func(a, b mygo.Rectangle) bool {
			return a.X == b.X && a.Width == b.Width && a.Y+a.Height == y
		}) {
			for i := range previous {
				previous[i].Height++
			}
		} else {
			previousStart, previousCount = len(rects), len(row)
			rects = append(rects, row...)
		}
	}
	return rects
}
