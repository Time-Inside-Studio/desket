package desktop

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"runtime"

	"github.com/egoist/mygo"
)

//go:embed menubar.png
var menuBarIcon []byte

type trayItem struct {
	Label, Type string
	Checked     bool
	Enabled     *bool
	Visible     *bool
	Action      int
	Submenu     []trayItem
}

func (h *Host) TrayCommand(method string, raw json.RawMessage) error {
	var data struct {
		ID             int
		IconPath, Text string
		Image          []byte
		Items          []trayItem
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return err
	}
	var icon []byte
	if method == "tray.create" && runtime.GOOS == "darwin" {
		icon = menuBarIcon
	} else if method == "tray.create" {
		icon = data.Image
		if data.IconPath != "" {
			var err error
			icon, err = os.ReadFile(data.IconPath)
			if err != nil && !os.IsNotExist(err) {
				return err
			}
		}
		if len(icon) == 0 {
			icon = h.brandIcon
		}
		if len(icon) == 0 {
			icon = fallbackTrayIcon()
		}
	}
	var err error
	mygo.RunOnMain(func() {
		tray := h.trays[data.ID]
		if method == "tray.create" {
			if tray != nil {
				err = fmt.Errorf("tray %d already exists", data.ID)
				return
			}
			tray, err = mygo.NewTray(mygo.TrayOptions{
				ID: fmt.Sprintf("desket-%d", data.ID), Icon: icon, ToolTip: "Desket",
				IconIsTemplate: runtime.GOOS == "darwin",
			})
			if err == nil {
				h.trays[data.ID] = tray
				tray.OnClick(func() { h.trayEvent(data.ID, "activate", 0) })
			}
			return
		}
		if tray == nil {
			err = fmt.Errorf("tray %d does not exist", data.ID)
			return
		}
		switch method {
		case "tray.setToolTip":
			tray.SetToolTip(data.Text)
		case "tray.setContextMenu":
			tray.SetMenu(nativeMenu(data.Items, func(action int) { h.trayEvent(data.ID, "select", action) }))
		case "tray.destroy":
			tray.Destroy()
			delete(h.trays, data.ID)
		}
	})
	return err
}

func (h *Host) trayEvent(id int, event string, action int) {
	if h.notify != nil {
		h.notify("tray.event", map[string]any{"id": id, "event": event, "action": action})
	}
}

// TrayCreated reports whether the runtime created a native tray object.
func (h *Host) TrayCreated() bool {
	var created bool
	mygo.RunOnMain(func() { created = len(h.trays) > 0 })
	return created
}

// TrayRegistered queries the native shell for the icon's bounds.
func (h *Host) TrayRegistered() bool {
	var registered bool
	mygo.RunOnMain(func() {
		for _, tray := range h.trays {
			bounds := tray.Bounds()
			if bounds.Width > 0 && bounds.Height > 0 {
				registered = true
				break
			}
		}
	})
	return registered
}

func nativeMenu(items []trayItem, selectAction func(int)) *mygo.Menu {
	var convert func([]trayItem) []*mygo.MenuItem
	convert = func(items []trayItem) []*mygo.MenuItem {
		result := make([]*mygo.MenuItem, 0, len(items))
		for _, item := range items {
			entry := &mygo.MenuItem{
				Label: item.Label, Type: mygo.MenuItemType(item.Type), Checked: item.Checked,
				Disabled: item.Enabled != nil && !*item.Enabled,
				Hidden:   item.Visible != nil && !*item.Visible,
			}
			if len(item.Submenu) > 0 {
				entry.Submenu = convert(item.Submenu)
			}
			if item.Action != 0 {
				entry.Click = func(*mygo.MenuItem, *mygo.Window) { selectAction(item.Action) }
			}
			result = append(result, entry)
		}
		return result
	}
	if len(items) == 0 {
		return nil
	}
	return mygo.NewMenu(convert(items))
}

func (h *Host) PopupMenu(raw json.RawMessage) (int, error) {
	var data struct {
		ID    int
		Items []trayItem
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return 0, err
	}
	if !h.popupOpen.CompareAndSwap(false, true) {
		return 0, nil
	}
	defer h.popupOpen.Store(false)
	window, err := h.Window(data.ID)
	if err != nil {
		return 0, err
	}
	selected := 0
	if menu := nativeMenu(data.Items, func(action int) { selected = action }); menu != nil {
		menu.Popup(window)
	}
	return selected, nil
}

func fallbackTrayIcon() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 32, 32))
	for y := range 32 {
		for x := range 32 {
			dx, dy := 2*x-31, 2*y-31
			if dx*dx+dy*dy <= 29*29 {
				img.SetRGBA(x, y, color.RGBA{R: 79, G: 70, B: 229, A: 255})
			}
			if x >= 9 && x <= 23 && y >= 8 && y <= 23 &&
				(x <= 11 || x >= 21 && y >= 11 && y <= 20 || x <= 20 && (y <= 10 || y >= 21)) {
				img.SetRGBA(x, y, color.RGBA{R: 255, G: 255, B: 255, A: 255})
			}
		}
	}
	var out bytes.Buffer
	_ = png.Encode(&out, img)
	return out.Bytes()
}
