import type { SpeechLine, SpeechPhase, SpeechProgress, SpeechSegment } from '../speech-model';

type ExpressionRules = {
  infer(text: string): string;
  valid(emotion: string): string;
  readingTime(text: string): number;
};
type Sentence = { text: string; start: number; end: number };
type SentenceRules = { split(text: string, breaks: number[]): Sentence[] };
export type PlaybackApi = ReturnType<typeof createSpeechPlayback>;

function createSpeechPlayback(expressions: ExpressionRules, sentenceRules: SentenceRules) {
  const graphemes = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
  const sentences = new Intl.Segmenter('zh-CN', { granularity: 'sentence' });
  class Clock {
    readonly line: SpeechLine;
    readonly text: string;
    readonly spoken: string;
    readonly glyphs: Intl.SegmentData[];
    readonly stages: SpeechSegment[] = [];
    readonly baseOffset: number;
    readonly lastStart: number;
    stage: SpeechSegment | null = null;
    stageStarted: number | null = null;
    lastEntered: number | null = null;
    continuation: { emotion?: string; activeTime: number } | null;
    readingDuration: number;
    index = 0;
    elapsed = 0;
    revealElapsed = 0;
    seq = 0;
    paused = false;
    ended = false;
    nextGlyphAt = 30;
    skipped = false;

    constructor(line: SpeechLine, previous: Clock | null = null) {
      this.line = line;
      this.text = String(line.text || '');
      this.spoken = String(line.spokenText ?? this.text);
      this.glyphs = [...graphemes.segment(this.text)];
      this.baseOffset = line.offset || 0;
      const items =
        line.presentation ??
        [...sentences.segment(this.spoken)].map(({ index, segment }) => ({
          start: this.baseOffset + index,
          end: this.baseOffset + index + segment.length,
          emotion: expressions.infer(segment),
        }));
      for (const s of items) {
        const start = Math.max(0, s.start - this.baseOffset),
          end = Math.min(this.spoken.length, s.end - this.baseOffset);
        if (end <= start) continue;
        const previous = this.stages.at(-1);
        if (previous && previous.end === start && previous.emotion === s.emotion) previous.end = end;
        else this.stages.push({ start, end, emotion: expressions.valid(s.emotion) });
      }
      this.continuation =
        previous &&
        line.id != null &&
        previous.line.id === line.id &&
        this.baseOffset >= previous.baseOffset + previous.spoken.length
          ? {
              emotion: previous.stage?.emotion,
              activeTime: previous.elapsed - (previous.stageStarted ?? previous.elapsed),
            }
          : null;
      const last = [...sentences.segment(this.spoken)].filter((s) => s.segment.trim()).at(-1);
      this.lastStart = last?.index || 0;
      this.readingDuration = expressions.readingTime(last?.segment || this.spoken);
    }
    get visible() {
      return this.index ? this.glyphs[this.index - 1].index + this.glyphs[this.index - 1].segment.length : 0;
    }
    get textComplete() {
      return this.index >= this.glyphs.length;
    }
    get offset() {
      return Math.min(this.visible, this.spoken.length);
    }
    get remainingHold() {
      if (this.line.expressionPolicy?.holdText === false) return 0;
      return this.stage && this.stage.emotion !== 'neutral' && this.stageStarted !== null
        ? Math.max(0, 800 - (this.elapsed - this.stageStarted))
        : 0;
    }
    get holding() {
      return !this.skipped && !!this.stage && this.offset >= this.stage.end && this.remainingHold > 0;
    }
    get speaking() {
      return !this.paused && !this.ended && !this.holding && this.offset > 0 && this.visible < this.spoken.length;
    }
    get displayText() {
      return this.text.slice(0, this.visible);
    }
    enterLast() {
      if (this.lastEntered === null && this.offset > this.lastStart) this.lastEntered = this.elapsed;
    }
    advance(ms: number) {
      if (this.paused || this.ended) return;
      const target = this.elapsed + Math.max(0, Math.min(100, ms));
      while (!this.textComplete) {
        const wait = this.holding ? this.stageStarted + 800 : 0;
        const due = Math.max(this.nextGlyphAt, wait);
        if (due > target) break;
        this.elapsed = due;
        this.index++;
        this.revealElapsed = this.index * 30;
        this.nextGlyphAt = due + 30;
        const stage = this.stages.find((s) => this.offset > s.start && this.offset <= s.end);
        if (stage !== this.stage) {
          this.stage = stage;
          // A stage starts when this frame can paint it, not at an unseen intermediate tick.
          const continued = this.continuation && this.continuation.emotion === stage?.emotion;
          this.stageStarted = target - (continued ? this.continuation.activeTime : 0);
          this.continuation = null;
        }
        if (this.lastEntered === null && this.offset > this.lastStart) this.lastEntered = target;
      }
      this.elapsed = target;
      if (
        this.textComplete &&
        !this.holding &&
        this.lastEntered !== null &&
        this.elapsed - this.lastEntered >= this.readingDuration
      )
        this.ended = true;
    }
    finish() {
      if (this.ended) return;
      this.index = this.glyphs.length;
      this.revealElapsed = this.index * 30;
      this.skipped = true;
      this.stage = this.stages.at(-1);
      this.stageStarted = this.elapsed;
      this.enterLast();
    }
    packet(phase: SpeechPhase): SpeechProgress {
      return {
        id: this.line.id,
        version: this.line.playbackVersion || 1,
        seq: ++this.seq,
        phase,
        elapsed: this.elapsed,
        offset: this.baseOffset + this.offset,
        speaking: this.speaking,
      };
    }
  }
  class ReplyClock {
    readonly line: SpeechLine;
    readonly sentences: Sentence[];
    readonly suffix: string;
    page = 0;
    seq = 0;
    priorElapsed = 0;
    current: Clock;

    constructor(line: SpeechLine) {
      this.line = line;
      const spoken = String(line.spokenText ?? line.text ?? '');
      const events =
        line.appearanceEvents || line.appearanceEvent?.events || (line.appearanceEvent ? [line.appearanceEvent] : []);
      this.sentences = sentenceRules.split(
        spoken,
        events.map((event) => event.offset),
      );
      if (!this.sentences.length) this.sentences = [{ text: spoken, start: 0, end: spoken.length }];
      this.suffix =
        line.spokenText != null && String(line.text).startsWith(spoken) ? String(line.text).slice(spoken.length) : '';
      this.open();
    }
    open(previous: Clock | null = null) {
      const s = this.sentences[this.page],
        suffix = this.hasNext ? '' : this.suffix;
      this.current = new Clock({ ...this.line, text: s.text + suffix, spokenText: s.text, offset: s.start }, previous);
      // Intermediate sentences need a short reading beat, not the final-card timeout.
      if (this.hasNext) {
        const length = this.current.glyphs.length;
        this.current.readingDuration = Math.max(length * 30 + 500, Math.min(2600, Math.max(1000, 450 + length * 95)));
      }
    }
    get hasNext() {
      return this.page + 1 < this.sentences.length;
    }
    next() {
      if (!this.hasNext) return false;
      const previous = this.current;
      this.priorElapsed += previous.elapsed;
      this.page++;
      this.open(previous);
      return true;
    }
    get pages() {
      return this.sentences.map((s) => s.text);
    }
    get elapsed() {
      return this.priorElapsed + this.current.elapsed;
    }
    get offset() {
      return this.current.baseOffset + this.current.offset;
    }
    get visible() {
      return this.current.visible;
    }
    get displayText() {
      return this.current.displayText;
    }
    get textComplete() {
      return this.current.textComplete;
    }
    get speaking() {
      return this.current.speaking;
    }
    get holding() {
      return this.current.holding;
    }
    get stageStarted() {
      return this.current.stageStarted === null ? null : this.priorElapsed + this.current.stageStarted;
    }
    get remainingHold() {
      return this.current.remainingHold;
    }
    get ended() {
      return this.current.ended;
    }
    set ended(value) {
      this.current.ended = value;
    }
    get paused() {
      return this.current.paused;
    }
    set paused(value) {
      this.current.paused = value;
    }
    advance(ms: number) {
      this.current.advance(ms);
    }
    finish() {
      this.current.finish();
    }
    packet(phase: SpeechPhase): SpeechProgress {
      return {
        id: this.line.id,
        version: this.line.playbackVersion || 1,
        seq: ++this.seq,
        phase,
        elapsed: this.elapsed,
        offset: this.offset,
        speaking: this.speaking,
      };
    }
  }
  return { Clock, ReplyClock, readingTime: expressions.readingTime };
}

if (typeof module === 'object' && module.exports) {
  module.exports = createSpeechPlayback(require('./expression.js'), require('./sentence-output.js'));
} else {
  const host = globalThis as typeof globalThis & { DesketExpression: ExpressionRules; DesketSentences: SentenceRules };
  Reflect.set(host, 'DesketPlayback', createSpeechPlayback(host.DesketExpression, host.DesketSentences));
}
