package desktop

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"desket-go/internal/diagnostics"
	"desket-go/internal/pet"
	"github.com/egoist/mygo"
)

type Invoke func(webContentsID int, kind string, channel string, args []json.RawMessage) (json.RawMessage, error)
type Resource func(*http.Request) (*http.Response, error)

type Host struct {
	root           string
	brandIcon      []byte
	frontendDev    bool
	invoke         Invoke
	notify         func(string, any)
	resource       Resource
	mu             sync.RWMutex
	windows        map[int]*mygo.Window
	native         map[int]*pet.Window
	nativeOwner    map[int]string
	theme          nativeTheme
	toolbars       map[int]*Toolbar
	conversations  map[int]*Conversation
	wardrobes      map[int]*Wardrobe
	wardrobeOwners map[int]int
	trays          map[int]*mygo.Tray
	sessions       map[string]*mygo.Session
	partitions     map[int]string
	boundsSeq      map[int]uint64
	pressedPet     atomic.Int64
	popupOpen      atomic.Bool

	captureTop        captureTopPolicy // accessed only on the native UI thread
	captureWatch      captureWatcher
	captureWatchGuard *atomic.Bool
	fullscreen        fullscreenPolicy
	displayWatch      *displayWatcher
	displayTimer      *time.Timer
	displayVersion    uint64
	displayUpdate     func()
}

type bridge struct{ host *Host }

func (b *bridge) Invoke(ctx context.Context, kind string, channel string, args []json.RawMessage) (json.RawMessage, error) {
	caller := mygo.CallerWindow(ctx)
	b.host.mu.RLock()
	for id, window := range b.host.windows {
		if window == caller {
			b.host.mu.RUnlock()
			return b.host.invoke(id, kind, channel, args)
		}
	}
	b.host.mu.RUnlock()
	return nil, errors.New("unknown caller window")
}

type message struct {
	Channel string            `json:"channel"`
	Args    []json.RawMessage `json:"args"`
}

var rendererEvent = mygo.NewEvent[message]("desket:ipc")

func New(root string, frontendDev bool, invoke Invoke, notify func(string, any), resource Resource) (*Host, error) {
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	if invoke == nil {
		return nil, errors.New("missing IPC handler")
	}
	brandIcon, _ := os.ReadFile(filepath.Join(abs, "assets", "icon.png"))
	h := &Host{
		conversations: make(map[int]*Conversation),
		root:          abs, brandIcon: brandIcon, frontendDev: frontendDev, invoke: invoke, notify: notify, resource: resource,
		windows: make(map[int]*mygo.Window), native: make(map[int]*pet.Window), nativeOwner: make(map[int]string), toolbars: make(map[int]*Toolbar), wardrobes: make(map[int]*Wardrobe), wardrobeOwners: make(map[int]int), trays: make(map[int]*mygo.Tray),
		sessions: make(map[string]*mygo.Session), partitions: make(map[int]string), boundsSeq: make(map[int]uint64),
	}
	mygo.BindAs("DesketBridge", &bridge{host: h})
	mygo.Protocol.HandleFunc("desket", h.serveFrontend)
	mygo.Protocol.HandleFunc("desket-asset", h.serveAsset)
	mygo.Protocol.HandleFunc("petstory", h.serveAsset)
	// App bundles already supply Desket.icns. Only loose development builds
	// need an explicit Dock icon; the transparent badge is for in-app use.
	if runtime.GOOS == "darwin" {
		if icon, err := os.ReadFile(filepath.Join(abs, "assets", "icon.icns")); err == nil {
			mygo.App.WhenReady(func() { _ = mygo.App.Dock.SetIcon(icon) })
		}
	}
	return h, nil
}

func (h *Host) serveFrontend(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/_media/") {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		h.serveAsset(w, r)
		return
	}
	path := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if path == "assets/icon.png" && len(h.brandIcon) != 0 {
		if h.frontendDev {
			w.Header().Set("Cache-Control", "no-store")
		}
		w.Header().Set("Content-Type", "image/png")
		http.ServeContent(w, r, "icon.png", time.Time{}, bytes.NewReader(h.brandIcon))
		return
	}
	allowed := []string{"dist/renderer/", "assets/ui/", "mvp/"}
	if h.frontendDev {
		allowed = append(allowed, "output/renderer-dev/dev-windows-")
	}
	for _, prefix := range allowed {
		if strings.HasPrefix(path, prefix) {
			if h.frontendDev {
				w.Header().Set("Cache-Control", "no-store")
			}
			if runtime.GOOS == "windows" && strings.HasSuffix(path, ".html") {
				filename, err := filepath.Localize(path)
				if err != nil {
					http.NotFound(w, r)
					return
				}
				content, err := os.ReadFile(filepath.Join(h.root, filename))
				if err != nil {
					http.NotFound(w, r)
					return
				}
				w.Header().Set("Content-Type", "text/html; charset=utf-8")
				http.ServeContent(w, r, filename, time.Time{}, strings.NewReader(windowsAssetSources(string(content))))
				return
			}
			http.FileServer(http.Dir(h.root)).ServeHTTP(w, r)
			return
		}
	}
	http.NotFound(w, r)
}

var schemeSources = regexp.MustCompile(` (desket-asset|petstory):([ ;"])`)

func windowsAssetSources(html string) string {
	return schemeSources.ReplaceAllString(html, ` ${1}: http://*.${1}.localhost${2}`)
}

func (h *Host) serveAsset(w http.ResponseWriter, r *http.Request) {
	if h.resource == nil {
		http.Error(w, "resource service unavailable", http.StatusServiceUnavailable)
		return
	}
	response, err := h.resource(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if response == nil {
		http.Error(w, "empty resource response", http.StatusBadGateway)
		return
	}
	if response.Body != nil {
		defer response.Body.Close()
	}
	for key, values := range response.Header {
		if strings.EqualFold(key, "Access-Control-Allow-Origin") && w.Header().Get(key) != "" {
			continue
		}
		for _, value := range values {
			w.Header().Add(key, value)
		}
	}
	status := response.StatusCode
	if status == 0 {
		status = http.StatusOK
	}
	if file, ok := response.Body.(*os.File); ok && status == http.StatusOK {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		http.ServeContent(w, r, "", time.Time{}, file)
		return
	}
	w.WriteHeader(status)
	if response.Body != nil {
		_, _ = io.Copy(w, response.Body)
	}
}

func (h *Host) ResourceWindowID(ctx context.Context) int {
	window := mygo.CallerWindow(ctx)
	if window == nil {
		return 0
	}
	h.mu.RLock()
	defer h.mu.RUnlock()
	for id, candidate := range h.windows {
		if candidate == window {
			return id
		}
	}
	return 0
}

func (h *Host) ShortcutCommand(method, accelerator string, registration int) error {
	switch method {
	case "shortcut.register":
		payload := map[string]any{"accelerator": accelerator}
		if registration > 0 {
			payload["registration"] = registration
		}
		err := mygo.GlobalShortcut.Register(accelerator, func() {
			if h.notify != nil {
				h.notify("shortcut.event", payload)
			}
		})
		if h.notify != nil {
			if err != nil {
				h.notify("shortcut.rejected", payload)
			} else if registration > 0 {
				h.notify("shortcut.registered", payload)
			}
		}
		return err
	case "shortcut.unregister":
		mygo.GlobalShortcut.Unregister(accelerator)
	case "shortcut.unregisterAll":
		mygo.GlobalShortcut.UnregisterAll()
	}
	return nil
}

type options struct {
	Title              string               `json:"title"`
	Width              int                  `json:"width"`
	Height             int                  `json:"height"`
	X                  int                  `json:"x"`
	Y                  int                  `json:"y"`
	MinWidth           int                  `json:"minWidth"`
	MinHeight          int                  `json:"minHeight"`
	MaxWidth           int                  `json:"maxWidth"`
	MaxHeight          int                  `json:"maxHeight"`
	Show               *bool                `json:"show"`
	Frame              *bool                `json:"frame"`
	Resizable          *bool                `json:"resizable"`
	HasShadow          *bool                `json:"hasShadow"`
	Transparent        bool                 `json:"transparent"`
	AlwaysOnTop        bool                 `json:"alwaysOnTop"`
	YieldToCapture     bool                 `json:"desketYieldToCapture"`
	PetOwner           int                  `json:"desketPetOwner"`
	SkipTaskbar        bool                 `json:"skipTaskbar"`
	BackgroundColor    string               `json:"backgroundColor"`
	Vibrancy           string               `json:"vibrancy"`
	VibrancyCapable    bool                 `json:"desketVibrancyCapable"`
	AutoHideMenuBar    bool                 `json:"autoHideMenuBar"`
	UseContentSize     bool                 `json:"useContentSize"`
	TitleBarStyle      string               `json:"titleBarStyle"`
	TitleBarOverlay    struct{ Height int } `json:"titleBarOverlay"`
	NativePack         string               `json:"desketNativePack"`
	NativeTraceID      string               `json:"desketTraceId"`
	NativeInstanceID   string               `json:"desketInstanceId"`
	NativeToolbar      bool                 `json:"desketNativeToolbar"`
	NativeConversation string               `json:"desketNativeConversation"`
	ConversationColors conversationColors   `json:"desketConversationColors"`
	NativeVoice        string               `json:"desketNativeVoice"`
	NativeWardrobe     bool                 `json:"desketNativeWardrobe"`
	WardrobeOwner      int                  `json:"desketWardrobeOwner"`
	ToolbarArtwork     toolbarArtwork       `json:"desketToolbarArtwork"`
	Interaction        pet.InteractionRules `json:"desketInteractionRules"`
	WebPreferences     struct {
		Preload             string   `json:"preload"`
		AdditionalArguments []string `json:"additionalArguments"`
		Partition           string   `json:"partition"`
	} `json:"webPreferences"`
}

func (h *Host) Create(id int, data json.RawMessage) error {
	var o options
	if err := json.Unmarshal(data, &o); err != nil {
		return err
	}
	h.mu.RLock()
	_, exists := h.windows[id]
	h.mu.RUnlock()
	if exists {
		return fmt.Errorf("window %d already exists", id)
	}
	requestedTop := o.AlwaysOnTop
	if o.YieldToCapture {
		// Register the requested state on the UI thread before enabling it.
		o.AlwaysOnTop = false
	}
	var w *mygo.Window
	var nativePet *pet.Window
	if o.NativeWardrobe {
		h.mu.Lock()
		companion, owner := h.native[o.WardrobeOwner], h.nativeOwner[o.WardrobeOwner]
		_, duplicate := h.wardrobeOwners[o.WardrobeOwner]
		if companion == nil || owner == "" || owner != o.NativeInstanceID || duplicate {
			h.mu.Unlock()
			return errors.New("wardrobe companion does not belong to this instance")
		}
		h.wardrobeOwners[o.WardrobeOwner] = id
		h.mu.Unlock()
		wardrobe := NewWardrobe(mygo.WindowOptions{
			Title: o.Title, Width: o.Width, Height: o.Height, X: o.X, Y: o.Y,
			MinWidth: o.MinWidth, MinHeight: o.MinHeight, Hidden: o.Show != nil && !*o.Show,
			AlwaysOnTop: o.AlwaysOnTop, SkipTaskbar: o.SkipTaskbar, TitleBarStyle: mygo.TitleBarHidden, HideWindowButtons: true,
		}, &h.theme, companion, func(action wardrobeAction) {
			raw, _ := json.Marshal(action)
			_, _ = h.invoke(id, "invoke", "wardrobe:command", []json.RawMessage{raw})
		})
		w = wardrobe.Native()
		h.mu.Lock()
		if h.native[o.WardrobeOwner] != companion {
			delete(h.wardrobeOwners, o.WardrobeOwner)
			h.mu.Unlock()
			wardrobe.Close()
			w.Destroy()
			return errors.New("wardrobe companion has stopped")
		}
		h.wardrobes[id] = wardrobe
		h.mu.Unlock()
	} else if o.NativeConversation == "composer" || o.NativeConversation == "speech" {
		panel := NewConversation(mygo.WindowOptions{
			Title: o.Title, Width: o.Width, Height: o.Height, X: o.X, Y: o.Y,
			Hidden: o.Show != nil && !*o.Show, Frameless: true, Transparent: true,
			AlwaysOnTop: o.AlwaysOnTop, SkipTaskbar: true, DisableResize: true, DisableShadow: true,
		}, &h.theme, o.NativeConversation, o.NativeVoice, o.ConversationColors, func(kind, channel string, args ...any) (json.RawMessage, error) {
			values := make([]json.RawMessage, len(args))
			for i, arg := range args {
				values[i], _ = json.Marshal(arg)
			}
			return h.invoke(id, kind, channel, values)
		})
		w = panel.window
		h.mu.Lock()
		h.conversations[id] = panel
		h.mu.Unlock()
	} else if o.NativeToolbar {
		o.ToolbarArtwork.PlatformBadge = h.brandIcon
		toolbar := NewToolbar(mygo.WindowOptions{
			Title: o.Title, Width: o.Width, Height: o.Height, X: o.X, Y: o.Y,
			Hidden: o.Show != nil && !*o.Show, Frameless: true, Transparent: true,
			AlwaysOnTop: o.AlwaysOnTop, SkipTaskbar: true, DisableResize: true, DisableShadow: true,
		}, &h.theme, o.ToolbarArtwork, func(action string) {
			raw, _ := json.Marshal(action)
			_, _ = h.invoke(id, "invoke", "toolbar:command", []json.RawMessage{raw})
		})
		w = toolbar.Native()
		h.mu.Lock()
		h.toolbars[id] = toolbar
		h.mu.Unlock()
	} else if o.NativePack != "" {
		var firstFrame atomic.Bool
		p, err := pet.New(pet.Options{
			Title: o.Title, Width: o.Width, Height: o.Height, X: o.X, Y: o.Y,
			Hidden: o.Show != nil && !*o.Show, AlwaysOnTop: o.AlwaysOnTop,
			Interaction: o.Interaction,
			Peers: func() []*pet.Window {
				h.mu.RLock()
				defer h.mu.RUnlock()
				peers := make([]*pet.Window, 0, len(h.native))
				for peerID, peer := range h.native {
					if peerID != id {
						peers = append(peers, peer)
					}
				}
				return peers
			},
			OnPointer: func(phase string, pointer pet.Pointer) { h.petPointer(id, phase, pointer) },
			OnTouch: func(part string, double bool) {
				channel := "pet:touch"
				if double {
					channel = "pet:part"
				}
				payload, _ := json.Marshal(part)
				go func() { _, _ = h.invoke(id, "invoke", channel, []json.RawMessage{payload}) }()
			},
			OnRightClick: func() { go h.invoke(id, "send", "pet:menu", nil) },
			OnHit: func(hit pet.Hit) {
				payload, _ := json.Marshal(hit)
				_, _ = h.invoke(id, "send", "pet:hit", []json.RawMessage{payload})
			},
			OnAnchors: func(anchors pet.Anchors) {
				payload, _ := json.Marshal(anchors)
				_, _ = h.invoke(id, "send", "pet:anchors", []json.RawMessage{payload})
			},
			OnScroll: func(height int, bounds mygo.Rectangle) {
				h.notify("pet.resize", map[string]any{"id": id, "height": height, "bounds": bounds})
			},
			OnRendered: func(token string) {
				if token == "" {
					firstFrame.Store(true)
				}
				payload, _ := json.Marshal(map[string]string{"edgeEmerge": token})
				go h.invoke(id, "send", "pet:rendered", []json.RawMessage{payload})
			},
			OnDialogueDrawn: func(lineID string, version int, emotion string) {
				payload, _ := json.Marshal(map[string]any{"id": lineID, "version": version, "emotion": emotion})
				go h.invoke(id, "send", "desktop:frame", []json.RawMessage{payload})
			},
			OnSilentReaction: func(token string) {
				payload, _ := json.Marshal(token)
				go h.invoke(id, "send", "pet:silent-reaction-receipt", []json.RawMessage{payload})
			},
			OnPlaybackResync: func() {
				h.notify("pet.playback-resync", map[string]any{"id": id})
			},
			OnStageFinished: func(token string) {
				h.notify("pet.action-receipt", map[string]any{"id": id, "token": token})
			},
			OnPreparationFinished: func(token string, ok bool, message string) {
				h.notify("pet.preparation-receipt", map[string]any{"id": id, "token": token, "ok": ok, "message": message})
			},
			OnPresentationFinished: func(token string, ok bool, message string) {
				h.notify("pet.presentation-receipt", map[string]any{"id": id, "token": token, "ok": ok, "message": message})
			},
			OnRenderError: func(err error, count int) {
				code := diagnostics.ErrorCode(err)
				reason := "native-render"
				var pathError *os.PathError
				traceID := ""
				if !firstFrame.Load() {
					traceID = o.NativeTraceID
				}
				payload := map[string]any{"id": id, "traceId": traceID, "instanceId": o.NativeInstanceID, "systemCode": code, "count": count}
				if errors.As(err, &pathError) {
					if code == "exception" {
						reason = "image-decode"
					} else {
						reason = "image-load"
					}
					if relative, relErr := filepath.Rel(o.NativePack, pathError.Path); relErr == nil && relative != "." && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) && !filepath.IsAbs(relative) {
						payload["resource"] = "payload/" + filepath.ToSlash(relative)
					}
				}
				payload["reason"] = reason
				h.notify("pet.render-error", payload)
			},
			OnRenderRecovered: func(count int) {
				traceID := ""
				if !firstFrame.Load() {
					traceID = o.NativeTraceID
				}
				h.notify("pet.render-recovered", map[string]any{"id": id, "traceId": traceID, "instanceId": o.NativeInstanceID, "count": count})
			},
			OnRenderPanic: func() {
				traceID := ""
				if !firstFrame.Load() {
					traceID = o.NativeTraceID
				}
				h.notify("pet.render-panic", map[string]any{"id": id, "traceId": traceID, "instanceId": o.NativeInstanceID, "reason": "native-render"})
			},
		})
		if err != nil {
			return err
		}
		w = p.Native()
		nativePet = p
		h.mu.Lock()
		h.native[id] = p
		h.nativeOwner[id] = o.NativeInstanceID
		h.mu.Unlock()
	} else {
		preload, err := h.preload(o.WebPreferences.Preload, o.WebPreferences.AdditionalArguments)
		if err != nil {
			return err
		}
		initialVibrancy, err := validVibrancy(o.Vibrancy)
		if err != nil {
			return err
		}
		clearInitialVibrancy := false
		if initialVibrancy == mygo.VibrancyNone && o.VibrancyCapable && runtime.GOOS == "windows" && SupportsVibrancy() {
			initialVibrancy = mygo.VibrancySidebar
			clearInitialVibrancy = true
		}
		opts := mygo.WindowOptions{Title: o.Title, Width: o.Width, Height: o.Height, X: o.X, Y: o.Y, MinWidth: o.MinWidth, MinHeight: o.MinHeight, MaxWidth: o.MaxWidth, MaxHeight: o.MaxHeight, Hidden: o.Show != nil && !*o.Show, Frameless: o.Frame != nil && !*o.Frame, DisableResize: o.Resizable != nil && !*o.Resizable, DisableShadow: o.HasShadow != nil && !*o.HasShadow, Transparent: o.Transparent, AlwaysOnTop: o.AlwaysOnTop, SkipTaskbar: o.SkipTaskbar, BackgroundColor: o.BackgroundColor, Vibrancy: initialVibrancy, AutoHideMenuBar: o.AutoHideMenuBar, UseContentSize: o.UseContentSize, Page: mygo.PageOptions{PreloadScript: preload}}
		if o.TitleBarStyle == "hidden" {
			opts.TitleBarStyle = mygo.TitleBarHidden
			opts.TitleBarHeight = o.TitleBarOverlay.Height
			if runtime.GOOS == "darwin" && opts.TitleBarHeight >= 32 {
				// AppKit positions the 14pt traffic lights independently of TitleBarHeight.
				opts.TrafficLightPosition = &mygo.Point{X: 14, Y: (opts.TitleBarHeight - 14) / 2}
			}
		}
		if partition := o.WebPreferences.Partition; partition != "" {
			h.mu.Lock()
			session := h.sessions[partition]
			if session == nil {
				session = mygo.NewEphemeralSession()
				h.sessions[partition] = session
			}
			h.partitions[id] = partition
			h.mu.Unlock()
			opts.Page.Session = session
		}
		if !h.frontendDev {
			opts.Page.DevTools = mygo.DevToolsDisabled
		}
		w = mygo.NewWindow(opts)
		if clearInitialVibrancy {
			w.SetVibrancy(mygo.VibrancyNone)
		}
	}
	h.mu.Lock()
	h.windows[id] = w
	toolbar := h.toolbars[id]
	h.mu.Unlock()
	managed := o.YieldToCapture || nativePet != nil || toolbar != nil
	if managed {
		mygo.RunOnMain(func() { h.manageCompanion(id, o.PetOwner, w, nativePet, toolbar, requestedTop) })
	}
	event := func(name string) func() { return func() { h.event(id, name) } }
	w.OnClosed(func() {
		if managed {
			h.captureTop.remove(id)
			delete(h.fullscreen.windows, id)
		}
		h.clearPressedPet(id)
		h.mu.Lock()
		wardrobe := h.wardrobes[id]
		companion := h.native[id]
		related := make([]*Wardrobe, 0)
		if companion != nil {
			for _, existing := range h.wardrobes {
				if existing.pet == companion {
					related = append(related, existing)
				}
			}
		}
		delete(h.windows, id)
		delete(h.native, id)
		delete(h.nativeOwner, id)
		delete(h.toolbars, id)
		if panel := h.conversations[id]; panel != nil {
			panel.Close()
		}
		delete(h.conversations, id)
		delete(h.wardrobes, id)
		if wardrobe != nil && h.wardrobeOwners[o.WardrobeOwner] == id {
			delete(h.wardrobeOwners, o.WardrobeOwner)
		}
		delete(h.boundsSeq, id)
		partition := h.partitions[id]
		delete(h.partitions, id)
		if partition != "" {
			used := false
			for _, name := range h.partitions {
				if name == partition {
					used = true
					break
				}
			}
			if !used {
				delete(h.sessions, partition)
			}
		}
		h.mu.Unlock()
		if wardrobe != nil {
			wardrobe.Close()
		}
		for _, existing := range related {
			existing.Close()
			if !existing.Native().IsDestroyed() {
				existing.Native().Destroy()
			}
		}
		h.event(id, "closed")
	})
	w.OnClose(func(event *mygo.CloseEvent) {
		event.PreventDefault()
		h.event(id, "close")
	})
	w.OnFocus(event("focus"))
	w.OnBlur(event("blur"))
	w.OnShow(func() {
		if item := h.fullscreen.windows[id]; item == nil || !item.restoring {
			h.event(id, "show")
		}
	})
	w.OnHide(func() {
		if item := h.fullscreen.windows[id]; item == nil || !item.suppressed {
			h.event(id, "hide")
		}
	})
	reportBounds := func(name string) func() {
		return func() {
			if nativePet != nil && nativePet.DraggingLocally() {
				return
			}
			bounds := w.Bounds()
			if o.UseContentSize {
				bounds = w.ContentBounds()
			}
			h.mu.RLock()
			sequence := h.boundsSeq[id]
			panel := h.conversations[id]
			h.mu.RUnlock()
			// The sidecar already holds the target; intermediate frames are local.
			if panel != nil && panel.motion != nil {
				return
			}
			h.notify("window.event", map[string]any{"id": id, "event": name, "boundsSeq": sequence, "bounds": map[string]int{
				"x": bounds.X, "y": bounds.Y, "width": bounds.Width, "height": bounds.Height,
			}})
		}
	}
	if h.notify != nil {
		w.OnMove(reportBounds("move"))
		w.OnResize(reportBounds("resize"))
	}
	w.OnMaximize(event("maximize"))
	w.OnUnmaximize(event("unmaximize"))
	w.OnMinimize(event("minimize"))
	w.OnRestore(event("restore"))
	w.OnReadyToShow(event("ready-to-show"))
	if page := w.Page(); page != nil {
		if !h.frontendDev {
			page.OnContextMenu(textContextMenu)
		}
		page.OnDidFinishLoad(event("did-finish-load"))
		page.OnAudibleChanged(func(audible bool) {
			if audible {
				h.event(id, "media-started-playing")
			} else {
				h.event(id, "media-paused")
			}
		})
		page.SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
		page.OnWillNavigate(func(event *mygo.NavigateEvent) {
			current, _, _ := strings.Cut(page.URL(), "#")
			target, _, _ := strings.Cut(event.URL, "#")
			if target != current {
				event.PreventDefault()
			}
		})
	}
	return nil
}

func textContextMenu(event *mygo.ContextMenuEvent) {
	if event.Menu == nil || !event.Editable && event.SelectionText == "" {
		event.PreventDefault()
		return
	}
	for _, item := range event.Menu.Items() {
		switch item.ID {
		case mygo.ContextMenuCopy, mygo.ContextMenuSelectAll:
		case mygo.ContextMenuCut, mygo.ContextMenuPaste, mygo.ContextMenuPasteAndMatchStyle,
			mygo.ContextMenuDelete, mygo.ContextMenuUndo, mygo.ContextMenuRedo, mygo.ContextMenuSpellingGuess:
			item.Hidden = item.Hidden || !event.Editable
		default:
			item.Hidden = true
		}
	}
}

func (h *Host) event(id int, event string) {
	if h.notify != nil {
		h.notify("window.event", map[string]any{"id": id, "event": event, "args": []any{}})
	}
}

func (h *Host) petPointer(id int, phase string, pointer pet.Pointer) {
	switch {
	case phase == "press" && pointer.Local:
		h.pressedPet.Store(-int64(id))
	case phase == "press" || phase == "handoff":
		h.pressedPet.Store(int64(id))
	case phase == "release":
		h.clearPressedPet(id)
	}
	if h.notify != nil {
		h.notify("pet.pointer", map[string]any{"id": id, "phase": phase, "pointer": pointer})
	}
}

func (h *Host) clearPressedPet(id int) {
	h.pressedPet.CompareAndSwap(int64(id), 0)
	h.pressedPet.CompareAndSwap(-int64(id), 0)
}

func (h *Host) PetPointerState() (local, legacy bool) {
	pressed := h.pressedPet.Load()
	return pressed < 0, pressed > 0
}
func (h *Host) preload(path string, argv []string) (string, error) {
	script := ""
	if path != "" {
		bytes, err := os.ReadFile(path)
		if err != nil {
			return "", err
		}
		script = string(bytes)
	}
	if argv == nil {
		argv = []string{}
	}
	args, _ := json.Marshal(argv)
	return strings.ReplaceAll(preloadShim, "__WINDOWS__", fmt.Sprint(runtime.GOOS == "windows")) + "\n(function(require, process){\n" + script + "\n})(window.__desketRequire, {argv: " + string(args) + "});", nil
}
func (h *Host) Window(id int) (*mygo.Window, error) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	w := h.windows[id]
	if w == nil || w.IsDestroyed() {
		return nil, fmt.Errorf("window %d does not exist", id)
	}
	return w, nil
}
func (h *Host) Send(id int, channel string, args []json.RawMessage) error {
	w, err := h.Window(id)
	if err != nil {
		return err
	}
	h.mu.RLock()
	p := h.native[id]
	toolbar := h.toolbars[id]
	conversation := h.conversations[id]
	wardrobe := h.wardrobes[id]
	h.mu.RUnlock()
	if conversation != nil {
		raw := json.RawMessage("null")
		if len(args) > 0 {
			raw = args[0]
		}
		return conversation.Update(channel, raw)
	}
	if wardrobe != nil {
		if channel == "wardrobe:update" && len(args) > 0 {
			return wardrobe.Update(args[0])
		}
		if channel == "wardrobe:invalidate" {
			wardrobe.Invalidate()
		}
		return nil
	}
	if toolbar != nil {
		if len(args) == 0 {
			return nil
		}
		return toolbar.Update(channel, args[0])
	}
	if p != nil {
		if len(args) == 0 {
			return fmt.Errorf("missing native pet data for %s", channel)
		}
		switch channel {
		case "native-pet:playback":
			var message pet.PlaybackMessage
			if err := json.Unmarshal(args[0], &message); err != nil {
				return err
			}
			return p.SubmitPlayback(message)
		case "native-pet:input":
			var policy pet.InputPolicy
			if err := json.Unmarshal(args[0], &policy); err != nil {
				return err
			}
			p.SetInputPolicy(policy)
			return nil
		case "native-pet:restore-peek":
			p.RestorePeek()
			return nil
		default:
			return nil
		}
	}
	return rendererEvent.Emit(w, message{Channel: channel, Args: args})
}

func (h *Host) Command(id int, method string, args []json.RawMessage) (any, error) {
	w, err := h.Window(id)
	if err != nil {
		return nil, err
	}
	var values []json.RawMessage = args
	arg := func(index int, target any) error {
		if index >= len(values) {
			return errors.New("missing argument")
		}
		return json.Unmarshal(values[index], target)
	}
	switch method {
	case "preloadNativeImages":
		var paths []string
		if err = arg(0, &paths); err != nil {
			return nil, err
		}
		h.mu.RLock()
		p := h.native[id]
		h.mu.RUnlock()
		if p == nil {
			return nil, fmt.Errorf("window %d is not a native pet", id)
		}
		return nil, p.PreloadImages(paths)
	case "ready-native":
		h.mu.RLock()
		native := h.native[id] != nil || h.toolbars[id] != nil || h.wardrobes[id] != nil || h.conversations[id] != nil
		h.mu.RUnlock()
		if !native {
			return nil, fmt.Errorf("window %d is not a native surface", id)
		}
		h.event(id, "did-finish-load")
		h.event(id, "ready-to-show")
		return nil, nil
	case "loadFile", "loadURL":
		h.mu.RLock()
		native := h.native[id] != nil || h.toolbars[id] != nil || h.wardrobes[id] != nil || h.conversations[id] != nil
		h.mu.RUnlock()
		if native {
			return nil, fmt.Errorf("window %d has no renderer page", id)
		}
		var name string
		if err = arg(0, &name); err != nil {
			return nil, err
		}
		var rawQuery, fragment string
		if method == "loadURL" {
			parsed, parseErr := url.Parse(name)
			if parseErr != nil {
				return nil, parseErr
			}
			if parsed.Scheme != "file" {
				return nil, errors.New("unsupported page URL")
			}
			rawQuery, fragment = parsed.RawQuery, parsed.Fragment
			name = parsed.Path
			if runtime.GOOS == "windows" {
				name = strings.TrimPrefix(name, "/")
			}
			name = filepath.FromSlash(name)
		}
		if !filepath.IsAbs(name) {
			name = filepath.Join(h.root, name)
		}
		rel, e := filepath.Rel(h.root, name)
		if e != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return nil, errors.New("page outside application root")
		}
		u := url.URL{Scheme: "desket", Host: "app", Path: "/" + filepath.ToSlash(rel), RawQuery: rawQuery, Fragment: fragment}
		if len(values) > 1 {
			var opts struct {
				Hash  string            `json:"hash"`
				Query map[string]string `json:"query"`
			}
			if e = json.Unmarshal(values[1], &opts); e != nil {
				return nil, e
			}
			u.Fragment = opts.Hash
			q := url.Values{}
			for k, v := range opts.Query {
				q.Set(k, v)
			}
			u.RawQuery = q.Encode()
		}
		if runtime.GOOS == "windows" {
			u.Scheme = "http"
			u.Host = "app.desket.localhost"
		}
		loaded := make(chan error, 1)
		finish := func(err error) {
			select {
			case loaded <- err:
			default:
			}
		}
		page := w.Page()
		removeFinish := page.OnDidFinishLoad(func() { finish(nil) })
		defer removeFinish()
		removeFailure := page.OnDidFailLoad(func(err *mygo.LoadError) { finish(err) })
		defer removeFailure()
		removeClose := w.OnClosed(func() { finish(errors.New("window closed during navigation")) })
		defer removeClose()
		if err := page.LoadURL(u.String()); err != nil {
			return nil, err
		}
		timer := time.NewTimer(25 * time.Second)
		defer timer.Stop()
		select {
		case err := <-loaded:
			return nil, err
		case <-timer.C:
			return nil, errors.New("window navigation timed out")
		}
	case "showMinimizedInactive":
		return nil, showMinimizedInactive(w, func() { h.event(id, "show") })
	case "show", "showInactive", "hide":
		mygo.RunOnMain(func() {
			item := h.fullscreen.windows[id]
			if item != nil {
				item.wanted = method != "hide"
				if item.suppressed && item.wanted {
					return
				}
				if item.toolbar != nil {
					item.toolbar.setVisible(item.wanted, method == "show")
					return
				}
			}
			switch method {
			case "show":
				w.Show()
			case "showInactive":
				w.ShowInactive()
			case "hide":
				h.clearPressedPet(id)
				if item != nil && item.pet != nil {
					item.pet.EndWardrobePreview()
				}
				hideWindow(w, func() { h.event(id, "hide") })
			}
		})
	case "setAudioMuted", "setVisibleOnAllWorkspaces":
		var enabled bool
		if err := arg(0, &enabled); err != nil {
			return nil, err
		}
		if method == "setAudioMuted" {
			page := w.Page()
			if page == nil {
				return nil, errors.New("native window has no web page")
			}
			page.SetAudioMuted(enabled)
		} else {
			w.SetVisibleOnAllWorkspaces(enabled)
		}
	case "openDevTools":
		if !h.frontendDev {
			return nil, errors.New("web inspector requires frontend development mode")
		}
		page := w.Page()
		if page == nil {
			return nil, errors.New("native window has no web page")
		}
		page.OpenDevTools()
	case "moveTop":
		var raiseErr error
		mygo.RunOnMain(func() {
			item := h.fullscreen.windows[id]
			if h.captureTop.canRaise(id) && (item == nil || !item.covered) {
				raiseErr = moveTop(w)
			}
		})
		return nil, raiseErr
	case "invalidate":
		w.Invalidate()
	case "focus":
		mygo.RunOnMain(func() {
			if item := h.fullscreen.windows[id]; item == nil || !item.suppressed {
				w.Focus()
			}
		})
	case "close":
		w.Close()
	case "destroy":
		w.Destroy()
	case "minimize":
		w.Minimize()
	case "maximize":
		w.Maximize()
	case "unmaximize":
		w.Unmaximize()
	case "restore":
		w.Restore()
	case "isVisible":
		return w.IsVisible(), nil
	case "isDestroyed":
		return w.IsDestroyed(), nil
	case "isFocused":
		return w.IsFocused(), nil
	case "isMinimized":
		return w.IsMinimized(), nil
	case "isMaximized":
		return w.IsMaximized(), nil
	case "getBounds":
		return w.Bounds(), nil
	case "getPosition":
		x, y := w.Position()
		return []int{x, y}, nil
	case "getSize":
		x, y := w.Size()
		return []int{x, y}, nil
	case "setBounds", "setContentBounds":
		var sequence uint64
		var changes struct{ X, Y, Width, Height *int }
		if err = arg(0, &changes); err != nil {
			return nil, err
		}
		if len(values) > 1 {
			if err = arg(1, &sequence); err != nil {
				return nil, err
			}
		}
		mygo.RunOnMain(func() {
			if sequence != 0 {
				h.mu.Lock()
				h.boundsSeq[id] = sequence
				h.mu.Unlock()
			}
			getBounds, setBounds := w.Bounds, w.SetBounds
			if method == "setContentBounds" {
				getBounds, setBounds = w.ContentBounds, w.SetContentBounds
				h.mu.RLock()
				panel := h.conversations[id]
				h.mu.RUnlock()
				if panel != nil {
					setBounds = panel.setBounds
				}
			}
			if changes.X != nil && changes.Y != nil && changes.Width != nil && changes.Height != nil {
				setBounds(mygo.Rectangle{X: *changes.X, Y: *changes.Y, Width: *changes.Width, Height: *changes.Height})
				return
			}
			v := getBounds()
			if changes.X != nil {
				v.X = *changes.X
			}
			if changes.Y != nil {
				v.Y = *changes.Y
			}
			if changes.Width != nil {
				v.Width = *changes.Width
			}
			if changes.Height != nil {
				v.Height = *changes.Height
			}
			setBounds(v)
		})
	case "setInputRegion":
		var region []mygo.Rectangle
		if err = arg(0, &region); err != nil {
			return nil, err
		}
		w.SetInputRegion(region)
	case "setPosition", "setSize":
		var x, y int
		if err = arg(0, &x); err != nil {
			return nil, err
		}
		if err = arg(1, &y); err != nil {
			return nil, err
		}
		if method == "setSize" {
			w.SetSize(x, y)
		} else {
			w.SetPosition(x, y)
		}
	case "setTitle":
		var v string
		if err = arg(0, &v); err != nil {
			return nil, err
		}
		w.SetTitle(v)
	case "setAlwaysOnTop", "setIgnoreMouseEvents", "setResizable", "setSkipTaskbar":
		var v bool
		if err = arg(0, &v); err != nil {
			return nil, err
		}
		switch method {
		case "setAlwaysOnTop":
			mygo.RunOnMain(func() {
				if !h.captureTop.set(id, v) {
					w.SetAlwaysOnTop(v)
				}
			})
		case "setIgnoreMouseEvents":
			w.SetIgnoreMouseEvents(v)
		case "setResizable":
			w.SetResizable(v)
		case "setSkipTaskbar":
			w.SetSkipTaskbar(v)
		}
	case "setOpacity":
		var v float64
		if err = arg(0, &v); err != nil {
			return nil, err
		}
		w.SetOpacity(v)
	case "setBackgroundColor":
		var v string
		if err = arg(0, &v); err != nil {
			return nil, err
		}
		return nil, w.SetBackgroundColor(v)
	case "restoreNativePeek":
		h.mu.RLock()
		p := h.native[id]
		h.mu.RUnlock()
		if p != nil {
			p.RestorePeek()
		}
	case "setHideOnFullscreen":
		var enabled bool
		if err := arg(0, &enabled); err != nil {
			return nil, err
		}
		mygo.RunOnMain(func() { h.applyFullscreen(h.fullscreen.monitor, enabled) })
	case "setNativeTheme":
		var appearance mygo.ThemeSource
		var palette map[string]string
		if err := arg(0, &appearance); err != nil {
			return nil, err
		}
		if err := arg(1, &palette); err != nil {
			return nil, err
		}
		return nil, h.setNativeTheme(appearance, palette)
	case "setWindowButtonsTheme":
		var theme mygo.ThemeSource
		if err := arg(0, &theme); err != nil {
			return nil, err
		}
		if theme != mygo.ThemeLight && theme != mygo.ThemeDark {
			return nil, fmt.Errorf("unsupported window buttons theme %q", theme)
		}
		w.SetWindowButtonsTheme(theme)
	case "setThemeSource":
		var source mygo.ThemeSource
		if err := arg(0, &source); err != nil {
			return nil, err
		}
		if source != mygo.ThemeSystem && source != mygo.ThemeLight && source != mygo.ThemeDark {
			return nil, fmt.Errorf("unsupported theme source %q", source)
		}
		mygo.Theme.SetSource(source)
	case "setVibrancy":
		var raw string
		if err := arg(0, &raw); err != nil {
			return nil, err
		}
		vibrancy, err := validVibrancy(raw)
		if err != nil {
			return nil, err
		}
		if SupportsVibrancy() {
			w.SetVibrancy(vibrancy)
		}
	case "executeJavaScript":
		var v string
		if err = arg(0, &v); err != nil {
			return nil, err
		}
		page := w.Page()
		if page == nil {
			return nil, errors.New("native window has no web page")
		}
		return page.Eval(v)
	default:
		return nil, fmt.Errorf("unsupported window method %q", method)
	}
	return nil, nil
}
