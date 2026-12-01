package main

import (
	"bytes"
	"image/jpeg"
	"testing"
)

func TestModelImageResizesAndCompositesOnWhite(t *testing.T) {
	pixels := make([]byte, 1600*8*4)
	encoded, err := encodeModelImage(imageInput{Data: pixels, Width: 1600, Height: 8})
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := jpeg.Decode(bytes.NewReader(encoded))
	if err != nil {
		t.Fatal(err)
	}
	if decoded.Bounds().Dx() != 1280 || decoded.Bounds().Dy() != 6 {
		t.Fatalf("unexpected image size: %v", decoded.Bounds())
	}
	r, g, b, _ := decoded.At(10, 1).RGBA()
	if r != 65535 || g != 65535 || b != 65535 {
		t.Fatalf("transparent area became (%d, %d, %d), want white", r, g, b)
	}
}

func TestModelImageRejectsInvalidRawSize(t *testing.T) {
	if _, err := encodeModelImage(imageInput{Data: []byte{0, 0, 0}, Width: 1, Height: 1}); err == nil {
		t.Fatal("expected invalid RGBA dimensions")
	}
}
