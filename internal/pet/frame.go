package pet

import (
	"container/list"
	"encoding/json"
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
	Width, Height      int
	Mirror, Hidden     bool
	Cover              bool
	HideToken          string
	Pose, Outfit       string
	PoseRevision       int
	Substate           string
	Wardrobe           string
	TransitionKey      string
	PerformanceMode    string
	AssetRevision      int
	AllowRestricted    bool
	ContentTop         float64
	Anchors            map[string]Point
	Motion             SpriteMotion
	NativeAnimation    *NativeAnimation
	Peek               *Peek
	Layers             []Layer
	BlinkLayers        []Layer
	MouthLayers        [][]Layer
	BlinkMouthLayers   [][]Layer
	GazeLayers         [][]Layer
	Expressions        map[string]ExpressionVariant
	ExpressionRevision uint64
	ExpressionSweat    bool `json:"-"`
	Tracks             []NumericTrack
}

// NativeAnimation carries the inputs for motion sampled by the native window.
// A nil value retains the motion supplied by older frame producers.
type NativeAnimation struct {
	Sleeping        bool
	Walking         bool
	Dragging        bool
	EdgePose        bool
	Animating       bool
	PerformanceMode string
	Speed           float64
	Edge            AnimationEdge
	WorldAction     string
	SpeechAnimation string
	SpeechStartedAt int64
	Interaction     *AnimationInteraction
	Mouth           AnimationMouth
	FaceActive      bool
	Energy          float64
	DialogueID      string
	DialogueVersion int
	DialogueEmotion string
	SilentToken     string
	SilentHoldMS    float64
	SilentVisible   bool
	Expression      *ExpressionInput
}

type ExpressionVariant struct {
	Layers, BlinkLayers                 []Layer
	SpeakingLayers, SpeakingBlinkLayers []Layer
	MouthLayers, BlinkMouthLayers       [][]Layer
}

type AnimationEdge struct {
	X, Y                 float64
	Horizontal, Vertical string
}

type AnimationInteraction struct {
	Type  string
	Start int64
}

type AnimationMouth struct {
	Active  bool
	Elapsed float64
	Seq     int64
	ID      string
	Version int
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
	return f.Width == other.Width && f.Height == other.Height &&
		slices.EqualFunc(f.Layers, other.Layers, sameLayer)
}

func sameLayer(a, b Layer) bool {
	opacity := func(layer Layer) float64 {
		if layer.Opacity == nil {
			return 1
		}
		return *layer.Opacity
	}
	return a.Path == b.Path && a.X == b.X && a.Y == b.Y && a.Width == b.Width &&
		a.Height == b.Height && a.Centered == b.Centered && a.Scale == b.Scale &&
		a.Rotation == b.Rotation && a.Dynamic == b.Dynamic && opacity(a) == opacity(b)
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type Peek struct {
	TX, TY, PX, PY, Angle float64
	FlipX                 bool
	Clip                  hitCanvas
	NativeEmerge          *EmergeTrack
}

type Layer struct {
	Path                string
	Frames              []string
	FPS                 float64
	Effect              *EffectTrack
	X, Y, Width, Height float64
	Centered            bool
	Dynamic             bool
	Scale, Rotation     float64
	Opacity             *float64
}

// EffectTrack carries absolute deadlines from the shared runtime. The layer
// clock converts them to its monotonic time base when sampling.
type EffectTrack struct {
	FaceUntil, ActivityUntil, SuppressFaceUntil float64
	ExpressionFace                              bool
}

type cachedImage struct {
	path  string
	image image.Image
	bytes int
}

const imageCacheLimit = 64 << 20
const segmentCacheLimit = 32 << 20

type cachedSegment struct {
	key   string
	image image.Image
	bytes int
}

type frameRenderer struct {
	mu                                               sync.Mutex
	files                                            map[string]*list.Element
	order                                            list.List
	bytes                                            int
	segments                                         map[string]*list.Element
	segmentOrder                                     list.List
	segmentBytes                                     int
	fileLimit, segmentLimit                          int
	generation                                       uint64
	fullComposites, partialComposites, partialPixels uint64
}

func (r *frameRenderer) setLimits(fileLimit, segmentLimit int) {
	r.mu.Lock()
	r.fileLimit = fileLimit
	r.segmentLimit = segmentLimit
	r.mu.Unlock()
}

// invalidate drops decoded and composited resources when their revision or
// visibility changes. In-flight preloads can safely refill the decode cache.
func (r *frameRenderer) invalidate() {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.files, r.segments = nil, nil
	r.order.Init()
	r.segmentOrder.Init()
	r.bytes, r.segmentBytes = 0, 0
	r.generation++
}

func (r *frameRenderer) load(path string) (image.Image, error) {
	r.mu.Lock()
	generation := r.generation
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
	if generation != r.generation {
		return img, nil
	}
	if item := r.files[path]; item != nil {
		r.order.MoveToFront(item)
		return item.Value.(cachedImage).image, nil
	}
	if r.files == nil {
		r.files = make(map[string]*list.Element)
	}
	bytes := config.Width * config.Height * 4
	limit := r.fileLimit
	if limit == 0 {
		limit = imageCacheLimit
	}
	if bytes > limit {
		return img, nil
	}
	r.files[path] = r.order.PushFront(cachedImage{path, img, bytes})
	r.bytes += bytes
	for r.bytes > limit && r.order.Len() > 1 {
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
	if !validFrameSize(frame.Width, frame.Height) {
		return nil, fmt.Errorf("invalid pet frame size %dx%d", frame.Width, frame.Height)
	}
	canvas, sprite := newSpriteCanvas(frame.Width, frame.Height)
	for start := 0; start < len(frame.Layers); {
		if frame.Layers[start].Dynamic {
			if err := r.drawLayer(canvas, frame.Layers[start]); err != nil {
				return nil, err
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
			return nil, err
		}
		if segment != nil {
			draw.Draw(canvas, segment.Bounds(), spriteContent(segment), segment.Bounds().Min, draw.Over)
		} else {
			for _, layer := range frame.Layers[start:end] {
				if err := r.drawLayer(canvas, layer); err != nil {
					return nil, err
				}
			}
		}
		start = end
	}
	r.mu.Lock()
	r.fullComposites++
	r.mu.Unlock()
	return sprite, nil
}

func (r *frameRenderer) drawLayer(canvas *image.RGBA, layer Layer) error {
	source, err := r.load(layer.Path)
	if err != nil {
		return &os.PathError{Op: "load pet layer", Path: layer.Path, Err: err}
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
		return nil
	}
	rect := image.Rect(int(math.Round(layer.X)), int(math.Round(layer.Y)), int(math.Round(layer.X+layer.Width)), int(math.Round(layer.Y+layer.Height)))
	draw.BiLinear.Scale(canvas, rect, source, bounds, draw.Over, options)
	return nil
}

func (r *frameRenderer) staticSegment(frame Frame, layers []Layer) (image.Image, error) {
	keyBytes, err := json.Marshal(struct {
		Width, Height int
		Revision      int
		Restricted    bool
		Layers        []Layer
	}{frame.Width, frame.Height, frame.AssetRevision, frame.AllowRestricted, layers})
	if err != nil {
		return nil, err
	}
	key := string(keyBytes)
	r.mu.Lock()
	generation := r.generation
	limit := r.segmentLimit
	if limit == 0 {
		limit = segmentCacheLimit
	}
	if entry := r.segments[key]; entry != nil {
		r.segmentOrder.MoveToFront(entry)
		img := entry.Value.(cachedSegment).image
		r.mu.Unlock()
		return img, nil
	}
	r.mu.Unlock()
	canvasBounds := image.Rect(0, 0, frame.Width, frame.Height)
	bounds := image.Rectangle{}
	for _, layer := range layers {
		source, err := r.load(layer.Path)
		if err != nil {
			return nil, &os.PathError{Op: "load pet layer", Path: layer.Path, Err: err}
		}
		var part image.Rectangle
		if layer.Centered {
			sin, cos := math.Sincos(layer.Rotation * math.Pi / 180)
			w, h := float64(source.Bounds().Dx())*math.Abs(layer.Scale), float64(source.Bounds().Dy())*math.Abs(layer.Scale)
			halfW, halfH := (math.Abs(cos)*w+math.Abs(sin)*h)/2, (math.Abs(sin)*w+math.Abs(cos)*h)/2
			part = image.Rect(int(math.Floor(layer.X-halfW))-1, int(math.Floor(layer.Y-halfH))-1,
				int(math.Ceil(layer.X+halfW))+1, int(math.Ceil(layer.Y+halfH))+1)
		} else {
			part = image.Rect(int(math.Round(layer.X)), int(math.Round(layer.Y)), int(math.Round(layer.X+layer.Width)), int(math.Round(layer.Y+layer.Height)))
		}
		bounds = bounds.Union(part.Intersect(canvasBounds))
	}
	if bounds.Empty() {
		return image.NewRGBA(image.Rectangle{}), nil
	}
	bytes := spriteStorageBytes(bounds)
	if bytes > limit {
		return nil, nil
	}
	canvas, img := newSpriteCanvasForBounds(bounds)
	for _, layer := range layers {
		if err := r.drawLayer(canvas, layer); err != nil {
			return nil, err
		}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if generation != r.generation {
		return img, nil
	}
	if entry := r.segments[key]; entry != nil {
		r.segmentOrder.MoveToFront(entry)
		return entry.Value.(cachedSegment).image, nil
	}
	if r.segments == nil {
		r.segments = make(map[string]*list.Element)
	}
	r.segments[key] = r.segmentOrder.PushFront(cachedSegment{key: key, image: img, bytes: bytes})
	r.segmentBytes += bytes
	for r.segmentBytes > limit {
		tail := r.segmentOrder.Back()
		old := tail.Value.(cachedSegment)
		delete(r.segments, old.key)
		r.segmentOrder.Remove(tail)
		r.segmentBytes -= old.bytes
	}
	return img, nil
}
