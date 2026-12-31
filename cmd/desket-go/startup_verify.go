package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"desket-go/internal/desktop"
)

func managementCreation(params json.RawMessage) int {
	var command struct {
		ID      int
		Options struct {
			WebPreferences struct{ Preload string }
		}
	}
	if json.Unmarshal(params, &command) != nil || command.ID <= 0 {
		return 0
	}
	if path.Base(strings.ReplaceAll(command.Options.WebPreferences.Preload, `\`, "/")) != "platform-preload.cjs" {
		return 0
	}
	return command.ID
}

func managementNavigation(params json.RawMessage) int {
	var command struct {
		ID     int
		Method string
		Args   []json.RawMessage
	}
	if json.Unmarshal(params, &command) != nil || command.Method != "loadURL" || len(command.Args) == 0 {
		return 0
	}
	var address string
	if json.Unmarshal(command.Args[0], &address) != nil {
		return 0
	}
	page, err := url.Parse(address)
	if err != nil || page.Scheme != "file" || path.Base(page.Path) != "platform.html" {
		return 0
	}
	return command.ID
}

func verifyManagementPage(host *desktop.Host, id *atomic.Int64, startedAt time.Time, allowTaskbarFallback bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	ticker := time.NewTicker(40 * time.Millisecond)
	defer ticker.Stop()
	var lastStatus any
	pageReady := false
	checkTray := runtime.GOOS == "windows" || runtime.GOOS == "darwin"
	for {
		if window, err := host.Window(int(id.Load())); !pageReady && err == nil && window.IsVisible() {
			// React marks readiness after the preload bridge completes the first data refresh.
			result, err := window.Page().EvalContext(ctx, `(() => {
				const title = document.getElementById('continue-name');
				return {
					bridge: typeof window.platform?.command === 'function',
					ready: window.__platformReady === true,
					content: Boolean(title?.getClientRects().length && title.textContent.trim()),
				}
			})()`)
			if err == nil {
				lastStatus = result
				status, ok := result.(map[string]any)
				pageReady = ok && status["bridge"] == true && status["ready"] == true && status["content"] == true
			} else {
				lastStatus = err.Error()
			}
		}
		trayRegistered := pageReady && checkTray && host.TrayRegistered()
		if pageReady && (!checkTray || trayRegistered || allowTaskbarFallback && host.TrayCreated()) {
			fmt.Printf("Management page ready in %d ms\n", time.Since(startedAt).Milliseconds())
			if checkTray {
				if trayRegistered {
					fmt.Println("Desket tray icon registered on", runtime.GOOS)
				}
				window, err := host.Window(int(id.Load()))
				if err != nil {
					return err
				}
				// Exercise general preferences through the real renderer bridge.
				saved, err := window.Page().EvalContext(ctx, `(async () => {
					const { revision, general, platform } = await window.platform.settings('platform');
					const windows = platform === 'win32';
					if (windows && general.hideOnFullscreen !== false) return false;
					const result = await window.platform.settings('general-save', {
						revision, general: { ...general, closeAction: 'tray', ...(windows ? { hideOnFullscreen: true } : {}) },
					});
					if (result.general?.closeAction !== 'tray') return false;
					return !windows || (await window.platform.settings('platform')).general.hideOnFullscreen === true;
				})()`)
				if err != nil {
					return err
				}
				if saved != true {
					return errors.New("could not verify general preferences")
				}
				window.Close()
				for window.IsVisible() {
					if allowTaskbarFallback && window.IsMinimized() && !host.TrayRegistered() {
						fmt.Println("Desket minimized to the taskbar because the tray icon was unavailable")
						return nil
					}
					select {
					case <-ctx.Done():
						return errors.New("closing the management window did not leave it in the background")
					case <-ticker.C:
					}
				}
				if window.IsDestroyed() || !host.TrayRegistered() {
					return errors.New("Desket did not stay in the tray after closing the management window")
				}
				fmt.Println("Desket stayed in the tray after closing the management window")
			}
			return nil
		}
		select {
		case <-ctx.Done():
			if pageReady {
				return errors.New("system did not report a registered Desket tray icon")
			}
			if lastStatus == nil {
				return errors.New("management page did not open")
			}
			return fmt.Errorf("management page did not render: %v", lastStatus)
		case <-ticker.C:
		}
	}
}
