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
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	_ "golang.org/x/image/webp"
)

type toolbarArtwork struct {
	CollectionBadge   MediaFile            `json:"collectionBadge"`
	RoleBadge         string               `json:"roleBadge"`
	CollectionActions map[string]MediaFile `json:"collectionActions"`
	RoleActions       map[string]string    `json:"roleActions"`
	PlatformBadge     []byte               `json:"-"`
}

var toolbarActions = [...]string{"feed", "rest", "chat", "hide"}

func (artwork toolbarArtwork) badgeBitmap() *ui.Bitmap {
	if bitmap := toolbarBitmap(artwork.RoleBadge, artwork.CollectionBadge); bitmap != nil {
		return bitmap
	}
	return decodeToolbarImage(bytes.NewReader(artwork.PlatformBadge))
}

func toolbarBitmap(role string, collection MediaFile) *ui.Bitmap {
	if role != "" {
		file, err := os.Open(role)
		if err == nil {
			defer file.Close()
			if bitmap := decodeToolbarImage(file); bitmap != nil {
				return bitmap
			}
		}
	}
	if file, err := collection.Open(); err == nil {
		defer file.Close()
		return decodeToolbarImage(file)
	}
	return nil
}

func decodeToolbarImage(source io.ReadSeeker) *ui.Bitmap {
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
	Crowded  bool
	Labels   map[string]string
	Badge    toolbarRect
	Buttons  []toolbarRect
	More     *toolbarRect
}

type toolbarStatus struct {
	Sleeping           bool
	Walking            bool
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
	icons    map[string]*ui.Bitmap
	mu       sync.RWMutex
	layout   toolbarLayout
	status   toolbarStatus
	onAction func(string)
	// Visibility and drawing advance on the UI thread.
	visible      bool
	badgeFrom    float32
	badgeChanged time.Time
	reduceMotion bool
}

const toolbarBadgeDuration = 160 * time.Millisecond
const toolbarMenuDuration = 190 * time.Millisecond
const toolbarStaggerDelay = 22 * time.Millisecond

func NewToolbar(options mygo.WindowOptions, theme *nativeTheme, artwork toolbarArtwork, onAction func(string)) *Toolbar {
	toolbar := &Toolbar{
		badge: artwork.badgeBitmap(),
		icons: make(map[string]*ui.Bitmap), onAction: onAction,
	}
	for _, action := range toolbarActions {
		toolbar.icons[action] = toolbarBitmap(artwork.RoleActions[action], artwork.CollectionActions[action])
	}
	toolbar.icons["wake"] = toolbarBitmap(artwork.RoleActions["wake"], artwork.CollectionActions["wake"])
	options.Content = ui.View(theme.wrap(toolbar.view))
	toolbar.window = mygo.NewWindow(options)
	return toolbar
}

func (toolbar *Toolbar) Native() *mygo.Window {
	return toolbar.window
}

func (toolbar *Toolbar) badgeOpacity(now time.Time) float32 {
	var target float32
	if toolbar.visible {
		target = 1
	}
	if toolbar.reduceMotion {
		return target
	}
	progress := min(1, max(0, float32(now.Sub(toolbar.badgeChanged))/float32(toolbarBadgeDuration)))
	remaining := 1 - progress
	return target + (toolbar.badgeFrom-target)*remaining*remaining*remaining
}

func (toolbar *Toolbar) setVisible(visible, activate bool) {
	mygo.RunOnMain(func() {
		window := toolbar.window
		if window.IsDestroyed() || toolbar.visible == visible {
			return
		}
		now := time.Now()
		toolbar.badgeFrom = toolbar.badgeOpacity(now)
		toolbar.badgeChanged = now
		toolbar.visible = visible
		window.SetIgnoreMouseEvents(!visible)
		if visible {
			if activate {
				window.Show()
			} else {
				window.ShowInactive()
			}
			window.Invalidate()
			return
		}
		if toolbar.reduceMotion {
			window.Hide()
			return
		}
		window.Invalidate()
		time.AfterFunc(toolbarBadgeDuration, func() {
			mygo.RunOnMain(func() {
				if toolbar.badgeChanged == now && !window.IsDestroyed() {
					window.Hide()
				}
			})
		})
	})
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
	tooltipBg := theme.Surface
	tooltipFg := theme.Text
	tooltipBorder := theme.Border.Alpha(0.85)
	theme.Background = ui.Color{}
	theme.TooltipDelay = nativeTooltipDelay
	c.SetTheme(&theme)
	toolbar.reduceMotion = c.Preferences().ReduceMotion
	now := c.Now()
	opacity := toolbar.badgeOpacity(now)
	if !toolbar.reduceMotion && now.Sub(toolbar.badgeChanged) < toolbarBadgeDuration {
		c.AnimationFrame()
	}
	shadowColor := ui.RGBA(0, 0, 0, 0.14)
	if theme.Surface.R < 128 && theme.Surface.G < 128 && theme.Surface.B < 128 {
		shadowColor = ui.RGBA(0, 0, 0, 0.36)
	}
	root := ui.Box(c).Fill().Background(ui.Color{})
	root.ObserveInput(func(event ui.InputEvent) {
		if toolbar.visible && event.Kind == ui.InputPointerUp && event.Button == 1 && !event.Canceled {
			toolbar.action("menu")
		}
	})
	var menuTarget float32
	if toolbar.visible && layout.Expanded {
		menuTarget = 1
	}
	menuProgress := root.Animate("menu", menuTarget, toolbarMenuDuration)
	statusText := ""
	switch {
	case status.Sleeping:
		statusText = layout.Labels["statusSleeping"]
	case status.Walking:
		statusText = layout.Labels["statusWalking"]
	}
	root.Children(func() {
		if layout.Badge.Width <= 0 || layout.Badge.Height <= 0 {
			return
		}
		if layout.Crowded && (menuTarget > 0 || menuProgress > 0) {
			ui.Box(c).Fill().Radius(nativePanelRadius).
				Background(theme.Surface).
				Border(1, theme.Border.Alpha(0.75)).
				Opacity(opacity * menuProgress).PassThrough()
		}
		label := layout.Labels["expand"]
		if layout.Expanded {
			label = layout.Labels["collapse"]
		}
		badgeTip := label
		if statusText != "" {
			badgeTip = label + " · " + statusText
		}
		var badge ui.Element
		if toolbar.badge == nil {
			badge = layout.Badge.place(ui.PrimaryButton(c, layout.Labels["badge"]))
		} else {
			badge = layout.Badge.place(ui.Box(c)).Role(ui.RoleButton).Focusable().FocusRing(true)
			if menuTarget == 1 {
				badge.Radius(layout.Badge.Width/2).Border(2, theme.Accent.Alpha(0.65)).Background(theme.Surface.Alpha(0.35))
			}
			var scale, emphasis float32 = 1, 1
			switch {
			case badge.Pressed():
				scale, emphasis = .93, .72
			case badge.Hovered():
				scale, emphasis = 1.05, .88
			}
			scale = badge.Animate("hover-scale", scale, 100*time.Millisecond)
			emphasis = badge.Animate("hover-opacity", emphasis, 100*time.Millisecond)
			badge.Children(func() {
				ui.Image(c, toolbar.badge).Fill().Fit(ui.Contain).PassThrough().
					TransformOrigin(.5, .5).Scale(scale, scale).Opacity(emphasis)
				if statusText != "" {
					dotColor := theme.Accent
					if status.Sleeping {
						dotColor = ui.Hex("#D97706")
					}
					ui.Box(c).Absolute().Right(2).Top(2).Size(10, 10).Radius(5).
						Background(dotColor).Border(1.5, theme.Surface).PassThrough()
				}
			})
		}
		badge.Label(label).Opacity(opacity)
		activeTip := ""
		var activeTipRect toolbarRect
		if toolbar.visible {
			badge.Cursor(ui.CursorPointer).OnClick(func() { toolbar.action("toggle") })
			if badge.Hovered() && !layout.Expanded && statusText != "" {
				activeTip = badgeTip
				activeTipRect = layout.Badge
			}
		} else {
			badge.PassThrough()
		}

		if menuTarget == 0 && menuProgress == 0 {
			return
		}
		if menuTarget == 1 {
			c.OnWindowShortcut(0, ui.KeyEscape, func() { toolbar.action("collapse") })
		}
		for index, action := range toolbarActions {
			if index >= len(layout.Buttons) {
				break
			}
			effectiveAction := action
			appearance := action
			if !status.InteractionEnabled {
				if action == "feed" && layout.Labels["wardrobe"] != "" {
					effectiveAction = "wardrobe"
					appearance = "wardrobe"
				} else if action == "rest" && layout.Labels["journal"] != "" {
					effectiveAction = "journal"
					appearance = "journal"
				}
			}
			if effectiveAction == "rest" && status.Sleeping {
				appearance = "wake"
			}
			label := layout.Labels[appearance]
			disabled := (effectiveAction == "feed" || effectiveAction == "rest") && !status.InteractionEnabled
			rect := layout.Buttons[index]
			icon := toolbar.icons[appearance]
			var button ui.Element
			if icon != nil && rect.Width >= 64 && rect.Height >= 20 {
				button = ui.Button(c, "").Label(label).Gap(nativeUnit).Children(func() {
					picture := ui.Image(c, icon).Size(20, 20).Fit(ui.Contain).PassThrough()
					if disabled {
						picture.Opacity(.45)
					}
					ui.Text(c, label).SingleLine().PassThrough()
				})
			} else {
				button = ui.Button(c, label).Label(label)
			}
			button.FontSize(nativeBodySize).Radius(theme.Radius).
				Padding(0, nativeRowPadding).
				Background(theme.Surface).
				Border(1, theme.Border.Alpha(0.72)).
				Shadow(0, 2, 8, 0, shadowColor).
				Disabled(disabled)
			rect.place(button)
			if disabled && layout.Labels["interactionDisabled"] != "" && button.Hovered() {
				activeTip = layout.Labels["interactionDisabled"]
				activeTipRect = rect
			}
			// Keep index 0 synchronized with menuProgress while giving subsequent buttons a gentle stagger.
			itemProgress := menuProgress
			if !toolbar.reduceMotion && index > 0 && menuTarget == 1 {
				delayFraction := float32(time.Duration(index)*toolbarStaggerDelay) / float32(toolbarMenuDuration)
				if delayFraction < 0.6 {
					itemProgress = min(1, max(0, (menuProgress-delayFraction)/(1-delayFraction)))
				}
			}
			scale := .9 + .1*itemProgress
			offset := .18 * (1 - itemProgress)
			dx := (layout.Badge.X + layout.Badge.Width/2 - rect.X - rect.Width/2) * offset
			dy := (layout.Badge.Y + layout.Badge.Height/2 - rect.Y - rect.Height/2) * offset
			button.TransformOrigin(.5, .5).Scale(scale, scale).Translate(dx, dy).
				Opacity(opacity * itemProgress)
			if menuTarget == 0 {
				button.PassThrough()
				continue
			}
			if !disabled {
				button.Cursor(ui.CursorPointer)
				switch {
				case button.Pressed():
					button.Background(theme.AccentPressed).Border(1, theme.AccentPressed).TextColor(theme.AccentText)
				case button.Hovered():
					button.Background(theme.Accent).Border(1, theme.Accent).TextColor(theme.AccentText)
				}
			}
			act := effectiveAction
			button.OnClick(func() { toolbar.action(act) })
		}
		if layout.More != nil && layout.Labels["more"] != "" {
			moreLabel := layout.Labels["more"]
			more := ui.Button(c, "⋯").Label(moreLabel).
				FontSize(nativeBodySize).Radius(layout.More.Height/2).Padding(0).
				Background(theme.Surface).
				Border(1, theme.Border.Alpha(0.72)).
				Shadow(0, 2, 6, 0, shadowColor).
				Opacity(opacity * menuProgress)
			layout.More.place(more)
			if menuTarget == 0 {
				more.PassThrough()
			} else {
				more.Cursor(ui.CursorPointer)
				switch {
				case more.Pressed():
					more.Background(theme.AccentPressed).Border(1, theme.AccentPressed).TextColor(theme.AccentText)
				case more.Hovered():
					more.Background(theme.Accent).Border(1, theme.Accent).TextColor(theme.AccentText)
				}
				more.OnClick(func() { toolbar.action("menu") })
			}
		}
		if activeTip != "" && opacity > 0.5 {
			winW, winH := c.Size()
			tipX := max(float32(4), min(winW-180, activeTipRect.X))
			tipY := activeTipRect.Y - 28
			if tipY < 4 {
				tipY = min(winH-26, activeTipRect.Y+activeTipRect.Height+4)
			}
			ui.Box(c).Absolute().Left(tipX).Top(tipY).
				Padding(3, 8).Radius(6).
				Background(tooltipBg).
				Border(1, tooltipBorder).
				Shadow(0, 2, 6, 0, shadowColor).
				PassThrough().Children(func() {
				ui.Text(c, activeTip).FontSize(nativeMicroSize).TextColor(tooltipFg).SingleLine().PassThrough()
			})
		}
	})
}
