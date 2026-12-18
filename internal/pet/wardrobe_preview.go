package pet

import (
	"container/list"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"image"
	"math"
	"path/filepath"
	"slices"
	"sync"

	"golang.org/x/image/draw"
)

const wardrobeCacheLimit = 2 << 20

var wardrobeCompositeWorker sync.Mutex

type wardrobeCachedImage struct {
	key   string
	image *image.RGBA
	bytes int
}

type wardrobePreviewLayer struct {
	Path                string
	X, Y, Width, Height float64
	Centered, Dynamic   bool
	Scale, Rotation     float64
	Opacity             float64
}

func WardrobePreviewKey(frame Frame, width, height int, crop image.Rectangle) (string, error) {
	layers := make([]wardrobePreviewLayer, len(frame.Layers))
	for index, layer := range frame.Layers {
		opacity := 1.0
		if layer.Opacity != nil && *layer.Opacity < 1 {
			opacity = max(0, *layer.Opacity)
		}
		layers[index] = wardrobePreviewLayer{
			Path: layer.Path, X: layer.X, Y: layer.Y, Width: layer.Width, Height: layer.Height,
			Centered: layer.Centered, Dynamic: layer.Dynamic, Scale: layer.Scale, Rotation: layer.Rotation, Opacity: opacity,
		}
	}
	input, err := json.Marshal(struct {
		FrameWidth, FrameHeight int
		AssetRevision           int
		AllowRestricted         bool
		Layers                  []wardrobePreviewLayer
		Width, Height           int
		Crop                    image.Rectangle
	}{frame.Width, frame.Height, frame.AssetRevision, frame.AllowRestricted, layers, width, height, crop})
	if err != nil {
		return "", err
	}
	key := sha256.Sum256(input)
	return string(key[:]), nil
}

type WardrobeRenderer struct {
	mu         sync.Mutex
	worker     sync.Mutex
	renderer   frameRenderer
	allowed    map[string]bool
	revision   int
	restricted bool
	generation uint64
	cache      map[string]*list.Element
	order      list.List
	bytes      int
}

func (r *WardrobeRenderer) CacheUsage() (int, int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.bytes, wardrobeCacheLimit
}

func (r *WardrobeRenderer) Reset(files []string, revision int, restricted bool) {
	allowed := make(map[string]bool, len(files))
	for _, file := range files {
		if filepath.IsAbs(file) {
			allowed[filepath.Clean(file)] = true
		}
	}
	r.mu.Lock()
	r.allowed, r.revision, r.restricted = allowed, revision, restricted
	r.generation++
	r.cache = nil
	r.order.Init()
	r.bytes = 0
	r.mu.Unlock()
	r.renderer.invalidate()
}

func (r *WardrobeRenderer) Render(frame Frame, width, height int, crop image.Rectangle) (*image.RGBA, error) {
	if width < 1 || height < 1 || width > 1024 || height > 1024 || !validFrameSize(frame.Width, frame.Height) || len(frame.Layers) == 0 || len(frame.Layers) > 512 {
		return nil, errors.New("invalid wardrobe preview dimensions or layers")
	}
	key, err := WardrobePreviewKey(frame, width, height, crop)
	if err != nil {
		return nil, err
	}
	r.mu.Lock()
	generation := r.generation
	if frame.AssetRevision != r.revision || frame.AllowRestricted && !r.restricted {
		r.mu.Unlock()
		return nil, errors.New("wardrobe preview permissions changed")
	}
	for _, layer := range frame.Layers {
		if !r.allowed[filepath.Clean(layer.Path)] {
			r.mu.Unlock()
			return nil, errors.New("wardrobe preview resource is not authorized")
		}
	}
	if item := r.cache[key]; item != nil {
		r.order.MoveToFront(item)
		picture := item.Value.(wardrobeCachedImage).image
		r.mu.Unlock()
		return picture, nil
	}
	r.mu.Unlock()

	r.worker.Lock()
	defer r.worker.Unlock()
	wardrobeCompositeWorker.Lock()
	defer wardrobeCompositeWorker.Unlock()
	r.mu.Lock()
	stale := generation != r.generation
	r.mu.Unlock()
	if stale {
		return nil, errors.New("wardrobe preview superseded")
	}
	bounds := image.Rect(0, 0, frame.Width, frame.Height)
	if !crop.Empty() {
		bounds = bounds.Intersect(crop)
		if bounds.Empty() {
			return nil, errors.New("invalid wardrobe preview crop")
		}
	}
	scale := math.Min(float64(width)/float64(bounds.Dx()), float64(height)/float64(bounds.Dy()))
	scaledWidth, scaledHeight := max(1, int(math.Round(float64(bounds.Dx())*scale))), max(1, int(math.Round(float64(bounds.Dy())*scale)))
	reduced := frame
	reduced.Width, reduced.Height = scaledWidth, scaledHeight
	reduced.Layers = slices.Clone(frame.Layers)
	for index := range reduced.Layers {
		layer := &reduced.Layers[index]
		layer.X, layer.Y = (layer.X-float64(bounds.Min.X))*scale, (layer.Y-float64(bounds.Min.Y))*scale
		layer.Width, layer.Height = layer.Width*scale, layer.Height*scale
		if layer.Centered {
			layer.Scale *= scale
		}
	}
	r.renderer.fileLimit, r.renderer.segmentLimit = 512<<10, 512<<10
	picture, err := r.renderer.render(reduced)
	if err != nil {
		return nil, err
	}
	result := image.NewRGBA(image.Rect(0, 0, width, height))
	left, top := (width-scaledWidth)/2, height-scaledHeight
	if !crop.Empty() {
		top /= 2
	}
	draw.Draw(result, image.Rect(left, top, left+scaledWidth, top+scaledHeight), spriteContent(picture), picture.Bounds().Min, draw.Over)
	r.mu.Lock()
	defer r.mu.Unlock()
	if generation != r.generation {
		r.renderer.invalidate()
		return nil, errors.New("wardrobe preview superseded")
	}
	if r.cache == nil {
		r.cache = make(map[string]*list.Element)
	}
	if item := r.cache[key]; item != nil {
		r.order.MoveToFront(item)
		return item.Value.(wardrobeCachedImage).image, nil
	}
	bytes := width * height * 4
	r.cache[key] = r.order.PushFront(wardrobeCachedImage{key: key, image: result, bytes: bytes})
	r.bytes += bytes
	for r.bytes > wardrobeCacheLimit {
		tail := r.order.Back()
		entry := tail.Value.(wardrobeCachedImage)
		delete(r.cache, entry.key)
		r.order.Remove(tail)
		r.bytes -= entry.bytes
	}
	return result, nil
}
