package pet

import (
	"container/list"
	"fmt"
	"image"
	"image/color"
	"math"
	"os"
	"slices"
	"sync"

	"golang.org/x/image/draw"
	"golang.org/x/image/math/f64"
)

type Frame struct {
	Width, Height   int
	Mirror, Hidden  bool
	Cover           bool
	HideToken       string
	Pose, Outfit    string
	PoseRevision    int
	Substate        string
	Wardrobe        string
	TransitionKey   string
	AssetRevision   int
	AllowRestricted bool
	ContentTop      float64
	Anchors         map[string]Point
	Motion          SpriteMotion
	Peek            *Peek
	Sprite          string
	Layers          []Layer
}

func (f Frame) changesWardrobe(previous Frame) bool {
	return f.Wardrobe != previous.Wardrobe || f.Pose == previous.Pose && f.Substate != previous.Substate
}

type SpriteMotion struct {
	X, Y, Scale, Breath float64
	SquashX, SquashY    float64
	Right, Bottom       bool
}

func (f Frame) sameImage(other Frame) bool {
	return f.Width == other.Width && f.Height == other.Height && f.Sprite == other.Sprite &&
		slices.EqualFunc(f.Layers, other.Layers, func(a, b Layer) bool {
			opacity := func(layer Layer) float64 {
				if layer.Opacity == nil {
					return 1
				}
				return *layer.Opacity
			}
			return a.Path == b.Path && a.X == b.X && a.Y == b.Y && a.Width == b.Width &&
				a.Height == b.Height && a.Centered == b.Centered && a.Scale == b.Scale &&
				a.Rotation == b.Rotation && opacity(a) == opacity(b)
		})
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Peek struct {
	TX, TY, PX, PY, Angle float64
	FlipX                 bool
	Clip                  hitCanvas
}

type Layer struct {
	Path                string
	X, Y, Width, Height float64
	Centered            bool
	Scale, Rotation     float64
	Opacity             *float64
}

type cachedImage struct {
	path  string
	image image.Image
	bytes int
}

const imageCacheLimit = 64 << 20

type frameRenderer struct {
	mu    sync.Mutex
	files map[string]*list.Element
	order list.List
	bytes int
}

func (r *frameRenderer) load(path string) (image.Image, error) {
	r.mu.Lock()
	if item := r.files[path]; item != nil {
		r.order.MoveToFront(item)
		r.mu.Unlock()
		return item.Value.(cachedImage).image, nil
	}
	r.mu.Unlock()
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	config, _, err := image.DecodeConfig(file)
	if err != nil {
		return nil, err
	}
	if !validFrameSize(config.Width, config.Height) {
		return nil, fmt.Errorf("invalid pet image size %dx%d", config.Width, config.Height)
	}
	if _, err := file.Seek(0, 0); err != nil {
		return nil, err
	}
	img, _, err := image.Decode(file)
	if err != nil {
		return nil, err
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if item := r.files[path]; item != nil {
		r.order.MoveToFront(item)
		return item.Value.(cachedImage).image, nil
	}
	if r.files == nil {
		r.files = make(map[string]*list.Element)
	}
	bytes := config.Width * config.Height * 4
	r.files[path] = r.order.PushFront(cachedImage{path, img, bytes})
	r.bytes += bytes
	for r.bytes > imageCacheLimit && r.order.Len() > 1 {
		tail := r.order.Back()
		old := tail.Value.(cachedImage)
		delete(r.files, old.path)
		r.order.Remove(tail)
		r.bytes -= old.bytes
	}
	return img, nil
}

func validFrameSize(width, height int) bool {
	return width > 0 && height > 0 && width <= 4096 && height <= 4096
}

func (r *frameRenderer) render(frame Frame) (image.Image, error) {
	if frame.Sprite != "" {
		return r.load(frame.Sprite)
	}
	if !validFrameSize(frame.Width, frame.Height) {
		return nil, fmt.Errorf("invalid pet frame size %dx%d", frame.Width, frame.Height)
	}
	canvas := image.NewRGBA(image.Rect(0, 0, frame.Width, frame.Height))
	for _, layer := range frame.Layers {
		source, err := r.load(layer.Path)
		if err != nil {
			return nil, fmt.Errorf("load pet layer: %w", err)
		}
		bounds := source.Bounds()
		var options *draw.Options
		if layer.Opacity != nil && *layer.Opacity < 1 {
			alpha := uint16(math.Round(max(0, *layer.Opacity) * 65535))
			options = &draw.Options{SrcMask: image.NewUniform(color.Alpha16{A: alpha})}
		}
		if layer.Centered {
			sin, cos := math.Sincos(layer.Rotation * math.Pi / 180)
			cos, sin = cos*layer.Scale, sin*layer.Scale
			cx, cy := float64(bounds.Min.X+bounds.Max.X)/2, float64(bounds.Min.Y+bounds.Max.Y)/2
			matrix := f64.Aff3{cos, -sin, layer.X - cos*cx + sin*cy, sin, cos, layer.Y - sin*cx - cos*cy}
			draw.BiLinear.Transform(canvas, matrix, source, bounds, draw.Over, options)
			continue
		}
		rect := image.Rect(int(math.Round(layer.X)), int(math.Round(layer.Y)), int(math.Round(layer.X+layer.Width)), int(math.Round(layer.Y+layer.Height)))
		draw.BiLinear.Scale(canvas, rect, source, bounds, draw.Over, options)
	}
	return canvas, nil
}
