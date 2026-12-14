package pet

import "math"

// ExpressionInput is the validated, effective dialogue progress supplied by
// the runtime. Offsets refer to the original UTF-16 text.
type ExpressionInput struct {
	ID        string
	Version   int
	Seq       int64
	Elapsed   float64
	Offset    int
	Active    bool
	Dialogue  bool
	Speaking  bool
	Silent    bool
	Ended     bool
	Policy    bool
	MinimumMS float64
	Priority  string
	Phase     string
	Enter     string
	Settle    string
	Segments  []ExpressionSegment
}

type ExpressionSegment struct {
	Start, End int
	Emotion    string
	Sweat      string
}

type expressionSample struct {
	emotion   string
	active    bool
	dialogue  bool
	speaking  bool
	faceSweat bool
}

// expressionPlayer holds pacing in the native player, using only effective
// dialogue time so hovering and appearance waits do not advance it.
type expressionPlayer struct {
	id                   string
	version              int
	seq                  int64
	initialized, hasPace bool
	emotion              string
	paceAt, paceTime     float64
	lastElapsed          float64
	segmentKey           expressionSegmentKey
	segmentStarted       float64
}

type expressionSegmentKey struct {
	start int
	sweat string
	set   bool
}

func (p *expressionPlayer) sample(in ExpressionInput, sleeping bool, energy float64) expressionSample {
	if in.ID == "" || in.Version < 1 || in.Seq < -1 || !finiteNonnegative(in.Elapsed) || in.Offset < 0 || !finiteNonnegative(in.MinimumMS) {
		return expressionSample{}
	}
	if p.initialized && in.ID == p.id && (in.Version < p.version || in.Version == p.version && in.Seq < p.seq) {
		return expressionSample{}
	}
	if !p.initialized || in.ID != p.id {
		*p = expressionPlayer{id: in.ID, version: in.Version, seq: in.Seq, initialized: true}
	} else if in.Version > p.version {
		p.version, p.seq = in.Version, in.Seq
		p.lastElapsed = 0
		p.segmentKey = expressionSegmentKey{}
	} else {
		p.seq = in.Seq
	}
	if in.Ended {
		*p = expressionPlayer{}
		return expressionSample{}
	}
	active := in.Active || in.Policy && (in.Seq == -1 || in.Phase == "prepare") && p.hasPace
	var segment *ExpressionSegment
	if active {
		offset := max(0, in.Offset-1)
		for i := range in.Segments {
			if s := &in.Segments[i]; offset >= s.Start && offset < s.End {
				segment = s
				key := expressionSegmentKey{start: s.Start, sweat: s.Sweat, set: true}
				if key != p.segmentKey {
					p.segmentKey, p.segmentStarted = key, in.Elapsed
				}
				break
			}
		}
	}
	candidate := "neutral"
	switch {
	case sleeping:
		candidate = "sleep"
	case active && segment != nil:
		candidate = segment.Emotion
	case active && in.Elapsed < 500:
		candidate = in.Enter
	case active:
		candidate = in.Settle
	case energy < 18:
		candidate = "tired"
	}
	if candidate == "" {
		candidate = "neutral"
	}
	emotion := candidate
	if sleeping {
		p.hasPace = false
	} else if in.Policy && in.Dialogue {
		if active {
			currentTime := in.Elapsed
			if p.hasPace {
				currentTime = p.paceTime + max(0, in.Elapsed-p.lastElapsed)
			}
			priority := in.Priority == "boundary" && (candidate == "displeased" || candidate == "angry") || in.Priority == "harm" && candidate == "concern"
			if !p.hasPace || candidate != p.emotion && (priority || currentTime-p.paceAt >= in.MinimumMS) {
				p.hasPace, p.emotion, p.paceAt = true, candidate, currentTime
			}
			p.paceTime, p.lastElapsed, emotion = currentTime, in.Elapsed, p.emotion
		} else if p.hasPace {
			emotion = p.emotion
		}
	}
	return expressionSample{
		emotion: emotion, active: active, dialogue: active && in.Dialogue && !sleeping,
		speaking:  active && !sleeping && !in.Silent && in.Speaking,
		faceSweat: !sleeping && emotion == "awkward" && segment != nil && segment.Sweat == "face" && in.Elapsed-p.segmentStarted < 3000,
	}
}

func finiteNonnegative(value float64) bool {
	return value >= 0 && !math.IsInf(value, 0) && !math.IsNaN(value)
}

func resolveNativeExpression(frame Frame, player *expressionPlayer) Frame {
	if frame.NativeAnimation == nil || frame.NativeAnimation.Expression == nil {
		frame.Expressions = nil
		return frame
	}
	animation := *frame.NativeAnimation
	in := *animation.Expression
	result := player.sample(in, animation.Sleeping, animation.Energy)
	variant, ok := frame.Expressions[result.emotion]
	if ok && result.active && !animation.Sleeping {
		frame.Layers, frame.BlinkLayers = variant.Layers, variant.BlinkLayers
		frame.MouthLayers, frame.BlinkMouthLayers = nil, nil
		if result.speaking {
			frame.Layers, frame.BlinkLayers = variant.SpeakingLayers, variant.SpeakingBlinkLayers
			frame.MouthLayers, frame.BlinkMouthLayers = variant.MouthLayers, variant.BlinkMouthLayers
		}
		frame.GazeLayers = nil
		frame.ExpressionSweat = result.faceSweat
		animation.FaceActive = true
		animation.Mouth = AnimationMouth{Active: result.speaking, Elapsed: in.Elapsed, Seq: in.Seq, ID: in.ID, Version: in.Version}
		animation.DialogueID = ""
		if result.dialogue {
			animation.DialogueID, animation.DialogueVersion, animation.DialogueEmotion = in.ID, in.Version, result.emotion
		}
	}
	animation.Expression = nil
	frame.NativeAnimation = &animation
	frame.Expressions = nil
	return frame
}
