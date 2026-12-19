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
	Busy                bool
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
	window                     *mygo.Window
	kind                       string
	invoke                     func(string, string, ...any) (json.RawMessage, error)
	state                      conversationState
	initialized, pending       bool
	dialogue, action           string
	submitError                string
	appearanceNotice           string
	actionOpen                 bool
	focusAction                bool
	input, actionInput, card   ui.Handle
	speech                     speechText
	shake                      speechShake
	scroll, statusScroll       ui.ScrollState
	hovered                    bool
	pressValid                 bool
	pressX, pressY             float32
	height                     int
	sound                      *audio.Sound
	voice                      *audio.Player
	events                     chan func()
	done                       chan struct{}
}

func NewConversation(options mygo.WindowOptions, theme *nativeTheme, kind, voiceFile string, invoke func(string, string, ...any) (json.RawMessage, error)) *Conversation {
	panel := &Conversation{kind: kind, invoke: invoke, events: make(chan func(), 128), done: make(chan struct{})}
	options.Content = ui.View(theme.wrap(panel.view))
	panel.window = mygo.NewWindow(options)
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
			"对话和动作合计请控制在 2000 字以内（含标记）。",
			"對話與動作合計請控制在 2000 字以內（含標記）。",
			"Keep dialogue and action within 2,000 characters.",
		)
		return
	}
	if p.state.AI.BaseURL == "" || p.state.AI.Model == "" {
		p.submitError = p.tr(
			"先设置接口和模型，就能开始聊天。",
			"先設定介面與模型，就能開始聊天。",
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
	theme := *c.Theme()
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

	width, _ := c.Size()
	if width <= 0 {
		width = 340
	}
	compactWidth := width < 280
	busy := p.pending || p.state.Busy
	unconfigured := p.state.AI.BaseURL == "" || p.state.AI.Model == ""
	hasActionDraft := strings.TrimSpace(p.action) != ""
	canSend := !busy && !p.dialogueDisabled() && strings.TrimSpace(p.dialogue+p.action) != ""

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
			"角色对话插件已停用，聊天记录仍可查看。",
			"角色對話外掛已停用，聊天記錄仍可查看。",
			"Character dialogue plugin is disabled. Chat history is still viewable.",
		)
	case unconfigured:
		statusText = p.tr(
			"本地互动可用，聊天需先设置接口。",
			"本機互動可用，聊天需先設定介面。",
			"Local interactions work; configure a provider to chat.",
		)
	case p.state.JournalError != "":
		statusText = p.state.JournalError
		statusError = true
	}

	fieldWidth := max(80, width-32)
	dialogueHeight := measureFieldHeight(c, fieldWidth, p.dialogue, 13.5, 36, 82)
	var actionHeight float32
	if p.actionOpen {
		actionHeight = measureFieldHeight(c, fieldWidth, p.action, 12.5, 34, 72)
	}
	var statusHeight float32
	if statusText != "" {
		statusMeasureWidth := fieldWidth
		if !busy && unconfigured {
			statusMeasureWidth = max(60, fieldWidth-60)
		}
		_, measured := c.MeasureText(statusMeasureWidth, ui.Span{Text: statusText, Size: 11.5})
		statusHeight = max(18, min(72, float32(math.Ceil(float64(measured)))+4))
	}

	focused := c.FocusWithin(p.card) || c.Focused(p.input) || c.Focused(p.actionInput)
	borderColor := theme.Border
	if statusError {
		borderColor = theme.Danger.Alpha(0.65)
	} else if focused {
		if theme.Focus.A > 0 {
			borderColor = theme.Focus
		} else {
			borderColor = theme.Accent
		}
	}
	shadowColor := ui.RGBA(20, 22, 30, 0.14)
	if theme.Dark {
		shadowColor = ui.RGBA(0, 0, 0, 0.36)
	}

	ui.Box(c).Fill().Padding(4, 4, 6, 4).Children(func() {
		ui.Column(c).Bind(&p.card).Fill().Padding(8, 10, 7, 10).Gap(6).
			Background(theme.Surface).Radius(12).Border(1, borderColor).
			Shadow(0, 3, 10, 0, shadowColor).Children(func() {
			field := ui.TextArea(c.Key("dialogue"), &p.dialogue).Bind(&p.input).
				FillWidth().Height(dialogueHeight).Padding(2, 2).FontSize(13.5).
				Background(ui.Transparent).Border(0, ui.Transparent).FocusRing(false).
				Placeholder(placeholder)
			field.OnTextKey(func(key ui.TextKey) bool {
				if key.Key != ui.KeyEnter || key.Mods != 0 {
					return false
				}
				p.dialogue = key.Text()
				p.submit()
				key.SetText(p.dialogue)
				return true
			})
			if field.Changed() {
				p.submitError = ""
				p.draft()
			}

			if p.actionOpen {
				ui.Box(c).FillWidth().Height(1).Background(theme.Border.Alpha(0.65))
				ui.Column(c).FillWidth().Gap(3).Children(func() {
					ui.Text(c, p.tr("动作", "動作", "Action")).FontSize(10.5).TextColor(theme.TextMuted)
					act := ui.TextArea(c.Key("action"), &p.action).Bind(&p.actionInput).
						FillWidth().Height(actionHeight).Padding(2, 2).FontSize(12.5).
						Background(ui.Transparent).Border(0, ui.Transparent).FocusRing(false).
						Placeholder(p.tr("描述当前实际行动……", "描述目前實際行動……", "Describe current action…"))
					act.OnTextKey(func(key ui.TextKey) bool {
						if key.Key != ui.KeyEnter || key.Mods != 0 {
							return false
						}
						p.action = key.Text()
						p.submit()
						key.SetText(p.action)
						return true
					})
					if act.Changed() {
						p.submitError = ""
						p.draft()
					}
				})
			}

			ui.Box(c).FillWidth().Height(1).Background(theme.Border.Alpha(0.65))
			ui.Row(c).FillWidth().Gap(5).AlignItems(ui.Center).Children(func() {
				closeBtn := ui.Button(c, "×").
					Label(p.tr("收起输入条", "收起輸入條", "Close quick chat")).
					Tooltip(p.tr("收起 · Esc", "收起 · Esc", "Close · Esc")).
					Size(24, 24).Padding(0).FontSize(13).Radius(6).
					Background(ui.Transparent).Border(0, ui.Transparent).TextColor(theme.TextMuted).
					Cursor(ui.CursorPointer)
				if closeBtn.Hovered() {
					closeBtn.Background(theme.SurfaceHover).TextColor(theme.Text)
				}
				closeBtn.OnClick(func() { p.draft(); p.send("mini:close") })

				actionLabel := p.tr("动作", "動作", "Action")
				if p.actionOpen {
					actionLabel += " ▴"
				} else if hasActionDraft {
					actionLabel += " •"
				} else {
					actionLabel += " ▾"
				}
				actionBtn := ui.Button(c, actionLabel).
					Height(24).Padding(0, 7).FontSize(11.5).Radius(6).
					Cursor(ui.CursorPointer)
				if p.actionOpen {
					actionBtn.Background(theme.SurfaceHover).Border(1, theme.Border).TextColor(theme.Text)
				} else {
					actionBtn.Background(ui.Transparent).Border(0, ui.Transparent).TextColor(theme.TextMuted)
					if actionBtn.Hovered() {
						actionBtn.Background(theme.SurfaceHover).TextColor(theme.Text)
					}
				}
				actionBtn.OnClick(func() {
					p.actionOpen = !p.actionOpen
					if p.actionOpen {
						p.focusAction = true
					}
				})

				ui.Box(c).Grow(1)

				longLabel := p.tr("对话窗口 ↗", "對話視窗 ↗", "Chat ↗")
				if compactWidth {
					longLabel = "↗"
				}
				longBtn := ui.Button(c, longLabel).
					Label(p.tr("打开对话窗口", "開啟對話視窗", "Open chat window")).
					Height(24).Padding(0, 7).FontSize(11.5).Radius(6).
					Background(ui.Transparent).Border(0, ui.Transparent).TextColor(theme.TextMuted).
					Cursor(ui.CursorPointer)
				if longBtn.Hovered() {
					longBtn.Background(theme.SurfaceHover).TextColor(theme.Text)
				}
				longBtn.OnClick(func() { p.draft(); p.send("long-chat:open") })

				if busy {
					ui.Button(c, p.tr("取消", "取消", "Cancel")).
						Height(26).Padding(0, 9).FontSize(12).Radius(7).
						Cursor(ui.CursorPointer).
						OnClick(func() { p.send("chat:cancel") })
				} else {
					sendBtn := ui.PrimaryButton(c, p.tr("发送", "傳送", "Send")).
						Height(26).Padding(0, 10).FontSize(12).Radius(7).
						Disabled(!canSend)
					if canSend {
						sendBtn.Cursor(ui.CursorPointer)
					}
					sendBtn.OnClick(p.submit)
				}
			})

			if statusText != "" {
				ui.Box(c).FillWidth().Height(1).Background(theme.Border.Alpha(0.65))
				ui.Row(c).FillWidth().Gap(6).AlignItems(ui.Center).Children(func() {
					statusColor := theme.TextMuted
					if statusError {
						statusColor = theme.Danger
					}
					ui.Scroll(c).Grow(1).Height(statusHeight).TrackScroll(&p.statusScroll).Children(func() {
						ui.Text(c, statusText).FillWidth().FontSize(11.5).LineHeight(1.45).TextColor(statusColor)
					})
					if !busy && unconfigured {
						ui.Button(c, p.tr("设置", "設定", "Settings")).
							Height(22).Padding(0, 8).FontSize(11).Radius(6).
							Cursor(ui.CursorPointer).
							OnClick(func() { p.send("panel:open", "settings") })
					}
				})
			}
		})
	})

	// Exact dynamic composer window height matching active sections.
	total := float32(10 + 15) // outer padding (10) + card top/bottom padding (15)
	total += dialogueHeight
	total += 1 + 6 + 26 + 6 // divider + gap + toolbar row + gap
	if p.actionOpen {
		total += 1 + 6 + 15 + 3 + actionHeight + 6 // divider + gap + label + gap + action field + gap
	}
	if statusText != "" {
		total += 1 + 6 + statusHeight + 6 // divider + gap + status row + gap
	}
	p.resize(max(86, min(288, int(math.Ceil(float64(total))))), "composer:size")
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
	shadowColor := ui.RGBA(20, 22, 30, 0.14)
	if theme.Dark {
		shadowColor = ui.RGBA(0, 0, 0, 0.36)
	}

	width, _ := c.Size()
	if width <= 0 {
		width = 320
	}

	ui.Box(c).Fill().Padding(3, 3, 5, 3).Children(func() {
		card := ui.Column(c).Fill().Padding(10, 13).Gap(4).Radius(12).
			Background(theme.Surface).Border(1, theme.Border).
			Shadow(0, 3, 10, 0, shadowColor).Translate(dx, dy)
		if !p.speech.Locked {
			card.Cursor(ui.CursorPointer)
		}
		card.Label(p.tr(
			"点击补全当前句，再次点击下一句；最后一句点击收起，Escape关闭整轮",
			"點擊補全目前句，再次點擊下一句；最後一句點擊收起，Escape 關閉整輪",
			"Click to finish sentence, click again for next; click last sentence or press Escape to close",
		))
		hovered := card.Hovered()
		if hovered != p.hovered {
			p.hovered = hovered
			p.send("native-speech:hover", hovered)
		}
		cardWidth := max(40, width-6)
		card.ObserveInput(func(event ui.InputEvent) {
			if p.speech.Locked {
				p.pressValid = false
				return
			}
			switch event.Kind {
			case ui.InputPointerDown:
				if event.Button != 0 {
					return
				}
				// Match WebView behavior: ignore clicks on the vertical scrollbar strip when scrollable.
				if p.scroll.MaxY > 0 && event.X >= cardWidth-14 {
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
		})
		card.Children(func() {
			ui.Scroll(c).Grow(1).FillWidth().TrackScroll(&p.scroll).Children(func() {
				ui.Text(c, displayText).FontSize(14).LineHeight(1.62).Unselectable().FillWidth()
			})
			if showPager {
				ui.Row(c).FillWidth().AlignItems(ui.Center).Children(func() {
					ui.Box(c).Grow(1)
					ui.Text(c, fmt.Sprintf("%d / %d", p.speech.Page+1, p.speech.Pages)).
						FontSize(10.5).TextColor(theme.TextMuted.Alpha(0.85)).Unselectable()
				})
			}
		})
	})

	measureText := p.speech.LayoutText
	if p.speech.Failed || measureText == "" {
		measureText = displayText
	}
	_, textHeight := c.MeasureText(max(40, width-34), ui.Span{Text: measureText, Size: 14})
	// Account for 1.62 line height slightly above default metrics, plus outer + card padding.
	lineAdjusted := int(math.Ceil(float64(textHeight) * 1.15))
	extra := 32
	if showPager {
		extra += 18
	}
	p.resize(max(57, min(240, lineAdjusted+extra)), "speech:size")
}
