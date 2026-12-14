package desktop

import (
	"bytes"
	"encoding/json"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"
	"sync"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	_ "golang.org/x/image/webp"
)

type toolbarArtwork struct {
	CollectionBadge []byte `json:"collectionBadge"`
	RoleBadge       string `json:"roleBadge"`
}

func (artwork toolbarArtwork) bitmap() *ui.Bitmap {
	if len(artwork.CollectionBadge) > 0 {
		if bitmap := decodeToolbarBadge(bytes.NewReader(artwork.CollectionBadge)); bitmap != nil {
			return bitmap
		}
	}
	if artwork.RoleBadge == "" {
		return nil
	}
	file, err := os.Open(artwork.RoleBadge)
	if err != nil {
		return nil
	}
	defer file.Close()
	return decodeToolbarBadge(file)
}

func decodeToolbarBadge(source io.ReadSeeker) *ui.Bitmap {
	config, _, err := image.DecodeConfig(source)
	const maxPixels = 4096 * 4096
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > maxPixels/config.Height {
		return nil
	}
	if _, err := source.Seek(0, io.SeekStart); err != nil {
		return nil
	}
	picture, _, err := image.Decode(source)
	if err != nil {
		return nil
	}
	return ui.NewBitmap(picture)
}

type toolbarLayout struct {
	Expanded bool
	Labels   map[string]string
	Badge    toolbarRect
	Buttons  []toolbarRect
}

type toolbarStatus struct {
	Sleeping           bool
	InteractionEnabled bool
}

type toolbarRect struct {
	X, Y, Width, Height float32
}

func (rect toolbarRect) place(element ui.Element) ui.Element {
	return element.Absolute().Left(rect.X).Top(rect.Y).Size(rect.Width, rect.Height)
}

type Toolbar struct {
	window   *mygo.Window
	badge    *ui.Bitmap
	mu       sync.RWMutex
	layout   toolbarLayout
	status   toolbarStatus
	onAction func(string)
}

func NewToolbar(options mygo.WindowOptions, artwork toolbarArtwork, onAction func(string)) *Toolbar {
	toolbar := &Toolbar{badge: artwork.bitmap(), onAction: onAction}
	options.Content = ui.View(toolbar.view)
	toolbar.window = mygo.NewWindow(options)
	return toolbar
}

func (toolbar *Toolbar) Native() *mygo.Window {
	return toolbar.window
}

func (toolbar *Toolbar) Update(channel string, raw json.RawMessage) error {
	switch channel {
	case "toolbar:layout":
		var layout toolbarLayout
		if err := json.Unmarshal(raw, &layout); err != nil {
			return err
		}
		toolbar.mu.Lock()
		toolbar.layout = layout
		toolbar.mu.Unlock()
	case "state:update":
		var status toolbarStatus
		if err := json.Unmarshal(raw, &status); err != nil {
			return err
		}
		toolbar.mu.Lock()
		changed := toolbar.status != status
		toolbar.status = status
		toolbar.mu.Unlock()
		if !changed {
			return nil
		}
	default:
		return nil
	}
	mygo.RunOnMain(func() {
		if !toolbar.window.IsDestroyed() {
			toolbar.window.Invalidate()
		}
	})
	return nil
}

func (toolbar *Toolbar) action(action string) {
	if toolbar.onAction != nil {
		go toolbar.onAction(action)
	}
}

func (toolbar *Toolbar) view(c *ui.Context) {
	toolbar.mu.RLock()
	layout, status := toolbar.layout, toolbar.status
	toolbar.mu.RUnlock()

	theme := *c.Theme()
	theme.Background = ui.Color{}
	c.SetTheme(&theme)
	root := ui.Box(c).Fill().Background(ui.Color{})
	root.ObserveInput(func(event ui.InputEvent) {
		if event.Kind == ui.InputPointerUp && event.Button == 1 && !event.Canceled {
			toolbar.action("menu")
		}
	})
	root.Children(func() {
		if layout.Badge.Width <= 0 || layout.Badge.Height <= 0 {
			return
		}
		label := layout.Labels["expand"]
		if layout.Expanded {
			label = layout.Labels["collapse"]
		}
		var badge ui.Element
		if toolbar.badge == nil {
			badge = layout.Badge.place(ui.PrimaryButton(c, layout.Labels["badge"]))
		} else {
			badge = layout.Badge.place(ui.Image(c, toolbar.badge).Fit(ui.Contain)).
				Role(ui.RoleButton).Focusable().FocusRing(true)
		}
		badge.Label(label).Tooltip(label).OnClick(func() { toolbar.action("toggle") })

		if !layout.Expanded {
			return
		}
		c.OnWindowShortcut(0, ui.KeyEscape, func() { toolbar.action("collapse") })
		for index, action := range []string{"feed", "rest", "chat", "search", "hide"} {
			if index >= len(layout.Buttons) {
				break
			}
			label := layout.Labels[action]
			if action == "rest" && status.Sleeping {
				label = layout.Labels["wake"]
			}
			disabled := (action == "feed" || action == "rest") && !status.InteractionEnabled
			button := ui.Button(c, label).Disabled(disabled)
			layout.Buttons[index].place(button).OnClick(func() { toolbar.action(action) })
		}
	})
}
