package pet

import (
	"math"
	"time"
)

// layerClock keeps the source animation phase while subsequent samples use
// monotonic time. Existing packs use one shared wall-clock frame sequence.
type layerClock struct {
	start  time.Time
	baseMS float64
}

func (c *layerClock) elapsed(now time.Time) float64 {
	if c.start.IsZero() {
		c.start, c.baseMS = now, float64(now.UnixMilli())
	}
	return c.baseMS + float64(now.Sub(c.start))/float64(time.Millisecond)
}

func (c *layerClock) sample(frame Frame, now time.Time) (Frame, time.Duration) {
	ms := c.elapsed(now)
	var next time.Duration
	schedule := func(waitMS float64) {
		if waitMS <= 0 {
			return
		}
		waitMS = min(waitMS, float64(math.MaxInt64-int64(time.Second))/float64(time.Millisecond))
		wait := time.Duration(waitMS * float64(time.Millisecond))
		if wait < time.Millisecond {
			wait = time.Millisecond
		}
		if next == 0 || wait < next {
			next = wait
		}
	}
	sampleLayers := func(layers []Layer) []Layer {
		out := make([]Layer, 0, len(layers))
		for _, layer := range layers {
			if len(layer.Frames) > 1 && layer.FPS > 0 {
				step := math.Floor(ms * layer.FPS / 1000)
				index := int(math.Mod(step, float64(len(layer.Frames))))
				if index < 0 {
					index += len(layer.Frames)
				}
				layer.Path = layer.Frames[index]
				schedule((step+1)*1000/layer.FPS - ms)
			}
			if effect := layer.Effect; effect != nil {
				activity := max(0, min(1, (effect.ActivityUntil-ms)/2000))
				face := 0.0
				if effect.FaceUntil > ms {
					face = 1
					schedule(effect.FaceUntil - ms)
				}
				if effect.ExpressionFace && frame.ExpressionSweat {
					face = 1
				}
				if effect.SuppressFaceUntil > ms {
					face = 0
					schedule(effect.SuppressFaceUntil - ms)
				}
				if activity > 0 {
					remaining := effect.ActivityUntil - ms
					if remaining > 2000 {
						schedule(remaining - 2000)
					} else {
						schedule(min(32, remaining))
					}
				}
				opacity := max(face, activity)
				if layer.Opacity != nil {
					opacity *= *layer.Opacity
				}
				if opacity <= 0 {
					continue
				}
				layer.Opacity = &opacity
			}
			if layer.Path != "" {
				out = append(out, layer)
			}
		}
		return out
	}
	frame.Layers = sampleLayers(frame.Layers)
	frame.BlinkLayers = sampleLayers(frame.BlinkLayers)
	frame.MouthLayers = append([][]Layer(nil), frame.MouthLayers...)
	frame.BlinkMouthLayers = append([][]Layer(nil), frame.BlinkMouthLayers...)
	frame.GazeLayers = append([][]Layer(nil), frame.GazeLayers...)
	for i := range frame.MouthLayers {
		frame.MouthLayers[i] = sampleLayers(frame.MouthLayers[i])
	}
	for i := range frame.BlinkMouthLayers {
		frame.BlinkMouthLayers[i] = sampleLayers(frame.BlinkMouthLayers[i])
	}
	for i := range frame.GazeLayers {
		frame.GazeLayers[i] = sampleLayers(frame.GazeLayers[i])
	}
	return frame, next
}
