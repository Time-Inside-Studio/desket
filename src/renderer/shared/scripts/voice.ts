import type { DesktopReaction, SpeechLine, SpeechProgress, VoiceSettings } from '../speech-model';

type VoiceCue = { rate: number; gain: number; kind: 'speech' | 'hug'; emotion: string };
type VoiceOptions = { url?: string; onError?: (message: string) => void };
type VoiceHost = typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
  desket: {
    characterPack(): Promise<{ presentation: { voice?: string } }>;
    characterAsset(file: string): string;
  };
  desketI18n?: Window['desketI18n'];
};
export type VoiceApi = ReturnType<typeof createSpeechVoice>;

function createSpeechVoice(host: VoiceHost) {
  const tones: Record<string, [number, number]> = {
    neutral: [1, 1],
    amused: [1.07, 1],
    comic: [1.1, 0.9],
    surprised: [1.13, 1],
    puzzled: [1.02, 0.9],
    shy: [0.96, 0.8],
    flushed: [0.96, 0.8],
    concern: [0.96, 0.85],
    tired: [0.92, 0.75],
    displeased: [0.94, 0.9],
    angry: [0.96, 1],
    crying: [0.94, 0.75],
    comicCry: [1.03, 0.8],
  };
  class Rhythm {
    settings: VoiceSettings = { voiceSound: true, voiceVolume: 45 };
    line: SpeechLine | null = null;
    offset = 0;
    last = -Infinity;
    single = false;
    hugToken: number | null = null;

    configure(settings: Partial<VoiceSettings>) {
      this.settings = { ...this.settings, ...settings };
    }
    start(line: SpeechLine | null) {
      this.line = line;
      this.offset = line?.offset || 0;
      this.last = -Infinity;
      this.single = false;
      this.hugToken = null;
    }
    get enabled() {
      return (
        this.settings.voiceSound &&
        this.settings.voiceVolume > 0 &&
        !this.settings.focusMode &&
        !this.settings.clickThrough
      );
    }
    progress(packet: SpeechProgress, now: number): VoiceCue | null {
      if (!this.line || packet.id !== this.line.id || packet.version !== (this.line.playbackVersion || 1)) return null;
      const before = this.offset;
      this.offset = Math.max(before, packet.offset || 0);
      if (!this.enabled || !packet.speaking || !['play', 'resume'].includes(packet.phase) || this.offset <= before)
        return null;
      if (this.line.source === 'desktop-hug') return null;
      const text = String(this.line.fullText ?? this.line.spokenText ?? this.line.text ?? '');
      if (!/[\p{L}\p{N}]/u.test(text.slice(before, this.offset))) return null;
      if (['desktop-voice', 'desktop-hug'].includes(this.line.source) && this.single) return null;
      const emotion =
        this.line.presentation?.find((s) => this.offset > s.start && this.offset <= s.end)?.emotion ||
        this.line.face?.reaction ||
        this.line.emotion ||
        'neutral';
      const [rate, gain] = Object.hasOwn(tones, emotion) ? tones[emotion] : tones.neutral;
      if (now - this.last < Math.max(370, (0.332 / rate) * 1000 + 35)) return null;
      this.last = now;
      this.single = true;
      return { rate, gain: (gain * this.settings.voiceVolume) / 100, kind: 'speech', emotion };
    }
    hug(event: DesktopReaction, now: number): VoiceCue | null {
      if (
        !this.enabled ||
        !event ||
        event.type !== 'hug' ||
        event.id !== this.line?.id ||
        event.token === this.hugToken ||
        now < event.start ||
        now >= event.start + event.duration
      )
        return null;
      this.hugToken = event.token;
      this.last = now;
      this.single = true;
      return { rate: 0.96, gain: (0.8 * this.settings.voiceVolume) / 100, kind: 'hug', emotion: 'amused' };
    }
  }
  class Player {
    readonly rhythm = new Rhythm();
    readonly onError: (message: string) => void;
    readonly stats: Record<'played' | 'speech' | 'hug', number> & { last?: VoiceCue } = {
      played: 0,
      speech: 0,
      hug: 0,
    };
    buffer: AudioBuffer | null = null;
    context: AudioContext | null = null;
    node: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
    loading: Promise<boolean> | null = null;
    error = '';
    url: string | null;

    constructor({ url = null, onError = () => {} }: VoiceOptions = {}) {
      this.onError = onError;
      this.url = url;
    }
    async load() {
      if (this.loading) return this.loading;
      this.loading = (async () => {
        this.context = new (host.AudioContext || host.webkitAudioContext)();
        if (!this.url) {
          const pack = await host.desket.characterPack();
          if (!pack.presentation.voice) return false;
          this.url = host.desket.characterAsset(pack.presentation.voice);
        }
        const response = await fetch(this.url);
        if (!response.ok) throw Error('Voice asset unavailable');
        this.buffer = await this.context.decodeAudioData(await response.arrayBuffer());
        return true;
      })().catch(() => {
        this.error =
          host.desketI18n?.t(($) => $['core-toolbar-voice-failed']) || '角色短语音未能加载，请检查音效文件。';
        this.onError(this.error);
        return false;
      });
      return this.loading;
    }
    configure(settings: Partial<VoiceSettings>) {
      this.rhythm.configure(settings);
      if (!this.rhythm.enabled) this.stop();
    }
    start(line: SpeechLine) {
      this.stop();
      this.rhythm.start(line);
    }
    progress(packet: SpeechProgress, now = performance.now()) {
      if (['pause', 'close', 'end', 'prepare'].includes(packet.phase)) this.stop();
      // A late decode or resumed audio device never replays an old syllable.
      const cue = this.rhythm.progress(packet, now);
      if (cue) this.play(cue);
    }
    hug(event: DesktopReaction, now = Date.now()) {
      const cue = this.rhythm.hug(event, now);
      if (cue) {
        this.rhythm.last = performance.now();
        this.play(cue, true);
      }
    }
    play(cue: VoiceCue, replace = false) {
      const context = this.context;
      if (!this.buffer || !context || !this.rhythm.enabled) return false;
      if (context.state !== 'running') {
        void context.resume().catch(() => {});
        return false;
      }
      if (this.node && !replace) return false;
      this.stop();
      const source = context.createBufferSource(),
        gain = context.createGain(),
        start = context.currentTime;
      source.buffer = this.buffer;
      source.playbackRate.value = cue.rate;
      const duration = this.buffer.duration / cue.rate;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(cue.gain, start + 0.008);
      gain.gain.setValueAtTime(cue.gain, start + Math.max(0.009, duration - 0.018));
      gain.gain.linearRampToValueAtTime(0, start + duration);
      source.connect(gain);
      gain.connect(context.destination);
      const node = { source, gain };
      this.node = node;
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (this.node === node) this.node = null;
      };
      source.start();
      this.stats.played++;
      this.stats[cue.kind]++;
      this.stats.last = cue;
      return true;
    }
    stop() {
      if (!this.node) return;
      const { source, gain } = this.node;
      this.node = null;
      const at = this.context.currentTime;
      gain.gain.cancelScheduledValues(at);
      gain.gain.setValueAtTime(gain.gain.value, at);
      gain.gain.linearRampToValueAtTime(0, at + 0.012);
      try {
        source.stop(at + 0.013);
      } catch {}
    }
    dispose() {
      this.stop();
      void this.context?.close().catch(() => {});
    }
  }
  return { Rhythm, Player, tones };
}

if (typeof module === 'object' && module.exports) module.exports = createSpeechVoice(globalThis as VoiceHost);
else Reflect.set(globalThis, 'DesketVoice', createSpeechVoice(globalThis as VoiceHost));
