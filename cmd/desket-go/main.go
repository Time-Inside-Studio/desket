package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync/atomic"
	"time"

	"desket-go/internal/desktop"
	"desket-go/internal/sidecar"
	"github.com/egoist/mygo"
)

func main() {
	if err := run(); err != nil {
		var runtimeExit *exec.ExitError
		if errors.As(err, &runtimeExit) && runtimeExit.ExitCode() == 75 {
			if packaged {
				executable, err := os.Executable()
				if err == nil {
					child := exec.Command(executable, os.Args[1:]...)
					child.Stdout, child.Stderr = os.Stdout, os.Stderr
					err = child.Start()
					if err == nil {
						_ = child.Process.Release()
						return
					}
				}
				fmt.Fprintln(os.Stderr, "Desket restart:", err)
				os.Exit(1)
			}
			os.Exit(75)
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

var packaged bool

func run() error {
	startedAt := time.Now()
	rootFlag := flag.String("root", "", "Desket application directory")
	profile := flag.String("profile-root", "", "isolated Desket profile directory")
	frontendDev := flag.Bool("frontend-dev", false, "enable Rsbuild frontend hot reload")
	verifyStartup := flag.Bool("verify-startup", false, "verify the management page using an empty test profile")
	flag.Parse()
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	root, packagedApp, err := applicationRoot(*rootFlag, executable)
	if err != nil {
		return err
	}
	packaged = packagedApp
	if packaged && *frontendDev {
		return errors.New("frontend hot reload requires a source checkout")
	}
	if *profile != "" && !filepath.IsAbs(*profile) {
		return errors.New("profile-root must be an absolute directory")
	}
	profileRoot := *profile
	if *verifyStartup {
		if profileRoot == "" {
			return errors.New("verify-startup requires an explicit empty profile-root")
		}
		entries, err := os.ReadDir(profileRoot)
		if err == nil && len(entries) > 0 {
			return errors.New("verify-startup requires an empty profile-root")
		}
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	if profileRoot == "" {
		profileRoot = filepath.Join(root, "output", "platform-dev-data-v4")
		if packaged {
			config, err := os.UserConfigDir()
			if err != nil {
				return err
			}
			profileRoot = filepath.Join(config, "Desket", "profile-v4")
		}
	}
	if err := checkProfileRoot(profileRoot); err != nil {
		return err
	}
	suffix := ""
	if runtime.GOOS == "windows" {
		suffix = ".exe"
	}
	program := filepath.Join(filepath.Dir(executable), "desket-runtime"+suffix)
	if _, err := os.Stat(program); err != nil {
		return fmt.Errorf("build the Desket runtime with bun run build:mygo: %w", err)
	}
	args := flag.Args()
	args = append([]string{"--profile-root=" + profileRoot}, args...)
	if *frontendDev {
		args = append([]string{"--frontend-dev"}, args...)
	}

	mygo.App.SetName("Desket")
	mygo.App.SetPath(mygo.PathUserData, filepath.Join(profileRoot, "mygo-webview"))
	var client *sidecar.Client
	var runErr error
	var managementWindow atomic.Int64
	finished := make(chan error, 1)
	notify := func(method string, args any) {
		if client == nil {
			return
		}
		select {
		case <-client.Done():
			return
		default:
		}
		if err := client.Notify(method, args); err != nil {
			fmt.Fprintf(os.Stderr, "Desket runtime notification %s: %v\n", method, err)
		}
	}
	var host *desktop.Host
	host, err = desktop.New(root, *frontendDev, func(id int, kind, channel string, args []json.RawMessage) (json.RawMessage, error) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		request := map[string]any{"id": id, "channel": channel, "args": args, "kind": kind}
		if kind == "send" {
			notify("renderer.invoke", request)
			return json.RawMessage("null"), nil
		}
		return client.Call(ctx, "renderer.invoke", request)
	}, notify, func(request *http.Request) (*http.Response, error) {
		ctx, cancel := context.WithTimeout(request.Context(), 30*time.Second)
		defer cancel()
		headers := map[string]string{}
		for key, values := range request.Header {
			if len(values) != 0 {
				headers[key] = values[0]
			}
		}
		raw, err := client.Call(ctx, "protocol.request", map[string]any{
			"id":  host.ResourceWindowID(request.Context()),
			"url": request.URL.String(), "method": request.Method, "headers": headers,
		})
		if err != nil {
			return nil, err
		}
		var data struct {
			Status  int
			Headers map[string]string
			Body    []byte
		}
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		response := &http.Response{StatusCode: data.Status, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data.Body))}
		for key, value := range data.Headers {
			response.Header.Set(key, value)
		}
		return response, nil
	})
	if err != nil {
		return err
	}

	quitting := false
	mygo.App.OnBeforeQuit(func(event *mygo.QuitEvent) {
		if quitting || client == nil {
			return
		}
		select {
		case <-client.Done():
			quitting = true
			for _, window := range mygo.Windows() {
				window.Destroy()
			}
		default:
			event.PreventDefault()
			notify("app.shutdown", nil)
		}
	})
	mygo.App.WhenReady(func() {
		client, runErr = sidecar.Start(root, program, args, func(method string, params json.RawMessage) (any, error) {
			if *verifyStartup && method == "window.command" {
				if id := managementNavigation(params); id != 0 {
					managementWindow.Store(int64(id))
				}
			}
			return hostRequest(host, method, params)
		})
		if runErr != nil {
			mygo.App.Quit()
			return
		}
		mygo.App.OnWindowAllClosed(func() { notify("app.window-all-closed", nil) })
		mygo.Screen.OnDisplaysChanged(func() { notify("display.update", screenSnapshot(true)) })
		mygo.Power.OnSuspend(func() { notify("power.event", map[string]string{"event": "suspend"}) })
		mygo.Power.OnResume(func() { notify("power.event", map[string]string{"event": "resume"}) })
		mygo.Power.OnLockScreen(func() { notify("power.event", map[string]string{"event": "lock-screen"}) })
		mygo.Power.OnUnlockScreen(func() { notify("power.event", map[string]string{"event": "unlock-screen"}) })
		initial := screenSnapshot(true)
		go func() {
			select {
			case <-client.Done():
				if *verifyStartup {
					finished <- errors.New("Desket runtime exited before management page verification")
					mygo.App.Quit()
					return
				}
			case err := <-startRuntime(client, initial):
				if err != nil {
					fmt.Fprintln(os.Stderr, "Desket runtime startup:", err)
					_ = client.Close()
					finished <- err
					mygo.App.Quit()
					return
				}
				if *verifyStartup {
					err := verifyManagementPage(host, &managementWindow, startedAt)
					if err != nil {
						_ = client.Close()
						finished <- err
						mygo.App.Quit()
						return
					}
					notify("app.shutdown", nil)
				} else {
					go sendSystemState(client, host.PetPointerState)
				}
				<-client.Done()
			}
			finished <- client.Err()
			mygo.App.Quit()
		}()
	})

	if err := mygo.App.Run(); err != nil {
		if client != nil {
			_ = client.Close()
		}
		return err
	}
	if client == nil {
		return runErr
	}
	_ = client.Close()
	return <-finished
}

func checkProfileRoot(root string) error {
	root = filepath.Clean(root)
	incompatible := errors.New("Desket v4 requires an empty profile directory or a profile prepared for v4")
	if filepath.Dir(root) == root {
		return incompatible
	}
	for dir := root; ; dir = filepath.Dir(dir) {
		info, err := os.Lstat(dir)
		if err == nil && !info.IsDir() {
			return incompatible
		}
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if filepath.Dir(dir) == dir {
			break
		}
	}
	entries, err := os.ReadDir(root)
	if errors.Is(err, os.ErrNotExist) || err == nil && len(entries) == 0 {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.Name() != "desket-profile-version" {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() || info.Size() != 2 {
			return incompatible
		}
		value, err := os.ReadFile(filepath.Join(root, entry.Name()))
		if err != nil {
			return err
		}
		if string(value) == "4\n" {
			return nil
		}
	}
	return incompatible
}

func applicationRoot(override, executable string) (root string, packaged bool, err error) {
	if override == "" {
		adjacent := filepath.Dir(executable)
		if info, err := os.Stat(filepath.Join(adjacent, "desket-portable.json")); err == nil && info.Mode().IsRegular() {
			return adjacent, true, nil
		}
		override = "."
	}
	root, err = filepath.Abs(override)
	return root, false, err
}

func startRuntime(client *sidecar.Client, initial any) <-chan error {
	result := make(chan error, 1)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_, err := client.Call(ctx, "app.start", initial)
		result <- err
	}()
	return result
}

func sendSystemState(client *sidecar.Client, petPointerState func() (local, legacy bool)) {
	ticker := time.NewTicker(16 * time.Millisecond)
	defer ticker.Stop()
	var previous mygo.Point
	var lastCursorPoll, lastIdlePoll time.Time
	var previousIdle, idle int
	for {
		select {
		case now := <-ticker.C:
			local, legacy := petPointerState()
			if !legacy && now.Sub(lastCursorPoll) < 48*time.Millisecond {
				continue
			}
			lastCursorPoll = now
			point := previous
			if !local {
				point = mygo.Screen.CursorScreenPoint()
			}
			if now.Sub(lastIdlePoll) >= 500*time.Millisecond {
				idle = int(mygo.Power.IdleTime() / time.Second)
				lastIdlePoll = now
			}
			update := make(map[string]any, 2)
			if point != previous {
				update["cursor"] = pointJSON(point)
			}
			if idle != previousIdle {
				update["idle"] = idle
			}
			if len(update) == 0 {
				continue
			}
			previous, previousIdle = point, idle
			if client.Notify("display.update", update) != nil {
				return
			}
		case <-client.Done():
			return
		}
	}
}

func pointJSON(point mygo.Point) map[string]int {
	return map[string]int{"x": point.X, "y": point.Y}
}

func rectangleJSON(rect mygo.Rectangle) map[string]int {
	return map[string]int{"x": rect.X, "y": rect.Y, "width": rect.Width, "height": rect.Height}
}

func screenSnapshot(includeDisplays bool) map[string]any {
	state := map[string]any{"cursor": pointJSON(mygo.Screen.CursorScreenPoint()), "idle": int(mygo.Power.IdleTime() / time.Second)}
	if includeDisplays {
		state["primaryDisplayId"] = mygo.Screen.PrimaryDisplay().ID
		var displays []map[string]any
		for _, display := range mygo.Screen.Displays() {
			displays = append(displays, map[string]any{
				"id": display.ID, "label": display.Label, "bounds": rectangleJSON(display.Bounds),
				"workArea": rectangleJSON(display.WorkArea), "scaleFactor": display.ScaleFactor,
				"size":     map[string]int{"width": display.Bounds.Width, "height": display.Bounds.Height},
				"rotation": display.Rotation, "internal": display.Internal,
			})
		}
		state["displays"] = displays
	}
	return state
}
