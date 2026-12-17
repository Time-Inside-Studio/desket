package pet

import (
	"encoding/json"
	"fmt"
	"math"
)

// PlaybackMessage versions the native-pet transport independently from a
// character package. A description is a complete, replaceable snapshot.
type PlaybackMessage struct {
	ProtocolVersion int             `json:"protocolVersion"`
	Generation      string          `json:"generation"`
	Seq             uint64          `json:"seq"`
	Kind            string          `json:"kind"`
	Payload         json.RawMessage `json:"payload"`
}

type presentationPlan struct {
	Version      int
	BaseSeq      uint64
	BaseSegments bool
	Mirror       *bool
	Animation    *NativeAnimation
	Tracks       []NumericTrack
}

func (plan presentationPlan) matches(base *Frame, seq uint64) bool {
	if base == nil || plan.BaseSeq != seq {
		return false
	}
	if !plan.BaseSegments {
		return true
	}
	if base.NativeAnimation == nil || base.NativeAnimation.Expression == nil || plan.Animation.Expression == nil {
		return false
	}
	previous, next := base.NativeAnimation.Expression, plan.Animation.Expression
	return previous.ID == next.ID && previous.Version == next.Version && len(previous.Segments) > 0 && len(next.Segments) == 0
}

// SubmitPlayback runs on the ordered host dispatcher. A gap pauses deltas
// until the sender supplies an explicit full resynchronization snapshot.
func (p *Window) SubmitPlayback(message PlaybackMessage) error {
	if message.ProtocolVersion != 1 || message.Generation == "" || len(message.Generation) > 128 || message.Seq == 0 {
		return fmt.Errorf("invalid native pet playback envelope")
	}
	var frame *Frame
	var plan *presentationPlan
	var action *stageAction
	var preparation *appearancePreparation
	var presentation *appearancePreparation
	var discard *appearanceTransaction
	var activity struct{ Active *bool }
	switch message.Kind {
	case "plan":
		plan = &presentationPlan{}
		if err := json.Unmarshal(message.Payload, plan); err != nil || plan.Version != 1 || plan.BaseSeq == 0 || plan.Mirror == nil || plan.Animation == nil || plan.Tracks == nil {
			return fmt.Errorf("invalid native pet presentation plan")
		}
		if err := validateAnimation(plan.Animation, plan.Tracks); err != nil {
			return err
		}
	case "activity":
		if err := json.Unmarshal(message.Payload, &activity); err != nil || activity.Active == nil {
			return fmt.Errorf("invalid native pet activity")
		}
	case "resync":
		var snapshot struct {
			Frame  *Frame
			Active *bool
			Action *stageAction
		}
		if err := json.Unmarshal(message.Payload, &snapshot); err != nil || snapshot.Active == nil {
			return fmt.Errorf("invalid native pet resynchronization")
		}
		frame, activity.Active, action = snapshot.Frame, snapshot.Active, snapshot.Action
		if action == nil {
			action = &stageAction{Operation: "cancel"}
		} else if err := validateStageAction(*action); err != nil {
			return err
		}
	case "action":
		action = &stageAction{}
		if err := json.Unmarshal(message.Payload, action); err != nil {
			return fmt.Errorf("invalid native pet action")
		}
		if err := validateStageAction(*action); err != nil {
			return err
		}
	case "prepare":
		preparation = &appearancePreparation{}
		if err := json.Unmarshal(message.Payload, preparation); err != nil {
			return fmt.Errorf("invalid native pet preparation")
		}
		if err := validateTransaction(preparation.Transaction); err != nil {
			return err
		}
		if err := validateDescription(preparation.Frame); err != nil {
			return err
		}
	case "discard":
		var payload struct{ Transaction appearanceTransaction }
		if err := json.Unmarshal(message.Payload, &payload); err != nil {
			return fmt.Errorf("invalid native pet preparation discard")
		}
		if err := validateTransaction(payload.Transaction); err != nil {
			return err
		}
		discard = &payload.Transaction
	case "preview", "activate":
		presentation = &appearancePreparation{}
		if err := json.Unmarshal(message.Payload, presentation); err != nil {
			return fmt.Errorf("invalid native pet appearance presentation")
		}
		if err := validateTransaction(presentation.Transaction); err != nil {
			return err
		}
		frame = &presentation.Frame
	case "describe", "state":
		frame = &Frame{}
		if err := json.Unmarshal(message.Payload, frame); err != nil {
			return fmt.Errorf("invalid native pet description: %w", err)
		}
	default:
		return fmt.Errorf("invalid native pet playback envelope")
	}
	if frame != nil {
		if err := validateDescription(*frame); err != nil {
			return err
		}
		if message.Kind != "state" && frame.ExpressionRevision > 0 && frame.Expressions == nil {
			return fmt.Errorf("missing native pet expression candidates")
		}
	}
	p.playbackMu.Lock()
	if p.playbackGeneration != "" && p.playbackGeneration != message.Generation {
		p.playbackMu.Unlock()
		return fmt.Errorf("native pet playback generation changed")
	}
	if message.Seq <= p.playbackSeq {
		p.playbackMu.Unlock()
		return nil
	}
	p.playbackGeneration = message.Generation
	missing := message.Kind != "resync" && (p.playbackResyncing || message.Seq != p.playbackSeq+1 ||
		message.Kind == "state" && (p.playbackBase == nil || frame.ExpressionRevision != p.playbackBase.ExpressionRevision) ||
		plan != nil && !plan.matches(p.playbackBase, p.playbackBaseSeq))
	if missing {
		notify := !p.playbackResyncing
		p.playbackResyncing = true
		p.playbackMu.Unlock()
		if notify && p.onPlaybackResync != nil {
			p.onPlaybackResync()
		}
		return nil
	}
	p.playbackGeneration, p.playbackSeq = message.Generation, message.Seq
	switch message.Kind {
	case "plan":
		resolved := *p.playbackBase
		if plan.BaseSegments {
			plan.Animation.Expression.Segments = resolved.NativeAnimation.Expression.Segments
		}
		resolved.Mirror, resolved.NativeAnimation, resolved.Tracks = *plan.Mirror, plan.Animation, plan.Tracks
		frame = &resolved
	case "resync":
		p.playbackResyncing = false
		p.playbackBase, p.playbackBaseSeq = frame, message.Seq
	case "state", "describe":
		if message.Kind == "state" {
			frame.Expressions = p.playbackBase.Expressions
		}
		p.playbackBase, p.playbackBaseSeq = frame, message.Seq
	case "preview", "activate":
		p.playbackBase, p.playbackBaseSeq = frame, 0
	case "discard":
		p.playbackBaseSeq = 0
	}
	if activity.Active != nil {
		p.submitActivity(*activity.Active)
	}
	if presentation != nil {
		p.submitPresentation(*presentation, message.Kind == "activate")
	} else if frame != nil {
		p.SubmitFrame(*frame)
	}
	if action != nil {
		p.submitAction(*action)
	}
	if preparation != nil {
		p.submitPreparation(*preparation)
	}
	if discard != nil {
		p.discardPreparation(*discard)
	}
	p.playbackMu.Unlock()
	return nil
}

func validateStageAction(action stageAction) error {
	if action.Token == "" || len(action.Token) > 128 || action.Operation != "start" && action.Operation != "cancel" ||
		action.Operation == "start" && (!finiteNonnegative(action.DurationMS) || action.DurationMS == 0 || action.DurationMS > 10000) {
		return fmt.Errorf("invalid native pet stage action")
	}
	return nil
}

func validateDescription(frame Frame) error {
	if !validFrameSize(frame.Width, frame.Height) || len(frame.Layers) > 4096 || len(frame.BlinkLayers) > 4096 || len(frame.MouthLayers) > 2 || len(frame.BlinkMouthLayers) > 2 || len(frame.GazeLayers) > 2 || len(frame.Expressions) > 32 {
		return fmt.Errorf("invalid native pet description dimensions or layers")
	}
	if len(frame.Anchors) > 128 || !boundedNumbers(1000000, frame.ContentTop, frame.Motion.X, frame.Motion.Y, frame.Motion.Scale, frame.Motion.Breath, frame.Motion.SquashX, frame.Motion.SquashY) {
		return fmt.Errorf("invalid native pet geometry")
	}
	for _, anchor := range frame.Anchors {
		if !boundedNumbers(1000000, anchor.X, anchor.Y) {
			return fmt.Errorf("invalid native pet anchor")
		}
	}
	if frame.Peek != nil && !boundedNumbers(1000000, frame.Peek.TX, frame.Peek.TY, frame.Peek.PX, frame.Peek.PY, frame.Peek.Angle,
		frame.Peek.Clip.X, frame.Peek.Clip.Y, frame.Peek.Clip.Width, frame.Peek.Clip.Height) {
		return fmt.Errorf("invalid native pet peek geometry")
	}
	if frame.Peek != nil && frame.Peek.NativeEmerge != nil {
		track := frame.Peek.NativeEmerge
		if track.StartAt <= 0 || track.Character != "bunji" && track.Character != "tojiro" && track.Character != "kumade" ||
			track.Side != "left" && track.Side != "right" && track.Side != "bottom" || !boundedNumbers(1000000, track.TargetX, track.TargetY, track.Distance) {
			return fmt.Errorf("invalid native pet edge animation")
		}
	}
	if err := validateAnimation(frame.NativeAnimation, frame.Tracks); err != nil {
		return err
	}
	groups := append([][]Layer{frame.Layers, frame.BlinkLayers}, frame.MouthLayers...)
	groups = append(groups, frame.BlinkMouthLayers...)
	groups = append(groups, frame.GazeLayers...)
	for _, variant := range frame.Expressions {
		if len(variant.MouthLayers) > 2 || len(variant.BlinkMouthLayers) > 2 {
			return fmt.Errorf("invalid native pet expression variants")
		}
		groups = append(groups, variant.Layers, variant.BlinkLayers, variant.SpeakingLayers, variant.SpeakingBlinkLayers)
		groups = append(groups, variant.MouthLayers...)
		groups = append(groups, variant.BlinkMouthLayers...)
	}
	total := 0
	for _, layers := range groups {
		if len(layers) > 4096 {
			return fmt.Errorf("too many native pet variant layers")
		}
		total += len(layers)
		if total > 65536 {
			return fmt.Errorf("too many native pet candidate layers")
		}
		for _, layer := range layers {
			if len(layer.Frames) > 64 || len(layer.Frames) > 1 && (layer.FPS < 1 || layer.FPS > 24 || math.Trunc(layer.FPS) != layer.FPS) {
				return fmt.Errorf("invalid native pet frame sequence")
			}
			if len(layer.Path) > 32768 || !boundedNumbers(1000000, layer.X, layer.Y, layer.Width, layer.Height, layer.Scale, layer.Rotation, layer.FPS) ||
				layer.Opacity != nil && (!finiteNonnegative(*layer.Opacity) || *layer.Opacity > 1) {
				return fmt.Errorf("invalid native pet layer geometry")
			}
			if effect := layer.Effect; effect != nil && (!finiteNonnegative(effect.FaceUntil) || !finiteNonnegative(effect.ActivityUntil) ||
				!finiteNonnegative(effect.SuppressFaceUntil) || !boundedNumbers(1e14, effect.FaceUntil, effect.ActivityUntil, effect.SuppressFaceUntil)) {
				return fmt.Errorf("invalid native pet effect timing")
			}
		}
	}
	return nil
}

func validateAnimation(animation *NativeAnimation, tracks []NumericTrack) error {
	if animation != nil {
		if !boundedNumbers(1000000, animation.Speed, animation.Edge.X, animation.Edge.Y, animation.Energy) ||
			!finiteNonnegative(animation.Mouth.Elapsed) || animation.Mouth.Elapsed > 86400000 ||
			!finiteNonnegative(animation.SilentHoldMS) || animation.SilentHoldMS > 60000 {
			return fmt.Errorf("invalid native pet animation state")
		}
		if expression := animation.Expression; expression != nil {
			if len(expression.Segments) > 2048 || expression.Offset < 0 || expression.Seq < -1 ||
				!finiteNonnegative(expression.Elapsed) || expression.Elapsed > 86400000 || !finiteNonnegative(expression.MinimumMS) || expression.MinimumMS > 86400000 {
				return fmt.Errorf("invalid native pet expression timing")
			}
			cursor := 0
			for _, segment := range expression.Segments {
				if segment.Start != cursor || segment.End <= cursor || segment.Emotion == "" || len(segment.Emotion) > 128 {
					return fmt.Errorf("invalid native pet expression segment")
				}
				cursor = segment.End
			}
		}
	}
	return validateTracks(tracks)
}

func boundedNumbers(limit float64, values ...float64) bool {
	for _, value := range values {
		if math.IsNaN(value) || math.IsInf(value, 0) || math.Abs(value) > limit {
			return false
		}
	}
	return true
}
