package pet

import (
	"image"
	"math"

	"golang.org/x/image/draw"
)

// imageParts keeps each dynamic layer between its adjacent static segments.
// A missing part means the caller can fall back to the flattened bitmap.
func (r *frameRenderer) imageParts(frame Frame) ([]image.Image, bool, error) {
	parts := make([]image.Image, 0, len(frame.Layers))
	for start := 0; start < len(frame.Layers); {
		end := start + 1
		if !frame.Layers[start].Dynamic {
			for end < len(frame.Layers) && !frame.Layers[end].Dynamic {
				end++
			}
		}
		part, err := r.staticSegment(frame, frame.Layers[start:end])
		if err != nil {
			return nil, false, err
		}
		if part == nil {
			return nil, false, nil
		}
		if !part.Bounds().Empty() {
			parts = append(parts, part)
		}
		start = end
	}
	return parts, true, nil
}

// renderChanged preserves the cached static segments and redraws only the
// union of changed dynamic layers. The previous canvas stays immutable for
// the UI thread while the worker constructs the next one.
func (r *frameRenderer) renderChanged(frame, previousFrame Frame, previous image.Image) (image.Image, bool, error) {
	if previous == nil || frame.Width != previousFrame.Width || frame.Height != previousFrame.Height {
		return nil, false, nil
	}
	canvasBounds := image.Rect(0, 0, frame.Width, frame.Height)
	dirty := image.Rectangle{}
	for i, j := 0, 0; i < len(previousFrame.Layers) || j < len(frame.Layers); {
		if i < len(previousFrame.Layers) && j < len(frame.Layers) && sameLayer(previousFrame.Layers[i], frame.Layers[j]) {
			i++
			j++
			continue
		}
		oldDynamic := i < len(previousFrame.Layers) && previousFrame.Layers[i].Dynamic
		newDynamic := j < len(frame.Layers) && frame.Layers[j].Dynamic
		if !oldDynamic && !newDynamic {
			return nil, false, nil
		}
		if oldDynamic {
			before, err := r.layerBounds(previousFrame.Layers[i], canvasBounds)
			if err != nil {
				return nil, false, nil
			}
			dirty = dirty.Union(before)
			i++
		}
		if newDynamic {
			layer := frame.Layers[j]
			if _, err := r.load(layer.Path); err != nil {
				return nil, true, err
			}
			after, err := r.layerBounds(layer, canvasBounds)
			if err != nil {
				return nil, true, err
			}
			dirty = dirty.Union(after)
			j++
		}
	}
	if dirty.Empty() {
		return previous, true, nil
	}
	canvas, result := newSpriteCanvas(frame.Width, frame.Height)
	source := spriteContent(previous)
	draw.Draw(canvas, canvas.Bounds(), source, source.Bounds().Min, draw.Src)
	clipped := canvas.SubImage(dirty).(*image.RGBA)
	draw.Draw(clipped, dirty, image.Transparent, image.Point{}, draw.Src)
	for start := 0; start < len(frame.Layers); {
		if frame.Layers[start].Dynamic {
			if err := r.drawLayer(clipped, frame.Layers[start]); err != nil {
				return nil, true, err
			}
			start++
			continue
		}
		end := start + 1
		for end < len(frame.Layers) && !frame.Layers[end].Dynamic {
			end++
		}
		segment, err := r.staticSegment(frame, frame.Layers[start:end])
		if err != nil {
			return nil, true, err
		}
		if segment != nil {
			area := dirty.Intersect(segment.Bounds())
			draw.Draw(clipped, area, spriteContent(segment), area.Min, draw.Over)
		} else {
			for _, layer := range frame.Layers[start:end] {
				if err := r.drawLayer(clipped, layer); err != nil {
					return nil, true, err
				}
			}
		}
		start = end
	}
	r.mu.Lock()
	r.partialComposites++
	r.partialPixels += uint64(dirty.Dx() * dirty.Dy())
	r.mu.Unlock()
	return result, true, nil
}

func (r *frameRenderer) layerBounds(layer Layer, canvas image.Rectangle) (image.Rectangle, error) {
	if !layer.Centered {
		return image.Rect(int(math.Round(layer.X)), int(math.Round(layer.Y)), int(math.Round(layer.X+layer.Width)), int(math.Round(layer.Y+layer.Height))).Intersect(canvas), nil
	}
	source, err := r.load(layer.Path)
	if err != nil {
		return image.Rectangle{}, err
	}
	sin, cos := math.Sincos(layer.Rotation * math.Pi / 180)
	w, h := float64(source.Bounds().Dx())*math.Abs(layer.Scale), float64(source.Bounds().Dy())*math.Abs(layer.Scale)
	halfW, halfH := (math.Abs(cos)*w+math.Abs(sin)*h)/2, (math.Abs(sin)*w+math.Abs(cos)*h)/2
	return image.Rect(int(math.Floor(layer.X-halfW))-1, int(math.Floor(layer.Y-halfH))-1,
		int(math.Ceil(layer.X+halfW))+1, int(math.Ceil(layer.Y+halfH))+1).Intersect(canvas), nil
}
