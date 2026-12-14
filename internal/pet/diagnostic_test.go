package pet

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
)

func TestRenderFailureIdentifiesMissingLayer(t *testing.T) {
	file := filepath.Join(t.TempDir(), "missing.png")
	renderer := frameRenderer{}
	_, err := renderer.render(Frame{Width: 100, Height: 100, Layers: []Layer{{Path: file}}})
	var pathError *os.PathError
	if !errors.As(err, &pathError) || pathError.Path != file || !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("missing layer should retain its path and cause: %v", err)
	}
}
