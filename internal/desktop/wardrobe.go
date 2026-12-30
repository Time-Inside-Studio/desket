package desktop

import (
	"encoding/json"
	"errors"
	"image"
	"runtime"
	"slices"
	"sync"
	"time"

	"desket-go/internal/pet"
	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

type wardrobeTab struct {
	ID, Label string
}

type wardrobeCard struct {
	ID, Label, Heading string
	Enabled, Reuse     bool
	Selected           bool
	Applied            bool
	Frame              *pet.Frame
	Crop               image.Rectangle
}

type wardrobeState struct {
	UpdateID, BaseID                      uint64
	Session, Tab, Title, Summary, Message string
	GuideHint                             string
	PoseName, PoseEffect                  string
	Tabs                                  []wardrobeTab
	Cards                                 []wardrobeCard
	Preview                               *pet.Frame
	PreviewCrop                           image.Rectangle
	Labels                                map[string]string
	Files                                 []string
	AssetRevision                         int
	AllowRestricted, FixPose, Pending     bool
	Busy, Dirty, SaveError, SyncPending   bool
	Scene                                 bool
}

type wardrobeAction struct {
	Session string `json:"session,omitempty"`
	Command string `json:"command"`
	Value   string `json:"value,omitempty"`
}

type wardrobeJob struct {
	generation uint64
	card       wardrobeCard
	key        string
}

type wardrobeRequest struct {
	key      string
	inFlight bool
}

const wardrobeThumbWidth = 96
const wardrobeThumbHeight = 112
const wardrobeThumbScale = 2
const wardrobeRenderWidth = wardrobeThumbWidth * wardrobeThumbScale
const wardrobeRenderHeight = wardrobeThumbHeight * wardrobeThumbScale
const wardrobeBitmapLimit = 4 << 20
const wardrobeThumbnailBytes = wardrobeRenderWidth * wardrobeRenderHeight * 4
const wardrobeFaceID = "@face-preview"

type wardrobeMemory struct {
	ThumbnailBytes int `json:"thumbnailBytes"`
	ThumbnailLimit int `json:"thumbnailLimit"`
	CompositeBytes int `json:"compositeBytes"`
	CompositeLimit int `json:"compositeLimit"`
}

type Wardrobe struct {
	window        *mygo.Window
	pet           *pet.Window
	renderer      pet.WardrobeRenderer
	mu            sync.RWMutex
	state         wardrobeState
	bitmaps       map[string]*ui.Bitmap
	bitmapKeys    map[string]string
	bitmapUsed    map[string]uint64
	bitmapClock   uint64
	failed        map[string]bool
	keys          map[string]string
	requested     map[string]wardrobeRequest
	order         map[string]int
	visible       int
	redrawPending bool
	generation    uint64
	holding       bool
	heldScene     string
	holdID        uint64
	holdStarted   time.Time
	jobs          chan struct{}
	actions       chan wardrobeAction
	done          chan struct{}
	once          sync.Once
	onAction      func(wardrobeAction)
}

func NewWardrobe(options mygo.WindowOptions, theme *nativeTheme, companion *pet.Window, onAction func(wardrobeAction)) *Wardrobe {
	workers := min(4, max(2, runtime.NumCPU()))
	wardrobe := &Wardrobe{
		pet: companion, onAction: onAction, bitmaps: make(map[string]*ui.Bitmap), bitmapKeys: make(map[string]string), bitmapUsed: make(map[string]uint64), failed: make(map[string]bool), keys: make(map[string]string), requested: make(map[string]wardrobeRequest), order: make(map[string]int),
		jobs: make(chan struct{}, workers), actions: make(chan wardrobeAction, 128), done: make(chan struct{}),
	}
	options.Content = ui.View(theme.wrap(wardrobe.view))
	wardrobe.window = mygo.NewWindow(options)
	wardrobe.window.OnBlur(func() { wardrobe.endTryOn() })
	wardrobe.window.OnHide(func() { wardrobe.endTryOn() })
	for range workers {
		go wardrobe.renderLoop()
	}
	go wardrobe.actionLoop()
	return wardrobe
}

func (wardrobe *Wardrobe) Native() *mygo.Window { return wardrobe.window }

func (wardrobe *Wardrobe) Memory() wardrobeMemory {
	wardrobe.mu.RLock()
	thumbnails := len(wardrobe.bitmaps) * wardrobeThumbnailBytes
	limit := wardrobe.bitmapLimit()
	wardrobe.mu.RUnlock()
	composites, compositeLimit := wardrobe.renderer.CacheUsage()
	return wardrobeMemory{ThumbnailBytes: thumbnails, ThumbnailLimit: limit, CompositeBytes: composites, CompositeLimit: compositeLimit}
}

func (wardrobe *Wardrobe) bitmapLimit() int {
	return max(wardrobeBitmapLimit, wardrobe.visible*wardrobeThumbnailBytes)
}

func (wardrobe *Wardrobe) Close() {
	wardrobe.once.Do(func() {
		close(wardrobe.done)
		wardrobe.endTryOn()
		wardrobe.mu.Lock()
		wardrobe.generation++
		wardrobe.state = wardrobeState{}
		wardrobe.bitmaps = nil
		wardrobe.bitmapKeys = nil
		wardrobe.bitmapUsed = nil
		wardrobe.keys = nil
		wardrobe.requested = nil
		wardrobe.mu.Unlock()
		wardrobe.renderer.Reset(nil, 0, false)
	})
}

func (wardrobe *Wardrobe) emit(command, value string) {
	wardrobe.mu.RLock()
	defer wardrobe.mu.RUnlock()
	wardrobe.enqueue(wardrobe.state.Session, command, value)
}

func (wardrobe *Wardrobe) enqueue(session, command, value string) {
	select {
	case wardrobe.actions <- wardrobeAction{Session: session, Command: command, Value: value}:
	case <-wardrobe.done:
	default:
	}
}

func (wardrobe *Wardrobe) actionLoop() {
	for {
		select {
		case action := <-wardrobe.actions:
			if wardrobe.onAction != nil {
				wardrobe.onAction(action)
			}
		case <-wardrobe.done:
			return
		}
	}
}

func (wardrobe *Wardrobe) Update(raw json.RawMessage) error {
	select {
	case <-wardrobe.done:
		return errors.New("wardrobe is closed")
	default:
	}
	var next wardrobeState
	if err := json.Unmarshal(raw, &next); err != nil {
		return err
	}
	if next.Session == "" || len(next.Session) > 128 || len(next.Tabs) > 8 || len(next.Cards) > 256 || len(next.Files) > 4096 {
		return errors.New("invalid wardrobe state")
	}
	if next.BaseID != 0 {
		wardrobe.mu.RLock()
		previous := wardrobe.state
		valid := previous.Session == next.Session && previous.UpdateID == next.BaseID &&
			previous.AssetRevision == next.AssetRevision && previous.AllowRestricted == next.AllowRestricted
		if valid {
			next.Files = previous.Files
			for i, card := range next.Cards {
				if !card.Reuse {
					continue
				}
				index, ok := wardrobe.order[card.ID]
				if !ok || previous.Cards[index].Frame == nil {
					valid = false
					break
				}
				next.Cards[i].Frame = previous.Cards[index].Frame
			}
		}
		wardrobe.mu.RUnlock()
		if !valid {
			wardrobe.enqueue(next.Session, "retry-preview", "")
			return errors.New("missing wardrobe preview base")
		}
	}
	if next.Tab == "expression" && next.Preview != nil && !next.PreviewCrop.Empty() {
		face := wardrobeCard{ID: wardrobeFaceID, Enabled: true, Frame: next.Preview, Crop: next.PreviewCrop}
		next.Cards = append([]wardrobeCard{face}, next.Cards...)
	}
	keys := make(map[string]string, len(next.Cards))
	invalid := make(map[string]bool)
	for _, card := range next.Cards {
		if card.ID == "" || len(card.ID) > 160 || len(card.Label) > 160 || len(card.Heading) > 160 {
			return errors.New("invalid wardrobe card")
		}
		if _, exists := keys[card.ID]; exists {
			return errors.New("duplicate wardrobe card")
		}
		keys[card.ID] = ""
		if card.Enabled && card.Frame != nil {
			key, err := pet.WardrobePreviewKey(*card.Frame, wardrobeRenderWidth, wardrobeRenderHeight, card.Crop)
			if err == nil {
				keys[card.ID] = key
				continue
			}
		}
		invalid[card.ID] = true
	}
	wardrobe.mu.Lock()
	select {
	case <-wardrobe.done:
		wardrobe.mu.Unlock()
		return errors.New("wardrobe is closed")
	default:
	}
	if next.BaseID != 0 && (wardrobe.state.Session != next.Session || wardrobe.state.UpdateID != next.BaseID) {
		wardrobe.mu.Unlock()
		wardrobe.enqueue(next.Session, "retry-preview", "")
		return errors.New("wardrobe preview base changed")
	}
	reset := next.Session != wardrobe.state.Session || next.AssetRevision != wardrobe.state.AssetRevision || next.AllowRestricted != wardrobe.state.AllowRestricted || !slices.Equal(next.Files, wardrobe.state.Files)
	stopTryOn := next.Busy && !wardrobe.state.Busy
	if reset {
		wardrobe.generation++
		wardrobe.renderer.Reset(next.Files, next.AssetRevision, next.AllowRestricted)
		wardrobe.bitmaps = make(map[string]*ui.Bitmap)
		wardrobe.bitmapKeys = make(map[string]string)
		wardrobe.bitmapUsed = make(map[string]uint64)
		wardrobe.failed = make(map[string]bool)
		wardrobe.requested = make(map[string]wardrobeRequest)
	}
	generation := wardrobe.generation
	failed := make(map[string]bool)
	for _, card := range next.Cards {
		if invalid[card.ID] {
			failed[card.ID] = true
			delete(wardrobe.bitmaps, card.ID)
			delete(wardrobe.bitmapKeys, card.ID)
			delete(wardrobe.bitmapUsed, card.ID)
		} else if wardrobe.keys[card.ID] == keys[card.ID] && wardrobe.failed[card.ID] {
			failed[card.ID] = true
		}
	}
	for id, request := range wardrobe.requested {
		if keys[id] == "" || keys[id] != request.key {
			delete(wardrobe.requested, id)
		}
	}
	wardrobe.state = next
	wardrobe.keys = keys
	wardrobe.failed = failed
	wardrobe.order = make(map[string]int)
	for index, card := range next.Cards {
		wardrobe.order[card.ID] = index
	}
	wardrobe.mu.Unlock()
	if reset || stopTryOn {
		wardrobe.endTryOn()
	}
	if reset || wardrobe.window == nil {
		wardrobe.request(next.Cards[:min(len(next.Cards), 6)], generation)
	}
	if wardrobe.window != nil {
		mygo.RunOnMain(func() {
			if !wardrobe.window.IsDestroyed() {
				wardrobe.window.Invalidate()
			}
		})
	}
	return nil
}

func (wardrobe *Wardrobe) Invalidate() {
	wardrobe.endTryOn()
	wardrobe.mu.Lock()
	select {
	case <-wardrobe.done:
		wardrobe.mu.Unlock()
		return
	default:
	}
	wardrobe.generation++
	wardrobe.state.Cards = nil
	wardrobe.state.Preview = nil
	wardrobe.state.Session = ""
	wardrobe.bitmaps = make(map[string]*ui.Bitmap)
	wardrobe.bitmapKeys = make(map[string]string)
	wardrobe.bitmapUsed = make(map[string]uint64)
	wardrobe.failed = make(map[string]bool)
	wardrobe.keys = make(map[string]string)
	wardrobe.requested = make(map[string]wardrobeRequest)
	wardrobe.renderer.Reset(nil, 0, false)
	wardrobe.mu.Unlock()
	if wardrobe.window != nil {
		mygo.RunOnMain(func() {
			if !wardrobe.window.IsDestroyed() {
				wardrobe.window.Invalidate()
			}
		})
	}
}

func (wardrobe *Wardrobe) notifyWorkers(count int) {
	if count <= 0 || wardrobe.jobs == nil {
		return
	}
	limit := min(count, cap(wardrobe.jobs))
	for range limit {
		select {
		case wardrobe.jobs <- struct{}{}:
		default:
			return
		}
	}
}

func (wardrobe *Wardrobe) request(cards []wardrobeCard, generation uint64) {
	wardrobe.mu.Lock()
	queued := 0
	if generation == wardrobe.generation {
		wardrobe.visible = len(cards)
		for _, card := range cards {
			if wardrobe.bitmaps[card.ID] != nil {
				if wardrobe.bitmapUsed == nil {
					wardrobe.bitmapUsed = make(map[string]uint64)
				}
				wardrobe.bitmapClock++
				wardrobe.bitmapUsed[card.ID] = wardrobe.bitmapClock
			}
			key := wardrobe.keys[card.ID]
			if _, pending := wardrobe.requested[card.ID]; key != "" && wardrobe.bitmapKeys[card.ID] != key && !wardrobe.failed[card.ID] && !pending {
				wardrobe.requested[card.ID] = wardrobeRequest{key: key}
				queued++
			}
		}
		wardrobe.trimBitmaps()
	}
	wardrobe.mu.Unlock()
	wardrobe.notifyWorkers(queued)
}

func (wardrobe *Wardrobe) rememberBitmap(id, key string, bitmap *ui.Bitmap) {
	if wardrobe.bitmapUsed == nil {
		wardrobe.bitmapUsed = make(map[string]uint64)
	}
	if wardrobe.bitmapKeys == nil {
		wardrobe.bitmapKeys = make(map[string]string)
	}
	wardrobe.bitmapClock++
	wardrobe.bitmaps[id] = bitmap
	wardrobe.bitmapKeys[id] = key
	wardrobe.bitmapUsed[id] = wardrobe.bitmapClock
	wardrobe.trimBitmaps()
}

func (wardrobe *Wardrobe) trimBitmaps() {
	for len(wardrobe.bitmaps)*wardrobeThumbnailBytes > wardrobe.bitmapLimit() {
		oldest := ""
		var age uint64
		for key, used := range wardrobe.bitmapUsed {
			if oldest == "" || used < age {
				oldest, age = key, used
			}
		}
		delete(wardrobe.bitmaps, oldest)
		delete(wardrobe.bitmapKeys, oldest)
		delete(wardrobe.bitmapUsed, oldest)
	}
}

func (wardrobe *Wardrobe) retryPreview(card wardrobeCard, generation uint64) {
	wardrobe.mu.Lock()
	if generation != wardrobe.generation || !wardrobe.failed[card.ID] {
		wardrobe.mu.Unlock()
		return
	}
	delete(wardrobe.failed, card.ID)
	wardrobe.mu.Unlock()
	if card.Frame == nil {
		wardrobe.emit("retry-preview", "")
		return
	}
	wardrobe.request([]wardrobeCard{card}, generation)
	if wardrobe.window != nil {
		wardrobe.window.Invalidate()
	}
}

func (wardrobe *Wardrobe) nextJob() (wardrobeJob, bool) {
	wardrobe.mu.Lock()
	defer wardrobe.mu.Unlock()
	if wardrobe.holding && wardrobe.holdID != 0 && time.Since(wardrobe.holdStarted) < 150*time.Millisecond {
		return wardrobeJob{}, false
	}
	id, position := "", len(wardrobe.state.Cards)
	for candidate, request := range wardrobe.requested {
		if index, ok := wardrobe.order[candidate]; ok && !request.inFlight && index < position {
			id, position = candidate, index
		}
	}
	if id == "" {
		return wardrobeJob{}, false
	}
	request := wardrobe.requested[id]
	request.inFlight = true
	wardrobe.requested[id] = request
	return wardrobeJob{generation: wardrobe.generation, card: wardrobe.state.Cards[position], key: request.key}, true
}

func (wardrobe *Wardrobe) accepts(job wardrobeJob) bool {
	request, pending := wardrobe.requested[job.card.ID]
	return pending && request.inFlight && request.key == job.key && wardrobe.keys[job.card.ID] == job.key && job.generation == wardrobe.generation
}

func (wardrobe *Wardrobe) finishJob(job wardrobeJob, bitmap *ui.Bitmap, err error) bool {
	wardrobe.mu.Lock()
	defer wardrobe.mu.Unlock()
	if !wardrobe.accepts(job) {
		return false
	}
	delete(wardrobe.requested, job.card.ID)
	if err != nil {
		wardrobe.failed[job.card.ID] = true
	} else {
		delete(wardrobe.failed, job.card.ID)
		wardrobe.rememberBitmap(job.card.ID, job.key, bitmap)
	}
	return true
}

func (wardrobe *Wardrobe) renderLoop() {
	for {
		select {
		case <-wardrobe.jobs:
			for {
				job, ok := wardrobe.nextJob()
				if !ok {
					break
				}
				wardrobe.mu.RLock()
				valid := wardrobe.accepts(job)
				wardrobe.mu.RUnlock()
				if !valid {
					continue
				}
				picture, err := wardrobe.renderer.Render(*job.card.Frame, wardrobeRenderWidth, wardrobeRenderHeight, job.card.Crop)
				mygo.RunOnMain(func() {
					if wardrobe.window.IsDestroyed() {
						return
					}
					var bitmap *ui.Bitmap
					if err == nil {
						bitmap = ui.NewBitmap(picture)
					}
					if wardrobe.finishJob(job, bitmap, err) && !wardrobe.redrawPending {
						wardrobe.redrawPending = true
						wardrobe.window.Invalidate()
					}
				})
			}
		case <-wardrobe.done:
			return
		}
	}
}

func (wardrobe *Wardrobe) beginTryOn() {
	wardrobe.mu.Lock()
	if wardrobe.state.Busy || wardrobe.state.Preview == nil || (!wardrobe.state.Scene && wardrobe.pet == nil) || wardrobe.holding {
		wardrobe.mu.Unlock()
		return
	}
	frame := *wardrobe.state.Preview
	crop := wardrobe.state.PreviewCrop
	wardrobe.holding = true
	wardrobe.holdStarted = time.Now()
	wardrobe.holdID++
	id := wardrobe.holdID
	if wardrobe.state.Scene {
		// The visible portrait belongs to the scene WebView, not the hidden pet.
		wardrobe.heldScene = wardrobe.state.Session
		wardrobe.enqueue(wardrobe.heldScene, "try-on", "")
		wardrobe.mu.Unlock()
		return
	}
	wardrobe.mu.Unlock()
	wardrobe.pet.BeginWardrobePreview(&wardrobe.renderer, frame, crop)
	go func() {
		<-time.After(150 * time.Millisecond)
		wardrobe.mu.RLock()
		active := wardrobe.holding && wardrobe.holdID == id
		wardrobe.mu.RUnlock()
		if active {
			wardrobe.notifyWorkers(cap(wardrobe.jobs))
		}
	}()
}

func (wardrobe *Wardrobe) endTryOn() bool {
	wardrobe.mu.Lock()
	held := wardrobe.holding
	scene := wardrobe.heldScene
	if scene != "" {
		wardrobe.enqueue(scene, "end-try-on", "")
		wardrobe.heldScene = ""
	}
	wardrobe.holding = false
	wardrobe.holdID++
	wardrobe.mu.Unlock()
	if scene == "" && wardrobe.pet != nil {
		wardrobe.pet.EndWardrobePreview()
	}
	if held {
		wardrobe.notifyWorkers(cap(wardrobe.jobs))
	}
	return held
}

func (wardrobe *Wardrobe) view(c *ui.Context) {
	// Both rendering completions and view construction run on the UI thread.
	wardrobe.redrawPending = false
	wardrobe.mu.RLock()
	state := wardrobe.state
	generation := wardrobe.generation
	bitmaps := make(map[string]*ui.Bitmap, len(wardrobe.bitmaps))
	for key, value := range wardrobe.bitmaps {
		bitmaps[key] = value
	}
	failed := make(map[string]bool, len(wardrobe.failed))
	for key, value := range wardrobe.failed {
		failed[key] = value
	}
	wardrobe.mu.RUnlock()
	theme := *c.Theme()
	theme.TooltipDelay = nativeTooltipDelay
	c.SetTheme(&theme)
	label := func(key string) string { return state.Labels[key] }
	width, height := c.Size()
	showFace := height >= 440 && len(state.Cards) > 0 && state.Cards[0].ID == wardrobeFaceID
	gridWidth := width - 2*nativeFieldPadding + nativeControlGap
	columns := max(1, int(gridWidth/112))
	imageWidth := max(1, min(float32(96), gridWidth/float32(columns)-nativeControlGap-2*(nativeCompactGap+1)))
	c.OnWindowShortcut(0, ui.KeyEscape, func() {
		if !wardrobe.endTryOn() {
			wardrobe.emit("close", "")
		}
	})
	ui.Column(c).Fill().Padding(nativeFieldPadding).Gap(nativeControlGap).Background(theme.Background).ObserveInput(func(event ui.InputEvent) {
		if event.Kind == ui.InputKeyUp && event.Key == ui.KeySpace || event.Kind == ui.InputPointerUp && event.Button == 0 {
			wardrobe.endTryOn()
		}
	}).Children(func() {
		ui.Row(c).Gap(nativeControlGap).AlignItems(ui.Center).Children(func() {
			if showFace {
				ui.Box(c).Size(96, 112).Radius(nativePanelRadius).Background(theme.Surface).Center().Children(func() {
					if bitmap := bitmaps[wardrobeFaceID]; bitmap != nil {
						ui.Image(c, bitmap).Size(96, 112).Fit(ui.Contain).PassThrough()
					}
				})
			}
			ui.Box(c).Grow(1).Height(nativeSmallHeight).DragWindow().Justify(ui.Center).Children(func() {
				ui.Text(c, state.Title).Bold().FontSize(nativeHeadingSize).SingleLine().PassThrough()
			})
			closeButton := ui.ButtonBase(c.Key("close")).Label(label("close")).Tooltip(label("close")).Size(nativeSmallHeight, nativeSmallHeight).Radius(theme.Radius).FocusRing(true).Cursor(ui.CursorPointer)
			if closeButton.Hovered() {
				closeButton.Background(theme.SurfaceHover)
			}
			closeButton.Transition(ui.ElementTransition{Colors: true, Duration: 140 * time.Millisecond}).OnClick(func() { wardrobe.endTryOn(); wardrobe.emit("close", "") }).Children(func() {
				ui.Text(c, "×").FontSize(20).TextColor(theme.TextMuted).PassThrough()
			})
		})
		ui.Row(c).Gap(nativeUnit).FocusGroup(ui.Horizontal).Children(func() {
			for _, tab := range state.Tabs {
				button := ui.Button(c.Key(tab.ID), tab.Label).Grow(1).Transition(ui.ElementTransition{Colors: true, Duration: 160 * time.Millisecond})
				if tab.ID == state.Tab {
					button.Background(theme.Accent).TextColor(theme.AccentText)
				}
				button.OnClick(func() { wardrobe.endTryOn(); wardrobe.emit("tab", tab.ID) })
			}
		})
		if state.GuideHint != "" {
			dismissLabel := label("guideDismiss")
			if dismissLabel == "" {
				dismissLabel = label("close")
			}
			ui.Row(c.Key("guide-hint")).Gap(nativeCompactGap).Padding(nativeCompactGap, nativeControlGap).Radius(theme.Radius).
				Background(theme.Surface.Mix(theme.Accent, .10)).Border(1, theme.Accent.Alpha(.35)).AlignItems(ui.Center).Children(func() {
				ui.Text(c, state.GuideHint).Grow(1).MinWidth(0).FontSize(nativeMicroSize).LineHeight(1.4).TextColor(theme.Text)
				dismiss := ui.ButtonBase(c.Key("dismiss-guide")).Label(dismissLabel).Tooltip(dismissLabel).Size(24, 24).Radius(12).Cursor(ui.CursorPointer)
				if dismiss.Hovered() {
					dismiss.Background(theme.SurfaceHover)
				}
				dismiss.OnClick(func() { wardrobe.emit("dismiss-guide", "") }).Children(func() {
					ui.Text(c, "×").FontSize(15).TextColor(theme.TextMuted).PassThrough()
				})
			})
		}
		scroll := ui.Scroll(c.Key("scroll:" + state.Tab)).Grow(1)
		viewport := scroll.Bounds()
		scroll.Children(func() {
			ui.Grid(c.Key(state.Tab)).Columns(columns).Gap(nativeControlGap).FocusGroup(ui.Horizontal | ui.Vertical).Transition(ui.ElementTransition{Enter: &ui.Motion{Y: 4}, Duration: 160 * time.Millisecond}).Children(func() {
				visible := make([]wardrobeCard, 0)
				for index, card := range state.Cards {
					if card.ID == wardrobeFaceID {
						if showFace {
							visible = append(visible, card)
						}
						continue
					}
					if card.Heading != "" {
						ui.Row(c.Key("heading:" + card.ID)).ColumnSpan(columns).Height(22).AlignItems(ui.Center).Gap(nativeControlGap).Children(func() {
							ui.Text(c, card.Heading).Bold().FontSize(nativeCaptionSize).TextColor(theme.TextMuted).SingleLine()
							ui.Box(c).Height(1).Grow(1).Background(theme.Border)
						})
					}
					name := card.Label
					if !card.Enabled {
						name += " / " + label("unavailable")
					}
					tile := ui.ButtonBase(c.Key(card.ID)).Label(name).Column().Height(152).Gap(nativeUnit).Padding(nativeCompactGap).Radius(nativePanelRadius).Border(1, theme.Border).Background(theme.Surface).FocusRing(true).Disabled(!card.Enabled)
					box := tile.Bounds()
					if box.H == 0 && index < columns*2 || box.H > 0 && box.Y+box.H >= viewport.Y && box.Y <= viewport.Y+viewport.H {
						visible = append(visible, card)
					}
					if card.Enabled {
						tile.Cursor(ui.CursorPointer)
						if tile.Hovered() {
							tile.Background(theme.SurfaceHover)
						}
					}
					if card.Selected {
						tile.BorderColor(theme.Accent).Background(theme.Surface.Mix(theme.Accent, .12))
					}
					tile.Transition(ui.ElementTransition{Colors: true, Duration: 160 * time.Millisecond})
					tile.Children(func() {
						status := ""
						if !card.Enabled {
							status = label("unavailable")
						} else if failed[card.ID] && bitmaps[card.ID] != nil {
							status = label("retryPreview")
						} else if card.Applied {
							status = label("applied")
						} else if card.Selected && state.Tab == "pose" && state.FixPose {
							status = label("selected")
						} else if card.Selected {
							status = label("previewing")
						}
						if status != "" {
							badgeBg := theme.SurfaceHover
							badgeText := theme.TextMuted
							if card.Applied || card.Selected {
								badgeBg = theme.Accent.Alpha(0.18)
								badgeText = theme.Text
							}
							ui.Box(c).Absolute().Right(6).Top(6).Padding(2, 6).Radius(8).Background(badgeBg).PassThrough().Children(func() {
								ui.Text(c, status).SingleLine().FontSize(nativeDetailSize).TextColor(badgeText).PassThrough()
							})
						}
						ui.Box(c).Height(112).Center().Children(func() {
							if bitmap := bitmaps[card.ID]; card.Enabled && bitmap != nil {
								ui.Image(c.Key(generation), bitmap).Size(imageWidth, 112).Fit(ui.Contain).PassThrough()
							} else if !card.Enabled {
								ui.Text(c, "—").TextColor(theme.TextMuted)
							} else if failed[card.ID] {
								ui.Text(c, label("retryPreview")).FontSize(nativeMicroSize).TextColor(theme.TextMuted)
							} else {
								ui.Text(c, label("loading")).FontSize(nativeMicroSize).TextColor(theme.TextMuted)
							}
						})
						ui.Text(c, card.Label).FontSize(nativeCaptionSize).SingleLine()
					})
					tile.HandleInput(func(event ui.InputEvent) bool {
						if event.Key == ui.KeySpace && event.Kind == ui.InputKeyDown && !event.Repeat {
							wardrobe.beginTryOn()
							return true
						}
						if event.Key == ui.KeySpace && event.Kind == ui.InputKeyUp {
							wardrobe.endTryOn()
							return true
						}
						return false
					})
					tile.OnClick(func() {
						wardrobe.endTryOn()
						if failed[card.ID] {
							wardrobe.retryPreview(card, generation)
						}
						wardrobe.emit("select", card.ID)
					})
				}
				if len(visible) > 0 {
					wardrobe.request(visible, generation)
				}
			})
		})
		if state.Tab == "pose" || state.FixPose {
			ui.Row(c).Gap(nativeUnit).AlignItems(ui.Center).Children(func() {
				ui.Text(c, label("pose")).FontSize(nativeBodySize)
				nativeInfoTip(c.Key("pose-help"), label("poseHelp"), label("poseTip"))
				ui.Text(c, state.PoseName).Grow(1).MinWidth(0).SingleLine().FontSize(nativeCaptionSize)
				if state.FixPose {
					ui.Button(c.Key("undo-pose"), label("undoPose")).OnClick(func() {
						wardrobe.endTryOn()
						wardrobe.emit("undo-pose", "")
					})
				}
			})
			if state.PoseEffect != "" {
				ui.Text(c, state.PoseEffect).FontSize(nativeCaptionSize)
			}
		}
		if state.Tab == "outfit" {
			ui.Button(c, label("manage")).OnClick(func() { wardrobe.endTryOn(); wardrobe.emit("manage", "") })
		}
		if state.Tab != "pose" {
			ui.Text(c, state.Summary).FontSize(nativeCaptionSize).SingleLine().ContentTransition(ui.ContentTransition{Animation: &ui.Animation{Duration: 140 * time.Millisecond}})
		}
		if state.Message != "" {
			ui.Text(c, state.Message).FontSize(nativeMicroSize).TextColor(theme.TextMuted)
		}
		if state.Pending {
			ui.Button(c, label("cancelPending")).OnClick(func() { wardrobe.emit("cancel-pending", "") })
		}
		if state.SaveError {
			ui.Button(c, label("retrySave")).OnClick(func() { wardrobe.emit("retry-save", "") })
		}
		if state.SyncPending {
			ui.Button(c, label("refresh")).OnClick(func() { wardrobe.emit("refresh", "") })
		}
		ui.Row(c).Gap(nativeCompactGap).Wrap().AlignItems(ui.Center).Children(func() {
			tryBtn := ui.ButtonBase(c.Key("tryon")).Label(label("tryOn")).Focusable().FocusRing(true).Disabled(state.Busy || state.Preview == nil).Padding(nativeControlGap).Radius(theme.Radius).Background(theme.Surface)
			if tip := label("previewHint"); tip != "" {
				tryBtn.Tooltip(tip)
			}
			tryBtn.HandleInput(func(event ui.InputEvent) bool {
				switch {
				case event.Kind == ui.InputPointerDown && event.Button == 0, event.Kind == ui.InputKeyDown && event.Key == ui.KeySpace && !event.Repeat:
					wardrobe.beginTryOn()
					return true
				case event.Kind == ui.InputPointerUp && event.Button == 0, event.Kind == ui.InputKeyUp && event.Key == ui.KeySpace:
					wardrobe.endTryOn()
					return true
				}
				return false
			}).Children(func() { ui.Text(c, label("tryOn")) })
			ui.Button(c, label("cancel")).OnClick(func() { wardrobe.emit("close", "") })
			ui.PrimaryButton(c, label("apply")).Disabled(!state.Dirty).OnClick(func() { wardrobe.endTryOn(); wardrobe.emit("apply", "") })
		})
	})
}
