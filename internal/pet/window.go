package pet

import (
	"errors"
	"fmt"
	"image"
	"math"
	"os"
	"slices"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	"golang.org/x/image/draw"
	"golang.org/x/image/math/f64"
)

// Options configures the initial native pet window. New must run on the UI thread.
type Options struct {
	Image             image.Image
	Width, Height     int
	X, Y              int
	Title             string
	Hidden            bool
	AlwaysOnTop       bool
	Interaction       InteractionRules
	Peers             func() []*Window
	OnPointer         func(string, Pointer)
	OnTouch           func(string, bool)
	OnRightClick      func()
	OnRendered        func(string)
	OnRenderError     func(error, int)
	OnRenderRecovered func(int)
	OnRenderPanic     func()
	OnHit             func(Hit)
	OnAnchors         func(Anchors)
	OnScroll          func(int, mygo.Rectangle)
}

type Window struct {
	native            *mygo.Window
	bitmap            *ui.Bitmap
	bitmapImage       image.Image
	image             image.Image
	fade              *spriteFade
	renderer          frameRenderer
	pendingFrames     chan Frame
	closed            chan struct{}
	lastImage         image.Image
	lastImageFrame    Frame
	mirror, hidden    bool
	cover             bool
	width, height     int
	input             InputPolicy
	interaction       InteractionRules
	peers             func() []*Window
	onPointer         func(string, Pointer)
	onTouch           func(string, bool)
	gesture           *dragGesture
	clickTimer        *time.Timer
	clickPart         string
	onRightClick      func()
	onRendered        func(string)
	onRenderError     func(error, int)
	onRenderRecovered func(int)
	onRenderPanic     func()
	rendered          bool
	lastHideToken     string
	onHit             func(Hit)
	onAnchors         func(Anchors)
	onScroll          func(int, mygo.Rectangle)
	lastHit           Hit
	lastAnchors       Anchors
	lastRegion        []mygo.Rectangle
	frame             Frame
	edgeMotion        SpriteMotion
	localPeek         *edgePeek
	peekTimer         *time.Timer
	resize            *wheelResize
	lastWheel         time.Time
}

type spriteFade struct {
	image  image.Image
	bitmap *ui.Bitmap
	start  time.Time
}

type Pointer struct {
	X, Y     float64
	U, V     float64
	ScreenX  int
	ScreenY  int
	Pose     string
	OnSprite bool
	Canceled bool
	Local    bool
	Distance float64
	Bounds   *mygo.Rectangle
	Restore  *mygo.Rectangle
	Visible  *mygo.Rectangle
	Side     string
	Event    string
}

func New(opts Options) (*Window, error) {
	if opts.Width <= 0 || opts.Height <= 0 {
		return nil, errors.New("pet window dimensions must be positive")
	}
	p := &Window{
		image: opts.Image, width: opts.Width, height: opts.Height,
		interaction: opts.Interaction, peers: opts.Peers, onPointer: opts.OnPointer, onTouch: opts.OnTouch,
		onRightClick: opts.OnRightClick, onRendered: opts.OnRendered, onRenderError: opts.OnRenderError, onRenderRecovered: opts.OnRenderRecovered, onRenderPanic: opts.OnRenderPanic, onHit: opts.OnHit, onAnchors: opts.OnAnchors, onScroll: opts.OnScroll,
		pendingFrames: make(chan Frame, 1), closed: make(chan struct{}),
	}
	if opts.Image != nil {
		p.bitmap = ui.NewBitmap(opts.Image)
		p.bitmapImage = opts.Image
	}
	p.native = mygo.NewWindow(mygo.WindowOptions{
		Title: opts.Title, Width: opts.Width, Height: opts.Height, X: opts.X, Y: opts.Y,
		Hidden: opts.Hidden, Frameless: true, Transparent: true, AlwaysOnTop: opts.AlwaysOnTop,
		SkipTaskbar: true, DisableResize: true, DisableShadow: true, Content: ui.View(p.view),
	})
	p.refreshInputRegion()
	p.native.OnResize(func() {
		p.width, p.height = p.native.Size()
		p.refreshInputRegion()
	})
	p.native.OnHide(p.cancelInput)
	p.native.OnBlur(p.cancelInput)
	p.native.OnClosed(func() {
		p.cancelClick()
		p.stopPeekTimer()
		p.cancelResize()
		close(p.closed)
	})
	go p.renderFrames()
	return p, nil
}

func (p *Window) Native() *mygo.Window { return p.native }

type ImageMemory struct {
	CacheBytes  int `json:"cacheBytes"`
	CacheLimit  int `json:"cacheLimit"`
	CacheImages int `json:"cacheImages"`
	FrameBytes  int `json:"frameBytes"`
}

// ImageMemory is called on the UI thread. Byte counts are RGBA pixel estimates.
func (p *Window) ImageMemory() ImageMemory {
	p.renderer.mu.Lock()
	stats := ImageMemory{CacheBytes: p.renderer.bytes, CacheImages: p.renderer.order.Len(), CacheLimit: imageCacheLimit}
	p.renderer.mu.Unlock()
	if p.image != nil {
		bounds := p.image.Bounds()
		stats.FrameBytes = bounds.Dx() * bounds.Dy() * 4
	}
	return stats
}

// SubmitFrame is called by the ordered sidecar dispatcher.
func (p *Window) SubmitFrame(frame Frame) {
	select {
	case <-p.pendingFrames:
	default:
	}
	p.pendingFrames <- frame
}

func (p *Window) PreloadImages(paths []string) error {
	for _, path := range paths {
		select {
		case <-p.closed:
			return errors.New("pet window closed during image preload")
		default:
		}
		if _, err := p.renderer.load(path); err != nil {
			return err
		}
	}
	return nil
}

func (p *Window) renderFrames() {
	defer func() {
		if recovered := recover(); recovered != nil {
			if p.onRenderPanic != nil {
				p.onRenderPanic()
			}
			panic(recovered)
		}
	}()
	var previousError string
	var lastReport time.Time
	var repeated int
	for {
		select {
		case frame := <-p.pendingFrames:
			if err := p.renderFrame(frame); err != nil {
				repeated++
				if p.onRenderError == nil {
					fmt.Fprintf(os.Stderr, "Desket native frame: %v\n", err)
				} else if err.Error() != previousError || time.Since(lastReport) >= 10*time.Second {
					p.onRenderError(err, repeated)
					previousError, lastReport, repeated = err.Error(), time.Now(), 0
				}
			} else if previousError != "" {
				if p.onRenderRecovered != nil {
					p.onRenderRecovered(repeated)
				}
				previousError, repeated = "", 0
			}
		case <-p.closed:
			return
		}
	}
}

func (p *Window) renderFrame(frame Frame) error {
	img := p.lastImage
	if img == nil || !frame.sameImage(p.lastImageFrame) {
		var err error
		img, err = p.renderer.render(frame)
		if err != nil {
			return err
		}
		p.lastImage, p.lastImageFrame = img, frame
	}
	mygo.RunOnMain(func() {
		if p.native.IsDestroyed() {
			return
		}
		previous := p.frame
		canFade := !frame.Hidden && !frame.Cover && frame.Peek == nil && p.localPeek == nil &&
			frame.AssetRevision == previous.AssetRevision && (frame.AllowRestricted || !previous.AllowRestricted)
		if !canFade {
			p.fade = nil
		} else if p.rendered && p.bitmap != nil && p.image != img && frame.TransitionKey != previous.TransitionKey &&
			!p.hidden && !p.cover && previous.Peek == nil {
			p.fade = &spriteFade{image: p.image, bitmap: p.bitmap, start: time.Now()}
			p.bitmap = ui.NewBitmap(img)
			p.bitmapImage = img
		}
		p.image, p.mirror, p.hidden, p.cover = img, frame.Mirror, frame.Hidden, frame.Cover
		p.frame = frame
		if p.bitmap == nil {
			p.bitmap = ui.NewBitmap(img)
			p.bitmapImage = img
		}
		p.refreshInputRegion()
		p.native.Invalidate()
		if !p.rendered && !frame.Hidden && len(frame.Layers) > 0 {
			p.rendered = true
			if p.onRendered != nil {
				p.onRendered("")
			}
		}
		if p.onRendered != nil && frame.Hidden && frame.HideToken != "" && frame.HideToken != p.lastHideToken {
			p.lastHideToken = frame.HideToken
			p.onRendered(frame.HideToken)
		}
	})
	return nil
}

func (p *Window) SetInputPolicy(policy InputPolicy) {
	mygo.RunOnMain(func() {
		previous := p.input
		p.input = policy
		if policy.Ignore || policy.InteractionLocked || policy.LockPosition && !previous.LockPosition {
			p.cancelInput()
		}
		if policy.BodyBlocked {
			p.cancelClick()
		}
		if p.localPeek != nil && (policy.Ignore || policy.Sleeping || !policy.AllowPeek) {
			p.restoreLocalPeek()
		}
		if policy.Ignore != previous.Ignore {
			p.native.SetIgnoreMouseEvents(policy.Ignore)
		}
	})
}

// DraggingLocally is read from the window's move callback on the UI thread.
func (p *Window) DraggingLocally() bool {
	return p.gesture != nil && p.gesture.direct || p.resize != nil || p.localPeek != nil
}

func (p *Window) refreshInputRegion() {
	if p.image == nil || p.hidden {
		p.setInputRegion([]mygo.Rectangle{})
		return
	}
	picture, x, y, width, height, mirror := p.placement()
	if p.bitmapImage != picture {
		p.bitmap.Update(picture)
		p.bitmapImage = picture
	}
	p.setInputRegion(inputRegionAt(picture, p.width, p.height, x, y, width, height, mirror))
	if p.onHit != nil {
		hit := sampleHit(p.image, p.width, p.height, p.frame)
		if hit != p.lastHit {
			p.lastHit = hit
			p.onHit(hit)
		}
	}
	if p.onAnchors != nil && p.effectivePeek() == nil && p.frame.Pose != "" {
		anchors := projectAnchors(p.image.Bounds(), p.width, p.height, p.frame)
		if !anchors.equal(p.lastAnchors) {
			p.lastAnchors = anchors
			p.onAnchors(anchors)
		}
	}
}

func (p *Window) setInputRegion(region []mygo.Rectangle) {
	if p.lastRegion == nil || !slices.Equal(p.lastRegion, region) {
		p.native.SetInputRegion(region)
		p.lastRegion = region
	}
}

func (p *Window) view(c *ui.Context) {
	theme := *c.Theme()
	theme.Background = ui.Color{}
	c.SetTheme(&theme)
	element := ui.Box(c).Fill().Background(ui.Color{})
	element.HandleInput(func(event ui.InputEvent) bool {
		if event.Button == 0 && p.onPointer != nil {
			switch {
			case event.Kind == ui.InputPointerDown:
				p.press(p.pointer(event))
				return true
			case event.Kind == ui.InputPointerMove && p.gesture != nil:
				point := mygo.Screen.CursorScreenPoint()
				p.movePointer(Pointer{ScreenX: point.X, ScreenY: point.Y})
				return true
			case event.Kind == ui.InputPointerUp:
				p.release(p.pointer(event))
				return true
			}
		}
		if event.Kind != ui.InputScroll || event.DY == 0 || p.onScroll == nil {
			return false
		}
		delta := -15
		if event.DY < 0 {
			delta = 15
		}
		p.scroll(delta)
		return true
	})
	if p.cover && !p.hidden {
		element.Background(ui.RGB(37, 51, 70))
	}
	element.Children(func() {
		if p.image == nil || p.hidden || p.cover {
			return
		}
		peek := p.effectivePeek() != nil
		opacity := float32(1)
		if fade := p.fade; fade != nil {
			const duration = 150 * time.Millisecond
			progress := float32(time.Since(fade.start)) / float32(duration)
			if progress >= 1 || peek || c.Preferences().ReduceMotion {
				p.fade = nil
			} else {
				opacity = progress
				p.drawSprite(c, fade.image, fade.bitmap, false, 1-progress*progress*progress)
				c.AnimationFrame()
			}
		}
		p.drawSprite(c, p.image, p.bitmap, peek, opacity)
	})
	if element.RightClicked() && p.onRightClick != nil {
		p.onRightClick()
	}
}

func (p *Window) drawSprite(c *ui.Context, picture image.Image, bitmap *ui.Bitmap, peek bool, opacity float32) {
	x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, p.spriteMotion())
	if peek {
		x, y, width, height = 0, 0, float64(p.width), float64(p.height)
	}
	sprite := ui.Image(c, bitmap).Absolute().Left(float32(x)).Top(float32(y)).
		Size(float32(width), float32(height)).Fit(ui.FillBox).Opacity(opacity).PassThrough()
	if p.mirror && !peek {
		sprite.TransformOrigin(.5, .5).Scale(-1, 1)
	}
}

func (p *Window) press(point Pointer) {
	if p.input.Ignore || p.input.InteractionLocked || p.gesture != nil {
		return
	}
	p.finishResize()
	d := &dragGesture{start: point, bodyPress: point.OnSprite && !p.input.BodyBlocked, edge: edgeDrag{pose: point.Pose, lift: point.ScreenY}}
	d.direct = (p.input.DirectDrag || p.localPeek != nil) && p.frame.Peek == nil && p.lastHit.Pose != ""
	if d.direct {
		d.initial = p.native.Bounds()
		if p.localPeek != nil {
			d.peekStart = &point
		}
		if grip, ok := p.lastAnchors.Points["grip"]; ok {
			d.grip = Point{X: point.X - grip.X, Y: point.Y - grip.Y}
		}
	}
	p.gesture = d
	point.Local = d.direct
	p.onPointer("press", point)
}

func (p *Window) movePointer(point Pointer) {
	d := p.gesture
	if d == nil {
		return
	}
	d.track(point)
	if !d.direct || d.distance < dragThreshold || p.input.LockPosition {
		return
	}
	if !d.active {
		d.active = true
		p.cancelClick()
		p.onPointer("drag", point)
	}
	p.moveLocalDrag(d, point)
}

func (p *Window) release(point Pointer) {
	d := p.gesture
	if d == nil {
		return
	}
	if !point.Canceled {
		p.movePointer(point)
	}
	if peek := p.localPeek; !point.Canceled && peek != nil && peek.grab != nil &&
		peek.inwardDistance(peek.grab.point, point) >= dragThreshold {
		p.restoreLocalPeek()
	}
	p.gesture = nil
	point.Local, point.Distance = d.direct, d.distance
	if d.direct {
		bounds := p.native.Bounds()
		point.Bounds = &bounds
		point.Event, point.Pose = d.edge.event, d.edge.pose
	}
	p.edgeMotion = SpriteMotion{}
	if p.localPeek != nil {
		p.localPeek.endGrab()
	}
	p.refreshInputRegion()
	p.native.Invalidate()
	p.onPointer("release", point)
	if point.Canceled || d.distance >= dragThreshold || !d.bodyPress || !point.OnSprite || p.input.BodyBlocked {
		p.cancelClick()
		return
	}
	if part := p.interaction.partAt(point.U, point.V, p.frame.ContentTop, point.Pose); part != "" {
		p.click(part)
	}
}

func (p *Window) cancelInput() {
	p.cancelClick()
	if p.gesture != nil {
		p.release(Pointer{Canceled: true})
	}
}

func (p *Window) cancelClick() {
	if p.clickTimer != nil {
		p.clickTimer.Stop()
		p.clickTimer = nil
	}
	p.clickPart = ""
}

const doubleClickInterval = 160 * time.Millisecond

func (p *Window) click(part string) {
	if p.onTouch == nil {
		return
	}
	if p.clickTimer != nil {
		prev := p.clickPart
		p.cancelClick()
		if prev == part {
			p.onTouch(part, true)
			return
		}
		if prev != "" {
			p.onTouch(prev, false)
		}
	}
	p.clickPart = part
	var timer *time.Timer
	timer = time.AfterFunc(doubleClickInterval, func() {
		mygo.RunOnMain(func() {
			if p.clickTimer == timer {
				p.clickTimer = nil
				p.clickPart = ""
				p.onTouch(part, false)
			}
		})
	})
	p.clickTimer = timer
}

func (p *Window) pointer(event ui.InputEvent) Pointer {
	point := mygo.Screen.CursorScreenPoint()
	result := Pointer{X: float64(event.X), Y: float64(event.Y), ScreenX: point.X, ScreenY: point.Y, Pose: p.frame.Pose, Canceled: event.Canceled}
	if p.image != nil && !p.hidden && !p.cover && p.effectivePeek() == nil {
		result.U, result.V, result.OnSprite = spritePoint(p.image, p.width, p.height, result.X, result.Y, p.mirror, p.spriteMotion())
	}
	return result
}

func spritePoint(img image.Image, width, height int, x, y float64, mirror bool, motion SpriteMotion) (u, v float64, opaque bool) {
	bounds := img.Bounds()
	left, top, drawnWidth, drawnHeight := displaySpriteRect(bounds, width, height, motion)
	u, v = (x-left)/drawnWidth, (y-top)/drawnHeight
	if u < 0 || u >= 1 || v < 0 || v >= 1 {
		return u, v, false
	}
	sx := int(u * float64(bounds.Dx()))
	if mirror {
		u, sx = 1-u, bounds.Dx()-1-sx
	}
	return u, v, alphaAt(img, bounds.Min.X+sx, bounds.Min.Y+int(v*float64(bounds.Dy()))) > 20*257
}

func alphaAt(img image.Image, x, y int) uint32 {
	switch img := img.(type) {
	case *image.RGBA:
		return uint32(img.Pix[img.PixOffset(x, y)+3]) * 257
	case *image.NRGBA:
		return uint32(img.Pix[img.PixOffset(x, y)+3]) * 257
	default:
		_, _, _, alpha := img.At(x, y).RGBA()
		return alpha
	}
}

func (p *Window) placement() (image.Image, float64, float64, float64, float64, bool) {
	if p.effectivePeek() == nil {
		x, y, width, height := displaySpriteRect(p.image.Bounds(), p.width, p.height, p.spriteMotion())
		return p.image, x, y, width, height, p.mirror
	}
	return drawPeek(p.image, p.width, p.height, *p.effectivePeek(), p.mirror), 0, 0, float64(p.width), float64(p.height), false
}

func displaySpriteRect(bounds image.Rectangle, width, height int, motion SpriteMotion) (x, y, w, h float64) {
	x, y, w, h = spriteRect(bounds, width, height)
	scale, breath := motion.Scale, motion.Breath
	if scale <= 0 {
		scale = 1
	}
	if breath <= 0 {
		breath = 1
	}
	nextW := w * scale * (1 - min(.9, max(0, motion.SquashX)))
	nextH := h * scale * breath * (1 - min(.9, max(0, motion.SquashY)))
	x += (w-nextW)/2 + motion.X
	y += h - nextH + motion.Y
	if motion.SquashX > 0 {
		shift := (w*scale - nextW) / 2
		if motion.Right {
			x += shift
		} else {
			x -= shift
		}
	}
	if motion.SquashY > 0 && !motion.Bottom {
		y -= h*scale*breath - nextH
	}
	return x, y, nextW, nextH
}

func drawPeek(source image.Image, width, height int, peek Peek, mirrored bool) image.Image {
	output := image.NewRGBA(image.Rect(0, 0, width, height))
	clip := image.Rect(int(math.Floor(peek.Clip.X)), int(math.Floor(peek.Clip.Y)),
		int(math.Ceil(peek.Clip.X+peek.Clip.Width)), int(math.Ceil(peek.Clip.Y+peek.Clip.Height))).Intersect(output.Bounds())
	if clip.Empty() {
		return output
	}
	bounds := source.Bounds()
	x, y, w, h := spriteRect(bounds, width, height)
	sx, sy := w/float64(bounds.Dx()), h/float64(bounds.Dy())
	if mirrored {
		x, sx = x+w, -sx
	}
	x -= sx*float64(bounds.Min.X) + peek.PX
	y -= sy*float64(bounds.Min.Y) + peek.PY
	flip := 1.0
	if peek.FlipX {
		flip = -1
	}
	sin, cos := math.Sincos(peek.Angle)
	transform := f64.Aff3{
		cos * flip * sx, -sin * sy, peek.TX + cos*flip*x - sin*y,
		sin * flip * sx, cos * sy, peek.TY + sin*flip*x + cos*y,
	}
	draw.BiLinear.Transform(output.SubImage(clip).(*image.RGBA), transform, source, bounds, draw.Over, nil)
	return output
}

func spriteRect(bounds image.Rectangle, width, height int) (x, y, w, h float64) {
	const (
		stageSide   = 8
		stageTop    = 64
		stageBottom = 51
	)
	stageWidth := float64(max(1, width-2*stageSide))
	stageHeight := float64(max(1, height-stageTop-stageBottom))
	scale := math.Min(stageWidth/float64(bounds.Dx()), stageHeight/float64(bounds.Dy()))
	w, h = float64(bounds.Dx())*scale, float64(bounds.Dy())*scale
	return (float64(width) - w) / 2, stageTop + stageHeight - h, w, h
}

func inputRegion(img image.Image, width, height int, mirror bool) []mygo.Rectangle {
	x, y, w, h := spriteRect(img.Bounds(), width, height)
	return inputRegionAt(img, width, height, x, y, w, h, mirror)
}

func inputRegionAt(img image.Image, width, height int, offsetX, offsetY, drawnWidth, drawnHeight float64, mirror bool) []mygo.Rectangle {
	b := img.Bounds()
	scaleX, scaleY := drawnWidth/float64(b.Dx()), drawnHeight/float64(b.Dy())
	rects := make([]mygo.Rectangle, 0, min(height, 64))
	firstX, lastX := max(0, int(offsetX)), min(width, int(math.Ceil(offsetX+drawnWidth)))
	firstY, lastY := max(0, int(offsetY)), min(height, int(math.Ceil(offsetY+drawnHeight)))
	if firstX >= lastX || firstY >= lastY {
		return rects
	}
	sourceX := make([]int, lastX-firstX)
	for i := range sourceX {
		dx := float64(firstX+i) + .5 - offsetX
		sx := int(dx / scaleX)
		if dx < 0 || sx >= b.Dx() {
			sourceX[i] = -1
			continue
		}
		if mirror {
			sx = b.Dx() - 1 - sx
		}
		sourceX[i] = sx
	}
	row := make([]mygo.Rectangle, 0, 8)
	previousStart, previousCount := 0, 0
	for y := firstY; y < lastY; y++ {
		sy := int((float64(y) + 0.5 - offsetY) / scaleY)
		if float64(y)+0.5 < offsetY || sy < 0 || sy >= b.Dy() {
			continue
		}
		row = row[:0]
		start := -1
		for x := firstX; x <= lastX; x++ {
			visible := false
			if x < lastX && sourceX[x-firstX] >= 0 {
				visible = alphaAt(img, b.Min.X+sourceX[x-firstX], b.Min.Y+sy) > 20*257
			}
			if visible && start < 0 {
				start = x
			}
			if !visible && start >= 0 {
				row = append(row, mygo.Rectangle{X: start, Y: y, Width: x - start, Height: 1})
				start = -1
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
