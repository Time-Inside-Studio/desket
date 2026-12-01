package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	_ "image/png"

	imagedraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

type imageInput struct {
	Data          []byte
	Width, Height int
}

func normalizeImage(raw json.RawMessage) (any, error) {
	var input imageInput
	if err := json.Unmarshal(raw, &input); err != nil {
		return nil, err
	}
	return encodeModelImage(input)
}

func encodeModelImage(input imageInput) ([]byte, error) {
	const maxPixels = 16_000_000
	var source image.Image
	if input.Width != 0 || input.Height != 0 {
		if input.Width <= 0 || input.Height <= 0 || input.Width > maxPixels/input.Height ||
			len(input.Data) != input.Width*input.Height*4 {
			return nil, errors.New("invalid RGBA dimensions")
		}
		source = &image.NRGBA{Pix: input.Data, Stride: input.Width * 4, Rect: image.Rect(0, 0, input.Width, input.Height)}
	} else {
		config, _, err := image.DecodeConfig(bytes.NewReader(input.Data))
		if err != nil {
			return nil, err
		}
		if config.Width < 1 || config.Height < 1 || config.Width > maxPixels/config.Height {
			return nil, errors.New("image exceeds pixel limit")
		}
		source, _, err = image.Decode(bytes.NewReader(input.Data))
		if err != nil {
			return nil, err
		}
	}
	bounds := source.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if longest := max(width, height); longest > 1280 {
		width, height = max(1, (width*1280+longest/2)/longest), max(1, (height*1280+longest/2)/longest)
	}
	canvas := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	if width == bounds.Dx() && height == bounds.Dy() {
		draw.Draw(canvas, canvas.Bounds(), source, bounds.Min, draw.Over)
	} else {
		imagedraw.BiLinear.Scale(canvas, canvas.Bounds(), source, bounds, draw.Over, nil)
	}
	var encoded bytes.Buffer
	if err := jpeg.Encode(&encoded, canvas, &jpeg.Options{Quality: 85}); err != nil {
		return nil, err
	}
	return encoded.Bytes(), nil
}
