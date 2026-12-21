package pet

import (
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestPreparationChecksResourcesAndVisibilityBeforeReady(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.SetRGBA(0, 0, color.RGBA{R: 255, A: 255})
	path := filepath.Join(t.TempDir(), "body.png")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err = png.Encode(file, img); err != nil {
		_ = file.Close()
		t.Fatal(err)
	}
	if err = file.Close(); err != nil {
		t.Fatal(err)
	}
	window := &Window{}
	prepared := make(map[string]appearanceTransaction)
	tx := appearanceTransaction{SessionID: "session", Epoch: 1, Revision: 4, EventID: "event", Token: "token"}
	request := appearancePreparation{Transaction: tx, Frame: Frame{Width: 2, Height: 2, AssetRevision: 3,
		Layers: []Layer{{Path: path, Width: 2, Height: 2}}}}
	current := Frame{AssetRevision: 3}
	if err := window.prepareAppearance(prepared, request, current, true); err != nil {
		t.Fatal(err)
	}
	if prepared[tx.Token] != tx {
		t.Fatal("prepared transaction was not retained")
	}
	if cached, ok := window.preparedSprites[tx.Token]; !ok || cached.image == nil || !cached.frame.sameImage(request.Frame) {
		t.Fatal("prepared sprite was not cached for activation reuse")
	}
	if err := presentAppearance(prepared, request, current, true, false); err != nil {
		t.Fatalf("prepared presentation was rejected: %v", err)
	}
	request.Frame.AllowRestricted = true
	if err := presentAppearance(prepared, request, current, true, false); err == nil {
		t.Fatal("preview widened the current visibility scope")
	}
	if err := presentAppearance(prepared, request, current, true, true); err != nil {
		t.Fatalf("committed presentation did not adopt its new visibility scope: %v", err)
	}
	request.Frame.AllowRestricted = false
	if err := window.prepareAppearance(prepared, request, current, true); err != nil {
		t.Fatalf("repeated preparation should be idempotent: %v", err)
	}
	request.Transaction.EventID = "other"
	if err := presentAppearance(prepared, request, current, true, false); err == nil {
		t.Fatal("presentation accepted a different event using the same token")
	}
	if err := window.prepareAppearance(prepared, request, current, true); err == nil {
		t.Fatal("a token was reused for a different transaction")
	}
	request.Transaction.Token = "new"
	request.Frame.AllowRestricted = true
	if err := window.prepareAppearance(prepared, request, current, true); err == nil {
		t.Fatal("preparation used resources outside the current visibility scope")
	}
	request.Frame.AllowRestricted = false
	request.Frame.AssetRevision = 4
	if err := window.prepareAppearance(prepared, request, current, true); err == nil {
		t.Fatal("preparation accepted a stale asset revision")
	}
	request.Frame.AssetRevision = 3
	request.Frame.Layers[0].Path = filepath.Join(t.TempDir(), "missing.png")
	if err := window.prepareAppearance(prepared, request, current, true); err == nil {
		t.Fatal("preparation acknowledged an unavailable resource")
	}
}
