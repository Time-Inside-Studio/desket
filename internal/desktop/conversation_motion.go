package desktop

import (
	"math"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
)

const conversationDuration = 170 * time.Millisecond

type conversationMotion struct {
	from, to mygo.Rectangle
	start    time.Time
}

// Measure wrapping at the destination so intermediate widths never request
// another resize. Controls still use the current viewport for hit testing.
func (p *Conversation) layoutWidth(current float32) float32 {
	if p.motion != nil {
		return float32(p.motion.to.Width)
	}
	return current
}

func (m *conversationMotion) at(elapsed time.Duration) mygo.Rectangle {
	t := float64(ui.EaseOut(min(1, max(0, float32(elapsed)/float32(conversationDuration)))))
	mix := func(a, b int) int { return a + int(math.Round(float64(b-a)*t)) }
	return mygo.Rectangle{
		X: mix(m.from.X, m.to.X), Y: mix(m.from.Y, m.to.Y),
		Width: mix(m.from.Width, m.to.Width), Height: mix(m.from.Height, m.to.Height),
	}
}

// Start each resize at the visible rectangle. Pure moves follow the pet immediately.
func (p *Conversation) setBounds(to mygo.Rectangle) {
	if p.motion != nil && p.motion.to == to {
		return
	}
	from := p.window.ContentBounds()
	p.motion = nil
	if p.reduceMotion || !p.window.IsVisible() || (from.Width == to.Width && from.Height == to.Height) {
		p.window.SetContentBounds(to)
		return
	}
	m := &conversationMotion{from: from, to: to, start: time.Now()}
	p.motion = m
	var tick func()
	tick = func() {
		mygo.RunOnMain(func() {
			if p.motion != m || p.window.IsDestroyed() {
				return
			}
			elapsed := time.Since(m.start)
			if elapsed >= conversationDuration || p.reduceMotion {
				p.motion = nil
				p.window.SetContentBounds(to)
				return
			}
			p.window.SetContentBounds(m.at(elapsed))
			time.AfterFunc(15*time.Millisecond, tick)
		})
	}
	time.AfterFunc(time.Millisecond, tick)
}
