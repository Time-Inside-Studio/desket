package desktop

import (
	"encoding/json"
	"fmt"
	"image"
	"testing"
	"time"

	"desket-go/internal/pet"
	"github.com/egoist/mygo/ui"
)

func TestWardrobeSceneTryOnUsesActiveSession(t *testing.T) {
	wardrobe := &Wardrobe{
		state:   wardrobeState{Session: "scene-a", Scene: true, Preview: &pet.Frame{}},
		actions: make(chan wardrobeAction, 4), done: make(chan struct{}),
	}
	wardrobe.beginTryOn()
	wardrobe.beginTryOn()
	wardrobe.endTryOn()
	wardrobe.endTryOn()
	wardrobe.state.Busy = true
	wardrobe.beginTryOn()
	if len(wardrobe.actions) != 2 || wardrobe.holding {
		t.Fatal("expected one scene preview and one release")
	}
	for _, command := range []string{"try-on", "end-try-on"} {
		if action := <-wardrobe.actions; action.Command != command || action.Session != "scene-a" {
			t.Fatalf("unexpected scene action: %+v", action)
		}
	}
}

func TestWardrobeKeyboardNavigationAndEscape(t *testing.T) {
	wardrobe := &Wardrobe{
		state:   wardrobeState{Title: "Appearance", Tab: "outfit", Tabs: []wardrobeTab{{ID: "outfit", Label: "Wardrobe"}, {ID: "expression", Label: "Expression"}}, Labels: map[string]string{"close": "Close wardrobe", "tryOn": "Hold to try on", "cancel": "Cancel", "apply": "Apply"}},
		actions: make(chan wardrobeAction, 4), done: make(chan struct{}),
	}
	view := ui.NewTester(wardrobe.view, 360, 460)
	view.Frame()
	view.Key(0, ui.KeyTab)
	view.Key(0, ui.KeyEnter)
	select {
	case action := <-wardrobe.actions:
		if action.Command != "close" {
			t.Fatalf("unexpected close action: %+v", action)
		}
	default:
		t.Fatal("expected keyboard activation of the close control")
	}
	view.Key(0, ui.KeyTab)
	view.Key(0, ui.KeyEnter)
	select {
	case action := <-wardrobe.actions:
		if action.Command != "tab" || action.Value != "outfit" {
			t.Fatalf("unexpected tab action: %+v", action)
		}
	default:
		t.Fatal("expected keyboard tab activation")
	}
	view.Key(0, ui.KeyRight)
	view.Key(0, ui.KeyEnter)
	select {
	case action := <-wardrobe.actions:
		if action.Command != "tab" || action.Value != "expression" {
			t.Fatalf("unexpected arrow navigation action: %+v", action)
		}
	default:
		t.Fatal("expected right arrow to select the next tab")
	}
	wardrobe.holding = true
	view.Key(0, ui.KeyEscape)
	if wardrobe.holding || len(wardrobe.actions) != 0 {
		t.Fatal("first escape should only end the held preview")
	}
	view.Key(0, ui.KeyEscape)
	select {
	case action := <-wardrobe.actions:
		if action.Command != "close" {
			t.Fatalf("unexpected escape action: %+v", action)
		}
	default:
		t.Fatal("expected escape to request closing the wardrobe")
	}
}

func TestWardrobeGridResizesAndSeparatesGroups(t *testing.T) {
	for _, width := range []int{360, 640} {
		wardrobe := newWardrobeCacheTest()
		state := wardrobeState{Session: "session", Tab: "outfit", Cards: []wardrobeCard{
			{ID: "outfit:a", Label: "A", Heading: "Clothes", Applied: true},
			{ID: "outfit:b", Label: "B", Selected: true},
			{ID: "outfit:c", Label: "C"},
			{ID: "outfit:d", Label: "D"},
			{ID: "shoes:on", Label: "Shoes", Heading: "Footwear"},
		}}
		updateWardrobeCacheTest(t, wardrobe, state)
		view := ui.NewTester(wardrobe.view, width, 800)
		view.Frame()
		first, found := view.Find("A")
		last, lastFound := view.Find("D")
		separator, separated := view.Find("Footwear")
		if !found || !lastFound || !separated || (first.Y == last.Y) != (width == 640) || separator.Y <= last.Y {
			t.Fatalf("grid at %d: first=%v last=%v divider=%v", width, first, last, separator)
		}
		state.Cards[0].Applied = false
		state.Cards[1].Selected = false
		updateWardrobeCacheTest(t, wardrobe, state)
		view.Frame()
		if current, _ := view.Find("Footwear"); current.Y != separator.Y {
			t.Fatalf("divider moved after status change: %v to %v", separator, current)
		}
	}
}

func TestWardrobeRetriesFailedPreview(t *testing.T) {
	card := wardrobeCard{ID: "outfit", Frame: &pet.Frame{}}
	wardrobe := &Wardrobe{
		generation: 1, failed: map[string]bool{"outfit": true}, keys: map[string]string{"outfit": "frame"}, requested: make(map[string]wardrobeRequest), bitmaps: make(map[string]*ui.Bitmap),
		jobs: make(chan struct{}, 1), actions: make(chan wardrobeAction, 2), done: make(chan struct{}),
	}
	wardrobe.retryPreview(card, 0)
	if !wardrobe.failed[card.ID] || len(wardrobe.jobs) != 0 {
		t.Fatal("a stale generation should not retry")
	}
	wardrobe.retryPreview(card, 1)
	if wardrobe.failed[card.ID] || wardrobe.requested[card.ID].key != "frame" || len(wardrobe.jobs) != 1 {
		t.Fatal("a failed card should be queued for another render")
	}
	wardrobe.failed["missing"] = true
	wardrobe.retryPreview(wardrobeCard{ID: "missing"}, 1)
	select {
	case action := <-wardrobe.actions:
		if action.Command != "retry-preview" {
			t.Fatalf("unexpected action: %+v", action)
		}
	default:
		t.Fatal("a missing frame should request a fresh candidate")
	}
}

func TestWardrobeCloseControlsAtSmallWindowSizes(t *testing.T) {
	for _, size := range []int{240, 360} {
		t.Run(fmt.Sprint(size), func(t *testing.T) {
			wardrobe := &Wardrobe{
				state:   wardrobeState{Title: "Appearance", Tab: "outfit", Tabs: []wardrobeTab{{ID: "outfit", Label: "Outfit"}, {ID: "headwear", Label: "Hats"}, {ID: "pose", Label: "Pose"}, {ID: "expression", Label: "Face"}}, Labels: map[string]string{"close": "Close wardrobe", "tryOn": "Try on", "cancel": "Cancel", "apply": "Apply"}},
				actions: make(chan wardrobeAction, 2), done: make(chan struct{}),
			}
			view := ui.NewTester(wardrobe.view, size, size)
			view.Frame()
			if err := view.Click("Close wardrobe"); err != nil {
				t.Fatalf("close control is inaccessible: %v", err)
			}
			select {
			case action := <-wardrobe.actions:
				if action.Command != "close" {
					t.Fatalf("unexpected close action: %+v", action)
				}
			default:
				t.Fatal("expected the close control to request closing")
			}
		})
	}
}

func TestWardrobeBitmapCacheKeepsVisibleCardsWithinBudget(t *testing.T) {
	wardrobe := &Wardrobe{generation: 1, bitmaps: make(map[string]*ui.Bitmap), bitmapUsed: make(map[string]uint64), requested: make(map[string]wardrobeRequest), jobs: make(chan struct{}, 1)}
	picture := image.NewRGBA(image.Rect(0, 0, 96, 112))
	capacity := wardrobeBitmapLimit / wardrobeThumbnailBytes
	for index := 0; index < capacity; index++ {
		wardrobe.rememberBitmap(fmt.Sprint(index), "frame", ui.NewBitmap(picture))
	}
	wardrobe.request([]wardrobeCard{{ID: "0"}}, 1)
	wardrobe.rememberBitmap("new", "frame", ui.NewBitmap(picture))
	if len(wardrobe.bitmaps) != capacity || wardrobe.bitmaps["0"] == nil || wardrobe.bitmaps["1"] != nil {
		t.Fatal("the least recently visible thumbnail should be evicted")
	}
	usage := wardrobe.Memory()
	if usage.ThumbnailBytes != capacity*wardrobeThumbnailBytes || usage.ThumbnailLimit != wardrobeBitmapLimit || usage.CompositeLimit == 0 {
		t.Fatalf("unexpected wardrobe memory usage: %+v", usage)
	}
}

func newWardrobeCacheTest() *Wardrobe {
	return &Wardrobe{jobs: make(chan struct{}, 1), actions: make(chan wardrobeAction, 2), done: make(chan struct{})}
}

func updateWardrobeCacheTest(t *testing.T, wardrobe *Wardrobe, state wardrobeState) {
	t.Helper()
	raw, err := json.Marshal(state)
	if err != nil {
		t.Fatal(err)
	}
	if err := wardrobe.Update(raw); err != nil {
		t.Fatal(err)
	}
}

func finishWardrobeCacheTest(t *testing.T, wardrobe *Wardrobe) (wardrobeJob, *ui.Bitmap) {
	t.Helper()
	job, ok := wardrobe.nextJob()
	if !ok {
		t.Fatal("expected a queued preview")
	}
	bitmap := ui.NewBitmap(image.NewRGBA(image.Rect(0, 0, 96, 112)))
	if !wardrobe.finishJob(job, bitmap, nil) {
		t.Fatal("expected the current preview to be accepted")
	}
	return job, bitmap
}

func TestWardrobeReusesUnchangedPreviewsAndDropsLateResults(t *testing.T) {
	wardrobe := newWardrobeCacheTest()
	frame := &pet.Frame{Width: 16, Height: 16, Layers: []pet.Layer{{Path: "body-a.png", Width: 16, Height: 16}}}
	state := wardrobeState{Session: "session", Cards: []wardrobeCard{
		{ID: "first", Enabled: true, Frame: frame},
		{ID: "second", Enabled: true, Frame: frame},
	}}
	updateWardrobeCacheTest(t, wardrobe, state)
	_, first := finishWardrobeCacheTest(t, wardrobe)
	_, second := finishWardrobeCacheTest(t, wardrobe)
	state.Cards[0].Selected = true
	state.Cards[0].Frame = &pet.Frame{Width: 16, Height: 16, PoseRevision: 8, Layers: frame.Layers}
	updateWardrobeCacheTest(t, wardrobe, state)
	if wardrobe.bitmaps["first"] != first || wardrobe.bitmaps["second"] != second || len(wardrobe.requested) != 0 {
		t.Fatal("selection and unrelated frame metadata should reuse both previews")
	}
	state.Cards[0].Frame = &pet.Frame{Width: 16, Height: 16, Layers: []pet.Layer{{Path: "body-b.png", Width: 16, Height: 16}}}
	updateWardrobeCacheTest(t, wardrobe, state)
	if wardrobe.bitmaps["first"] != first || wardrobe.bitmaps["second"] != second || len(wardrobe.requested) != 1 {
		t.Fatal("only the changed preview should be queued while the previous image stays visible")
	}
	late, ok := wardrobe.nextJob()
	if !ok || late.card.ID != "first" {
		t.Fatal("expected the changed preview to be rendered")
	}
	state.Cards[0].Frame = &pet.Frame{Width: 16, Height: 16, Layers: []pet.Layer{{Path: "body-c.png", Width: 16, Height: 16}}}
	updateWardrobeCacheTest(t, wardrobe, state)
	if wardrobe.finishJob(late, ui.NewBitmap(image.NewRGBA(image.Rect(0, 0, 96, 112))), nil) || wardrobe.bitmaps["first"] != first {
		t.Fatal("a superseded render must not replace the current preview")
	}
	_, latest := finishWardrobeCacheTest(t, wardrobe)
	if wardrobe.bitmaps["first"] != latest || wardrobe.bitmaps["second"] != second {
		t.Fatal("the latest render should replace only its own card")
	}
}

func TestWardrobeClearsPreviewsWhenAccessChanges(t *testing.T) {
	wardrobe := newWardrobeCacheTest()
	frame := &pet.Frame{Width: 16, Height: 16, Layers: []pet.Layer{{Path: "body.png", Width: 16, Height: 16}}}
	state := wardrobeState{Session: "session", AllowRestricted: true, Cards: []wardrobeCard{{ID: "first", Enabled: true, Frame: frame}, {ID: "second", Enabled: true, Frame: frame}}}
	updateWardrobeCacheTest(t, wardrobe, state)
	finishWardrobeCacheTest(t, wardrobe)
	late, ok := wardrobe.nextJob()
	if !ok {
		t.Fatal("expected an in-flight preview")
	}
	state.AllowRestricted = false
	updateWardrobeCacheTest(t, wardrobe, state)
	if len(wardrobe.bitmaps) != 0 || wardrobe.finishJob(late, ui.NewBitmap(image.NewRGBA(image.Rect(0, 0, 96, 112))), nil) {
		t.Fatal("revoking access should clear images and reject in-flight work immediately")
	}
	finishWardrobeCacheTest(t, wardrobe)
	wardrobe.Invalidate()
	if len(wardrobe.bitmaps) != 0 || len(wardrobe.requested) != 0 {
		t.Fatal("invalidating the session should clear previews and requests")
	}
}

func TestWardrobePoseTipAndUndo(t *testing.T) {
	const tip = "Applying keeps this pose. To resume walking, select Free movement under Companion behavior in character settings."
	for _, width := range []int{240, 360} {
		wardrobe := &Wardrobe{
			state: wardrobeState{Tab: "pose", FixPose: true, Dirty: true, Busy: true, PoseName: "Standing facing away", PoseEffect: "Stops walking",
				Labels: map[string]string{"pose": "Pose", "poseHelp": "About changing poses", "poseTip": tip, "undoPose": "Undo pose", "close": "Close wardrobe", "tryOn": "Hold to try on", "cancel": "Cancel", "apply": "Apply later"}},
			actions: make(chan wardrobeAction, 4), done: make(chan struct{}),
		}
		theme := ui.LightTheme()
		if width == 360 {
			theme = ui.DarkTheme()
		}
		view := ui.NewTester(func(c *ui.Context) {
			c.SetTheme(theme.WithPreferences(c.Preferences()))
			wardrobe.view(c)
		}, width, 460)
		view.SetPreferences(ui.Preferences{TextScale: 1.25, ReduceMotion: true})
		view.Frame()
		apply, found := view.Find("Apply later")
		if !found || apply.W <= 0 || apply.X+apply.W > float32(width) {
			t.Fatalf("apply button clipped at %d: %+v", width, apply)
		}
		info, found := view.AccessByRole(ui.RoleButton, "About changing poses")
		if !found || !info.Focusable || info.Description != tip {
			t.Fatalf("missing accessible pose help: %+v", info)
		}
		if _, shown := view.Find(tip); shown {
			t.Fatal("pose explanation should be hidden by default")
		}
		view.Move(info.Bounds.X+info.Bounds.W/2, info.Bounds.Y+info.Bounds.H/2)
		view.Advance(200 * time.Millisecond)
		if _, shown := view.Find(tip); shown {
			t.Fatal("hover should wait before showing pose help")
		}
		view.Advance(60 * time.Millisecond)
		if box, shown := view.Find(tip); !shown || box.X < 0 || box.X+box.W > float32(width) || box.Y < 0 || box.Y+box.H > 460 {
			t.Fatalf("tooltip at width %d: %v, %v", width, box, view.Texts())
		}
		view.Move(1, 1)
		view.Key(0, ui.KeyTab)
		view.Key(0, ui.KeyTab)
		if _, shown := view.Find(tip); !shown {
			t.Fatalf("tip not shown on keyboard focus: %v", view.Texts())
		}
		view.Key(0, ui.KeyEscape)
		view.Frame()
		if _, shown := view.Find(tip); shown || len(wardrobe.actions) != 0 {
			t.Fatal("Escape should dismiss only the tip")
		}
		if err := view.Click("Undo pose"); err != nil {
			t.Fatal(err)
		}
		select {
		case action := <-wardrobe.actions:
			if action.Command != "undo-pose" {
				t.Fatalf("unexpected action: %+v", action)
			}
		default:
			t.Fatal("missing undo action")
		}
	}
}

func TestWardrobeDeltaRequiresMatchingSessionAndAssets(t *testing.T) {
	w := newWardrobeCacheTest()
	frame := &pet.Frame{Width: 16, Height: 16, Layers: []pet.Layer{{Path: "body.png", Width: 16, Height: 16}}}
	state := wardrobeState{Session: "first", UpdateID: 1, Files: []string{"body.png"}, Cards: []wardrobeCard{{ID: "a", Enabled: true, Frame: frame}}}
	updateWardrobeCacheTest(t, w, state)
	_, bitmap := finishWardrobeCacheTest(t, w)
	state.BaseID, state.UpdateID, state.Files = 1, 2, nil
	state.Cards[0] = wardrobeCard{ID: "a", Enabled: true, Selected: true, Reuse: true}
	updateWardrobeCacheTest(t, w, state)
	if w.bitmaps["a"] != bitmap || len(w.requested) != 0 || len(w.state.Files) != 1 || !w.state.Cards[0].Selected {
		t.Fatal("selection delta discarded the cached image or file list")
	}
	state.BaseID, state.UpdateID, state.AllowRestricted = 2, 3, true
	raw, _ := json.Marshal(state)
	if w.Update(raw) == nil || w.state.UpdateID != 2 {
		t.Fatal("accepted a stale access scope")
	}
	if len(w.actions) != 1 || (<-w.actions).Command != "retry-preview" {
		t.Fatal("missing full refresh request")
	}
}

func TestWardrobeGuideCoachmarkDisplaysAndEmitsDismiss(t *testing.T) {
	wardrobe := &Wardrobe{
		state: wardrobeState{
			Session:   "guide-session",
			Title:     "角色衣柜",
			Tab:       "outfit",
			GuideHint: "点选卡片实时预览\n按住底部按钮对比效果",
			Tabs:      []wardrobeTab{{ID: "outfit", Label: "衣装"}},
			Labels: map[string]string{
				"close":        "关闭",
				"guideDismiss": "收起换装提示",
				"tryOn":        "按住对比",
				"cancel":       "取消",
				"apply":        "应用",
			},
		},
		actions: make(chan wardrobeAction, 2),
		done:    make(chan struct{}),
	}
	view := ui.NewTester(wardrobe.view, 360, 480)
	view.Frame()
	if err := view.Click("收起换装提示"); err != nil {
		t.Fatalf("dismiss guide button not clickable: %v", err)
	}
	select {
	case action := <-wardrobe.actions:
		if action.Command != "dismiss-guide" || action.Session != "guide-session" {
			t.Fatalf("unexpected dismiss action: %+v", action)
		}
	default:
		t.Fatal("expected dismiss-guide action")
	}
}
