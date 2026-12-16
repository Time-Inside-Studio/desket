package desktop

import (
	"fmt"

	"github.com/egoist/mygo"
)

func validVibrancy(raw string) (mygo.Vibrancy, error) {
	switch mygo.Vibrancy(raw) {
	case mygo.VibrancyNone,
		mygo.VibrancySidebar,
		mygo.VibrancyUnderWindow,
		mygo.VibrancyWindow,
		mygo.VibrancyHeader,
		mygo.VibrancyTitlebar,
		mygo.VibrancyPopover,
		mygo.VibrancyHUD,
		mygo.VibrancyMica,
		mygo.VibrancyAcrylic,
		mygo.VibrancyTabbed,
		mygo.VibrancyGlass,
		mygo.VibrancyGlassClear:
		return mygo.Vibrancy(raw), nil
	default:
		return mygo.VibrancyNone, fmt.Errorf("unsupported vibrancy %q", raw)
	}
}
