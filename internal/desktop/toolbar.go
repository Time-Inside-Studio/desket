package desktop

import (
	"encoding/json"
	"sync"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

type toolbarState struct {
	Expanded bool
	Sleeping bool
	Labels   map[string]string
	Badge    toolbarRect
	Buttons  []toolbarRect
}

type toolbarRect struct {
	X, Y, Width, Height float32
}

type Toolbar struct {
	window   *mygo.Window
	mu       sync.RWMutex
	state    toolbarState
	onAction func(string)
}

func NewToolbar(options mygo.WindowOptions, onAction func(string)) *Toolbar {
	toolbar := &Toolbar{
		onAction: onAction,
		state: toolbarState{
			Labels: map[string]string{
				"badge":  "操作",
				"feed":   "喂食",
				"rest":   "休息",
				"chat":   "聊天",
				"search": "搜索",
				"hide":   "隐藏",
			},
		},
	}
	options.Content = ui.View(toolbar.view)
	toolbar.window = mygo.NewWindow(options)
	return toolbar
}

func (toolbar *Toolbar) Native() *mygo.Window {
	return toolbar.window
}

func (toolbar *Toolbar) Update(channel string, raw json.RawMessage) error {
	var value map[string]any
	if len(raw) != 0 {
		if err := json.Unmarshal(raw, &value); err != nil {
			return err
		}
	}

	toolbar.mu.Lock()
	if channel == "toolbar:layout" {
		if expanded, ok := value["expanded"].(bool); ok {
			toolbar.state.Expanded = expanded
		}
		if labels, ok := value["labels"].(map[string]any); ok {
			for key, item := range labels {
				if label, ok := item.(string); ok && label != "" {
					toolbar.state.Labels[key] = label
				}
			}
		}
		toolbar.state.Badge = readToolbarRect(value["badge"])
		if buttons, ok := value["buttons"].([]any); ok {
			toolbar.state.Buttons = make([]toolbarRect, 0, len(buttons))
			for _, button := range buttons {
				toolbar.state.Buttons = append(toolbar.state.Buttons, readToolbarRect(button))
			}
		}
	}
	if channel == "state:update" {
		if sleeping, ok := value["sleeping"].(bool); ok {
			toolbar.state.Sleeping = sleeping
		}
	}
	toolbar.mu.Unlock()

	mygo.RunOnMain(func() {
		if !toolbar.window.IsDestroyed() {
			toolbar.window.Invalidate()
		}
	})
	return nil
}

func readToolbarRect(raw any) toolbarRect {
	value, _ := raw.(map[string]any)
	number := func(key string) float32 {
		value, _ := value[key].(float64)
		return float32(value)
	}
	return toolbarRect{X: number("x"), Y: number("y"), Width: number("width"), Height: number("height")}
}

func (toolbar *Toolbar) label(key string) string {
	toolbar.mu.RLock()
	defer toolbar.mu.RUnlock()
	if label := toolbar.state.Labels[key]; label != "" {
		return label
	}
	return key
}

func (toolbar *Toolbar) expanded() bool {
	toolbar.mu.RLock()
	defer toolbar.mu.RUnlock()
	return toolbar.state.Expanded
}

func (toolbar *Toolbar) sleeping() bool {
	toolbar.mu.RLock()
	defer toolbar.mu.RUnlock()
	return toolbar.state.Sleeping
}

func (toolbar *Toolbar) geometry() (toolbarRect, []toolbarRect) {
	toolbar.mu.RLock()
	defer toolbar.mu.RUnlock()
	buttons := append([]toolbarRect(nil), toolbar.state.Buttons...)
	return toolbar.state.Badge, buttons
}

func (toolbar *Toolbar) action(action string) {
	if toolbar.onAction != nil {
		go toolbar.onAction(action)
	}
}

func (toolbar *Toolbar) view(c *ui.Context) {
	ui.Column(c).Fill().Radius(12).Background(ui.RGBA(25, 25, 32, 0.92)).Children(func() {
		badge, buttons := toolbar.geometry()
		if badge.Width == 0 {
			badge = toolbarRect{Width: 64, Height: 40}
		}
		if ui.PrimaryButton(c, toolbar.label("badge")).Absolute().Left(badge.X).Top(badge.Y).Width(badge.Width).Height(badge.Height).Clicked() {
			toolbar.action("toggle")
		}
		if !toolbar.expanded() {
			return
		}
		keys := []struct{ key, action string }{{"feed", "feed"}, {"rest", "rest"}, {"chat", "chat"}, {"search", "search"}, {"hide", "hide"}}
		for index, item := range keys {
			if index < len(buttons) {
				toolbar.button(c, item.key, item.action, buttons[index])
			}
		}
	})
}

func (toolbar *Toolbar) button(c *ui.Context, key, action string, rect toolbarRect) {
	label := toolbar.label(key)
	if key == "rest" && toolbar.sleeping() {
		label = "叫醒"
	}
	if ui.Button(c, label).Absolute().Left(rect.X).Top(rect.Y).Width(rect.Width).Height(rect.Height).Clicked() {
		toolbar.action(action)
	}
}
