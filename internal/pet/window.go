package pet

import (
	"errors"
	"fmt"
	"image"
	"math"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	"golang.org/x/image/draw"
	"golang.org/x/image/math/f64"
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
	playbackRevision       uint64
	playbackExpressions    map[string]ExpressionVariant
	playbackHasFrame       bool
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

type playbackUpdate struct {
	frame    Frame
	activity *bool
	action   *stageAction
	prepare  *appearancePreparation
	discard  *appearanceTransaction
	preview  *appearancePreparation
	activate *appearancePreparation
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
	p.native.OnResize(func() {
		p.width, p.height = p.native.Size()
		p.refreshInputRegion()
	})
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

const maxPendingFrames = 256

// SubmitFrame preserves transitions while coalescing adjacent snapshots with
// the same playback boundaries. Backpressure preserves control transitions.
func (p *Window) SubmitFrame(frame Frame) {
	p.enqueuePlayback(playbackUpdate{frame: frame})
}

func (p *Window) submitActivity(active bool) {
	p.enqueuePlayback(playbackUpdate{activity: &active})
}

func (p *Window) submitAction(action stageAction) {
	p.enqueuePlayback(playbackUpdate{action: &action})
}

func (p *Window) submitPreparation(preparation appearancePreparation) {
	p.enqueuePlayback(playbackUpdate{prepare: &preparation})
}

func (p *Window) discardPreparation(transaction appearanceTransaction) {
	p.enqueuePlayback(playbackUpdate{discard: &transaction})
}

func (p *Window) submitPresentation(presentation appearancePreparation, activate bool) {
	if activate {
		p.enqueuePlayback(playbackUpdate{activate: &presentation})
	} else {
		p.enqueuePlayback(playbackUpdate{preview: &presentation})
	}
}

func (p *Window) enqueuePlayback(update playbackUpdate) {
	for {
		select {
		case <-p.closed:
			return
		default:
		}
		p.pendingMu.Lock()
		n := len(p.pendingFrames)
		if n > 0 && p.pendingFrames[n-1].activity == nil && update.activity == nil && p.pendingFrames[n-1].action == nil && update.action == nil &&
			p.pendingFrames[n-1].prepare == nil && update.prepare == nil && p.pendingFrames[n-1].discard == nil && update.discard == nil &&
			p.pendingFrames[n-1].preview == nil && update.preview == nil && p.pendingFrames[n-1].activate == nil && update.activate == nil &&
			samePlaybackBoundary(p.pendingFrames[n-1].frame, update.frame) {
			p.pendingFrames[n-1] = update
		} else if n < maxPendingFrames {
			p.pendingFrames = append(p.pendingFrames, update)
		} else {
			p.pendingMu.Unlock()
			select {
			case <-p.closed:
				return
			case <-p.frameSpace:
				continue
			}
		}
		p.pendingMu.Unlock()
		select {
		case p.frameReady <- struct{}{}:
		default:
		}
		return
	}
}

func samePlaybackBoundary(a, b Frame) bool {
	if a.Hidden != b.Hidden || a.Cover != b.Cover || a.HideToken != b.HideToken ||
		a.PoseRevision != b.PoseRevision || a.TransitionKey != b.TransitionKey ||
		a.AssetRevision != b.AssetRevision || a.AllowRestricted != b.AllowRestricted ||
		!sameTracks(a.Tracks, b.Tracks) ||
		(a.Peek == nil) != (b.Peek == nil) || (a.NativeAnimation == nil) != (b.NativeAnimation == nil) {
		return false
	}
	if a.NativeAnimation == nil {
		return true
	}
	x, y := *a.NativeAnimation, *b.NativeAnimation
	if (x.Interaction == nil) != (y.Interaction == nil) || x.Interaction != nil && *x.Interaction != *y.Interaction {
		return false
	}
	x.Interaction, y.Interaction = nil, nil
	return x == y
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
	var current Frame
	var hasCurrent bool
	active := true
	var clock layerClock
	var expression expressionPlayer
	prepared := make(map[string]appearanceTransaction)
	var timer *time.Timer
	var timerC <-chan time.Time
	defer func() {
		if timer != nil {
			timer.Stop()
		}
	}()
	draw := func(now time.Time) error {
		frame := resolveNativeExpression(current, &expression)
		frame, _ = clock.sample(frame, now)
		err := p.renderFrame(frame)
		if err != nil {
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
	for {
		select {
		case <-p.frameReady:
			for {
				select {
				case <-p.closed:
					return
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
						draw(time.Now())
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
						previous, hadPrevious := current, hasCurrent
						current, hasCurrent = request.Frame, true
						if err = draw(time.Now()); err != nil {
							current, hasCurrent = previous, hadPrevious
						} else if update.activate != nil {
							delete(prepared, tx.Token)
							mygo.RunOnMain(func() {
								if !p.native.IsDestroyed() {
									p.pendingPresentation = tx.Token
									p.native.Invalidate()
								}
							})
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
					}
					current, hasCurrent = update.frame, true
					draw(time.Now())
				}
			}
			schedule(time.Now())
		case <-timerC:
			if active && hasCurrent {
				draw(time.Now())
			}
			schedule(time.Now())
		case <-p.closed:
			return
		}
	}
}

func (p *Window) renderFrame(frame Frame) error {
	if p.lastImage != nil && (frame.AssetRevision != p.lastImageFrame.AssetRevision ||
		!frame.AllowRestricted && p.lastImageFrame.AllowRestricted) {
		p.renderer.invalidate()
		p.lastImage = nil
		p.lastFaceImages = [8]image.Image{}
		p.lastFaceFrames = [8]Frame{}
		p.lastParts = [8][]image.Image{}
	}
	img := p.lastImage
	if img == nil || !frame.sameImage(p.lastImageFrame) {
		var err error
		var reused bool
		if img != nil {
			img, reused, err = p.renderer.renderChanged(frame, p.lastImageFrame, img)
		}
		if !reused && err == nil {
			img, err = p.renderer.render(frame)
		}
		if err != nil {
			return err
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
	for i := 1; i < len(variants); i++ {
		if len(variantLayers[i]) == 0 {
			continue
		}
		variantFrames[i] = frame
		variantFrames[i].Layers = variantLayers[i]
		for j := 0; j < i; j++ {
			if variants[j] != nil && variantFrames[i].sameImage(variantFrames[j]) {
				variants[i] = variants[j]
				break
			}
		}
		if variants[i] == nil && p.lastFaceImages[i] != nil && variantFrames[i].sameImage(p.lastFaceFrames[i]) {
			variants[i] = p.lastFaceImages[i]
		}
		if variants[i] == nil && p.lastFaceImages[i] != nil {
			var reused bool
			var err error
			variants[i], reused, err = p.renderer.renderChanged(variantFrames[i], p.lastFaceFrames[i], p.lastFaceImages[i])
			if err != nil {
				return err
			}
			if !reused {
				variants[i] = nil
			}
		}
		if variants[i] == nil {
			var err error
			variants[i], err = p.renderer.render(variantFrames[i])
			if err != nil {
				return err
			}
		}
	}
	var parts [8][]image.Image
	for i, variant := range variants {
		if variant == nil {
			continue
		}
		for j := 0; j < i; j++ {
			if variants[j] == variant && parts[j] != nil {
				parts[i] = parts[j]
				break
			}
		}
		if parts[i] == nil && p.lastFaceImages[i] == variant && p.lastParts[i] != nil {
			parts[i] = p.lastParts[i]
		}
		if parts[i] == nil {
			var ok bool
			var err error
			parts[i], ok, err = p.renderer.imageParts(variantFrames[i])
			if err != nil {
				return err
			}
			if !ok || len(parts[i]) == 0 {
				parts[i] = nil
			}
		}
	}
	p.lastFaceImages, p.lastFaceFrames = variants, variantFrames
	p.lastParts = parts
	mygo.RunOnMain(func() {
		if p.native.IsDestroyed() {
			return
		}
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

func (p *Window) refreshInputRegion() {
	if p.image == nil || p.hidden {
		p.regionValid = false
		p.setInputRegion([]mygo.Rectangle{})
		return
	}
	picture, x, y, width, height, mirror := p.placement()
	if p.bitmapImage != picture && (p.effectivePeek() != nil || picture == p.image) {
		p.bitmap.Update(bitmapSource(picture))
		p.bitmapImage = picture
	}
	p.setInputRegion(p.projectInputRegion(picture, x, y, width, height, mirror))
	p.regionImage = picture
	p.regionGeometry = inputRegionGeometry(x, y, width, height, mirror)
	p.regionValid = true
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
	if p.effectivePeek() != nil {
		return inputRegionAt(picture, p.width, p.height, x, y, width, height, mirror)
	}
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
		peek := p.effectivePeek() != nil
		opacity := float32(1)
		if fade := p.fade; fade != nil {
			const duration = 150 * time.Millisecond
			progress := float32(time.Since(fade.start)) / float32(duration)
			if progress >= 1 || peek || c.Preferences().ReduceMotion {
				p.fade = nil
			} else {
				opacity = progress
				p.drawSprite(c, fade.image, fade.bitmap, false, 1-progress*progress*progress, false)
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

func (p *Window) drawSprite(c *ui.Context, picture image.Image, bitmap *ui.Bitmap, peek bool, opacity float32, animate bool) {
	ui.Box(c).Absolute().Left(0).Top(0).Size(float32(p.width), float32(p.height)).Opacity(opacity).PassThrough().Draw(func(painter *ui.Painter, _ ui.Rect) {
		motion := p.spriteMotion()
		paintIndex := p.faceIndex
		if !peek && p.frame.NativeAnimation != nil {
			var active bool
			motion, active = p.player.sample(painter.Now())
			motion = p.localSpriteMotion(motion)
			if animate {
				faceIndex := p.player.mouthFrame(painter.Now())
				if p.player.blinking(painter.Now()) {
					faceIndex += 3
				} else if faceIndex == 0 {
					faceIndex = p.player.gazeFrame(painter.Now())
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
					interval = nextContinuousSample(p.player.started, painter.Now(), interval)
					if due := p.player.nextFaceChange(painter.Now(), len(p.frame.BlinkLayers) > 0, len(p.frame.MouthLayers) > 0, len(p.frame.GazeLayers) > 0); due > 0 && due < interval {
						interval = due
					}
					if due := p.player.nextTrackChange(painter.Now()); due > 0 && due < interval {
						interval = due
					}
					painter.After(interval)
				}
			}
		}
		x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, motion)
		if peek {
			x, y, width, height = 0, 0, float64(p.width), float64(p.height)
		}
		if peek {
			paintSprite(painter, bitmap, x, y, width, height, false)
			if animate {
				if p.localPeek == nil && p.menuEmerge != nil && !p.menuEmergeDone {
					animation := NativeAnimation{PerformanceMode: p.frame.PerformanceMode, Animating: true}
					if interval := frameInterval(animation); interval == 0 {
						painter.AnimationFrame()
					} else {
						painter.After(nextContinuousSample(p.menuEmerge.started, painter.Now(), interval))
					}
				}
				p.pendingDraw = drawnSprite{generation: p.drawGeneration, motion: motion, faceIndex: p.faceIndex}
				select {
				case p.drawReady <- struct{}{}:
				default:
				}
			}
		} else {
			parts := p.partsAt(paintIndex)
			if animate && p.fade == nil && len(parts) > 0 {
				paintSpriteParts(painter, parts, picture.Bounds(), x, y, width, height, p.mirror)
			} else {
				paintSpriteImage(painter, bitmap, picture, x, y, width, height, p.mirror)
			}
		}
	})
}

func (p *Window) partsAt(index int) []spritePart {
	if index > 0 && index < len(p.faceParts) && p.faceImages[index] != nil {
		return p.faceParts[index]
	}
	return p.faceParts[0]
}

func paintSpriteParts(painter *ui.Painter, parts []spritePart, canvas image.Rectangle, x, y, width, height float64, mirror bool) {
	canvasW, canvasH := float64(canvas.Dx()), float64(canvas.Dy())
	if canvasW <= 0 || canvasH <= 0 {
		return
	}
	for _, part := range parts {
		bounds := part.image.Bounds()
		left := float64(bounds.Min.X - canvas.Min.X)
		if mirror {
			left = float64(canvas.Max.X - bounds.Max.X)
		}
		partX := x + width*left/canvasW
		partY := y + height*float64(bounds.Min.Y-canvas.Min.Y)/canvasH
		partW := width * float64(bounds.Dx()) / canvasW
		partH := height * float64(bounds.Dy()) / canvasH
		paintSpriteImage(painter, part.bitmap, part.image, partX, partY, partW, partH, mirror)
	}
}

func paintSpriteImage(painter *ui.Painter, bitmap *ui.Bitmap, picture image.Image, x, y, width, height float64, mirror bool) {
	if padding := spritePadding(picture); padding > 0 {
		bounds := picture.Bounds()
		padX, padY := width*float64(padding)/float64(bounds.Dx()), height*float64(padding)/float64(bounds.Dy())
		x, y, width, height = x-padX, y-padY, width+2*padX, height+2*padY
	}
	paintSprite(painter, bitmap, x, y, width, height, mirror)
}

func paintSprite(painter *ui.Painter, bitmap *ui.Bitmap, x, y, width, height float64, mirror bool) {
	// Keep ImageRegion in a non-identity transform even at a breath's
	// midpoint so the painter preserves fractional destination coordinates.
	const offset = float32(.001)
	painter.Transform(ui.Translation(offset, 0), 0, 0, func() {
		painter.ImageRegion(bitmap, ui.Rect{}, ui.Rect{X: float32(x) - offset, Y: float32(y), W: float32(width), H: float32(height)}, ui.ImageOptions{FlipX: mirror})
	})
}

func (p *Window) press(point Pointer) {
	if p.input.Ignore || p.input.InteractionLocked || p.gesture != nil {
		return
	}
	p.endWardrobePreview()
	p.drawGeneration++
	p.silentReaction.pause(time.Now())
	p.finishResize()
	d := &dragGesture{start: point, bodyPress: point.OnSprite && !p.input.BodyBlocked, edge: edgeDrag{pose: point.Pose, lift: point.ScreenY}}
	d.direct = (p.localPeek != nil || p.input.DirectDrag && !p.hasVisiblePeer()) && p.frame.Peek == nil && p.lastHit.Pose != ""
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
		p.stage.pause(time.Now())
		p.drawGeneration++
		p.native.Invalidate()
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
		result.U, result.V, result.OnSprite = spritePoint(p.currentImage(), p.width, p.height, result.X, result.Y, p.mirror, p.spriteMotion())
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
	case *spriteImage:
		return uint32(img.content.Pix[img.content.PixOffset(x, y)+3]) * 257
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
		picture := p.currentImage()
		x, y, width, height := displaySpriteRect(picture.Bounds(), p.width, p.height, p.spriteMotion())
		return picture, x, y, width, height, p.mirror
	}
	return drawPeek(p.image, p.width, p.height, *p.effectivePeek(), p.mirror), 0, 0, float64(p.width), float64(p.height), false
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
