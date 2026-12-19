import type { SpeechLine, SpeechPhase, SpeechProgress, SpeechSegment, DesktopReaction, VoiceSettings } from '../src/renderer/shared/speech-model';

interface ReplyClock {
  page: number; pages: string[]; current: { baseOffset: number; text: string };
  offset: number; elapsed: number; visible: number; speaking: boolean; holding: boolean;
  displayText: string; paused: boolean; ended: boolean; hasNext: boolean; textComplete: boolean;
  next(): boolean; advance(ms: number): void; finish(): void; packet(phase: SpeechPhase): SpeechProgress;
}
type VoiceCue = { rate: number; gain: number };
interface Rhythm {
  configure(settings: Partial<VoiceSettings>): void; start(line: SpeechLine): void;
  progress(packet: SpeechProgress, now: number): VoiceCue | null;
  hug(event: DesktopReaction, now: number): VoiceCue | null;
}

type Line = SpeechLine & {
  system?: boolean;
  kind?: string;
  interactionOwner?: string;
  appearanceFailure?: { sessionId: string; revision: number };
  reminderAcknowledged?: boolean;
};
type State = {
  lastSpeech?: Line;
  composerOpen?: boolean;
  interactionOwner?: string;
  desktopAppearance?: { id: string; revision: number };
  appearanceDiagnostic?: unknown;
  settings?: Record<string, unknown>;
};

// The native bubble shares the renderer's playback clock and voice rhythm.
export class NativeSpeech {
  private line?: Line;
  private clock?: ReplyClock;
  private state: State = {};
  private active = false;
  private visible = false;
  private hover = false;
  private ended = false;
  private completed = false;
  private closing = false;
  private failed = false;
  private disposed = false;
  private gating = false;
  private generation = 0;
  private gated = new Set<string>();
  private lastPacket?: SpeechProgress;
  private last = 0;
  private linger = 0;
  private lastPaint = '';
  private timer?: ReturnType<typeof setTimeout>;
  private rhythm: Rhythm;

  constructor(private playback: { ReplyClock: new (line: SpeechLine) => ReplyClock }, voice: { Rhythm: new () => Rhythm },
    private emit: (channel: string, value?: unknown) => void,
    private invoke: (channel: string, value: unknown) => Promise<unknown>,
    private paint: (channel: string, value: unknown) => void) {
    this.rhythm = new voice.Rhythm();
  }

  update(channel: string, value: any) {
    if (this.disposed) return;
    if (channel === 'state:update') {
      this.state = value || {};
      this.rhythm.configure(this.state.settings || {});
      if (
        this.line &&
        (!this.state.lastSpeech ||
          (this.line.interactionOwner && this.line.interactionOwner !== this.state.interactionOwner) ||
          (this.line.appearanceFailure &&
            this.state.desktopAppearance &&
            this.line.appearanceFailure.sessionId === this.state.desktopAppearance.id &&
            this.state.desktopAppearance.revision > this.line.appearanceFailure.revision &&
            !this.state.appearanceDiagnostic))
      ) {
        this.clear();
      }
    } else if (channel === 'pet:speech') {
      if (!value?.text || value.system || value.kind === 'system' || value.id === this.line?.id) return;
      this.clear();
      this.line = value;
      this.clock = new this.playback.ReplyClock(value);
      this.rhythm.start(value);
      this.closing = this.ended = this.failed = false;
      this.phase('prepare');
      this.paintText();
    } else if (channel === 'pet:activity') this.active = !!value?.active;
    else if (channel === 'speech:read-through') this.action('complete');
    else if (channel === 'pet:presentation' && this.line && this.line.id === value?.id) this.line.presentation = value.segments as SpeechSegment[];
    else if (channel === 'desktop:interaction' && value && this.line && value.id === this.line.id) {
      if (this.active && this.visible) {
        this.paint('native-speech:shake', {
          id: value.id,
          type: value.type || '',
          start: value.start || 0,
          duration: value.duration || 0,
        });
      }
      if (this.running()) {
        const cue = this.rhythm.hug(value, Date.now());
        if (cue) this.paint('native-speech:voice', cue);
      }
    }
    this.activity();
  }

  setVisible(visible: boolean) { this.visible = visible; this.activity(); }
  private locked() { return this.line?.source === 'pose-repeat-easter-egg' && !this.ended; }
  private running() { return this.active && this.visible && (!this.hover || this.locked()) && !this.closing && !this.gating && !this.disposed; }
  private activity() {
    if (!this.clock) return;
    const paused = !this.running();
    if (this.clock.paused !== paused) {
      this.clock.paused = paused;
      if (!this.gating && !this.closing) {
        if (paused) this.phase('pause'); else void this.present('resume');
      }
      this.last = 0;
    }
    if (paused) {
      clearTimeout(this.timer); this.timer = undefined;
      this.paint('native-speech:stop', null);
    } else this.schedule();
  }

  action(action: string, value?: unknown) {
    if (action === 'hover') {
      const next = value === true && !this.locked();
      if (this.hover !== next) {
        this.hover = next;
        this.emit('speech:hover', this.hover);
        this.activity();
      }
      return;
    }
    if (!this.line || this.locked()) return;
    if (action === 'close') { this.close(); return; }
    if (!this.clock || this.gating) return;
    if (this.closing) { this.close(); return; }
    if (action === 'complete' || !this.clock.textComplete) {
      this.clock.finish(); this.completed = true; void this.present('complete', true);
    } else if (this.clock.next()) {
      this.ended = this.completed = false; this.linger = 0;
      this.clock.advance(30); void this.present('play', true);
    } else this.close();
    this.activity();
  }

  private phase(phase: SpeechPhase, hold = false) {
    if (!this.clock) return;
    if (phase === 'play' && this.lastPacket?.offset === this.clock.offset &&
      this.lastPacket.speaking === this.clock.speaking && this.clock.elapsed - this.lastPacket.elapsed < 80) return;
    const packet = this.clock.packet(phase);
    if (hold) { packet.offset = this.lastPacket?.offset || 0; packet.elapsed = this.lastPacket?.elapsed || 0; packet.speaking = false; }
    this.lastPacket = packet;
    this.emit('speech:page', packet);
    const cue = this.rhythm.progress(packet, Date.now());
    if (cue && this.running()) this.paint('native-speech:voice', cue);
  }

  private async present(phase: SpeechPhase, manual = false) {
    const clock = this.clock, line = this.line;
    if (!clock || !line || this.gating || this.closing) return;
    const events = line.appearanceEvents || line.appearanceEvent?.events || (line.appearanceEvent ? [line.appearanceEvent] : []);
    const due = events.filter(event => !this.gated.has(event.id) && (event.offset < clock.offset ||
      event.offset === clock.offset && (!clock.hasNext || !clock.textComplete || clock.current.baseOffset === event.offset)));
    if (due.length) {
      const generation = this.generation;
      this.gating = true; this.phase('pause', true); this.activity();
      let ok = false;
      try { ok = await this.invoke('speech:gate', { id: line.id, offset: clock.offset }) === true; } catch {}
      if (generation !== this.generation || this.disposed || this.clock !== clock || this.line !== line || this.closing) return;
      this.gating = false;
      this.last = 0;
      if (!ok) {
        this.closing = true;
        this.failed = true;
        clock.ended = true;
        this.phase('close');
        this.paintText();
        return;
      }
      for (const event of due) this.gated.add(event.id);
      this.activity();
    }
    if (!this.running() && !(manual && this.active && this.visible)) return;
    this.paintText(); this.phase(phase);
    if (['important-event', 'proactive'].includes(line.source || '') && !line.reminderAcknowledged && clock.offset > 0) {
      line.reminderAcknowledged = true; this.emit('reminder:shown', line.id);
    }
  }

  private paintText() {
    const value = this.failed
      ? { id: this.line?.id || '', text: '', layoutText: '', page: 0, pages: 0, locked: false, failed: true }
      : {
          id: this.line?.id || '',
          text: this.clock?.displayText || '',
          layoutText: this.clock?.current.text || '',
          page: this.clock?.page || 0,
          pages: this.clock?.pages.length || 0,
          locked: this.locked(),
          failed: false,
        };
    const key = JSON.stringify(value);
    if (key !== this.lastPaint) { this.lastPaint = key; this.paint('native-speech:text', value); }
  }
  private schedule() {
    if (this.timer || !this.running() || this.ended && (this.line?.source === 'chat' || this.state.composerOpen)) return;
    this.timer = setTimeout(() => {
      this.timer = undefined; this.tick(Date.now()); this.schedule();
    }, 30);
    this.timer.unref?.();
  }
  tick(now: number) {
    const clock = this.clock;
    if (!clock || !this.running()) return;
    const dt = this.last ? Math.min(100, Math.max(0, now - this.last)) : 0;
    this.last = now;
    const before = clock.visible, wasSpeaking = clock.speaking;
    clock.advance(dt);
    if (clock.ended) {
      if (clock.hasNext) {
        clock.next(); this.completed = false; clock.advance(30); void this.present('play');
      } else {
        if (!this.ended) { this.ended = true; this.phase('end'); this.paintText(); }
        if (!this.state.composerOpen && this.line?.source !== 'chat') {
          this.linger += dt; if (this.linger >= 6500) this.close();
        }
      }
    } else if (clock.textComplete) {
      if (!this.completed) {
        this.completed = true;
        void this.present('complete');
      } else void this.present('play');
    } else if (clock.visible !== before || clock.speaking !== wasSpeaking || clock.holding) {
      void this.present('play');
    }
  }
  private close() {
    if (!this.line || this.locked()) return;
    const id = this.line.id;
    if (!this.closing) {
      this.generation++; this.gating = false;
      this.closing = true;
      if (this.clock) {
        this.clock.ended = true;
        this.phase('close');
      }
    }
    this.paint('native-speech:shake', null);
    this.emit('speech:close', id);
    this.activity();
  }
  private clear() {
    this.generation++; clearTimeout(this.timer); this.timer = undefined;
    if (this.clock && !this.closing && !this.ended) {
      this.clock.ended = true;
      this.phase('close');
    }
    const wasHover = this.hover;
    this.line = undefined; this.clock = undefined; this.lastPacket = undefined;
    this.gated.clear(); this.gating = this.hover = this.failed = false; this.last = this.linger = 0;
    this.completed = this.ended = this.closing = false;
    if (wasHover) this.emit('speech:hover', false);
    this.paint('native-speech:stop', null);
    this.paint('native-speech:shake', null);
    this.paintText();
  }
  dispose() { this.clear(); this.disposed = true; }
}
