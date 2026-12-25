package pet

import (
	"image"
	"io"
)

func decodePetImage(r io.Reader) (image.Image, error) {
	img, format, err := image.Decode(r)
	if err != nil || format != "webp" {
		return img, err
	}

	// VP8 planes use limited-range BT.601, unlike Go's full-range YCbCr.
	// Lossless WebP already carries RGB and needs no correction.
	var planes *image.YCbCr
	var alpha *image.NYCbCrA
	switch src := img.(type) {
	case *image.YCbCr:
		planes = src
	case *image.NYCbCrA:
		planes, alpha = &src.YCbCr, src
	default:
		return img, nil
	}

	rect := planes.Bounds()
	dst := image.NewNRGBA(rect)
	for y := rect.Min.Y; y < rect.Max.Y; y++ {
		yi := planes.YOffset(rect.Min.X, y)
		ci := planes.COffset(rect.Min.X, y)
		di := dst.PixOffset(rect.Min.X, y)
		ai := 0
		if alpha != nil {
			ai = alpha.AOffset(rect.Min.X, y)
		}
		for x := rect.Min.X; x < rect.Max.X; x++ {
			// VP8 is 4:2:0. Keep its chroma sample placement and round
			// only the final channels (libwebp src/dsp/yuv.h, scale 1000).
			c := ci + x/2 - rect.Min.X/2
			l := 1164 * (int(planes.Y[yi]) - 16)
			u := int(planes.Cb[c]) - 128
			v := int(planes.Cr[c]) - 128
			a := byte(255)
			if alpha != nil {
				a = alpha.A[ai]
				ai++
			}
			pixel := dst.Pix[di : di+4]
			pixel[0] = webpChannel(l + 1596*v)
			pixel[1] = webpChannel(l - 392*u - 813*v)
			pixel[2] = webpChannel(l + 2017*u)
			pixel[3] = a
			yi++
			di += 4
		}
	}
	return dst, nil
}

func webpChannel(value int) byte {
	return byte(min(255, max(0, (value+500)/1000)))
}
