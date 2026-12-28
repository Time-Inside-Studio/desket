package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
	"net/url"

	"desket-go/internal/desktop"
	"github.com/egoist/mygo"
)

func hostRequest(host *desktop.Host, method string, raw json.RawMessage) (any, error) {
	switch method {
	case "desktop.supportsVibrancy":
		return desktop.SupportsVibrancy(), nil
	case "desktop.listSystemFonts":
		return desktop.ListSystemFonts()
	case "diagnostics.memory":
		var options struct{ Detail bool }
		if err := json.Unmarshal(raw, &options); err != nil {
			return nil, err
		}
		return host.MemoryDiagnostics(options.Detail)
	case "clipboard.writeImage":
		var data struct{ PNG []byte }
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		// Match the chat renderer's maximum bitmap size before decoding in the native clipboard.
		config, err := png.DecodeConfig(bytes.NewReader(data.PNG))
		if err != nil || config.Width != 1080 || config.Height < 1 || config.Height > 8192 {
			return nil, fmt.Errorf("invalid chat image")
		}
		return nil, mygo.Clipboard.WriteImage(data.PNG)
	case "image.normalize":
		return normalizeImage(raw)
	case "menu.popup":
		return host.PopupMenu(raw)
	case "shortcut.register", "shortcut.unregister", "shortcut.unregisterAll":
		var data struct {
			Accelerator  string
			Registration int
		}
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		return nil, host.ShortcutCommand(method, data.Accelerator, data.Registration)
	case "tray.create", "tray.setToolTip", "tray.setContextMenu", "tray.destroy":
		return nil, host.TrayCommand(method, raw)
	case "tray.isRegistered":
		return host.TrayRegistered(), nil
	case "window.create", "window.command", "window.send":
		var data struct {
			ID      int
			Options json.RawMessage
			Method  string
			Channel string
			Args    []json.RawMessage
		}
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		switch method {
		case "window.create":
			return nil, host.Create(data.ID, data.Options)
		case "window.command":
			return host.Command(data.ID, data.Method, data.Args)
		default:
			return nil, host.Send(data.ID, data.Channel, data.Args)
		}
	case "dialog.showOpenDialog", "dialog.showSaveDialog", "dialog.showMessageBox", "dialog.showErrorBox":
		return showDialog(host, method, raw)
	case "shell.openExternal", "shell.openPath", "shell.showItemInFolder", "clipboard.writeText":
		var data struct{ URL, Path, Text string }
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		switch method {
		case "shell.openExternal":
			uri, err := url.Parse(data.URL)
			if err != nil || uri.Host == "" || (uri.Scheme != "https" && uri.Scheme != "http") {
				return nil, fmt.Errorf("unsupported external URL")
			}
			return nil, mygo.Shell.OpenExternal(data.URL)
		case "shell.openPath":
			if err := mygo.Shell.OpenPath(data.Path); err != nil {
				return err.Error(), nil
			}
			return "", nil
		case "shell.showItemInFolder":
			mygo.Shell.ShowItemInFolder(data.Path)
		case "clipboard.writeText":
			mygo.Clipboard.WriteText(data.Text)
		}
		return nil, nil
	default:
		return nil, fmt.Errorf("unsupported host command %q", method)
	}
}

func showDialog(host *desktop.Host, method string, raw json.RawMessage) (any, error) {
	var data struct {
		OwnerID        int
		Title, Content string
		Options        struct {
			Title, DefaultPath, ButtonLabel, Message, Detail string
			Type                                             mygo.MessageType
			Filters                                          []mygo.FileFilter
			Properties, Buttons                              []string
			DefaultID, CancelID                              int
			CheckboxLabel                                    string
			CheckboxChecked                                  bool
		}
	}
	if err := json.Unmarshal(raw, &data); err != nil {
		return nil, err
	}
	options := data.Options
	var owner *mygo.Window
	if data.OwnerID != 0 {
		var err error
		owner, err = host.Window(data.OwnerID)
		if err != nil {
			return nil, err
		}
	}
	switch method {
	case "dialog.showOpenDialog":
		config := mygo.OpenDialogOptions{
			Parent: owner, Title: options.Title, DefaultPath: options.DefaultPath,
			ButtonLabel: options.ButtonLabel, Message: options.Message, Filters: options.Filters,
		}
		for _, property := range options.Properties {
			switch property {
			case "openDirectory":
				config.Directory = true
			case "multiSelections":
				config.Multiple = true
			case "showHiddenFiles":
				config.ShowHiddenFiles = true
			case "createDirectory":
				config.CreateDirectories = true
			}
		}
		paths, err := mygo.Dialog.Open(config)
		if len(paths) == 0 {
			paths = []string{}
		}
		return map[string]any{"canceled": len(paths) == 0, "filePaths": paths}, err
	case "dialog.showSaveDialog":
		file, err := mygo.Dialog.Save(mygo.SaveDialogOptions{
			Parent: owner, Title: options.Title, DefaultPath: options.DefaultPath,
			ButtonLabel: options.ButtonLabel, Message: options.Message, Filters: options.Filters,
		})
		return map[string]any{"canceled": file == "", "filePath": file}, err
	case "dialog.showErrorBox":
		_, err := mygo.Dialog.Message(mygo.MessageOptions{Type: mygo.MessageError, Title: data.Title, Message: data.Content})
		return nil, err
	default:
		result, err := mygo.Dialog.Message(mygo.MessageOptions{
			Parent: owner, Type: options.Type, Title: options.Title, Message: options.Message, Detail: options.Detail,
			Buttons: options.Buttons, DefaultButton: options.DefaultID, CancelButton: options.CancelID,
			CheckboxLabel: options.CheckboxLabel, CheckboxChecked: options.CheckboxChecked,
		})
		return map[string]any{"response": result.Button, "checkboxChecked": result.CheckboxChecked}, err
	}
}
