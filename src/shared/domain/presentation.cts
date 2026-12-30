// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./expression.js'), require('./playback.js'));
  else root.DesketPresentation = factory(root.DesketExpression, root.DesketPlayback);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (E, B) {
  const { tails, sweats, segments } = E;
  const validate = (text, items) => E.validate(text, items, E.boundaries);
  class Player {
    constructor({ policy = null } = {}) {
      this.policy = policy;
      this.face = new E.Player({ policy });
      this.line = null;
      this.index = -1;
      this.elapsed = 0;
      this.last = null;
      this.revision = 0;
    }
    start(line, now = 0) {
      this.face.stop();
      this.line = {
        id: line.id,
        text: String(line.spokenText ?? line.text ?? ''),
        expressionPolicy: line.expressionPolicy || this.policy,
        expressionPriority: line.expressionPriority,
      };
      this.sentences = segments(this.line.text);
      this.items = this.sentences;
      if (line.presentation)
        try {
          this.items = validate(this.line.text, line.presentation);
        } catch {}
      this.index = -1;
      this.elapsed = 0;
      this.last = now;
      this.revision = 0;
      this.late = false;
      this.clock = null;
      this.completed = !this.sentences.length;
    }
    patch(id, items, revision = 1) {
      if (id !== this.line?.id || revision <= this.revision || this.done) return false;
      let next;
      try {
        next = validate(this.line.text, items);
      } catch {
        return false;
      }
      if (
        next.length !== this.items.length ||
        next.some((s, i) => s.start !== this.items[i].start || s.end !== this.items[i].end)
      )
        return false;
      this.items = next;
      this.revision = revision;
      this.face.patch(id, next, revision + 1);
      if (this.clock) {
        this.clock.stages = new B.Clock({ ...this.clock.line, presentation: next }).stages;
        this.clock.stage = this.clock.stages.find((s) => this.clock.offset > s.start && this.clock.offset <= s.end);
      }
      return true;
    }
    duration(s) {
      return E.readingTime(this.line.text.slice(s.start, s.end));
    }
    get done() {
      return !this.line || this.completed;
    }
    sample(now, active = true) {
      if (!this.line) return this.face.sample(now);
      const dt = this.last !== null && active ? Math.max(0, Math.min(100, now - this.last)) : 0;
      this.last = now;
      let i = this.index < 0 ? 0 : this.index;
      const previous = this.clock;
      if (this.clock?.ended) {
        i++;
        this.clock = null;
      }
      if (i >= this.sentences.length || this.completed) {
        this.completed = true;
        this.face.stop();
        return { ...this.face.sample(now), done: true, segment: null };
      }
      const s = this.sentences[i];
      if (i !== this.index) {
        this.clock = new B.Clock(
          {
            ...this.line,
            text: this.line.text.slice(s.start, s.end),
            presentation: this.items,
            offset: s.start,
            playbackVersion: i + 1,
          },
          previous,
        );
        this.face.prepare({
          ...this.line,
          text: this.clock.text,
          fullText: this.line.text,
          presentation: this.items,
          playbackVersion: i + 1,
          source: 'chat',
        });
        this.index = i;
      }
      this.clock.paused = !active || this.late;
      this.clock.advance(dt);
      if (!this.clock.paused) this.elapsed += dt;
      this.face.progress(this.clock.packet(active ? 'play' : 'pause'));
      const segment = this.items.find(
        (item) =>
          this.clock.baseOffset + Math.max(0, this.clock.offset - 1) >= item.start &&
          this.clock.baseOffset + Math.max(0, this.clock.offset - 1) < item.end,
      );
      return { ...this.face.sample(now), done: false, segment, index: i, segmentElapsed: this.clock.elapsed };
    }
  }
  return { segments, validate, Player, tails, sweats };
});
