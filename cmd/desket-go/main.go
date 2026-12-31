package main

//go:generate go run github.com/tc-hib/go-winres@v0.3.3 make --in resources/windows.json --arch amd64,arm64 --out icon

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
	"reflect"
	"runtime"
	"strings"
	"sync/atomic"
	"time"

	"desket-go/internal/desktop"
	"desket-go/internal/diagnostics"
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
					args := os.Args[1:]
					if packageArgument(args) != "" {
						args = nil
					}
					child := exec.Command(executable, args...)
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

// The macOS debug build sets this at link time to keep its profile separate.
var appName = "Desket"

func packageArgument(args []string) string {
	if len(args) == 2 && args[0] == "--open-petpkg" && len(args[1]) < 4096 && filepath.IsAbs(args[1]) && len(filepath.VolumeName(args[1])) == 2 && strings.EqualFold(filepath.Ext(args[1]), ".petpkg") {
		return args[1]
	}
	return ""
}

func run() (resultErr error) {
	startedAt := time.Now()
	runID, idErr := diagnostics.UUID()
	var diagnostic *diagnostics.Logger
	diagnosticRoot := ""
	if config, err := os.UserConfigDir(); err == nil && idErr == nil {
		diagnosticRoot = filepath.Join(config, appName, "diagnostics-startup")
		diagnostic, _ = diagnostics.New(diagnosticRoot, runID)
	}
	diagnostic.Event("host.started", "host", "info", "started", "system", map[string]any{"kind": runtime.GOOS, "source": runtime.GOARCH}, nil, nil)
	stage := "arguments"
	defer func() {
		if recovered := recover(); recovered != nil {
			diagnostic.Event("host.panicked", "host", "fatal", "failed", "error", map[string]any{"stage": stage}, nil, errors.New("panic"))
			_ = diagnostic.Close()
			panic(recovered)
		}
		var runtimeExit *exec.ExitError
		if errors.As(resultErr, &runtimeExit) && runtimeExit.ExitCode() == 75 {
			diagnostic.Event("host.restarting", "host", "info", "stopped", "system", nil, nil, nil)
		} else if resultErr != nil {
			diagnostic.Event("host.failed", "host", "error", "failed", "error", map[string]any{"stage": stage}, nil, resultErr)
		} else {
			diagnostic.Event("host.stopped", "host", "info", "stopped", "system", nil, nil, nil)
		}
		_ = diagnostic.Close()
	}()
	rootFlag := flag.String("root", "", "Desket application directory")
	profile := flag.String("profile-root", "", "isolated Desket profile directory")
	frontendDev := flag.Bool("frontend-dev", false, "enable Rsbuild frontend hot reload")
	verifyStartup := flag.Bool("verify-startup", false, "verify the management page using an empty test profile")
	exportDiagnostics := flag.String("export-diagnostics", "", "export local diagnostics to an absolute ZIP path")
	diagnosticRun := flag.String("diagnostic-run", "", "limit a diagnostic export to one run ID")
	openPackage := flag.String("open-petpkg", "", "preview an absolute Desket package path")
	flag.Parse()
	if *openPackage != "" && packageArgument(os.Args[1:]) == "" {
		return errors.New("expected --open-petpkg followed by an absolute .petpkg path")
	}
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
		profileRoot = filepath.Join(root, "output", "platform-dev-data-mygo-v5")
		if packaged {
			config, err := os.UserConfigDir()
			if err != nil {
				return err
			}
			profileRoot = filepath.Join(config, appName, "profile-v5")
		}
	}
	if diagnostic != nil {
		diagnostic.SetProfile(profileRoot)
	}
	if *exportDiagnostics != "" {
		stage = "diagnostic-export"
		return diagnostics.Export(profileRoot, diagnosticRoot, *exportDiagnostics, *diagnosticRun, runID)
	}
	mygo.App.SetName(appName)
	singleInstance := runtime.GOOS == "windows" && packaged && *profile == ""
	if singleInstance && !mygo.App.RequestSingleInstanceLock() {
		return nil
	}
	stage = "profile-validation"
	diagnostic.Event("host.profile.resolved", "host", "info", "started", "system", map[string]any{"stage": stage}, nil, nil)
	if err := checkProfileRoot(profileRoot); err != nil {
		return err
	}
	diagnostic.Event("host.profile.validated", "host", "info", "succeeded", "system", map[string]any{"stage": stage}, nil, nil)
	stage = "runtime-discovery"
	suffix := ""
	if runtime.GOOS == "windows" {
		suffix = ".exe"
	}
	program := filepath.Join(filepath.Dir(executable), "runtime"+suffix)
	if _, err := os.Stat(program); err != nil {
		return fmt.Errorf("build the Desket runtime with bun run build:mygo: %w", err)
	}
	args := flag.Args()
	if *openPackage != "" {
		args = append(args, "--open-petpkg="+*openPackage)
	}
	args = append([]string{"--profile-root=" + profileRoot}, args...)
	if diagnostic != nil {
		args = append(args, "--desket-run-id="+runID, "--desket-diagnostics-root="+diagnosticRoot)
	}
	if *frontendDev {
		args = append([]string{"--frontend-dev"}, args...)
	}
	preloadWindow := !*frontendDev
	for _, arg := range args {
		if arg == "--activate-existing" {
			preloadWindow = false
		}
	}
	handoff := newStartupHandoff(preloadWindow)
	var display startupDisplay

	mygo.App.SetPath(mygo.PathUserData, filepath.Join(profileRoot, "mygo-webview"))
	var client *sidecar.Client
	var runErr error
	var managementWindow atomic.Int64
	finished := make(chan error, 1)
	notify := func(method string, args any) {
		if method == "window.event" {
			if event, ok := args.(map[string]any); ok && event["event"] == "show" && event["id"] == int(managementWindow.Load()) {
				diagnostic.Event("host.window.visible", "host", "info", "succeeded", "performance", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
			}
			if event, ok := args.(map[string]any); ok && event["id"] == 1 && handoff.active.Load() {
				if event["event"] == "close" {
					if handoff.queueClose() {
						return
					}
				} else {
					select {
					case <-handoff.admitted:
					default:
						return
					}
				}
			}
		}
		if payload, ok := args.(map[string]any); ok && (method == "pet.render-error" || method == "pet.render-recovered" || method == "pet.render-panic") {
			details := map[string]any{"windowId": payload["id"], "count": payload["count"]}
			for _, key := range []string{"reason", "systemCode", "resource"} {
				if value, found := payload[key]; found {
					details[key] = value
				}
			}
			scope := map[string]string{}
			for _, key := range []string{"traceId", "instanceId"} {
				if value, ok := payload[key].(string); ok {
					scope[key] = value
				}
			}
			if method == "pet.render-panic" {
				diagnostic.Event("native.render.panicked", "render", "fatal", "failed", "error", details, scope, nil)
			} else if method == "pet.render-error" {
				diagnostic.Event("native.render.failed", "render", "error", "failed", "error", details, scope, nil)
			} else {
				diagnostic.Event("native.render.recovered", "render", "info", "succeeded", "recovery", details, scope, nil)
			}
		}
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
		if id == 1 && handoff.active.Load() {
			select {
			case <-handoff.admitted:
			case <-client.Done():
				return nil, errors.New("Desket runtime exited before the window was ready")
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		request := map[string]any{"id": id, "channel": channel, "args": args, "kind": kind}
		if kind == "send" {
			notify("renderer.invoke", request)
			return json.RawMessage("null"), nil
		}
		return client.Call(ctx, "renderer.invoke", request)
	}, notify, func(request *http.Request) (*http.Response, error) {
		ctx, cancel := context.WithTimeout(request.Context(), 30*time.Second)
		defer cancel()
		windowID := host.ResourceWindowID(request.Context())
		if request.URL.Scheme == "desket" && request.URL.Path == "/_media/upload" && request.Method == http.MethodPost {
			return editorUpload(ctx, request, windowID, client.Call)
		}
		headers := map[string]string{}
		for key, values := range request.Header {
			if len(values) != 0 {
				headers[key] = values[0]
			}
		}
		raw, err := client.Call(ctx, "protocol.request", map[string]any{
			"id":  windowID,
			"url": request.URL.String(), "method": request.Method, "headers": headers,
		})
		if err != nil {
			return nil, err
		}
		var data struct {
			Status  int
			Headers map[string]string
			Body    []byte
			desktop.MediaFile
		}
		if err := json.Unmarshal(raw, &data); err != nil {
			return nil, err
		}
		response := &http.Response{StatusCode: data.Status, Header: make(http.Header), Body: io.NopCloser(bytes.NewReader(data.Body))}
		for key, value := range data.Headers {
			response.Header.Set(key, value)
		}
		if data.File != "" {
			file, err := data.Open()
			if err != nil {
				return &http.Response{StatusCode: http.StatusNotFound}, nil
			}
			response.Body = file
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
	prepareWindow := func() {
		options, prepareErr := startupWindowOptions(root)
		if prepareErr == nil {
			prepareErr = host.Create(1, options)
		}
		if prepareErr == nil {
			handoff.active.Store(true)
			managementWindow.CompareAndSwap(0, 1)
			diagnostic.Event("host.window.created", "host", "info", "succeeded", "performance", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
			diagnostic.Event("host.window.preload-started", "host", "info", "started", "performance", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
			observedGo(diagnostic, "startup-navigation", func() {
				address, _ := json.Marshal(startupPageURL(root))
				_, loadErr := host.Command(1, "loadURL", []json.RawMessage{address})
				if loadErr == nil {
					diagnostic.Event("host.window.preload-finished", "host", "info", "succeeded", "performance", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
				}
				handoff.finishNavigation(loadErr)
			})
		}
		handoff.complete(prepareErr == nil)
		if prepareErr != nil {
			diagnostic.Event("host.window.preload-failed", "host", "warn", "failed", "performance", nil, nil, prepareErr)
		}
	}
	scheduleWindow := func() {
		if preloadWindow && handoff.requestPreload() {
			mygo.App.WhenReady(prepareWindow)
		}
	}
	stage = "runtime-launch"
	client, runErr = sidecar.Start(root, program, args, func(method string, params json.RawMessage) (any, error) {
		if method == "app.profile-ready" {
			diagnostic.Event("host.profile.owned", "host", "info", "succeeded", "performance", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
			return nil, nil
		}
		if method == "app.preload-management" {
			scheduleWindow()
			return nil, nil
		}
		created := method == "window.create" && managementWindow.CompareAndSwap(0, int64(managementCreation(params))) && managementWindow.Load() != 0
		navigation := method == "window.command" && int64(managementNavigation(params)) == managementWindow.Load() && managementWindow.Load() != 0
		var command struct {
			ID     int
			Method string
		}
		if method == "window.command" {
			_ = json.Unmarshal(params, &command)
			if command.ID != 0 && int64(command.ID) == managementWindow.Load() && display.deferCommand(command.Method) {
				return nil, nil
			}
		}
		var result any
		var err error
		if method == "window.create" && managementCreation(params) == 1 {
			scheduleWindow()
			<-handoff.ready
		}
		if method == "window.create" && managementCreation(params) == 1 && handoff.active.Load() {
			created = false
			result = nil
		} else if navigation && handoff.claimNavigation() {
			if handoff.admit() {
				notify("window.event", map[string]any{"id": 1, "event": "close", "args": []any{}})
			}
			select {
			case <-handoff.navigated:
				err = handoff.navigationErr
			case <-client.Done():
				err = errors.New("Desket runtime exited before the window loaded")
			}
		} else {
			result, err = hostRequest(host, method, params)
		}
		if err == nil {
			duration := time.Since(startedAt).Milliseconds()
			if created {
				diagnostic.Event("host.window.created", "host", "info", "succeeded", "performance", map[string]any{"durationMs": duration}, nil, nil)
			} else if navigation {
				diagnostic.Event("host.window.loaded", "host", "info", "succeeded", "performance", map[string]any{"durationMs": duration}, nil, nil)
				err = display.pageLoaded(func(method string) error {
					_, err := host.Command(command.ID, method, nil)
					return err
				})
			}
		}
		if err != nil {
			var request struct {
				ID          int
				Method      string
				TraceID     string `json:"traceId"`
				InstanceID  string `json:"instanceId"`
				Diagnostics struct {
					TraceID    string `json:"traceId"`
					SpanID     string `json:"spanId"`
					InstanceID string `json:"instanceId"`
				} `json:"_diagnostics"`
				Options struct {
					TraceID    string `json:"desketTraceId"`
					InstanceID string `json:"desketInstanceId"`
				}
			}
			_ = json.Unmarshal(params, &request)
			if request.TraceID == "" {
				request.TraceID = request.Diagnostics.TraceID
				if request.TraceID == "" {
					request.TraceID = request.Options.TraceID
				}
			}
			if request.InstanceID == "" {
				request.InstanceID = request.Diagnostics.InstanceID
				if request.InstanceID == "" {
					request.InstanceID = request.Options.InstanceID
				}
			}
			if request.Diagnostics.TraceID != request.TraceID {
				request.Diagnostics.SpanID = ""
			}
			diagnostic.Event("host.request.failed", "rpc", "error", "failed", "error", map[string]any{"method": method, "stage": request.Method, "windowId": request.ID}, map[string]string{"traceId": request.TraceID, "spanId": request.Diagnostics.SpanID, "instanceId": request.InstanceID}, err)
		}
		return result, err
	}, func(stage string) {
		level := "fatal"
		if stage == "rpc-response-recovered" {
			level = "error"
		}
		diagnostic.Event("host.worker.panicked", "host", level, "failed", "error", map[string]any{"stage": stage}, nil, errors.New("panic"))
	})
	if runErr != nil {
		return runErr
	}
	defer host.StopCaptureWatch()
	if singleInstance {
		mygo.App.OnSecondInstance(func(args []string, _ string) {
			notify("app.activate", map[string]string{"packagePath": packageArgument(args)})
		})
	}
	if runtime.GOOS == "darwin" {
		mygo.App.OnActivate(func(visible bool) {
			if !visible {
				notify("app.activate", map[string]string{"packagePath": ""})
			}
		})
	}
	diagnostic.Event("host.runtime.started", "host", "info", "succeeded", "system", map[string]any{"durationMs": time.Since(startedAt).Milliseconds()}, nil, nil)
	var readyStarted atomic.Bool
	mygo.App.WhenReady(func() {
		readyStarted.Store(true)
		host.StartCaptureWatch()
		initial := screenSnapshot(true)
		previous := initial
		report := func(stage string) {
			diagnostic.Event("host.display.transition", "host", "info", "observed", "system", map[string]any{"stage": stage}, nil, nil)
		}
		update := func() {
			next := screenSnapshot(true)
			if previous["primaryDisplayId"] != next["primaryDisplayId"] || !reflect.DeepEqual(previous["displays"], next["displays"]) {
				previous = next
				notify("display.update", next)
				report("layout-updated")
			}
		}
		host.StartDisplayWatch(update, report)
		mygo.App.OnWillQuit(func(*mygo.QuitEvent) {
			host.StopDisplayWatch()
			host.StopCaptureWatch()
		})
		mygo.App.OnQuitCanceled(func() {
			host.StartCaptureWatch()
			host.StartDisplayWatch(update, report)
		})
		mygo.App.OnWindowAllClosed(func() { notify("app.window-all-closed", nil) })
		mygo.Screen.OnDisplaysChanged(host.DisplaysChanged)
		mygo.Power.OnResume(host.DisplaysChanged)
		mygo.Power.OnUnlockScreen(host.DisplaysChanged)
		mygo.Power.OnSuspend(func() { notify("power.event", map[string]string{"event": "suspend"}) })
		mygo.Power.OnResume(func() { notify("power.event", map[string]string{"event": "resume"}) })
		mygo.Power.OnLockScreen(func() { notify("power.event", map[string]string{"event": "lock-screen"}) })
		mygo.Power.OnUnlockScreen(func() { notify("power.event", map[string]string{"event": "unlock-screen"}) })
		starting := startRuntime(client, initial, diagnostic)
		observedGo(diagnostic, "runtime-lifecycle", func() {
			select {
			case <-client.Done():
				if *verifyStartup {
					finished <- errors.New("Desket runtime exited before management page verification")
					mygo.App.Quit()
					return
				}
			case err := <-starting:
				if err != nil {
					diagnostic.Event("host.runtime.start-failed", "host", "error", "failed", "error", nil, nil, err)
					fmt.Fprintln(os.Stderr, "Desket runtime startup:", err)
					_ = client.Close()
					finished <- err
					mygo.App.Quit()
					return
				}
				diagnostic.Event("host.runtime.initialized", "host", "info", "succeeded", "system", nil, nil, nil)
				if *verifyStartup {
					allowTaskbarFallback := runtime.GOOS == "windows" && os.Getenv("DESKET_VERIFY_STARTUP_ALLOW_TASKBAR_FALLBACK") == "1"
					err := verifyManagementPage(host, &managementWindow, startedAt, allowTaskbarFallback)
					if err != nil {
						_ = client.Close()
						finished <- err
						mygo.App.Quit()
						return
					}
					notify("app.shutdown", nil)
				} else {
					observedGo(diagnostic, "system-state", func() { sendSystemState(client, host.PetPointerState) })
				}
				<-client.Done()
			}
			if err := client.Err(); err != nil {
				diagnostic.Event("host.runtime.exited", "host", "error", "failed", "system", nil, nil, err)
			} else {
				diagnostic.Event("host.runtime.exited", "host", "info", "stopped", "system", nil, nil, nil)
			}
			finished <- client.Err()
			mygo.App.Quit()
		})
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
	if !readyStarted.Load() {
		return errors.New("Desket host exited before it was ready")
	}
	return <-finished
}

func editorUpload(ctx context.Context, request *http.Request, id int, call func(context.Context, string, any) (json.RawMessage, error)) (*http.Response, error) {
	const limit = 16 << 20
	if id == 0 || request.Body == nil || request.Header.Get("Content-Type") != "image/png" {
		return &http.Response{StatusCode: http.StatusBadRequest}, nil
	}
	file, err := os.CreateTemp("", "desket-png-*")
	if err != nil {
		return nil, err
	}
	defer os.Remove(file.Name())
	size, err := io.Copy(file, io.LimitReader(request.Body, limit+1))
	closeErr := file.Close()
	if err != nil || closeErr != nil || size > limit || size < 8 {
		return &http.Response{StatusCode: http.StatusBadRequest}, nil
	}
	token, err := call(ctx, "editor.upload", map[string]any{"id": id, "file": file.Name()})
	if err != nil {
		return &http.Response{StatusCode: http.StatusBadRequest}, nil
	}
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{"Content-Type": {"application/json"}}, Body: io.NopCloser(bytes.NewReader(token))}, nil
}

func checkProfileRoot(root string) error {
	root = filepath.Clean(root)
	incompatible := errors.New("Desket v5 requires an empty profile directory or a profile prepared for v5")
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
		if dir != root {
			if _, err := os.Lstat(filepath.Join(dir, "desket-profile-version")); err == nil {
				return incompatible
			} else if !errors.Is(err, os.ErrNotExist) {
				return err
			}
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
		if string(value) == "5\n" {
			return nil
		}
	}
	return incompatible
}

func applicationRoot(override, executable string) (root string, packaged bool, err error) {
	if override == "" {
		adjacent := filepath.Dir(executable)
		if filepath.Base(adjacent) == "MacOS" && filepath.Base(filepath.Dir(adjacent)) == "Contents" {
			resources := filepath.Join(filepath.Dir(adjacent), "Resources")
			if info, err := os.Stat(filepath.Join(resources, "desket-portable.json")); err == nil && info.Mode().IsRegular() {
				return resources, true, nil
			}
		}
		if info, err := os.Stat(filepath.Join(adjacent, "desket-portable.json")); err == nil && info.Mode().IsRegular() {
			return adjacent, true, nil
		}
		override = "."
	}
	root, err = filepath.Abs(override)
	return root, false, err
}

func observedGo(logger *diagnostics.Logger, stage string, run func()) {
	go func() {
		defer func() {
			if recovered := recover(); recovered != nil {
				logger.Event("host.worker.panicked", "host", "fatal", "failed", "error", map[string]any{"stage": stage}, nil, errors.New("panic"))
				panic(recovered)
			}
		}()
		run()
	}()
}

func startRuntime(client *sidecar.Client, initial any, logger *diagnostics.Logger) <-chan error {
	result := make(chan error, 1)
	observedGo(logger, "runtime-start", func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		_, err := client.Call(ctx, "app.start", initial)
		result <- err
	})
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
