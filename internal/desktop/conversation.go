package desktop

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/audio"
	_ "github.com/egoist/mygo/audio/mp3"
	_ "github.com/egoist/mygo/audio/vorbis"
	"github.com/egoist/mygo/ui"
)

type conversationState struct {
	InteractionLocked   bool
	Busy                bool
	QuickChatGuideShown bool
	DialogueEnabled     *bool
	InterfaceLanguage   string
	RoleName            string
	ComposerDraft       string
	ComposerActionDraft string
	JournalError        string
	AI                  struct{ BaseURL, Model string }
	ChatPending         struct {
		Draft        string
		Phase        string
		PhaseStarted int64
		Time         int64
	}
	AppearanceDiagnostic *struct{ Status string }
	Settings             struct{ Language string }
	CharacterPack        struct{ Name string }
}

type speechText struct {
	ID, Text    string
	LayoutText  string
	Page, Pages int
	Locked      bool
	Failed      bool
}

type speechShake struct {
	ID       string
	Type     string
	Start    int64
	Duration int64
}

// Conversation owns its inputs on the UI thread; runtime calls run off-thread.
type Conversation struct {
	window                   *mygo.Window
	kind                     string
	invoke                   func(string, string, ...any) (json.RawMessage, error)
	state                    conversationState
	initialized, pending     bool
	dialogue, action         string
	submitError              string
	appearanceNotice         string
	actionOpen               bool
	focusAction              bool
	input, actionInput, card ui.Handle
	speech                   speechText
	shake                    speechShake
	scroll, statusScroll     ui.ScrollState
	hovered                  bool
	pressValid               bool
	pressX, pressY           float32
	height                   int
	colors                   conversationColors
	motion                   *conversationMotion
	reduceMotion             bool
	sound                    *audio.Sound
	voice                    *audio.Player
	events                   chan func()
	done                     chan struct{}
}

func NewConversation(options mygo.WindowOptions, theme *nativeTheme, kind, voiceFile string, colors conversationColors, invoke func(string, string, ...any) (json.RawMessage, error)) *Conversation {
	panel := &Conversation{kind: kind, colors: colors, invoke: invoke, events: make(chan func(), 128), done: make(chan struct{})}
	options.Content = ui.View(theme.wrap(panel.view))
	panel.window = mygo.NewWindow(options)
	panel.window.OnHide(func() {
		if m := panel.motion; m != nil {
			panel.motion = nil
			panel.window.SetContentBounds(m.to)
		}
	})
	go func() {
		for {
			select {
			case event := <-panel.events:
				event()
			case <-panel.done:
				return
			}
		}
	}()
	if kind == "speech" && voiceFile != "" {
		go func() {
			data, err := os.ReadFile(voiceFile)
			if err != nil {
				return
			}
			sound, err := audio.DecodeSound(data)
			if err == nil {
				mygo.RunOnMain(func() {
					if !panel.window.IsDestroyed() {
						panel.sound = sound
					}
				})
			}
		}()
	}
	return panel
}

func (p *Conversation) send(channel string, args ...any) {
	if p.events == nil {
		if p.invoke != nil {
			_, _ = p.invoke("send", channel, args...)
		}
		return
	}
	event := func() { _, _ = p.invoke("send", channel, args...) }
	select {
	case p.events <- event:
	case <-p.done:
	}
}

func (p *Conversation) draft() {
	p.send("composer:draft", map[string]string{"dialogue": p.dialogue, "action": p.action})
}

func (p *Conversation) Update(channel string, raw json.RawMessage) error {
	var state conversationState
	var text speechText
	var shake speechShake
	var cue struct{ Rate, Gain float64 }
	var activity struct{ Active bool }
	switch channel {
	case "state:update":
		if err := json.Unmarshal(raw, &state); err != nil {
			return err
		}
	case "native-speech:text":
		if err := json.Unmarshal(raw, &text); err != nil {
			return err
		}
	case "native-speech:voice":
		if err := json.Unmarshal(raw, &cue); err != nil {
			return err
		}
	case "native-speech:shake":
		if len(raw) > 0 && string(raw) != "null" {
			if err := json.Unmarshal(raw, &shake); err != nil {
				return err
			}
		}
	case "pet:activity":
		if err := json.Unmarshal(raw, &activity); err != nil {
			return err
		}
	}
	mygo.RunOnMain(func() {
		if p.window.IsDestroyed() {
			return
		}
		switch channel {
		case "state:update":
			wasHeld := p.state.AppearanceDiagnostic != nil && p.state.AppearanceDiagnostic.Status == "held"
			if wasHeld && state.AppearanceDiagnostic == nil {
				p.appearanceNotice = ""
			}
			p.state = state
			if !p.initialized {
				p.dialogue, p.action = state.ComposerDraft, state.ComposerActionDraft
				if strings.TrimSpace(p.action) != "" {
					p.actionOpen = true
				}
				p.initialized = true
			}
		case "composer:focus":
			p.input.Focus()
		case "pet:activity":
			if p.kind == "composer" && !activity.Active {
				p.draft()
			}
			return
		case "native-speech:text":
			if text.ID != p.speech.ID {
				p.hovered = false
				p.pressValid = false
				if p.shake.ID != text.ID {
					p.shake = speechShake{}
				}
			}
			if text.ID != p.speech.ID || text.Page != p.speech.Page || text.Failed != p.speech.Failed {
				p.scroll.Y = 0
			} else if p.scroll.MaxY-p.scroll.Y < 8 {
				p.scroll.Y = math.MaxFloat32
			}
			p.speech = text
		case "native-speech:shake":
			p.shake = shake
		case "native-speech:voice":
			if p.sound != nil && p.window.IsVisible() {
				p.stopVoice()
				p.voice = p.sound.NewPlayer().SetVolume(max(0, min(1, cue.Gain))).SetSpeed(max(.5, min(2, cue.Rate)))
				p.voice.Play()
			}
		case "native-speech:stop":
			p.stopVoice()
		default:
			return
		}
		p.window.Invalidate()
	})
	return nil
}

func (p *Conversation) stopVoice() {
	if p.voice != nil {
		p.voice.Close()
		p.voice = nil
	}
}

func (p *Conversation) Close() {
	p.motion = nil
	if p.done != nil {
		close(p.done)
	}
	p.stopVoice()
}

func (p *Conversation) locale() string {
	if p.state.InterfaceLanguage != "" {
		return p.state.InterfaceLanguage
	}
	if p.state.Settings.Language != "" {
		return p.state.Settings.Language
	}
	return "zh-CN"
}

func (p *Conversation) tr(zhCN, zhHant, en string) string {
	loc := strings.ToLower(p.locale())
	if strings.HasPrefix(loc, "en") {
		return en
	}
	if strings.HasPrefix(loc, "zh-tw") || strings.HasPrefix(loc, "zh-hk") || strings.HasPrefix(loc, "zh-hant") {
		return zhHant
	}
	return zhCN
}

func (p *Conversation) roleName() string {
	if strings.TrimSpace(p.state.RoleName) != "" {
		return strings.TrimSpace(p.state.RoleName)
	}
	return strings.TrimSpace(p.state.CharacterPack.Name)
}

func (p *Conversation) dialogueDisabled() bool {
	return p.state.DialogueEnabled != nil && !*p.state.DialogueEnabled
}

func (p *Conversation) localizedPhase(phase string) string {
	switch {
	case phase == "判断表现":
		return p.tr("判断表现", "判斷表現", "Planning expression")
	case phase == "准备画面":
		return p.tr("准备画面", "準備畫面", "Preparing visual")
	case phase == "生成台词":
		return p.tr("生成台词", "生成台詞", "Generating reply")
	case strings.HasPrefix(phase, "正在生成："):
		model := strings.TrimPrefix(phase, "正在生成：")
		return p.tr("正在生成："+model, "正在產生："+model, "Generating: "+model)
	case strings.HasPrefix(phase, "已切换至备用模型："):
		model := strings.TrimPrefix(phase, "已切换至备用模型：")
		return p.tr("已切换至备用模型："+model, "已切換至備用模型："+model, "Switched to fallback model: "+model)
	case phase != "":
		return phase
	default:
		return p.tr("等待回复", "等待回覆", "Waiting for reply")
	}
}

func (p *Conversation) submit() {
	if !p.initialized || p.pending || p.state.Busy || p.dialogueDisabled() || strings.TrimSpace(p.dialogue+p.action) == "" {
		return
	}
	dialogue, action := p.dialogue, p.action
	combined := dialogue
	if strings.TrimSpace(action) != "" {
		combined = "【实际行动】\n" + strings.TrimSpace(action)
		if strings.TrimSpace(dialogue) != "" {
			combined += "\n\n【对话】\n" + strings.TrimSpace(dialogue)
		}
	}
	if len(utf16.Encode([]rune(combined))) > 2000 {
		p.submitError = p.tr(
			"对话和动作合计请控制在 2000 字以内（含标记）",
			"對話與動作合計請控制在 2000 字以內（含標記）",
			"Keep dialogue and action within 2,000 characters.",
		)
		return
	}
	if p.state.AI.BaseURL == "" || p.state.AI.Model == "" {
		p.submitError = p.tr(
			"尚未配置 AI 聊天模型，点击右侧按钮前往配置",
			"尚未設定 AI 聊天模型，點擊右側按鈕前往設定",
			"Set up a provider and model to start chatting.",
		)
		return
	}
	p.pending = true
	p.submitError = ""
	p.appearanceNotice = ""
	p.dialogue, p.action = "", ""
	p.draft()
	restore := func(errMsg string) {
		p.pending = false
		p.submitError = errMsg
		if p.dialogue == "" && p.action == "" {
			p.dialogue, p.action = dialogue, action
			if strings.TrimSpace(action) != "" {
				p.actionOpen = true
			}
			p.draft()
		}
	}
	run := func() {
		var result struct{ Error, Notice string }
		raw, err := p.invoke("invoke", "appearance:read-through")
		if err == nil && len(raw) > 0 {
			_ = json.Unmarshal(raw, &result)
		}
		if err == nil && result.Error == "" {
			raw, err = p.invoke("invoke", "chat:send", map[string]string{"dialogue": dialogue, "action": action})
			result = struct{ Error, Notice string }{}
			if err == nil && len(raw) > 0 {
				err = json.Unmarshal(raw, &result)
			}
		}
		finish := func() {
			if p.window != nil && p.window.IsDestroyed() {
				return
			}
			if result.Error != "" || err != nil {
				msg := result.Error
				if err != nil {
					msg = p.tr("连接中断，请稍后重试。", "連線中斷，請稍後重試。", "Connection interrupted. Please try again.")
				}
				restore(msg)
			} else {
				p.pending = false
				p.submitError = ""
				p.appearanceNotice = result.Notice
			}
			if p.window != nil {
				p.window.Invalidate()
			}
		}
		if p.window != nil {
			mygo.RunOnMain(finish)
		} else {
			finish()
		}
	}
	if p.window != nil {
		go run()
	} else {
		run()
	}
}

func (p *Conversation) view(c *ui.Context) {
	p.reduceMotion = c.Preferences().ReduceMotion
	theme := p.colors.apply(*c.Theme())
	theme.Background = ui.Color{}
	c.SetTheme(&theme)
	if p.kind == "speech" {
		p.speechView(c)
		return
	}
	p.composerView(c)
}

func measureFieldHeight(c *ui.Context, width float32, text string, size, minH, maxH float32) float32 {
	if strings.TrimSpace(text) == "" {
		return minH
	}
	_, measured := c.MeasureText(max(40, width), ui.Span{Text: text + "\n", Size: size})
	// MeasureText adds one trailing newline when checking height; subtract a single empty trailing line unless text ends with '\n'.
	if !strings.HasSuffix(text, "\n") {
		_, single := c.MeasureText(max(40, width), ui.Span{Text: " ", Size: size})
		measured = max(single, measured-single)
	}
	return max(minH, min(maxH, float32(math.Ceil(float64(measured)))+14))
}

func (p *Conversation) composerView(c *ui.Context) {
	theme := c.Theme()
	c.OnWindowShortcut(0, ui.KeyEscape, func() { p.draft(); p.send("mini:close") })
	c.OnWindowShortcut(ui.Ctrl, ui.KeyEnter, p.submit)
	c.OnWindowShortcut(ui.Cmd, ui.KeyEnter, p.submit)

	if p.focusAction {
		p.focusAction = false
		p.actionInput.Focus()
	}

	width, height := c.Size()
	if width <= 0 {
		width = 340
	}
	busy := p.pending || p.state.Busy
	unconfigured := p.state.AI.BaseURL == "" || p.state.AI.Model == ""

	placeholder := p.tr("说说今天的事……", "說說今天的事……", "Say something…")
	if name := p.roleName(); name != "" {
		placeholder = p.tr(
			"和"+name+"说点什么……",
			"和"+name+"說點什麼……",
			"Say something to "+name+"…",
		)
	}

	statusText := ""
	statusError := false
	switch {
	case p.submitError != "":
		statusText = p.submitError
		statusError = true
	case p.appearanceNotice != "":
		statusText = p.appearanceNotice
	case busy:
		if p.state.ChatPending.Draft != "" {
			statusText = p.tr("生成中草稿：", "產生中草稿：", "Draft: ") + p.state.ChatPending.Draft
		} else {
			base := p.localizedPhase(p.state.ChatPending.Phase)
			started := p.state.ChatPending.PhaseStarted
			if started == 0 {
				started = p.state.ChatPending.Time
			}
			if started > 0 {
				sec := max(0, int((c.Now().UnixMilli()-started)/1000))
				statusText = fmt.Sprintf("%s… %s", base, p.tr(
					fmt.Sprintf("%d 秒", sec),
					fmt.Sprintf("%d 秒", sec),
					fmt.Sprintf("%ds", sec),
				))
				c.After(500 * time.Millisecond)
			} else {
				statusText = base + "…"
			}
		}
	case p.dialogueDisabled():
		statusText = p.tr(
			"角色对话插件已停用，聊天记录仍可查看",
			"角色對話外掛已停用，聊天記錄仍可查看",
			"Character dialogue plugin is disabled. Chat history is still viewable.",
		)
	case unconfigured:
		statusText = p.tr(
			"尚未配置 AI 聊天模型，配置后自动返回",
			"尚未設定 AI 聊天模型，設定後自動返回",
			"Local interactions work; configure AI chat to start talking.",
		)
	case p.state.JournalError != "":
		statusText = p.state.JournalError
		statusError = true
	case p.state.QuickChatGuideShown:
		statusText = p.tr(
			"回车发送，点「动作 ▾」补充神态与动作\n点右下角「对话窗口 ↗」进入多会话与长期记忆",
			"按 Enter 傳送，點「動作 ▾」補充神態與動作\n點右下角「對話視窗 ↗」進入多會話與長期記憶",
			"Press Enter to send, or click \"Action ▾\" to describe actions\nClick \"Chat ↗\" for multi-session history and long-term memory",
		)
	}

	// Reserve the footer before allocating any height to the editors. During a
	// native resize c.Size() may be several frames behind the requested height.
	const chrome = nativeUnit + nativeCompactGap + 2*nativeControlGap + 2*nativeCompactGap + 1 + nativeCompactHeight
	fieldWidth := max(40, p.layoutWidth(width)-4*nativeUnit-2*nativeRowPadding)
	dialogueHeight := measureFieldHeight(c, fieldWidth, p.dialogue, nativeReadingSize, nativeFieldHeight, 82)
	var drawer, status float32
	if p.actionOpen {
		drawer = nativeCompactGap + measureFieldHeight(c, fieldWidth-nativePanelGap, p.action, nativeBodySize, nativeFieldHeight, 72)
	}
	settings := !busy && unconfigured
	guideDismiss := !busy && !unconfigured && !p.dialogueDisabled() && p.state.JournalError == "" && p.submitError == "" && p.appearanceNotice == "" && p.state.QuickChatGuideShown
	if statusText != "" {
		available := fieldWidth
		if settings {
			available -= 80
		} else if guideDismiss {
			available -= 30
		}
		_, h := c.MeasureText(max(40, available), ui.Span{Text: statusText, Size: nativeCaptionSize})
		status = nativeCompactGap + min(64, max(24, float32(math.Ceil(float64(h)))+4))
	}
	p.resize(min(300, int(chrome+dialogueHeight+drawer+status)), "composer:size")
	room := max(0, height-chrome-nativeCompactHeight)
	drawer = min(drawer, room)
	status = min(status, room-drawer)
	border := theme.Border
	if statusError {
		border = theme.Danger.Alpha(.65)
	} else if c.FocusWithin(p.card) || c.Focused(p.input) || c.Focused(p.actionInput) {
		border = theme.Accent.Alpha(.66)
	}
	ui.Box(c).Fill().Padding(nativeUnit, nativeUnit, nativeCompactGap, nativeUnit).Children(func() {
		ui.Column(c).Bind(&p.card).Fill().Padding(nativeControlGap, nativeRowPadding).Gap(nativeCompactGap).
			Background(theme.Surface).Radius(18).Border(1, border).
			Shadow(0, 3, 10, 0, conversationShadow(theme)).Children(func() {
			ui.Column(c.Key("editors")).FillWidth().Grow(1).MinHeight(0).Clip().Children(func() {
				p.editor(c.Key("dialogue"), &p.dialogue, &p.input, placeholder, nativeReadingSize).Grow(1).MinHeight(0).Padding(nativeCompactGap, nativeUnit)
				if p.actionOpen {
					ui.Box(c.Key("drawer")).FillWidth().Height(drawer).Shrink(0).Clip().Padding(nativeCompactGap, 0, 0, 0).Children(func() {
						p.editor(c.Key("action"), &p.action, &p.actionInput, p.tr("描述动作……", "描述動作……", "Describe an action…"), nativeBodySize).
							FillHeight().Padding(7, nativeRowPadding).Background(theme.Surface.Mix(theme.Accent, .07)).Radius(10)
					})
				}
				if status > nativeCompactGap {
					color := theme.TextMuted
					if statusError {
						color = theme.Danger
					}
					ui.Row(c.Key("status")).FillWidth().Height(status).Shrink(0).Padding(nativeCompactGap, nativeUnit, 0, nativeUnit).Gap(nativeCompactGap).Clip().AlignItems(ui.Center).Children(func() {
						ui.Scroll(c).Grow(1).FillHeight().TrackScroll(&p.statusScroll).Children(func() {
							ui.Text(c, statusText).FillWidth().FontSize(nativeCaptionSize).LineHeight(1.4).TextColor(color)
						})
						if settings {
							ui.PrimaryButton(c, p.tr("去配置", "去設定", "Configure")).Size(68, 24).Padding(0).FontSize(nativeCaptionSize).Radius(12).
								Cursor(ui.CursorPointer).OnClick(func() { p.draft(); p.send("panel:open", "chat-setup") })
						} else if guideDismiss {
							dismissTip := p.tr("我知道了", "我知道了", "Got it")
							dismiss := ui.Button(c.Key("dismiss-guide"), "×").Size(22, 22).Padding(0).FontSize(14).Radius(11).
								Background(ui.Transparent).Border(0, ui.Transparent).TextColor(theme.TextMuted).Label(dismissTip).Tooltip(dismissTip).Cursor(ui.CursorPointer)
							if dismiss.Hovered() {
								dismiss.Background(theme.SurfaceHover).TextColor(theme.Text)
							}
							dismiss.OnClick(func() {
								p.state.QuickChatGuideShown = false
								p.send("guide:dismiss", "quick-chat")
							})
						}
					})
				}
			})
			ui.Box(c).FillWidth().Height(1).Shrink(0).Background(theme.Border.Alpha(.65))
			p.composerControls(c.Key("controls"), width, busy)
		})
	})
}

func conversationShadow(theme *ui.Theme) ui.Color {
	if theme.Dark {
		return ui.RGBA(0, 0, 0, .36)
	}
	return ui.RGBA(20, 22, 30, .14)
}

func (p *Conversation) editor(c *ui.Context, draft *string, handle *ui.Handle, placeholder string, size float32) ui.Element {
	field := ui.TextArea(c, draft).Bind(handle).FillWidth().FontSize(size).
		Background(ui.Transparent).Border(0, ui.Transparent).FocusRing(false).Placeholder(placeholder)
	field.OnTextKey(func(key ui.TextKey) bool {
		if key.Key != ui.KeyEnter || key.Mods != 0 {
			return false
		}
		*draft = key.Text()
		p.submit()
		key.SetText(*draft)
		return true
	})
	if field.Changed() {
		p.submitError = ""
		p.draft()
	}
	return field
}

func (p *Conversation) composerControls(c *ui.Context, width float32, busy bool) {
	theme := c.Theme()
	ui.Row(c).FillWidth().Height(nativeCompactHeight).Shrink(0).Gap(nativeUnit).AlignItems(ui.Center).Children(func() {
		quiet := func(key, label string, w float32) ui.Element {
			btn := ui.Button(c.Key(key), label).Size(w, 28).Shrink(0).Padding(0).FontSize(nativeCaptionSize).Radius(14).
				Background(ui.Transparent).Border(0, ui.Transparent).TextColor(theme.TextMuted).Cursor(ui.CursorPointer)
			if btn.Hovered() {
				btn.Background(theme.SurfaceHover).TextColor(theme.Text)
			}
			return btn
		}
		if width >= 212 {
			quiet("close", "×", 26).FontSize(17).Label(p.tr("收起输入条", "收起輸入條", "Close quick chat")).
				Tooltip(p.tr("收起 / Esc", "收起 / Esc", "Close / Esc")).OnClick(func() { p.draft(); p.send("mini:close") })
		}
		action := p.tr("动作", "動作", "Action")
		suffix := " ▾"
		if p.actionOpen {
			suffix = " ▴"
		} else if strings.TrimSpace(p.action) != "" {
			suffix = " •"
		}
		actionBtn := quiet("toggle", action+suffix, 68)
		if p.actionOpen || strings.TrimSpace(p.action) != "" {
			actionBtn.Background(theme.Surface.Mix(theme.Accent, .11)).TextColor(theme.Accent)
		}
		actionBtn.OnClick(func() {
			p.actionOpen = !p.actionOpen
			p.focusAction = p.actionOpen
			if !p.actionOpen {
				p.input.Focus()
			}
		})
		ui.Box(c).Grow(1).MinWidth(0)
		if width >= 236 {
			label, w := "↗", float32(28)
			if width >= 290 {
				label, w = p.tr("对话窗口 ↗", "對話視窗 ↗", "Chat ↗"), 82
			}
			hint := p.tr("打开对话窗口", "開啟對話視窗", "Open chat window")
			quiet("history", label, w).Label(hint).Tooltip(hint).OnClick(func() { p.draft(); p.send("long-chat:open") })
		}
		if busy {
			ui.Button(c.Key("cancel"), p.tr("取消", "取消", "Cancel")).Size(68, nativeCompactHeight).Shrink(0).Padding(0).FontSize(nativeBodySize).Radius(nativeCompactHeight / 2).
				Cursor(ui.CursorPointer).OnClick(func() { p.send("chat:cancel") })
		} else {
			canSend := p.initialized && !p.dialogueDisabled() && strings.TrimSpace(p.dialogue+p.action) != ""
			send := ui.PrimaryButton(c.Key("send"), p.tr("发送", "傳送", "Send")).Size(68, nativeCompactHeight).Shrink(0).Padding(0).FontSize(nativeBodySize).Radius(nativeCompactHeight / 2).Disabled(!canSend)
			if canSend {
				send.Cursor(ui.CursorPointer)
			}
			send.OnClick(p.submit)
		}
	})
}

func (p *Conversation) resize(height int, channel string) {
	if p.height != height {
		p.height = height
		p.send(channel, map[string]int{"height": height})
	}
}

func (p *Conversation) speechShakeOffset(c *ui.Context) (float32, float32) {
	if p.shake.ID == "" || p.shake.ID != p.speech.ID || p.shake.Type != "hug" {
		return 0, 0
	}
	elapsed := c.Now().UnixMilli() - p.shake.Start - 350
	if elapsed < 0 {
		c.After(time.Duration(-elapsed) * time.Millisecond)
		return 0, 0
	}
	if elapsed >= 180 {
		p.shake = speechShake{}
		return 0, 0
	}
	wave := math.Sin(float64(elapsed)/180*math.Pi*6) * 2 * (1 - float64(elapsed)/180)
	c.AnimationFrame()
	return float32(wave), float32(wave * 0.45)
}

func (p *Conversation) speechView(c *ui.Context) {
	theme := c.Theme()
	c.OnWindowShortcut(0, ui.KeyEscape, func() { p.send("native-speech:action", "close") })
	c.OnWindowShortcut(0, ui.KeyEnter, func() { p.send("native-speech:action", "next") })
	c.OnWindowShortcut(0, ui.KeySpace, func() { p.send("native-speech:action", "next") })

	displayText := p.speech.Text
	if p.speech.Failed {
		displayText = p.tr(
			"这次没能完成，先保持原样。",
			"這次未能完成，先保持原樣。",
			"Could not complete this action.",
		)
	}
	showPager := !p.speech.Failed && p.speech.Pages > 1
	dx, dy := p.speechShakeOffset(c)
	width, _ := c.Size()
	if width <= 0 {
		width = 320
	}
	canReply := !p.speech.Locked && !p.state.InteractionLocked && !p.dialogueDisabled()
	bodyWidth := width - 6 - nativePanelGap - nativeControlGap
	if canReply {
		bodyWidth -= 46 + nativeControlGap
	}
	name := p.roleName()
	if name != "" {
		name += p.tr("：", "：", ": ")
	}
	speaker := ui.Span{Text: name, Size: nativeReadingSize, Weight: 600, Color: theme.Accent}
	ui.Box(c).Fill().Padding(3, 3, 5, 3).Children(func() {
		card := ui.Row(c).Fill().Padding(0, nativeControlGap, 0, nativePanelGap).Gap(nativeControlGap).AlignItems(ui.Center).Radius(22, 22, 22, 6).
			Background(theme.Surface).Border(1, theme.Border.Alpha(.65)).Shadow(0, 3, 10, 0, conversationShadow(theme)).Translate(dx, dy)
		if hovered := card.Hovered(); hovered != p.hovered {
			p.hovered = hovered
			p.send("native-speech:hover", hovered)
		}
		card.Children(func() {
			body := ui.Column(c).Grow(1).MinWidth(0).FillHeight().Padding(nativeRowPadding, 0).Gap(nativeUnit)
			if !p.speech.Locked {
				body.Cursor(ui.CursorPointer)
			}
			body.Label(p.tr(
				"点击气泡：补全当前句，再次点击进入下一句\n最后一句：点击收起气泡\n按 Esc：直接关闭整轮回复",
				"點擊氣泡：補全目前句，再次點擊進入下一句\n最後一句：點擊收起氣泡\n按 Esc：直接關閉整輪回覆",
				"Click bubble: finish current line, click again for next\nLast line: click to dismiss\nPress Esc: close entire reply",
			))
			body.ObserveInput(func(event ui.InputEvent) { p.speechInput(event, bodyWidth) })
			body.Children(func() {
				ui.Scroll(c).Grow(1).FillWidth().TrackScroll(&p.scroll).Children(func() {
					ui.RichText(c, speaker, ui.Span{Text: displayText, Size: nativeReadingSize, Color: theme.Text}).LineHeight(1.5).Unselectable().FillWidth()
				})
				if showPager {
					ui.Row(c).FillWidth().AlignItems(ui.Center).Children(func() {
						ui.Box(c).Grow(1)
						ui.Text(c, fmt.Sprintf("%d / %d", p.speech.Page+1, p.speech.Pages)).FontSize(nativeMicroSize).TextColor(theme.TextMuted).Unselectable()
					})
				}
			})
			if canReply {
				reply := ui.Button(c.Key("reply"), p.tr("回复", "回覆", "Reply")).Size(46, nativeCompactHeight).Shrink(0).Radius(nativeCompactHeight/2).Padding(0).FontSize(nativeCaptionSize).
					Background(theme.Surface.Mix(theme.Accent, .09)).Border(0, ui.Transparent).TextColor(theme.Accent).Cursor(ui.CursorPointer)
				if reply.Hovered() {
					reply.Background(theme.Surface.Mix(theme.Accent, .16))
				}
				reply.OnClick(func() { p.send("mini:open") })
			}
		})
	})
	measureText := p.speech.LayoutText
	if p.speech.Failed || measureText == "" {
		measureText = displayText
	}
	_, textHeight := c.MeasureText(max(40, bodyWidth-4+p.layoutWidth(width)-width), speaker, ui.Span{Text: measureText, Size: nativeReadingSize})
	extra := 32
	if showPager {
		extra += 18
	}
	p.resize(max(57, min(240, int(math.Ceil(float64(textHeight)*1.12))+extra)), "speech:size")
}

func (p *Conversation) speechInput(event ui.InputEvent, bodyWidth float32) {
	if p.speech.Locked {
		p.pressValid = false
		return
	}
	switch event.Kind {
	case ui.InputPointerDown:
		if event.Button != 0 {
			return
		}
		// Ignore clicks on the vertical scrollbar strip when scrollable.
		if p.scroll.MaxY > 0 && event.X >= bodyWidth-14 {
			p.pressValid = false
			return
		}
		p.pressValid = true
		p.pressX, p.pressY = event.X, event.Y
	case ui.InputPointerUp:
		if event.Button != 0 {
			return
		}
		valid := p.pressValid
		p.pressValid = false
		if !valid || event.Canceled {
			return
		}
		if math.Hypot(float64(event.X-p.pressX), float64(event.Y-p.pressY)) <= 5 {
			p.send("native-speech:action", "next")
		}
	}
}
