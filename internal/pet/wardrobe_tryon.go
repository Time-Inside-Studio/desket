package pet

import (
	"image"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

func (p *Window) BeginWardrobePreview(renderer *WardrobeRenderer, frame Frame, crop image.Rectangle) {
	mygo.RunOnMain(func() {
		if p.native.IsDestroyed() || !p.native.IsVisible() || p.native.IsMinimized() || p.hidden || p.cover || p.effectivePeek() != nil {
			return
		}
		p.wardrobeGeneration++
		generation := p.wardrobeGeneration
		p.wardrobeHolding = true
		p.wardrobeImage = nil
		p.wardrobeBitmap = nil
		width, height := min(1024, max(1, p.width)), min(1024, max(1, p.height))
		go func() {
			picture, err := renderer.Render(frame, width, height, crop)
			mygo.RunOnMain(func() {
				if err != nil || p.native.IsDestroyed() || !p.native.IsVisible() || !p.wardrobeHolding || generation != p.wardrobeGeneration || frame.AssetRevision != p.frame.AssetRevision || frame.AllowRestricted && !p.frame.AllowRestricted {
					return
				}
				p.wardrobeImage = picture
				p.wardrobeBitmap = ui.NewBitmap(picture)
				p.native.Invalidate()
			})
		}()
	})
}

func (p *Window) EndWardrobePreview() {
	mygo.RunOnMain(p.endWardrobePreview)
}

func (p *Window) endWardrobePreview() {
	p.wardrobeGeneration++
	p.wardrobeHolding = false
	p.wardrobeImage = nil
	p.wardrobeBitmap = nil
	if p.native != nil && !p.native.IsDestroyed() {
		p.native.Invalidate()
	}
}
