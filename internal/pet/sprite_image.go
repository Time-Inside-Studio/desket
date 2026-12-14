package pet

import (
	"image"
	"image/color"
)

// spriteImage keeps transparent pixels around the logical canvas. Sampling
// the image edge inside the texture gives fractional movement a smooth alpha
// ramp even when the backend quantizes coverage at a texture's outer edge.
type spriteImage struct {
	content *image.RGBA
	pixels  *image.RGBA
	padding int
}

func (s *spriteImage) ColorModel() color.Model { return color.RGBAModel }
func (s *spriteImage) Bounds() image.Rectangle { return s.content.Bounds() }
func (s *spriteImage) At(x, y int) color.Color { return s.content.At(x, y) }

func newSpriteCanvas(width, height int) (*image.RGBA, image.Image) {
	return newSpriteCanvasForBounds(image.Rect(0, 0, width, height))
}

func newSpriteCanvasForBounds(bounds image.Rectangle) (*image.RGBA, image.Image) {
	width, height := bounds.Dx(), bounds.Dy()
	if width < 32 || height < 32 {
		canvas := image.NewRGBA(bounds)
		return canvas, canvas
	}
	const padding = 16
	pixels := image.NewRGBA(image.Rect(0, 0, width+2*padding, height+2*padding))
	content := &image.RGBA{Pix: pixels.Pix[pixels.PixOffset(padding, padding):], Stride: pixels.Stride, Rect: bounds}
	return content, &spriteImage{content: content, pixels: pixels, padding: padding}
}

func spriteContent(img image.Image) image.Image {
	if sprite, ok := img.(*spriteImage); ok {
		return sprite.content
	}
	return img
}

func spriteStorageBytes(bounds image.Rectangle) int {
	width, height := bounds.Dx(), bounds.Dy()
	if width >= 32 && height >= 32 {
		width, height = width+32, height+32
	}
	return width * height * 4
}

func bitmapSource(img image.Image) image.Image {
	if sprite, ok := img.(*spriteImage); ok {
		return sprite.pixels
	}
	return img
}

func spritePadding(img image.Image) int {
	if sprite, ok := img.(*spriteImage); ok {
		return sprite.padding
	}
	return 0
}

func spriteImageBytes(img image.Image) int {
	if img == nil {
		return 0
	}
	bounds := bitmapSource(img).Bounds()
	return bounds.Dx() * bounds.Dy() * 4
}
