package pet

import (
	"encoding/json"
	"fmt"
	"image"
	"image/draw"
	_ "image/png"
	"os"
	"path/filepath"
	"sort"
	"strings"

	_ "golang.org/x/image/webp"
)

type packManifest struct {
	Entrypoints struct {
		Appearance      string `json:"appearance"`
		AppearanceRules string `json:"appearanceRules"`
	} `json:"entrypoints"`
}
type asset struct {
	File                       string `json:"file"`
	X, Y, Width, Height, Order int
}
type pose struct {
	Width, Height         int
	Bodies                map[string]map[string]string   `json:"bodies"`
	RuntimeEyes           map[string]string              `json:"runtimeEyes"`
	RuntimeEyesByOutfit   map[string]map[string]string   `json:"runtimeEyesByOutfit"`
	RuntimeMouths         map[string][]string            `json:"runtimeMouths"`
	RuntimeMouthsByOutfit map[string]map[string][]string `json:"runtimeMouthsByOutfit"`
	Headwear              map[string]string              `json:"headwear"`
	Waist                 map[string]string              `json:"waist"`
}
type appearance struct {
	Composition struct {
		Assets map[string]asset `json:"assets"`
		Poses  map[string]pose  `json:"poses"`
	} `json:"composition"`
}
type rules struct {
	Defaults struct{ Pose, Outfit, Headwear, Waist string } `json:"defaults"`
}

// LoadPack composes the default standing frame of an installed layered-v1 pack.
// Dynamic expressions, animation and wardrobe changes can be sent via SetImage.
func LoadPack(root string) (image.Image, error) {
	root, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, err
	}
	root, err = filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	var manifest packManifest
	if err := readJSON(root, "character-pack.json", &manifest); err != nil {
		return nil, err
	}
	var a appearance
	if err := readJSON(root, manifest.Entrypoints.Appearance, &a); err != nil {
		return nil, err
	}
	var r rules
	if err := readJSON(root, manifest.Entrypoints.AppearanceRules, &r); err != nil {
		return nil, err
	}
	p, ok := a.Composition.Poses[r.Defaults.Pose]
	if !ok || p.Width <= 0 || p.Height <= 0 || p.Width > 4096 || p.Height > 4096 {
		return nil, fmt.Errorf("invalid default pose %q", r.Defaults.Pose)
	}
	body := p.Bodies[r.Defaults.Outfit]["default"]
	if body == "" {
		return nil, fmt.Errorf("missing body for outfit %q", r.Defaults.Outfit)
	}
	eyes, mouths := p.RuntimeEyes, p.RuntimeMouths
	if p.RuntimeEyesByOutfit != nil {
		eyes = p.RuntimeEyesByOutfit[r.Defaults.Outfit]
	}
	if p.RuntimeMouthsByOutfit != nil {
		mouths = p.RuntimeMouthsByOutfit[r.Defaults.Outfit]
	}
	ids := []string{body, eyes["neutral"], p.Headwear[r.Defaults.Headwear], p.Waist[r.Defaults.Waist]}
	if len(mouths["neutral"]) > 0 {
		ids = append(ids, mouths["neutral"][0])
	}
	var layers []asset
	seen := map[string]bool{}
	for _, id := range ids {
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		layer, ok := a.Composition.Assets[id]
		if !ok {
			return nil, fmt.Errorf("missing asset %q", id)
		}
		layers = append(layers, layer)
	}
	sort.SliceStable(layers, func(i, j int) bool { return layers[i].Order < layers[j].Order })
	canvas := image.NewRGBA(image.Rect(0, 0, p.Width, p.Height))
	for _, layer := range layers {
		path, err := packPath(root, layer.File)
		if err != nil {
			return nil, err
		}
		file, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		img, _, decodeErr := image.Decode(file)
		closeErr := file.Close()
		if decodeErr != nil {
			return nil, fmt.Errorf("decode %s: %w", layer.File, decodeErr)
		}
		if closeErr != nil {
			return nil, closeErr
		}
		if layer.Width <= 0 || layer.Height <= 0 {
			return nil, fmt.Errorf("invalid dimensions for %s", layer.File)
		}
		// Asset coordinates are in pose canvas pixels. Scale assets when their declared size differs.
		rect := image.Rect(layer.X, layer.Y, layer.X+layer.Width, layer.Y+layer.Height).Intersect(canvas.Bounds())
		for y := rect.Min.Y; y < rect.Max.Y; y++ {
			for x := rect.Min.X; x < rect.Max.X; x++ {
				sx := img.Bounds().Min.X + (x-layer.X)*img.Bounds().Dx()/layer.Width
				sy := img.Bounds().Min.Y + (y-layer.Y)*img.Bounds().Dy()/layer.Height
				draw.Draw(canvas, image.Rect(x, y, x+1, y+1), img, image.Pt(sx, sy), draw.Over)
			}
		}
	}
	return canvas, nil
}

func readJSON(root, name string, dst any) error {
	path, err := packPath(root, name)
	if err != nil {
		return err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, dst); err != nil {
		return fmt.Errorf("parse %s: %w", name, err)
	}
	return nil
}

func packPath(root, name string) (string, error) {
	if name == "" || filepath.IsAbs(name) {
		return "", fmt.Errorf("invalid pack path %q", name)
	}
	path, err := filepath.EvalSymlinks(filepath.Join(root, name))
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(root, path)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("pack path escapes root: %q", name)
	}
	return path, nil
}
