package pet

import (
	"errors"
	"fmt"
	"image"
	"math"
	"os"
	"runtime"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

// Options configures the initial native pet window. New must run on the UI thread.
type Options struct {
	Image                  image.Image
	Width, Height          int
	X, Y                   int
	Title                  string
	Hidden                 bool
	AlwaysOnTop            bool
	Interaction            InteractionRules
	Peers                  func() []*Window
	OnPointer              func(string, Pointer)
	OnTouch                func(string, bool)
	OnRightClick           func()
	OnRendered             func(string)
	OnDialogueDrawn        func(string, int, string)
	OnSilentReaction       func(string)
	OnPlaybackResync       func()
	OnStageFinished        func(string)
	OnPreparationFinished  func(string, bool, string)
	OnPresentationFinished func(string, bool, string)
	OnRenderError          func(error, int)
	OnRenderRecovered      func(int)
	OnRenderPanic          func()
	OnHit                  func(Hit)
	OnAnchors              func(Anchors)
	OnScroll               func(int, mygo.Rectangle)
}

type Window struct {
	native                 *mygo.Window
	bitmap                 *ui.Bitmap
	bitmapImage            image.Image
	image                  image.Image
	wardrobeImage          image.Image
	wardrobeBitmap         *ui.Bitmap
	wardrobeGeneration     uint64
	wardrobeHolding        bool
	faceImages             [8]image.Image
	faceBitmaps            [8]*ui.Bitmap
	faceParts              [8][]spritePart
	partBitmaps            map[image.Image]*ui.Bitmap
	faceIndex              int
	fade                   *spriteFade
	renderer               frameRenderer
	pendingMu              sync.Mutex
	playbackMu             sync.Mutex
	playbackGeneration     string
	playbackSeq            uint64
	playbackBase           *Frame
	playbackBaseSeq        uint64
	playbackResyncing      bool
	onPlaybackResync       func()
	onStageFinished        func(string)
	onPreparationFinished  func(string, bool, string)
	onPresentationFinished func(string, bool, string)
	pendingPresentation    string
	pendingFrames          []playbackUpdate
	frameReady             chan struct{}
	frameSpace             chan struct{}
	drawReady              chan struct{}
	closed                 chan struct{}
	drawGeneration         uint64
	pendingDraw            drawnSprite
	lastImage              image.Image
	lastImageFrame         Frame
	lastFaceImages         [8]image.Image
	lastFaceFrames         [8]Frame
	lastParts              [8][]image.Image
	preparedSprites        map[string]preparedSprite
	nextVariantGen         uint64
	appliedVariantGen      uint64
	mirror, hidden         bool
	cover                  bool
	width, height          int
	input                  InputPolicy
	interaction            InteractionRules
	peers                  func() []*Window
	onPointer              func(string, Pointer)
	onTouch                func(string, bool)
	gesture                *dragGesture
	clickTimer             *time.Timer
	clickPart              string
	onRightClick           func()
	onRendered             func(string)
	onDialogueDrawn        func(string, int, string)
	onSilentReaction       func(string)
	lastDialogue           dialogueReceipt
	silentReaction         visibleReaction
	stage                  nativeStage
	onRenderError          func(error, int)
	onRenderRecovered      func(int)
	onRenderPanic          func()
	rendered               bool
	lastHideToken          string
	onHit                  func(Hit)
	onAnchors              func(Anchors)
	onScroll               func(int, mygo.Rectangle)
	lastHit                Hit
	lastAnchors            Anchors
	lastRegion             []mygo.Rectangle
	frame                  Frame
	playbackActive         bool
	player                 motionPlayer
	sampledMotion          SpriteMotion
	regionImage            image.Image
	contours               map[image.Image]*alphaContour
	regionGeometry         [5]uint64
	regionValid            bool
	edgeMotion             SpriteMotion
	localPeek              *edgePeek
	menuEmerge             *emergePlayer
	menuPeek               *Peek
	menuEmergeDone         bool
	peekTimer              *time.Timer
	peekEpoch              uint64
	peekRegion             *peekRegionCache
	dockSide               string
	dockTension            float64
	dockArea               mygo.Rectangle
	popSpring              *popSpring
	reduceMotion           bool
	resize                 *wheelResize
	lastWheel              time.Time
}

// Draw callbacks can run repeatedly in one paint. The latest sample is
// committed on the UI event loop after the callback has returned.
type drawnSprite struct {
	generation uint64
	motion     SpriteMotion
	faceIndex  int
}

type spriteFade struct {
	image  image.Image
	bitmap *ui.Bitmap
	start  time.Time
}

type spritePart struct {
	image  image.Image
	bitmap *ui.Bitmap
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
		playbackActive: true,
		interaction:    opts.Interaction, peers: opts.Peers, onPointer: opts.OnPointer, onTouch: opts.OnTouch,
		onRightClick: opts.OnRightClick, onRendered: opts.OnRendered, onRenderError: opts.OnRenderError, onRenderRecovered: opts.OnRenderRecovered, onRenderPanic: opts.OnRenderPanic, onHit: opts.OnHit, onAnchors: opts.OnAnchors, onScroll: opts.OnScroll,
		onDialogueDrawn: opts.OnDialogueDrawn, onSilentReaction: opts.OnSilentReaction,
		onPlaybackResync:       opts.OnPlaybackResync,
		onStageFinished:        opts.OnStageFinished,
		onPreparationFinished:  opts.OnPreparationFinished,
		onPresentationFinished: opts.OnPresentationFinished,
		frameReady:             make(chan struct{}, 1), frameSpace: make(chan struct{}, 1), drawReady: make(chan struct{}, 1), closed: make(chan struct{}),
	}
	if opts.Image != nil {
		p.bitmap = ui.NewBitmap(bitmapSource(opts.Image))
		p.bitmapImage = opts.Image
	}
	p.native = mygo.NewWindow(mygo.WindowOptions{
		Title: opts.Title, Width: opts.Width, Height: opts.Height, X: opts.X, Y: opts.Y,
		Hidden: opts.Hidden, Frameless: true, Transparent: true, AlwaysOnTop: opts.AlwaysOnTop,
		SkipTaskbar: true, DisableResize: true, DisableShadow: true, Content: ui.View(p.view),
	})
	p.refreshInputRegion()
	p.native.OnResize(p.refreshInputRegion)
	p.native.OnHide(func() {
		p.endWardrobePreview()
		p.drawGeneration++
		p.silentReaction.pause(time.Now())
		p.stage.pause(time.Now())
		p.cancelInput()
	})
	p.native.OnBlur(p.cancelInput)
	p.native.OnClosed(func() {
		p.cancelClick()
		p.stopPeekTimer()
		p.cancelResize()
		close(p.closed)
	})
	go p.renderFrames()
	go p.commitDraws()
	return p, nil
}

func (p *Window) commitDraws() {
	for {
		select {
		case <-p.drawReady:
			mygo.RunOnMain(func() {
				drawn := p.pendingDraw
				if p.native.IsDestroyed() || drawn.generation != p.drawGeneration || !p.playbackActive || p.hidden {
					return
				}
				p.sampledMotion, p.faceIndex = drawn.motion, drawn.faceIndex
				if p.localPeek == nil && p.menuEmerge != nil && p.frame.Peek != nil {
					peek, done := p.menuEmerge.sample(*p.frame.Peek, time.Now())
					p.menuPeek, p.menuEmergeDone = &peek, done
					p.refreshInputRegion()
				}
				p.refreshAnimatedInputRegion()
				p.commitReceipts(time.Now())
				if p.pendingPresentation != "" && p.native.IsVisible() && !p.native.IsMinimized() {
					token := p.pendingPresentation
					p.pendingPresentation = ""
					if p.onPresentationFinished != nil {
						p.onPresentationFinished(token, true, "")
					}
				}
			})
		case <-p.closed:
			return
		}
	}
}

func (p *Window) commitReceipts(now time.Time) {
	animation := p.frame.NativeAnimation
	if animation == nil {
		p.silentReaction.draw("", 0, false, now)
		return
	}
	visible := p.playbackActive && !p.hidden && !p.cover && p.effectivePeek() == nil && !animation.Dragging && p.native.IsVisible() && !p.native.IsMinimized()
	stageVisible := visible && (p.gesture == nil || !p.gesture.active)
	if token := p.stage.draw(stageVisible, now); token != "" && p.onStageFinished != nil {
		p.onStageFinished(token)
	}
	visible = visible && p.gesture == nil
	if visible && animation.DialogueID != "" {
		receipt := dialogueReceipt{ID: animation.DialogueID, Version: animation.DialogueVersion, Emotion: animation.DialogueEmotion}
		if receipt != p.lastDialogue {
			p.lastDialogue = receipt
			if p.onDialogueDrawn != nil {
				p.onDialogueDrawn(receipt.ID, receipt.Version, receipt.Emotion)
			}
		}
	}
	hold := time.Duration(max(0, animation.SilentHoldMS) * float64(time.Millisecond))
	if token := p.silentReaction.draw(animation.SilentToken, hold, visible && animation.SilentVisible, now); token != "" && p.onSilentReaction != nil {
		p.onSilentReaction(token)
	}
}

func (p *Window) Native() *mygo.Window { return p.native }

type ImageMemory struct {
	CacheBytes        int    `json:"cacheBytes"`
	CacheLimit        int    `json:"cacheLimit"`
	CacheImages       int    `json:"cacheImages"`
	FrameBytes        int    `json:"frameBytes"`
	VariantBytes      int    `json:"variantBytes"`
	SegmentBytes      int    `json:"segmentBytes"`
	SegmentLimit      int    `json:"segmentLimit"`
	SegmentImages     int    `json:"segmentImages"`
	TransitionBytes   int    `json:"transitionBytes"`
	ContourBytes      int    `json:"contourBytes"`
	FullComposites    uint64 `json:"fullComposites"`
	PartialComposites uint64 `json:"partialComposites"`
	PartialPixels     uint64 `json:"partialPixels"`
	ActiveLayerBytes  int    `json:"activeLayerBytes"`
	ActiveLayerImages int    `json:"activeLayerImages"`
}

// ImageMemory is called on the UI thread. Byte counts are RGBA pixel estimates.
func (p *Window) ImageMemory() ImageMemory {
	p.renderer.mu.Lock()
	stats := ImageMemory{CacheBytes: p.renderer.bytes, CacheImages: p.renderer.order.Len(), CacheLimit: imageCacheLimit,
		SegmentBytes: p.renderer.segmentBytes, SegmentImages: p.renderer.segmentOrder.Len(), SegmentLimit: segmentCacheLimit,
		FullComposites: p.renderer.fullComposites, PartialComposites: p.renderer.partialComposites, PartialPixels: p.renderer.partialPixels}
	p.renderer.mu.Unlock()
	if p.image != nil {
		stats.FrameBytes = spriteImageBytes(p.image)
	}
	seen := map[image.Image]bool{p.image: true}
	for _, img := range p.faceImages {
		if img == nil || seen[img] {
			continue
		}
		seen[img] = true
		stats.VariantBytes += spriteImageBytes(img)
	}
	if p.fade != nil && !seen[p.fade.image] {
		stats.TransitionBytes = spriteImageBytes(p.fade.image)
	}
	for _, contour := range p.contours {
		if contour == nil {
			continue
		}
		stats.ContourBytes += cap(contour.rows) * 24
		for _, row := range contour.rows {
			stats.ContourBytes += cap(row) * 16
		}
	}
	for img := range p.partBitmaps {
		stats.ActiveLayerImages++
		stats.ActiveLayerBytes += spriteImageBytes(img)
	}
	return stats
}

func (p *Window) PreloadImages(paths []string) error {
	if len(paths) == 0 {
		return nil
	}
	unique := make([]string, 0, len(paths))
	seen := make(map[string]struct{}, len(paths))
	for _, path := range paths {
		if _, ok := seen[path]; ok {
			continue
		}
		seen[path] = struct{}{}
		unique = append(unique, path)
	}
	if len(unique) == 1 {
		select {
		case <-p.closed:
			return errors.New("pet window closed during image preload")
		default:
		}
		_, err := p.renderer.load(unique[0])
		return err
	}
	workers := min(len(unique), max(2, runtime.NumCPU()))
	var next atomic.Int64
	var firstErr error
	var errOnce sync.Once
	stop := make(chan struct{})
	setErr := func(err error) {
		errOnce.Do(func() {
			firstErr = err
			close(stop)
		})
	}
	var wg sync.WaitGroup
	wg.Add(workers)
	for range workers {
		go func() {
			defer wg.Done()
			for {
				select {
				case <-p.closed:
					setErr(errors.New("pet window closed during image preload"))
					return
				case <-stop:
					return
				default:
				}
				index := int(next.Add(1) - 1)
				if index >= len(unique) {
					return
				}
				if _, err := p.renderer.load(unique[index]); err != nil {
					setErr(err)
					return
				}
			}
		}()
	}
	wg.Wait()
	return firstErr
}

type pendingVariants struct {
	gen           uint64
	frame         Frame
	variants      [8]image.Image
	variantFrames [8]Frame
	parts         [8][]image.Image
	todo          []int
	cursor        int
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
	var current Frame
	var hasCurrent bool
	active := true
	var clock layerClock
	var expression expressionPlayer
	prepared := make(map[string]appearanceTransaction)
	var pending *pendingVariants
	var timer *time.Timer
	var timerC <-chan time.Time
	defer func() {
		if timer != nil {
			timer.Stop()
		}
	}()
	draw := func(now time.Time, preRendered *preparedSprite, activateToken string) error {
		frame := resolveNativeExpression(current, &expression)
		frame, _ = clock.sample(frame, now)
		nextPending, err := p.renderFrame(frame, preRendered, activateToken)
		if err != nil {
			repeated++
			if p.onRenderError == nil {
				fmt.Fprintf(os.Stderr, "Desket native frame: %v\n", err)
			} else if err.Error() != previousError || time.Since(lastReport) >= 10*time.Second {
				p.onRenderError(err, repeated)
				previousError, lastReport, repeated = err.Error(), time.Now(), 0
			}
		} else {
			pending = nextPending
			if previousError != "" {
				if p.onRenderRecovered != nil {
					p.onRenderRecovered(repeated)
				}
				previousError, repeated = "", 0
			}
		}
		return err
	}
	schedule := func(now time.Time) {
		if timer != nil {
			timer.Stop()
		}
		timerC = nil
		if !active || !hasCurrent || current.Hidden {
			return
		}
		frame := resolveNativeExpression(current, &expression)
		_, next := clock.sample(frame, now)
		if next > 0 {
			if timer == nil {
				timer = time.NewTimer(next)
			} else {
				timer.Reset(next)
			}
			timerC = timer.C
		}
	}
	drainUpdates := func() bool {
		for {
			select {
			case <-p.closed:
				return false
			default:
			}
			p.pendingMu.Lock()
			if len(p.pendingFrames) == 0 {
				p.pendingMu.Unlock()
				break
			}
			update := p.pendingFrames[0]
			p.pendingFrames[0] = playbackUpdate{}
			p.pendingFrames = p.pendingFrames[1:]
			p.pendingMu.Unlock()
			select {
			case p.frameSpace <- struct{}{}:
			default:
			}
			if update.activity != nil {
				active = *update.activity
				nextActive := active
				mygo.RunOnMain(func() {
					if !p.native.IsDestroyed() {
						p.silentReaction.pause(time.Now())
						p.stage.pause(time.Now())
						p.drawGeneration++
						p.playbackActive = nextActive
						p.native.Invalidate()
					}
				})
				if active && hasCurrent {
					draw(time.Now(), nil, "")
				}
			} else if update.prepare != nil {
				request := *update.prepare
				tx := request.Transaction
				err := p.prepareAppearance(prepared, request, current, hasCurrent)
				if p.onPreparationFinished != nil {
					message := ""
					if err != nil {
						message = err.Error()
					}
					p.onPreparationFinished(tx.Token, err == nil, message)
				}
			} else if update.discard != nil {
				if tx := *update.discard; prepared[tx.Token] == tx {
					delete(prepared, tx.Token)
					delete(p.preparedSprites, tx.Token)
				}
				token := update.discard.Token
				mygo.RunOnMain(func() {
					if p.pendingPresentation == token {
						p.pendingPresentation = ""
					}
				})
			} else if update.preview != nil || update.activate != nil {
				request := update.preview
				if update.activate != nil {
					request = update.activate
				}
				tx := request.Transaction
				err := presentAppearance(prepared, *request, current, hasCurrent, update.activate != nil)
				if err == nil {
					var cached *preparedSprite
					if entry, ok := p.preparedSprites[tx.Token]; ok {
						cached = &entry
					}
					previous, hadPrevious := current, hasCurrent
					current, hasCurrent = request.Frame, true
					activateToken := ""
					if update.activate != nil {
						activateToken = tx.Token
					}
					if err = draw(time.Now(), cached, activateToken); err != nil {
						current, hasCurrent = previous, hadPrevious
					} else if update.activate != nil {
						delete(prepared, tx.Token)
						delete(p.preparedSprites, tx.Token)
					}
				}
				if err != nil {
					if update.activate != nil && p.onPresentationFinished != nil {
						p.onPresentationFinished(tx.Token, false, err.Error())
					} else if p.onPreparationFinished != nil {
						p.onPreparationFinished(tx.Token, false, err.Error())
					}
				}
			} else if update.action != nil {
				action := *update.action
				mygo.RunOnMain(func() {
					if !p.native.IsDestroyed() {
						p.stage.pause(time.Now())
						p.stage.apply(action)
						p.drawGeneration++
						p.native.Invalidate()
					}
				})
			} else {
				if hasCurrent && (update.frame.AssetRevision != current.AssetRevision || !update.frame.AllowRestricted && current.AllowRestricted) {
					clear(prepared)
					clear(p.preparedSprites)
				}
				current, hasCurrent = update.frame, true
				draw(time.Now(), nil, "")
			}
		}
		schedule(time.Now())
		return true
	}
	for {
		if pending != nil {
			select {
			case <-p.closed:
				return
			case <-p.frameReady:
				if !drainUpdates() {
					return
				}
				continue
			case <-timerC:
				if active && hasCurrent {
					draw(time.Now(), nil, "")
				}
				schedule(time.Now())
				continue
			default:
				if p.stepPendingVariants(pending) {
					pending = nil
				}
				continue
			}
		}
		select {
		case <-p.frameReady:
			if !drainUpdates() {
				return
			}
		case <-timerC:
			if active && hasCurrent {
				draw(time.Now(), nil, "")
			}
			schedule(time.Now())
		case <-p.closed:
			return
		}
	}
}

func (p *Window) stepPendingVariants(pending *pendingVariants) bool {
	if pending.cursor >= len(pending.todo) {
		p.publishPendingVariants(pending)
		return true
	}
	i := pending.todo[pending.cursor]
	pending.cursor++
	variantFrame := pending.variantFrames[i]
	var img image.Image
	for j := 0; j < i; j++ {
		if pending.variants[j] != nil && variantFrame.sameImage(pending.variantFrames[j]) {
			img = pending.variants[j]
			if pending.parts[j] != nil {
				pending.parts[i] = pending.parts[j]
			}
			break
		}
	}
	if img == nil && p.lastFaceImages[i] != nil {
		reusedImg, reused, err := p.renderer.renderChanged(variantFrame, p.lastFaceFrames[i], p.lastFaceImages[i])
		if err != nil {
			return true
		}
		if reused {
			img = reusedImg
		}
	}
	if img == nil {
		var err error
		img, err = p.renderer.render(variantFrame)
		if err != nil {
			return true
		}
	}
	pending.variants[i] = img
	if pending.parts[i] == nil {
		partImages, ok, err := p.renderer.imageParts(variantFrame)
		if err != nil {
			return true
		}
		if ok && len(partImages) > 0 {
			pending.parts[i] = partImages
		}
	}
	if pending.cursor >= len(pending.todo) {
		p.publishPendingVariants(pending)
		return true
	}
	return false
}

func (p *Window) publishPendingVariants(pending *pendingVariants) {
	p.lastFaceImages, p.lastFaceFrames = pending.variants, pending.variantFrames
	p.lastParts = pending.parts
	gen := pending.gen
	variants := pending.variants
	parts := pending.parts
	img := variants[0]
	mygo.RunOnMain(func() {
		if p.native.IsDestroyed() || p.appliedVariantGen != gen {
			return
		}
		oldImages, oldBitmaps := p.faceImages, p.faceBitmaps
		p.faceImages, p.faceBitmaps = variants, [8]*ui.Bitmap{}
		previousParts := p.partBitmaps
		p.partBitmaps = make(map[image.Image]*ui.Bitmap)
		p.faceParts = [8][]spritePart{}
		for i, images := range parts {
			for _, part := range images {
				bitmap := p.partBitmaps[part]
				if bitmap == nil {
					bitmap = previousParts[part]
					if bitmap == nil {
						bitmap = ui.NewBitmap(bitmapSource(part))
					}
					p.partBitmaps[part] = bitmap
				}
				p.faceParts[i] = append(p.faceParts[i], spritePart{image: part, bitmap: bitmap})
			}
		}
		for i := 1; i < len(variants); i++ {
			if variants[i] == nil || variants[i] == img {
				continue
			}
			for j := 1; j < len(variants); j++ {
				if oldImages[j] == variants[i] && oldBitmaps[j] != nil {
					p.faceBitmaps[i] = oldBitmaps[j]
					break
				}
			}
			for j := 1; j < i && p.faceBitmaps[i] == nil; j++ {
				if variants[j] == variants[i] {
					p.faceBitmaps[i] = p.faceBitmaps[j]
				}
			}
			if p.faceBitmaps[i] == nil {
				p.faceBitmaps[i] = ui.NewBitmap(bitmapSource(variants[i]))
			}
		}
	})
}

func (p *Window) renderFrame(frame Frame, preRendered *preparedSprite, activateToken string) (*pendingVariants, error) {
	if p.lastImage != nil && (frame.AssetRevision != p.lastImageFrame.AssetRevision ||
		!frame.AllowRestricted && p.lastImageFrame.AllowRestricted) {
		p.renderer.invalidate()
		p.lastImage = nil
		p.lastFaceImages = [8]image.Image{}
		p.lastFaceFrames = [8]Frame{}
		p.lastParts = [8][]image.Image{}
		clear(p.preparedSprites)
	}
	img := p.lastImage
	if img == nil || !frame.sameImage(p.lastImageFrame) {
		if preRendered != nil && preRendered.image != nil && frame.sameImage(preRendered.frame) {
			img = preRendered.image
		} else {
			var err error
			var reused bool
			if img != nil {
				img, reused, err = p.renderer.renderChanged(frame, p.lastImageFrame, img)
			}
			if !reused && err == nil {
				img, err = p.renderer.render(frame)
			}
			if err != nil {
				return nil, err
			}
		}
		p.lastImage = img
	}
	p.lastImageFrame = frame
	variants := [8]image.Image{img}
	variantFrames := [8]Frame{frame}
	variantLayers := [8][]Layer{nil, nil, nil, frame.BlinkLayers}
	for i := 0; i < min(2, len(frame.MouthLayers)); i++ {
		variantLayers[i+1] = frame.MouthLayers[i]
	}
	for i := 0; i < min(2, len(frame.BlinkMouthLayers)); i++ {
		variantLayers[i+4] = frame.BlinkMouthLayers[i]
	}
	for i := 0; i < min(2, len(frame.GazeLayers)); i++ {
		variantLayers[i+6] = frame.GazeLayers[i]
	}
	var parts [8][]image.Image
	if p.lastFaceImages[0] == img && p.lastParts[0] != nil {
		parts[0] = p.lastParts[0]
	} else {
		partImages, ok, err := p.renderer.imageParts(frame)
		if err != nil {
			return nil, err
		}
		if ok && len(partImages) > 0 {
			parts[0] = partImages
		}
	}
	var todo []int
	for i := 1; i < len(variants); i++ {
		if len(variantLayers[i]) == 0 {
			continue
		}
		variantFrames[i] = frame
		variantFrames[i].Layers = variantLayers[i]
		for j := 0; j < i; j++ {
			if variants[j] != nil && variantFrames[i].sameImage(variantFrames[j]) {
				variants[i] = variants[j]
				parts[i] = parts[j]
				break
			}
		}
		if variants[i] == nil && p.lastFaceImages[i] != nil && variantFrames[i].sameImage(p.lastFaceFrames[i]) {
			variants[i] = p.lastFaceImages[i]
			parts[i] = p.lastParts[i]
		}
		if variants[i] == nil {
			todo = append(todo, i)
		}
	}
	var primaryContour *alphaContour
	if !frame.Hidden && frame.Peek == nil {
		primaryContour = traceAlphaContour(img)
	}
	p.nextVariantGen++
	gen := p.nextVariantGen
	var nextPending *pendingVariants
	if len(todo) > 0 {
		nextPending = &pendingVariants{
			gen:           gen,
			frame:         frame,
			variants:      variants,
			variantFrames: variantFrames,
			parts:         parts,
			todo:          todo,
		}
	} else {
		p.lastFaceImages, p.lastFaceFrames = variants, variantFrames
		p.lastParts = parts
	}
	mygo.RunOnMain(func() {
		if p.native.IsDestroyed() {
			return
		}
		p.appliedVariantGen = gen
		p.drawGeneration++
		p.silentReaction.pause(time.Now())
		p.stage.pause(time.Now())
		previous := p.frame
		if p.wardrobeHolding && (frame.Hidden || frame.Cover || frame.Peek != nil || frame.AssetRevision != previous.AssetRevision || !frame.AllowRestricted && previous.AllowRestricted || frame.TransitionKey != previous.TransitionKey || frame.NativeAnimation != nil && (frame.NativeAnimation.Dragging || frame.NativeAnimation.DialogueID != "" || frame.NativeAnimation.Expression != nil && !frame.NativeAnimation.Expression.Ended && frame.NativeAnimation.Expression.Active)) {
			p.endWardrobePreview()
		}
		canFade := !frame.Hidden && !frame.Cover && frame.Peek == nil && p.localPeek == nil &&
			frame.AssetRevision == previous.AssetRevision && (frame.AllowRestricted || !previous.AllowRestricted)
		if !canFade {
			p.fade = nil
		} else if p.rendered && p.bitmap != nil && p.image != img && frame.TransitionKey != previous.TransitionKey &&
			!p.hidden && !p.cover && previous.Peek == nil {
			p.fade = &spriteFade{image: p.image, bitmap: p.bitmap, start: time.Now()}
			p.bitmap = ui.NewBitmap(bitmapSource(img))
			p.bitmapImage = img
		}
		p.image, p.mirror, p.hidden, p.cover = img, frame.Mirror, frame.Hidden, frame.Cover
		oldImages, oldBitmaps := p.faceImages, p.faceBitmaps
		p.faceImages, p.faceBitmaps = variants, [8]*ui.Bitmap{}
		previousParts := p.partBitmaps
		p.partBitmaps = make(map[image.Image]*ui.Bitmap)
		p.faceParts = [8][]spritePart{}
		for i, images := range parts {
			for _, part := range images {
				bitmap := p.partBitmaps[part]
				if bitmap == nil {
					bitmap = previousParts[part]
					if bitmap == nil {
						bitmap = ui.NewBitmap(bitmapSource(part))
					}
					p.partBitmaps[part] = bitmap
				}
				p.faceParts[i] = append(p.faceParts[i], spritePart{image: part, bitmap: bitmap})
			}
		}
		contours := make(map[image.Image]*alphaContour, len(variants))
		for _, variant := range variants {
			if variant != nil {
				if contour, ok := p.contours[variant]; ok {
					contours[variant] = contour
				}
			}
		}
		if primaryContour != nil {
			contours[img] = primaryContour
		}
		p.contours = contours
		for i := 1; i < len(variants); i++ {
			if variants[i] == nil || variants[i] == img {
				continue
			}
			for j := 1; j < len(variants); j++ {
				if oldImages[j] == variants[i] && oldBitmaps[j] != nil {
					p.faceBitmaps[i] = oldBitmaps[j]
					break
				}
			}
			for j := 1; j < i && p.faceBitmaps[i] == nil; j++ {
				if variants[j] == variants[i] {
					p.faceBitmaps[i] = p.faceBitmaps[j]
				}
			}
			if p.faceBitmaps[i] == nil {
				p.faceBitmaps[i] = ui.NewBitmap(bitmapSource(variants[i]))
			}
		}
		p.frame = frame
		p.updateMenuEmerge(frame.Peek, time.Now())
		if frame.NativeAnimation != nil {
			now := time.Now()
			p.player.set(*frame.NativeAnimation, now)
			p.player.setTracks(frame.Tracks, now)
			p.sampledMotion, _ = p.player.sample(now)
		} else {
			p.sampledMotion = SpriteMotion{}
		}
		if p.bitmap == nil {
			p.bitmap = ui.NewBitmap(bitmapSource(img))
			p.bitmapImage = img
		} else if p.bitmapImage != img && p.effectivePeek() == nil {
			p.bitmap.Update(bitmapSource(img))
			p.bitmapImage = img
		}
		if activateToken != "" {
			p.pendingPresentation = activateToken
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
	return nextPending, nil
}

func (p *Window) SetInputPolicy(policy InputPolicy) {
	mygo.RunOnMain(func() {
		previous := p.input
		p.input = policy
		if policy.Ignore || policy.InteractionLocked || policy.Sleeping || policy.WorldHeld {
			p.endWardrobePreview()
		}
		if policy.Ignore || policy.InteractionLocked || policy.LockPosition && !previous.LockPosition {
			p.cancelInput()
		}
		if policy.BodyBlocked {
			p.cancelClick()
		}
		if p.localPeek != nil && (policy.Ignore || !policy.AllowPeek) {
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

// syncSize reconciles the cached layout size with the window's current DIP
// size. Windows can change a window's DPI without resizing it (WM_DPICHANGED
// while a move keeps the physical rectangle), which changes the DIP canvas
// without firing OnResize; laying out or painting against the stale size
// clips the sprite to the window rectangle.
func (p *Window) syncSize() bool {
	// Headless view fixtures exercise the draw tree without a native window.
	if p.native == nil {
		return false
	}
	return p.setCanvasSize(p.native.ContentSize())
}

func (p *Window) setCanvasSize(width, height int) bool {
	if width <= 0 || height <= 0 || width == p.width && height == p.height {
		return false
	}
	p.width, p.height = width, height
	return true
}

// RefreshDisplay reprojects even unchanged DIP regions after a scale change.
// The host calls it on the UI thread once the display mode has settled.
func (p *Window) RefreshDisplay() {
	p.lastRegion = nil
	p.refreshInputRegion()
	p.native.Invalidate()
}

func (p *Window) refreshInputRegion() {
	p.syncSize()
	p.projectCurrentFrame()
}

func (p *Window) projectCurrentFrame() {
	if p.image == nil || p.hidden {
		p.regionValid = false
		p.peekRegion = nil
		p.setInputRegion([]mygo.Rectangle{})
		return
	}
	if p.bitmap != nil && p.bitmapImage != p.image {
		p.bitmap.Update(bitmapSource(p.image))
		p.bitmapImage = p.image
	}
	if peek := p.effectivePeek(); peek != nil {
		p.setInputRegion(p.cachedPeekRegion(*peek))
		p.regionImage = p.image
		p.regionGeometry = [5]uint64{}
		p.regionValid = false
	} else {
		p.peekRegion = nil
		picture := p.currentImage()
		x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, p.spriteMotion())
		p.setInputRegion(p.projectInputRegion(picture, x, y, width, height, p.mirror))
		p.regionImage = picture
		p.regionGeometry = inputRegionGeometry(x, y, width, height, p.mirror)
		p.regionValid = true
	}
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

func inputRegionGeometry(x, y, width, height float64, mirror bool) [5]uint64 {
	key := [5]uint64{math.Float64bits(x), math.Float64bits(y), math.Float64bits(width), math.Float64bits(height), 0}
	if mirror {
		key[4] = 1
	}
	return key
}

func (p *Window) projectInputRegion(picture image.Image, x, y, width, height float64, mirror bool) []mygo.Rectangle {
	if p.contours == nil {
		p.contours = make(map[image.Image]*alphaContour)
	}
	contour, ok := p.contours[picture]
	if !ok {
		contour = traceAlphaContour(picture)
		p.contours[picture] = contour
	}
	if contour == nil {
		return inputRegionAt(picture, p.width, p.height, x, y, width, height, mirror)
	}
	return contour.project(p.width, p.height, x, y, width, height, mirror)
}

// The operating-system region uses integer coordinates. The exact sampled
// transform remains available to pointer hit testing even between updates.
func (p *Window) refreshAnimatedInputRegion() {
	if p.image == nil || p.hidden || p.effectivePeek() != nil {
		return
	}
	picture := p.currentImage()
	x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, p.spriteMotion())
	key := inputRegionGeometry(x, y, width, height, p.mirror)
	if !p.regionValid || p.regionImage != picture || p.regionGeometry != key {
		p.setInputRegion(p.projectInputRegion(picture, x, y, width, height, p.mirror))
		p.regionImage, p.regionGeometry, p.regionValid = picture, key, true
	}
}

func (p *Window) setInputRegion(region []mygo.Rectangle) {
	if p.lastRegion == nil || !slices.Equal(p.lastRegion, region) {
		p.native.SetInputRegion(region)
		p.lastRegion = region
	}
}

func (p *Window) view(c *ui.Context) {
	// During a mode change the child surface can still be smaller than its
	// parent HWND. Use the canvas that will actually receive this frame.
	if p.native != nil {
		width, height := c.Size()
		if p.setCanvasSize(rounded(float64(width)), rounded(float64(height))) {
			p.projectCurrentFrame()
		}
	}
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
		if p.wardrobeHolding && p.wardrobeImage != nil {
			hidden := c.WindowHidden()
			ui.Box(c).Absolute().Left(0).Top(0).Size(float32(p.width), float32(p.height)).PassThrough().Draw(func(painter *ui.Painter, _ ui.Rect) {
				x, y, width, height := displaySpriteRect(p.wardrobeImage.Bounds(), p.width, p.height, SpriteMotion{})
				paintSpriteImage(painter, p.wardrobeBitmap, p.wardrobeImage, x, y, width, height, p.mirror)
				if !hidden && p.playbackActive {
					motion, faceIndex := p.spriteMotion(), p.faceIndex
					if p.frame.NativeAnimation != nil {
						motion, _ = p.player.sample(painter.Now())
						motion = p.localSpriteMotion(motion)
						faceIndex = p.player.mouthFrame(painter.Now())
						if p.player.blinking(painter.Now()) {
							faceIndex += 3
						} else if faceIndex == 0 {
							faceIndex = p.player.gazeFrame(painter.Now())
						}
					}
					p.pendingDraw = drawnSprite{generation: p.drawGeneration, motion: motion, faceIndex: faceIndex}
					select {
					case p.drawReady <- struct{}{}:
					default:
					}
					painter.After(33 * time.Millisecond)
				}
			})
			return
		}
		p.reduceMotion = c.Preferences().ReduceMotion
		if p.localPeek != nil {
			p.localPeek.reduceMotion = p.reduceMotion
		}
		peek := p.effectivePeek() != nil
		opacity := float32(1)
		if fade := p.fade; fade != nil {
			const duration = 180 * time.Millisecond
			progress := float32(time.Since(fade.start)) / float32(duration)
			if progress >= 1 || peek || p.reduceMotion {
				p.fade = nil
			} else {
				opacity = progress * progress * (3 - 2*progress)
				p.drawSprite(c, fade.image, fade.bitmap, false, 1-opacity, false)
				animation := NativeAnimation{Animating: true}
				if p.frame.NativeAnimation != nil {
					animation = *p.frame.NativeAnimation
					animation.Animating = true
				}
				if interval := frameInterval(animation); interval == 0 {
					c.AnimationFrame()
				} else {
					c.After(nextContinuousSample(p.player.started, c.Now(), interval))
				}
			}
		}
		p.drawSprite(c, p.image, p.bitmap, peek, opacity, !c.WindowHidden() && p.playbackActive)
	})
	if element.RightClicked() && p.onRightClick != nil {
		p.onRightClick()
	}
}

func (p *Window) renderPeekAt(now time.Time) (*Peek, float64, bool) {
	if p.localPeek != nil {
		t := p.localPeek.transformAt(now)
		b, a := p.native.Bounds(), p.localPeek.area
		t.TX, t.TY = t.TX-float64(b.X), t.TY-float64(b.Y)
		t.Clip = hitCanvas{X: float64(a.X - b.X), Y: float64(a.Y - b.Y), Width: float64(a.Width), Height: float64(a.Height)}
		return &t, p.localPeek.springScaleAt(now), p.localPeek.animating(now)
	}
	if p.menuPeek != nil && p.frame.Peek != nil && p.frame.Peek.NativeEmerge != nil {
		return p.menuPeek, 1, !p.menuEmergeDone
	}
	return p.frame.Peek, 1, false
}

func (p *Window) drawSprite(c *ui.Context, picture image.Image, bitmap *ui.Bitmap, peek bool, opacity float32, animate bool) {
	ui.Box(c).Absolute().Left(0).Top(0).Size(float32(p.width), float32(p.height)).Opacity(opacity).PassThrough().Draw(func(painter *ui.Painter, _ ui.Rect) {
		now := painter.Now()
		motion := p.spriteMotion()
		paintIndex := p.faceIndex
		if peek {
			if animate && p.localPeek != nil && p.frame.NativeAnimation != nil {
				faceIndex := p.player.mouthFrame(now)
				if p.player.blinking(now) {
					faceIndex += 3
				} else if faceIndex == 0 {
					faceIndex = p.player.gazeFrame(now)
				}
				paintIndex = faceIndex
				if faceIndex > 0 && faceIndex < len(p.faceImages) && p.faceImages[faceIndex] != nil {
					picture = p.faceImages[faceIndex]
					if p.faceBitmaps[faceIndex] != nil {
						bitmap = p.faceBitmaps[faceIndex]
					}
				}
			}
			activePeek, springScale, peekAnimating := p.renderPeekAt(now)
			if activePeek == nil {
				return
			}
			clip := activePeek.Clip
			clipLeft := max(0, clip.X)
			clipTop := max(0, clip.Y)
			clipW := max(0, min(float64(p.width), clip.X+clip.Width)-clipLeft)
			clipH := max(0, min(float64(p.height), clip.Y+clip.Height)-clipTop)
			if clipW > 0 && clipH > 0 {
				x, y, width, height := spriteRect(picture.Bounds(), p.width, p.height)
				clipRect := ui.Rect{X: float32(clipLeft), Y: float32(clipTop), W: float32(clipW), H: float32(clipH)}
				painter.Clip(clipRect, 0, func() {
					painter.Transform(peekUiTransform(*activePeek, springScale), 0, 0, func() {
						parts := p.partsAt(paintIndex)
						if animate && len(parts) > 0 {
							paintSpriteParts(painter, parts, picture.Bounds(), x, y, width, height, p.mirror)
						} else {
							paintSpriteImage(painter, bitmap, picture, x, y, width, height, p.mirror)
						}
					})
				})
			}
			if p.localPeek != nil && !p.localPeek.returning {
				intensity, detentReady := p.localPeek.indicatorState(now)
				paintEdgeIndicator(painter, p.width, p.height, p.localPeek.side, activePeek.Clip, intensity, detentReady, p.reduceMotion)
			}
			if animate {
				if peekAnimating {
					if p.localPeek != nil {
						painter.AnimationFrame()
					} else if p.menuEmerge != nil && !p.menuEmergeDone {
						animation := NativeAnimation{PerformanceMode: p.frame.PerformanceMode, Animating: true}
						if interval := frameInterval(animation); interval == 0 {
							painter.AnimationFrame()
						} else {
							painter.After(nextContinuousSample(p.menuEmerge.started, now, interval))
						}
					}
				} else if p.localPeek != nil && p.frame.NativeAnimation != nil {
					if due := p.player.nextFaceChange(now, len(p.frame.BlinkLayers) > 0, len(p.frame.MouthLayers) > 0, len(p.frame.GazeLayers) > 0); due > 0 {
						painter.After(due)
					}
				}
				p.pendingDraw = drawnSprite{generation: p.drawGeneration, motion: motion, faceIndex: paintIndex}
				select {
				case p.drawReady <- struct{}{}:
				default:
				}
			}
			return
		}
		if p.frame.NativeAnimation != nil {
			var active bool
			motion, active = p.player.sample(now)
			motion = p.localSpriteMotion(motion)
			if animate {
				faceIndex := p.player.mouthFrame(now)
				if p.player.blinking(now) {
					faceIndex += 3
				} else if faceIndex == 0 {
					faceIndex = p.player.gazeFrame(now)
				}
				paintIndex = faceIndex
				picture, bitmap = p.imageAt(faceIndex), p.bitmapAt(faceIndex)
				p.pendingDraw = drawnSprite{generation: p.drawGeneration, motion: motion, faceIndex: faceIndex}
				select {
				case p.drawReady <- struct{}{}:
				default:
				}
				animation := *p.frame.NativeAnimation
				animation.Animating = active
				if interval := frameInterval(animation); interval == 0 {
					painter.AnimationFrame()
				} else {
					interval = nextContinuousSample(p.player.started, now, interval)
					if due := p.player.nextFaceChange(now, len(p.frame.BlinkLayers) > 0, len(p.frame.MouthLayers) > 0, len(p.frame.GazeLayers) > 0); due > 0 && due < interval {
						interval = due
					}
					if due := p.player.nextTrackChange(now); due > 0 && due < interval {
						interval = due
					}
					painter.After(interval)
				}
			}
		}
		x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, motion)
		paintBody := func() {
			parts := p.partsAt(paintIndex)
			if animate && p.fade == nil && len(parts) > 0 {
				paintSpriteParts(painter, parts, picture.Bounds(), x, y, width, height, p.mirror)
			} else {
				paintSpriteImage(painter, bitmap, picture, x, y, width, height, p.mirror)
			}
		}
		if dx, dy, scale, active := p.popSpring.sample(now); active {
			cx, cy := float32(x+width/2), float32(y+height/2)
			s := float32(scale)
			t := ui.Scaling(s, s).Then(ui.Translation(float32(dx), float32(dy)))
			painter.Transform(t, cx, cy, paintBody)
			if animate {
				painter.AnimationFrame()
			}
		} else {
			if p.popSpring != nil && !active {
				p.popSpring = nil
			}
			dragging := p.gesture != nil && p.gesture.active
			if dragging && p.dockTension > 0 && p.dockSide != "" && !p.reduceMotion && (p.dockSide == "left" || p.dockSide == "right") {
				// Subtle anticipation lean into the border before the dock snap commits.
				tilt := float32(4.2 * p.dockTension)
				if p.dockSide == "right" {
					tilt = -tilt
				}
				cx, cy := float32(x+width/2), float32(y+height*0.62)
				painter.Transform(ui.Rotation(tilt), cx, cy, paintBody)
			} else {
				paintBody()
			}
		}
		if p.gesture != nil && p.gesture.active && p.dockTension > 0 && p.dockSide != "" && p.dockArea.Width > 0 && p.dockArea.Height > 0 {
			b := p.native.Bounds()
			screenClip := hitCanvas{
				X: float64(p.dockArea.X - b.X), Y: float64(p.dockArea.Y - b.Y),
				Width: float64(p.dockArea.Width), Height: float64(p.dockArea.Height),
			}
			paintEdgeIndicator(painter, p.width, p.height, p.dockSide, screenClip, p.dockTension*0.85, p.dockTension >= 0.72, p.reduceMotion)
		}
	})
}

func (p *Window) partsAt(index int) []spritePart {
	if index > 0 && index < len(p.faceParts) && p.faceImages[index] != nil {
		return p.faceParts[index]
	}
	return p.faceParts[0]
}

// Only the most recent transformed input region is retained. Moving parallel
// to the edge often shifts the window without changing its local clip/region.
type peekRegionCache struct {
	source        image.Image
	width, height int
	mirror        bool
	transform     Peek
	region        []mygo.Rectangle
}

func (p *Window) cachedPeekRegion(peek Peek) []mygo.Rectangle {
	key := peek
	key.NativeEmerge = nil
	clip := key.Clip
	left, top := max(0, clip.X), max(0, clip.Y)
	key.Clip = hitCanvas{
		X: left, Y: top,
		Width:  max(0, min(float64(p.width), clip.X+clip.Width)-left),
		Height: max(0, min(float64(p.height), clip.Y+clip.Height)-top),
	}
	f := p.peekRegion
	if f == nil || f.source != p.image || f.width != p.width || f.height != p.height || f.mirror != p.mirror || f.transform != key {
		f = &peekRegionCache{
			source: p.image, width: p.width, height: p.height, mirror: p.mirror, transform: key,
			region: projectPeekRegion(p.image, p.width, p.height, key, p.mirror),
		}
		p.peekRegion = f
	}
	return f.region
}

func (p *Window) currentImage() image.Image {
	return p.imageAt(p.faceIndex)
}

func (p *Window) imageAt(index int) image.Image {
	if index > 0 && index < len(p.faceImages) && p.faceImages[index] != nil && p.effectivePeek() == nil {
		return p.faceImages[index]
	}
	return p.image
}

func (p *Window) bitmapAt(index int) *ui.Bitmap {
	if index > 0 && index < len(p.faceBitmaps) && p.faceBitmaps[index] != nil && p.effectivePeek() == nil {
		return p.faceBitmaps[index]
	}
	return p.bitmap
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

// projectPeekRegion computes the exact clipped, rotated hit-test rectangles in
// window DIPs by inverting the GPU peek transform without allocating an RGBA buffer.
func projectPeekRegion(source image.Image, width, height int, peek Peek, mirrored bool) []mygo.Rectangle {
	rects := make([]mygo.Rectangle, 0, min(height, 64))
	if source == nil || width <= 0 || height <= 0 {
		return rects
	}
	bounds := source.Bounds()
	bw, bh := bounds.Dx(), bounds.Dy()
	if bw <= 0 || bh <= 0 {
		return rects
	}
	x, y, w, h := spriteRect(bounds, width, height)
	scaleX, scaleY := w/float64(bw), h/float64(bh)
	if scaleX <= 0 || scaleY <= 0 {
		return rects
	}
	flip := 1.0
	if peek.FlipX {
		flip = -1
	}
	sin, cos := math.Sincos(peek.Angle)
	// Restrict scan to the intersection of the transformed sprite AABB and clip.
	minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
	for _, cx := range [2]float64{x, x + w} {
		for _, cy := range [2]float64{y, y + h} {
			dx := (cx - peek.PX) * flip
			dy := cy - peek.PY
			px := peek.TX + dx*cos - dy*sin
			py := peek.TY + dx*sin + dy*cos
			minX, minY = min(minX, px), min(minY, py)
			maxX, maxY = max(maxX, px), max(maxY, py)
		}
	}
	firstX := max(0, max(int(math.Floor(peek.Clip.X)), int(math.Floor(minX))))
	lastX := min(width, min(int(math.Ceil(peek.Clip.X+peek.Clip.Width)), int(math.Ceil(maxX))))
	firstY := max(0, max(int(math.Floor(peek.Clip.Y)), int(math.Floor(minY))))
	lastY := min(height, min(int(math.Ceil(peek.Clip.Y+peek.Clip.Height)), int(math.Ceil(maxY))))
	if firstX >= lastX || firstY >= lastY {
		return rects
	}
	// Precompute inverse affine step per pixel so the inner loop is pure adds.
	// lx = (dx*cos + dy*sin)*flip + PX,  ly = (-dx*sin + dy*cos) + PY
	stepXX := cos * flip / scaleX
	stepXY := -sin / scaleY
	baseX := float64(firstX) + 0.5 - peek.TX
	row := make([]mygo.Rectangle, 0, 8)
	previousStart, previousCount := 0, 0
	for py := firstY; py < lastY; py++ {
		dy := float64(py) + 0.5 - peek.TY
		sx := ((baseX*cos+dy*sin)*flip + peek.PX - x) / scaleX
		sy := ((-baseX*sin+dy*cos) + peek.PY - y) / scaleY
		row = row[:0]
		start := -1
		for px := firstX; px <= lastX; px++ {
			visible := false
			if px < lastX && sx >= 0 && sy >= 0 && sx < float64(bw) && sy < float64(bh) {
				ix, iy := int(sx), int(sy)
				if mirrored {
					ix = bw - 1 - ix
				}
				visible = alphaAt(source, bounds.Min.X+ix, bounds.Min.Y+iy) > 20*257
			}
			if visible && start < 0 {
				start = px
			}
			if !visible && start >= 0 {
				row = append(row, mygo.Rectangle{X: start, Y: py, Width: px - start, Height: 1})
				start = -1
			}
			sx += stepXX
			sy += stepXY
		}
		previous := rects[previousStart : previousStart+previousCount]
		if slices.EqualFunc(previous, row, func(a, b mygo.Rectangle) bool {
			return a.X == b.X && a.Width == b.Width && a.Y+a.Height == py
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
