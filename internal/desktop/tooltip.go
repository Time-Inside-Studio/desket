package desktop

import (
	"time"

	"github.com/egoist/mygo/ui"
)

// Desktop hover delay from the shared tooltip and accessibility guidelines.
const nativeTooltipDelay = 250 * time.Millisecond

func nativeInfoTip(c *ui.Context, name, description string) {
	theme := c.Theme()
	button := ui.ButtonBase(c).Label(name).Tooltip(description).Focusable().FocusRing(true).
		Size(nativeCompactHeight, nativeCompactHeight).Center().Radius(theme.Radius)
	if button.Hovered() {
		button.Background(theme.SurfaceHover)
	}
	button.Children(func() {
		ui.Box(c).Size(16, 16).Border(1, theme.TextMuted).Radius(8).Center().PassThrough().Children(func() {
			ui.Text(c, "i").Bold().FontSize(nativeMicroSize).TextColor(theme.TextMuted).PassThrough()
		})
	})
}
