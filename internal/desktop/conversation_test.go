package desktop

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

type recordedCall struct {
	kind    string
	channel string
	args    []any
}

func TestComposerCompactHeightAndActionDrawerToggle(t *testing.T) {
	var calls []recordedCall
	conv := &Conversation{
		kind:        "composer",
		initialized: true,
		invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
			calls = append(calls, recordedCall{kind: kind, channel: channel, args: args})
			return json.RawMessage(`{}`), nil
		},
	}
	conv.state.AI.BaseURL = "http://127.0.0.1/v1"
	conv.state.AI.Model = "test-model"

	view := ui.NewTester(conv.view, 340, 260)
	view.Frame()
	compactHeight := conv.height
	if compactHeight < 86 || compactHeight > 120 {
		t.Fatalf("expected compact initial composer height in [86, 120], got %d", compactHeight)
	}

	// Opening the action drawer should grow the dynamic composer height.
	conv.actionOpen = true
	view.Frame()
	if conv.height <= compactHeight+30 {
		t.Fatalf("expected action drawer to expand height beyond %d, got %d", compactHeight, conv.height)
	}

	// Closing the action drawer returns to compact height.
	conv.actionOpen = false
	view.Frame()
	if conv.height != compactHeight {
		t.Fatalf("expected height to shrink back to %d, got %d", compactHeight, conv.height)
	}
}

func TestComposerControlsStayClickableDuringResize(t *testing.T) {
	for _, height := range []int{96, 154, 295} {
		sent := false
		conv := &Conversation{kind: "composer", initialized: true, actionOpen: true,
			dialogue: strings.Repeat("你好", 120), action: strings.Repeat("挥手", 100), submitError: strings.Repeat("连接中断。", 50),
			invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
				if channel == "chat:send" {
					sent = true
				}
				return nil, nil
			},
		}
		conv.state.AI.BaseURL, conv.state.AI.Model = "local", "model"
		view := ui.NewTester(conv.view, 240, height)
		view.Frame()
		click := func(label string) {
			t.Helper()
			r, ok := view.Find(label)
			if !ok || r.Y < float32(height-50) || r.Y+r.H > float32(height) || r.X < 0 || r.X+r.W > 240 {
				t.Fatalf("%s outside footer at height %d: %+v (%v)", label, height, r, view.Texts())
			}
			view.ClickAt(r.X+r.W/2, r.Y+r.H/2)
		}
		click("动作 ▴")
		if conv.actionOpen {
			t.Fatal("drawer failed to close")
		}
		click("动作 •")
		if !conv.actionOpen {
			t.Fatal("drawer failed to reopen")
		}
		click("发送")
		if !sent {
			t.Fatal("send failed")
		}
	}
}

func TestComposerSubmitReadsThroughAppearanceAndRestoresDraftOnError(t *testing.T) {
	var order []string
	failChat := true
	conv := &Conversation{
		kind:        "composer",
		initialized: true,
		dialogue:    "你好",
		action:      "递上一杯茶",
		invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
			order = append(order, kind+":"+channel)
			if channel == "appearance:read-through" {
				return json.RawMessage(`{"ok":true}`), nil
			}
			if channel == "chat:send" {
				if failChat {
					return json.RawMessage(`{"error":"模型暂不可用"}`), nil
				}
				return json.RawMessage(`{"notice":"保持当前外观"}`), nil
			}
			return json.RawMessage(`{}`), nil
		},
	}
	conv.state.AI.BaseURL = "http://127.0.0.1/v1"
	conv.state.AI.Model = "test-model"

	conv.submit()
	readIdx, sendIdx := -1, -1
	for i, item := range order {
		if item == "invoke:appearance:read-through" {
			readIdx = i
		}
		if item == "invoke:chat:send" {
			sendIdx = i
		}
	}
	if readIdx < 0 || sendIdx < 0 || readIdx > sendIdx {
		t.Fatalf("expected appearance:read-through before chat:send, got %v", order)
	}
	if conv.dialogue != "你好" || conv.action != "递上一杯茶" || !conv.actionOpen {
		t.Fatalf("expected draft restored and action drawer opened on failure, got dialogue=%q action=%q open=%v", conv.dialogue, conv.action, conv.actionOpen)
	}
	if conv.submitError != "模型暂不可用" {
		t.Fatalf("expected submitError to surface server error, got %q", conv.submitError)
	}

	failChat = false
	conv.submit()
	if conv.dialogue != "" || conv.action != "" || conv.submitError != "" || conv.appearanceNotice != "保持当前外观" {
		t.Fatalf("expected clean send with appearance notice, got dialogue=%q err=%q notice=%q", conv.dialogue, conv.submitError, conv.appearanceNotice)
	}
}

func TestSpeechBubbleClickHoverShortcutsAndLockedState(t *testing.T) {
	var calls []recordedCall
	conv := &Conversation{
		kind: "speech",
		speech: speechText{
			ID:         "line-1",
			Text:       "你好呀。",
			LayoutText: "你好呀。",
			Page:       0,
			Pages:      1,
			Locked:     false,
		},
		invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
			calls = append(calls, recordedCall{kind: kind, channel: channel, args: args})
			return json.RawMessage(`{}`), nil
		},
	}

	view := ui.NewTester(conv.view, 320, 120)
	view.Frame()
	if conv.height < 57 || conv.height > 96 {
		t.Fatalf("expected compact single-line speech height in [57, 96], got %d", conv.height)
	}

	// Hovering inside the bubble emits hover true and sets pointer cursor.
	view.Move(80, 30)
	if view.Cursor() != ui.CursorPointer {
		t.Fatalf("expected pointer cursor over unlocked speech bubble")
	}
	// Clicking anywhere on the speech bubble advances/completes via native-speech:action next.
	view.ClickAt(80, 30)
	foundHover, foundNext := false, false
	for _, call := range calls {
		if call.channel == "native-speech:hover" && len(call.args) == 1 && call.args[0] == true {
			foundHover = true
		}
		if call.channel == "native-speech:action" && len(call.args) == 1 && call.args[0] == "next" {
			foundNext = true
		}
	}
	if !foundHover || !foundNext {
		t.Fatalf("expected hover and click-to-next actions, got %+v", calls)
	}

	// Locked easter-egg bubble ignores clicks and uses default cursor.
	calls = nil
	conv.speech.Locked = true
	view.Frame()
	view.Move(90, 30)
	if view.Cursor() == ui.CursorPointer {
		t.Fatalf("locked speech bubble must not advertise pointer cursor")
	}
	view.ClickAt(90, 30)
	for _, call := range calls {
		if call.channel == "native-speech:action" {
			t.Fatalf("locked speech bubble must ignore clicks, got %+v", calls)
		}
	}
}

func TestSpeechReplyOpensComposerWithoutAdvancing(t *testing.T) {
	var opened, advanced int
	conv := &Conversation{kind: "speech", speech: speechText{ID: "line", Text: "你好", Pages: 2},
		invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
			switch channel {
			case "mini:open":
				opened++
			case "native-speech:action":
				advanced++
			}
			return nil, nil
		}}
	conv.state.RoleName = "小雪"
	view := ui.NewTester(conv.view, 240, 80)
	view.Frame()
	r, ok := view.Find("回复")
	if !ok {
		t.Fatal("missing reply action")
	}
	view.ClickAt(r.X+r.W/2, r.Y+r.H/2)
	if opened != 1 || advanced != 0 {
		t.Fatalf("reply opened %d times, advanced %d times", opened, advanced)
	}
	conv.state.InteractionLocked = true
	view.Frame()
	if _, ok := view.Find("回复"); ok {
		t.Fatal("reply shown during exclusive interaction")
	}
}

func TestConversationResizeKeepsBottomAnchor(t *testing.T) {
	m := conversationMotion{from: mygo.Rectangle{X: 30, Y: 250, Width: 340, Height: 100}, to: mygo.Rectangle{X: 80, Y: 150, Width: 240, Height: 200}}
	mid := m.at(conversationDuration / 2)
	if mid.Height <= 100 || mid.Height >= 200 || mid.Y+mid.Height != 350 {
		t.Fatalf("unexpected halfway bounds: %+v", mid)
	}
	if m.at(conversationDuration+time.Second) != m.to {
		t.Fatal("missed destination after stalled frame")
	}
	reverse := conversationMotion{from: mid, to: m.from}
	if reverse.at(0) != mid || reverse.at(conversationDuration) != m.from {
		t.Fatal("jump on reversal")
	}
}

func TestCollectionConversationPaletteIsLocalAndReadable(t *testing.T) {
	base := *ui.LightTheme()
	colors := conversationColors{Background: "#161616", Foreground: "#161616", Accent: "#ffaacc", Muted: "invalid"}
	themed := colors.apply(base)
	if !themed.Dark || themed.Surface != ui.Hex("#161616") || themed.Text != ui.Hex("#ffffff") || themed.Accent != ui.Hex("#ffaacc") {
		t.Fatalf("unexpected palette: %+v", themed)
	}
	other := conversationColors{}.apply(base)
	if other.Surface != base.Surface || other.Accent != base.Accent || other.Dark {
		t.Fatal("collection leaked into another conversation")
	}
}

func TestSpeechBubbleShakeOffsetAndLocalizedFailure(t *testing.T) {
	conv := &Conversation{
		kind: "speech",
		speech: speechText{
			ID:     "hug-1",
			Text:   "抱一下。",
			Failed: true,
		},
	}
	conv.state.InterfaceLanguage = "en"
	view := ui.NewTester(conv.view, 320, 120)
	now := view.Now().UnixMilli()
	conv.shake = speechShake{ID: "hug-1", Type: "hug", Start: now - 400, Duration: 2000}
	view.Frame()
	if conv.height < 57 {
		t.Fatalf("expected valid height for failed localized bubble, got %d", conv.height)
	}
	view.Advance(200 * time.Millisecond)
	if conv.shake.ID != "" {
		t.Fatalf("expected shake to clear once past 180ms window, got %+v", conv.shake)
	}
}

func TestComposerUnconfiguredSetupAndQuickChatGuideDismiss(t *testing.T) {
	var calls []recordedCall
	conv := &Conversation{
		kind:        "composer",
		initialized: true,
		invoke: func(kind, channel string, args ...any) (json.RawMessage, error) {
			calls = append(calls, recordedCall{kind: kind, channel: channel, args: args})
			return json.RawMessage(`{}`), nil
		},
	}
	view := ui.NewTester(conv.view, 340, 220)
	view.Frame()
	cfgBtn, ok := view.Find("去配置")
	if !ok {
		t.Fatalf("expected unconfigured composer to show 去配置 CTA, got %v", view.Texts())
	}
	view.ClickAt(cfgBtn.X+cfgBtn.W/2, cfgBtn.Y+cfgBtn.H/2)
	openedChatSetup := false
	for _, call := range calls {
		if call.channel == "panel:open" && len(call.args) == 1 && call.args[0] == "chat-setup" {
			openedChatSetup = true
		}
	}
	if !openedChatSetup {
		t.Fatalf("expected panel:open chat-setup, got %+v", calls)
	}

	calls = nil
	conv.state.AI.BaseURL = "https://api.example.com/v1"
	conv.state.AI.Model = "example-chat"
	conv.state.QuickChatGuideShown = true
	view.Frame()
	if err := view.Click("我知道了"); err != nil {
		t.Fatalf("expected dismissible quick-chat guide button: %v", err)
	}
	if conv.state.QuickChatGuideShown {
		t.Fatal("expected QuickChatGuideShown to clear immediately on click")
	}
	dismissed := false
	for _, call := range calls {
		if call.channel == "guide:dismiss" && len(call.args) == 1 && call.args[0] == "quick-chat" {
			dismissed = true
		}
	}
	if !dismissed {
		t.Fatalf("expected guide:dismiss quick-chat, got %+v", calls)
	}
}
