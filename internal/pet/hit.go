package pet

import "image"

const maskSize = 40

type Hit struct {
	Width        int                        `json:"width"`
	Height       int                        `json:"height"`
	Canvas       hitCanvas                  `json:"canvas"`
	Frame        hitFrame                   `json:"frame"`
	Mask         [maskSize * maskSize]uint8 `json:"mask"`
	Regions      [0]struct{}                `json:"regions"`
	Pose         string                     `json:"pose"`
	Outfit       string                     `json:"outfit"`
	PoseRevision int                        `json:"poseRevision"`
}

type hitCanvas struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type hitFrame struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

func sampleHit(sprite image.Image, width, height int, frame Frame) Hit {
	bounds := sprite.Bounds()
	hit := Hit{Width: maskSize, Height: maskSize, Pose: frame.Pose, Outfit: frame.Outfit, PoseRevision: frame.PoseRevision}
	hit.Canvas.X, hit.Canvas.Y, hit.Canvas.Width, hit.Canvas.Height = spriteRect(bounds, width, height)
	hit.Frame.Width, hit.Frame.Height = width, height
	for y := range maskSize {
		sourceY := bounds.Min.Y + (2*y+1)*bounds.Dy()/(2*maskSize)
		for x := range maskSize {
			// The runtime applies mirroring when it reads this source-space mask.
			sourceX := bounds.Min.X + (2*x+1)*bounds.Dx()/(2*maskSize)
			alpha := alphaAt(sprite, sourceX, sourceY)
			hit.Mask[y*maskSize+x] = uint8(alpha >> 8)
		}
	}
	return hit
}
