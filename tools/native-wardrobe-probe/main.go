package main

import (
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime/debug"
	"time"

	"desket-go/internal/desktop"
	"desket-go/internal/pet"
	"github.com/egoist/mygo"
)

func encode(value any) json.RawMessage {
	data, err := json.Marshal(value)
	if err != nil {
		panic(err)
	}
	return data
}

func wardrobeBytes(host *desktop.Host, id int) (int, error) {
	sample, err := host.MemoryDiagnostics(false)
	if err != nil {
		return 0, err
	}
	var info struct {
		Windows []struct {
			ID       int
			Kind     string
			Wardrobe struct{ ThumbnailBytes int }
		}
	}
	if err := json.Unmarshal(encode(sample), &info); err != nil {
		return 0, err
	}
	for _, row := range info.Windows {
		if row.ID == id && row.Kind == "native-wardrobe" {
			return row.Wardrobe.ThumbnailBytes, nil
		}
	}
	return 0, fmt.Errorf("native wardrobe %d missing from diagnostics", id)
}

func waitForThumbnail(host *desktop.Host, id int) error {
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		window, err := host.Window(id)
		if err != nil || window.IsDestroyed() {
			return fmt.Errorf("native wardrobe closed during startup: %v", err)
		}
		if window.IsVisible() {
			bytes, err := wardrobeBytes(host, id)
			if err != nil {
				return err
			}
			if bytes > 0 {
				return nil
			}
		}
		time.Sleep(25 * time.Millisecond)
	}
	return fmt.Errorf("native wardrobe thumbnail was not ready within eight seconds")
}

func exercise(host *desktop.Host, imagePath string) (result error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			result = fmt.Errorf("native wardrobe panicked: %v\n%s", recovered, debug.Stack())
		}
		for _, id := range []int{3, 2, 1} {
			_, _ = host.Command(id, "destroy", nil)
		}
	}()
	petOptions := map[string]any{"title": "Desket self-test", "width": 160, "height": 240, "x": -32000, "y": -32000, "show": false, "desketNativePack": filepath.Dir(imagePath), "desketInstanceId": "wardrobe-self-test"}
	if err := host.Create(1, encode(petOptions)); err != nil {
		return fmt.Errorf("create native pet: %w", err)
	}
	wardrobeOptions := map[string]any{"title": "Desket wardrobe self-test", "width": 360, "height": 460, "x": -32000, "y": -32000, "show": false, "desketNativeWardrobe": true, "desketWardrobeOwner": 1, "desketInstanceId": "wardrobe-self-test"}
	wrongOwner := map[string]any{"width": 360, "height": 460, "show": false, "desketNativeWardrobe": true, "desketWardrobeOwner": 1, "desketInstanceId": "another-role"}
	if err := host.Create(3, encode(wrongOwner)); err == nil {
		return fmt.Errorf("a different role unexpectedly opened the wardrobe")
	}
	if err := host.Create(2, encode(wardrobeOptions)); err != nil {
		return fmt.Errorf("create native wardrobe: %w", err)
	}
	if err := host.Create(3, encode(wardrobeOptions)); err == nil {
		return fmt.Errorf("a role unexpectedly opened two wardrobes")
	}
	if _, err := host.Command(2, "executeJavaScript", []json.RawMessage{encode("1")}); err == nil {
		return fmt.Errorf("a native wardrobe unexpectedly accepted a web page command")
	}
	frame := pet.Frame{Width: 128, Height: 128, AssetRevision: 1, Layers: []pet.Layer{{Path: imagePath, Width: 128, Height: 128}}}
	var renderer pet.WardrobeRenderer
	renderer.Reset([]string{imagePath}, 1, false)
	if _, err := renderer.Render(frame, 96, 112, image.Rectangle{}); err != nil {
		return fmt.Errorf("render native preview fixture: %w", err)
	}
	card := map[string]any{"id": "outfit:test", "label": "Test outfit", "enabled": true, "frame": frame}
	state := map[string]any{"session": "wardrobe-self-test", "tab": "outfit", "title": "Appearance", "tabs": []map[string]string{{"id": "outfit", "label": "Outfit"}, {"id": "expression", "label": "Expression"}}, "cards": []any{card}, "preview": frame, "files": []string{imagePath}, "assetRevision": 1, "labels": map[string]string{"close": "Close wardrobe", "loading": "Loading", "tryOn": "Try on", "cancel": "Cancel", "apply": "Apply"}}
	if err := host.Send(2, "wardrobe:update", []json.RawMessage{encode(state)}); err != nil {
		return fmt.Errorf("update native wardrobe: %w", err)
	}
	if _, err := host.Command(2, "ready-native", nil); err != nil {
		return fmt.Errorf("ready native wardrobe: %w", err)
	}
	if _, err := host.Command(2, "showInactive", nil); err != nil {
		return fmt.Errorf("show native wardrobe: %w", err)
	}
	if err := waitForThumbnail(host, 2); err != nil {
		return err
	}
	initialBytes, err := wardrobeBytes(host, 2)
	if err != nil {
		return err
	}
	frame.PoseRevision++
	card["selected"], card["frame"] = true, frame
	if err := host.Send(2, "wardrobe:update", []json.RawMessage{encode(state)}); err != nil {
		return fmt.Errorf("update selected wardrobe card: %w", err)
	}
	if bytes, err := wardrobeBytes(host, 2); err != nil || bytes != initialBytes {
		return fmt.Errorf("selection cleared an unchanged thumbnail: %d (%v)", bytes, err)
	}
	frame.Layers[0].X = 1
	card["frame"] = frame
	if err := host.Send(2, "wardrobe:update", []json.RawMessage{encode(state)}); err != nil {
		return fmt.Errorf("update wardrobe preview artwork: %w", err)
	}
	if bytes, err := wardrobeBytes(host, 2); err != nil || bytes != initialBytes {
		return fmt.Errorf("preview disappeared while replacement was prepared: %d (%v)", bytes, err)
	}
	if err := host.Send(2, "wardrobe:invalidate", nil); err != nil {
		return fmt.Errorf("invalidate wardrobe preview: %w", err)
	}
	if bytes, err := wardrobeBytes(host, 2); err != nil || bytes != 0 {
		return fmt.Errorf("wardrobe preview remained after invalidation: %d (%v)", bytes, err)
	}
	if _, err := host.Command(2, "hide", nil); err != nil {
		return fmt.Errorf("hide native wardrobe: %w", err)
	}
	if _, err := host.Command(2, "destroy", nil); err != nil {
		return fmt.Errorf("close native wardrobe: %w", err)
	}
	if err := host.Create(3, encode(wardrobeOptions)); err != nil {
		return fmt.Errorf("reopen native wardrobe: %w", err)
	}
	if err := host.Send(3, "wardrobe:update", []json.RawMessage{encode(state)}); err != nil {
		return fmt.Errorf("update reopened wardrobe: %w", err)
	}
	if _, err := host.Command(3, "showInactive", nil); err != nil {
		return fmt.Errorf("show reopened wardrobe: %w", err)
	}
	if err := waitForThumbnail(host, 3); err != nil {
		return fmt.Errorf("reopened wardrobe: %w", err)
	}
	return nil
}

func run() error {
	root, err := os.Getwd()
	if err != nil {
		return err
	}
	file, err := os.CreateTemp("", "desket-wardrobe-selftest-*.png")
	if err != nil {
		return err
	}
	imagePath := file.Name()
	defer os.Remove(imagePath)
	picture := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := range 16 {
		for x := range 16 {
			picture.SetRGBA(x, y, color.RGBA{R: 180, G: 120, B: 90, A: 255})
		}
	}
	if err := png.Encode(file, picture); err != nil {
		_ = file.Close()
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	host, err := desktop.New(root, true, func(int, string, string, []json.RawMessage) (json.RawMessage, error) {
		return json.RawMessage("null"), nil
	}, func(string, any) {}, nil)
	if err != nil {
		return err
	}
	finished := make(chan error, 1)
	mygo.App.WhenReady(func() {
		go func() {
			finished <- exercise(host, imagePath)
			mygo.App.Quit()
		}()
	})
	if err := mygo.App.Run(); err != nil {
		return err
	}
	if err := <-finished; err != nil {
		return err
	}
	fmt.Println("Native wardrobe: owner checks, stable preview updates, invalidation, and reopening passed")
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
