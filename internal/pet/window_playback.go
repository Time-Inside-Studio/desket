package pet

type playbackUpdate struct {
	frame    Frame
	activity *bool
	action   *stageAction
	prepare  *appearancePreparation
	discard  *appearanceTransaction
	preview  *appearancePreparation
	activate *appearancePreparation
}

const maxPendingFrames = 256

// SubmitFrame preserves transitions while coalescing adjacent snapshots with
// the same playback boundaries. Backpressure preserves control transitions.
func (p *Window) SubmitFrame(frame Frame) {
	p.enqueuePlayback(playbackUpdate{frame: frame})
}

func (p *Window) submitActivity(active bool) {
	p.enqueuePlayback(playbackUpdate{activity: &active})
}

func (p *Window) submitAction(action stageAction) {
	p.enqueuePlayback(playbackUpdate{action: &action})
}

func (p *Window) submitPreparation(preparation appearancePreparation) {
	p.enqueuePlayback(playbackUpdate{prepare: &preparation})
}

func (p *Window) discardPreparation(transaction appearanceTransaction) {
	p.enqueuePlayback(playbackUpdate{discard: &transaction})
}

func (p *Window) submitPresentation(presentation appearancePreparation, activate bool) {
	if activate {
		p.enqueuePlayback(playbackUpdate{activate: &presentation})
	} else {
		p.enqueuePlayback(playbackUpdate{preview: &presentation})
	}
}

func (p *Window) enqueuePlayback(update playbackUpdate) {
	for {
		select {
		case <-p.closed:
			return
		default:
		}
		p.pendingMu.Lock()
		n := len(p.pendingFrames)
		if n > 0 && p.pendingFrames[n-1].activity == nil && update.activity == nil && p.pendingFrames[n-1].action == nil && update.action == nil &&
			p.pendingFrames[n-1].prepare == nil && update.prepare == nil && p.pendingFrames[n-1].discard == nil && update.discard == nil &&
			p.pendingFrames[n-1].preview == nil && update.preview == nil && p.pendingFrames[n-1].activate == nil && update.activate == nil &&
			samePlaybackBoundary(p.pendingFrames[n-1].frame, update.frame) {
			p.pendingFrames[n-1] = update
		} else if n < maxPendingFrames {
			p.pendingFrames = append(p.pendingFrames, update)
		} else {
			p.pendingMu.Unlock()
			select {
			case <-p.closed:
				return
			case <-p.frameSpace:
				continue
			}
		}
		p.pendingMu.Unlock()
		select {
		case p.frameReady <- struct{}{}:
		default:
		}
		return
	}
}

func samePlaybackBoundary(a, b Frame) bool {
	if a.Hidden != b.Hidden || a.Cover != b.Cover || a.HideToken != b.HideToken ||
		a.PoseRevision != b.PoseRevision || a.TransitionKey != b.TransitionKey ||
		a.AssetRevision != b.AssetRevision || a.AllowRestricted != b.AllowRestricted ||
		!sameTracks(a.Tracks, b.Tracks) ||
		(a.Peek == nil) != (b.Peek == nil) || (a.NativeAnimation == nil) != (b.NativeAnimation == nil) {
		return false
	}
	if a.NativeAnimation == nil {
		return true
	}
	x, y := *a.NativeAnimation, *b.NativeAnimation
	if (x.Interaction == nil) != (y.Interaction == nil) || x.Interaction != nil && *x.Interaction != *y.Interaction {
		return false
	}
	x.Interaction, y.Interaction = nil, nil
	return x == y
}
