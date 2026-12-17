package pet

import (
	"image"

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
