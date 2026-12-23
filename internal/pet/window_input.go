package pet

import (
	"image"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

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
	if peek := p.localPeek; !point.Canceled && peek != nil && peek.grab != nil && peek.shouldRelease() {
		peek.returnFromGrab()
	}
	p.gesture = nil
	point.Local, point.Distance = d.direct, d.distance
	if d.direct {
		bounds := p.native.Bounds()
		point.Bounds = &bounds
		point.Event, point.Pose = d.edge.event, d.edge.pose
	}
	p.edgeMotion = SpriteMotion{}
	p.dockSide, p.dockTension, p.dockArea = "", 0, mygo.Rectangle{}
	if p.localPeek != nil {
		p.localPeek.endGrab()
		p.stopPeekTimer()
		p.schedulePeek()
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
