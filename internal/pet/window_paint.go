package pet

import (
	"image"
	"math"

	"github.com/egoist/mygo/ui"
)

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
	const offset = float32(.001)
	painter.Transform(ui.Translation(offset, 0), 0, 0, func() {
		painter.ImageRegion(bitmap, ui.Rect{}, ui.Rect{X: float32(x) - offset, Y: float32(y), W: float32(width), H: float32(height)}, ui.ImageOptions{FlipX: mirror})
	})
}

// peekUiTransform builds the GPU transform matching Peek coordinates in window DIPs.
func peekUiTransform(peek Peek, scale float64) ui.Transform {
	t := ui.Translation(float32(-peek.PX), float32(-peek.PY))
	if scale > 0 && scale != 1 {
		s := float32(scale)
		t = t.Then(ui.Scaling(s, s))
	}
	if peek.FlipX {
		t = t.Then(ui.Scaling(-1, 1))
	}
	if peek.Angle != 0 {
		t = t.Then(ui.Rotation(float32(peek.Angle * 180 / math.Pi)))
	}
	return t.Then(ui.Translation(float32(peek.TX), float32(peek.TY)))
}

// edgeIndicatorRects computes the underlay and bar rectangles along a real
// screen edge inside window coordinates. It returns ok=false when the window
// does not actually touch that screen edge so the bar never floats mid-screen.
func edgeIndicatorRects(width, height int, side string, clip hitCanvas, intensity float64, reduceMotion bool) (underlay, bar ui.Rect, radius float32, ok bool) {
	if intensity <= 0.01 || side == "" {
		return ui.Rect{}, ui.Rect{}, 0, false
	}
	const edgeTolerance = 2.0
	thickness := float32(2.0 + intensity*1.5)
	if reduceMotion {
		thickness = 2.5
	}
	top := float32(max(0, clip.Y))
	bottom := float32(min(float64(height), clip.Y+clip.Height))
	left := float32(max(0, clip.X))
	right := float32(min(float64(width), clip.X+clip.Width))
	spanRatio := float32(0.32 + 0.28*clamp(intensity, 0, 1))
	switch side {
	case "left":
		if clip.X < -edgeTolerance || clip.X > float64(width) || bottom <= top {
			return ui.Rect{}, ui.Rect{}, 0, false
		}
		edgeX := float32(max(0, clip.X))
		span := max(24, (bottom-top)*spanRatio)
		y := top + (bottom-top-span)/2
		return ui.Rect{X: edgeX, Y: y - 1, W: thickness + 2, H: span + 2},
			ui.Rect{X: edgeX + 1, Y: y, W: thickness, H: span},
			thickness / 2, true
	case "right":
		edgeRight := clip.X + clip.Width
		if edgeRight > float64(width)+edgeTolerance || edgeRight < 0 || bottom <= top {
			return ui.Rect{}, ui.Rect{}, 0, false
		}
		edgeX := float32(min(float64(width), edgeRight))
		span := max(24, (bottom-top)*spanRatio)
		y := top + (bottom-top-span)/2
		return ui.Rect{X: edgeX - thickness - 2, Y: y - 1, W: thickness + 2, H: span + 2},
			ui.Rect{X: edgeX - thickness - 1, Y: y, W: thickness, H: span},
			thickness / 2, true
	case "bottom":
		edgeBottom := clip.Y + clip.Height
		if edgeBottom > float64(height)+edgeTolerance || edgeBottom < 0 || right <= left {
			return ui.Rect{}, ui.Rect{}, 0, false
		}
		edgeY := float32(min(float64(height), edgeBottom))
		span := max(24, (right-left)*spanRatio)
		x := left + (right-left-span)/2
		return ui.Rect{X: x - 1, Y: edgeY - thickness - 2, W: span + 2, H: thickness + 2},
			ui.Rect{X: x, Y: edgeY - thickness - 1, W: span, H: thickness},
			thickness / 2, true
	default:
		return ui.Rect{}, ui.Rect{}, 0, false
	}
}

// paintEdgeIndicator draws a subtle neutral white/grey line anchored strictly
// to the physical screen edge for pre-dock tension, dock lock, and pull detent.
func paintEdgeIndicator(painter *ui.Painter, width, height int, side string, clip hitCanvas, intensity float64, detentReady, reduceMotion bool) {
	underlay, bar, radius, ok := edgeIndicatorRects(width, height, side, clip, intensity, reduceMotion)
	if !ok {
		return
	}
	alpha := float32(clamp(0.22+intensity*0.56, 0, 0.78))
	barColor := ui.RGBA(232, 234, 238, alpha)
	underlayColor := ui.RGBA(32, 34, 38, alpha*0.42)
	if detentReady {
		alpha = float32(clamp(0.45+intensity*0.45, 0, 0.9))
		barColor = ui.RGBA(255, 255, 255, alpha)
		underlayColor = ui.RGBA(24, 26, 30, alpha*0.52)
	}
	painter.Fill(underlay, underlayColor, radius+1)
	painter.Fill(bar, barColor, radius)
}
