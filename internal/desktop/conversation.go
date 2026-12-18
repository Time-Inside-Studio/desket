package desktop

import (
	"encoding/json"
	"math"
	"os"
	"strings"
	"unicode/utf16"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/audio"
	_ "github.com/egoist/mygo/audio/mp3"
	_ "github.com/egoist/mygo/audio/vorbis"
	"github.com/egoist/mygo/ui"
)

type conversationState struct {
	Busy                                             bool
	ComposerDraft, ComposerActionDraft, JournalError string
	AI                                               struct{ BaseURL, Model string }
	ChatPending                                      struct{ Draft, Phase string }
	Settings                                         struct{ Language string }
}

type speechText struct {
	ID, Text    string
	LayoutText  string
	Page, Pages int
	Locked      bool
}

// Conversation owns its inputs on the UI thread; runtime calls run off-thread.
type Conversation struct {
	window                   *mygo.Window
	kind                     string
	invoke                   func(string, string, ...any) (json.RawMessage, error)
	state                    conversationState
	initialized, pending     bool
	dialogue, action, notice string
	input                    ui.Handle
	speech                   speechText
	scroll                   ui.ScrollState
	hovered                  bool
	height                   int
	sound                    *audio.Sound
	voice                    *audio.Player
	events                   chan func()
	done                     chan struct{}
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
	var cue struct{ Rate, Gain float64 }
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
	}
	mygo.RunOnMain(func() {
		if p.window.IsDestroyed() {
			return
		}
		switch channel {
		case "state:update":
			p.state = state
			if !p.initialized {
				p.dialogue, p.action = state.ComposerDraft, state.ComposerActionDraft
				p.initialized = true
			}
		case "composer:focus":
			p.input.Focus()
		case "native-speech:text":
			if text.ID != p.speech.ID {
				p.hovered = false
			}
			if text.ID != p.speech.ID || text.Page != p.speech.Page {
				p.scroll.Y = 0
			} else if p.scroll.MaxY-p.scroll.Y < 8 {
				p.scroll.Y = math.MaxFloat32
			}
			p.speech = text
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
func (p *Conversation) Close() { close(p.done); p.stopVoice() }
func (p *Conversation) label(zh, en string) string {
	if strings.HasPrefix(p.state.Settings.Language, "en") {
		return en
	}
	return zh
}

func (p *Conversation) submit() {
	if !p.initialized || p.pending || p.state.Busy || strings.TrimSpace(p.dialogue+p.action) == "" {
		return
	}
	if p.state.AI.BaseURL == "" || p.state.AI.Model == "" {
		p.notice = p.label("先设置接口和模型，就能开始聊天。", "Set up a provider and model to chat.")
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
		p.notice = p.label("对话和动作合计请控制在 2000 字以内（含标记）。", "Keep dialogue and action within 2,000 characters.")
		return
	}
	p.pending, p.notice = true, ""
	p.dialogue, p.action = "", ""
	p.draft()
	go func() {
		raw, err := p.invoke("invoke", "chat:send", map[string]string{"dialogue": dialogue, "action": action})
		var result struct{ Error, Notice string }
		if err == nil {
			err = json.Unmarshal(raw, &result)
		}
		mygo.RunOnMain(func() {
			if p.window.IsDestroyed() {
				return
			}
			p.pending = false
			p.notice = result.Notice
			if result.Error != "" || err != nil {
				p.notice = result.Error
				if err != nil {
					p.notice = p.label("连接中断，请稍后重试。", "Connection interrupted. Please try again.")
				}
				if p.dialogue == "" && p.action == "" {
					p.dialogue, p.action = dialogue, action
					p.draft()
				}
			}
			p.window.Invalidate()
		})
	}()
}

func (p *Conversation) view(c *ui.Context) {
	theme := *c.Theme()
	theme.Background = ui.Color{}
	c.SetTheme(&theme)
	if p.kind == "speech" {
		p.speechView(c)
		return
	}
	c.OnWindowShortcut(0, ui.KeyEscape, func() { p.draft(); p.send("mini:close") })
	c.OnWindowShortcut(ui.Ctrl, ui.KeyEnter, p.submit)
	ui.Column(c).Fill().Padding(10).Gap(6).Background(theme.Surface).Radius(12).Border(1, theme.Border).Children(func() {
		field := ui.TextArea(c.Key("dialogue"), &p.dialogue).Bind(&p.input).FillWidth().Height(64).
			FontSize(nativeBodySize).Placeholder(p.label("说点什么……", "Say something…"))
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
			p.draft()
		}
		if ui.TextInput(c.Key("action"), &p.action).FillWidth().Height(32).
			Placeholder(p.label("实际行动（可选）", "Action (optional)")).Changed() {
			p.draft()
		}
		status := p.notice
		if status == "" {
			status = p.state.JournalError
		}
		if p.pending || p.state.Busy {
			status = p.state.ChatPending.Draft
			if status == "" {
				status = p.label("正在回应…", "Replying…")
			}
		}
		if status != "" {
			ui.Text(c, status).SingleLine().FontSize(11).TextColor(theme.TextMuted)
		}
		ui.Row(c).Gap(6).Children(func() {
			ui.Button(c, p.label("完整对话", "History")).OnClick(func() { p.draft(); p.send("long-chat:open") })
			if p.state.AI.BaseURL == "" || p.state.AI.Model == "" {
				ui.Button(c, p.label("设置", "Settings")).OnClick(func() { p.send("panel:open", "settings") })
			}
			ui.Box(c).Grow(1)
			if p.pending || p.state.Busy {
				ui.Button(c, p.label("停止", "Stop")).OnClick(func() { p.send("chat:cancel") })
			} else {
				ui.PrimaryButton(c, p.label("发送", "Send")).Disabled(strings.TrimSpace(p.dialogue+p.action) == "").OnClick(p.submit)
			}
			ui.Button(c, "×").Label(p.label("关闭", "Close")).OnClick(func() { p.draft(); p.send("mini:close") })
		})
	})
	p.resize(196, "composer:size")
}

func (p *Conversation) resize(height int, channel string) {
	if p.height != height {
		p.height = height
		p.send(channel, map[string]int{"height": height})
	}
}

func (p *Conversation) speechView(c *ui.Context) {
	theme := c.Theme()
	c.OnWindowShortcut(0, ui.KeyEscape, func() { p.send("native-speech:action", "close") })
	c.OnWindowShortcut(0, ui.KeyEnter, func() { p.send("native-speech:action", "next") })
	root := ui.Column(c).Fill().Padding(12).Gap(6).Radius(14).Background(theme.Surface).Border(1, theme.Border)
	hovered := root.Hovered()
	if hovered != p.hovered {
		p.hovered = hovered
		p.send("native-speech:hover", hovered)
	}
	root.Children(func() {
		ui.Scroll(c).Grow(1).FillWidth().TrackScroll(&p.scroll).Children(func() {
			ui.Text(c, p.speech.Text).FontSize(14).Selectable().FillWidth()
		})
		ui.Row(c).Gap(6).Children(func() {
			ui.Box(c).Grow(1)
			ui.Button(c, p.label("继续", "Continue")).Disabled(p.speech.Locked).OnClick(func() { p.send("native-speech:action", "next") })
			ui.Button(c, "×").Label(p.label("关闭", "Close")).Disabled(p.speech.Locked).OnClick(func() { p.send("native-speech:action", "close") })
		})
	})
	width, _ := c.Size()
	_, textHeight := c.MeasureText(max(40, width-26), ui.Span{Text: p.speech.LayoutText, Size: 14})
	p.resize(max(90, min(240, int(math.Ceil(float64(textHeight)))+64)), "speech:size")
}
