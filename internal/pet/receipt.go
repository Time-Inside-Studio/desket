package pet

import "time"

// visibleReaction measures only intervals bounded by a visible draw and the
// next visibility or presentation change. A token can finish at most once.
type visibleReaction struct {
	token   string
	elapsed time.Duration
	last    time.Time
	sent    bool
}

func (r *visibleReaction) pause(now time.Time) {
	if !r.last.IsZero() && now.After(r.last) {
		r.elapsed += now.Sub(r.last)
	}
	r.last = time.Time{}
}

func (r *visibleReaction) draw(token string, hold time.Duration, visible bool, now time.Time) string {
	if r.token != token {
		*r = visibleReaction{token: token}
	}
	if token == "" || !visible {
		r.pause(now)
		return ""
	}
	if !r.last.IsZero() && now.After(r.last) {
		r.elapsed += now.Sub(r.last)
	}
	r.last = now
	if !r.sent && r.elapsed >= max(0, hold) {
		r.sent = true
		return token
	}
	return ""
}

type dialogueReceipt struct {
	ID      string `json:"id"`
	Version int    `json:"version"`
	Emotion string `json:"emotion"`
}

type stageAction struct {
	Token      string
	Operation  string
	DurationMS float64
}

type nativeStage struct {
	token    string
	duration time.Duration
	reaction visibleReaction
}

func (s *nativeStage) apply(action stageAction) {
	switch action.Operation {
	case "start":
		if s.token != action.Token {
			*s = nativeStage{token: action.Token, duration: time.Duration(action.DurationMS * float64(time.Millisecond))}
		}
	case "cancel":
		if action.Token == "" || action.Token == s.token {
			*s = nativeStage{}
		}
	}
}

func (s *nativeStage) pause(now time.Time) { s.reaction.pause(now) }

func (s *nativeStage) draw(visible bool, now time.Time) string {
	return s.reaction.draw(s.token, s.duration, visible, now)
}
