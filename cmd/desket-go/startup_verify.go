package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"path"
	"sync/atomic"
	"time"

	"desket-go/internal/desktop"
)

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

func verifyManagementPage(host *desktop.Host, id *atomic.Int64, startedAt time.Time) error {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	ticker := time.NewTicker(40 * time.Millisecond)
	defer ticker.Stop()
	var lastStatus any
	for {
		if window, err := host.Window(int(id.Load())); err == nil && window.IsVisible() {
			// React marks readiness after the preload bridge completes the first data refresh.
			result, err := window.Page().EvalContext(ctx, `(() => {
				const title = document.getElementById('home-overview-title');
				return {
					bridge: typeof window.platform?.command === 'function',
					ready: window.__platformReady === true,
					content: Boolean(title?.getClientRects().length && title.textContent.trim()),
				}
			})()`)
			if err == nil {
				lastStatus = result
				if status, ok := result.(map[string]any); ok && status["bridge"] == true && status["ready"] == true && status["content"] == true {
					fmt.Printf("Management page ready in %d ms\n", time.Since(startedAt).Milliseconds())
					return nil
				}
			} else {
				lastStatus = err.Error()
			}
		}
		select {
		case <-ctx.Done():
			if lastStatus == nil {
				return errors.New("management page did not open")
			}
			return fmt.Errorf("management page did not render: %v", lastStatus)
		case <-ticker.C:
		}
	}
}
