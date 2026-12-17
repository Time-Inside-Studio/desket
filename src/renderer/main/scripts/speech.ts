import type {
  DesktopReaction,
  SpeechLine,
  SpeechPhase,
  SpeechProgress,
  SpeechSegment,
  VoiceSettings,
} from '../../shared/speech-model';
import type { PlaybackApi } from '../../shared/scripts/playback';
import type { VoiceApi } from '../../shared/scripts/voice';

declare const DesketPlayback: PlaybackApi;
declare const DesketVoice: VoiceApi;

type DesktopLine = SpeechLine & {
  kind?: string;
  system?: boolean;
  interactionOwner?: string;
  appearanceFailure?: { sessionId: string; revision: number };
  reminderAcknowledged?: boolean;
};
type SpeechState = {
  settings: VoiceSettings;
  lastSpeech?: DesktopLine;
  composerOpen: boolean;
  interactionOwner?: string;
  desktopAppearance?: { id: string; revision: number };
  appearanceDiagnostic?: unknown;
};
type SpeechBridge = {
  get(): Promise<SpeechState>;
  onDesktopInteraction?(listener: (event: DesktopReaction) => void): void;
  onUpdate(listener: (state: SpeechState) => void): void;
  onPresentation?(listener: (update: { id: string; segments: SpeechSegment[] }) => void): void;
  onActivity(listener: (activity: { active: boolean }) => void): void;
  onSpeech(listener: (line: DesktopLine) => void): void;
  onSpeechReadThrough?(listener: () => void): void;
  speechGate?(request: { id: string; offset: number }): Promise<boolean>;
  speechPage(packet: SpeechProgress): void;
  speechHover(hover: boolean): void;
  speechClose(id: string): void;
  speechSize(size: { height: number }): void;
  speechReady(): void;
  reminderShown?(id: string): void;
};
type Shake = { x: number; y: number };
type SpeechWindow = typeof window & {
  desket: SpeechBridge;
  DesketDesktopInteraction?: { shake(event: DesktopReaction, now: number): Shake };
  __voice?: InstanceType<VoiceApi['Player']>;
  __speechReady?: boolean;
  __speechState?: () => object;
  __desktopInteraction?: { event: DesktopReaction | null; shake?: Shake | null; time: number };
};

(async () => {
  const host = window as SpeechWindow;
  const api = host.desket;
  const line = document.querySelector<HTMLElement>('#line');
  const card = document.querySelector<HTMLElement>('#card');
  const textNode = document.querySelector<HTMLElement>('#text');
  let state = await api.get();
  let message: DesktopLine | null = null;
  let clock: InstanceType<PlaybackApi['ReplyClock']> | null = null;
  let active = false,
    hover = false,
    last = 0,
    linger = 0,
    completed = false,
    closing = false,
    signature = '',
    generation = 0,
    starts = 0,
    follow = true,
    ended = false,
    gateFailed = false;
  const voice = new DesketVoice.Player();
  voice.configure(state.settings);
  await voice.load();
  host.__voice = voice;
  window.addEventListener('beforeunload', () => voice.dispose());
  await document.fonts.ready;
  const gated = new Set<string>();
  let gating = false,
    gateVersion = 0;
  let sentProgress: SpeechProgress | null = null;
  let desktopEvent: DesktopReaction | null = null;
  let desktopApplied = false;
  function desktopEffect() {
    const now = Date.now();
    if (desktopEvent && (now >= desktopEvent.start + desktopEvent.duration || message?.id !== desktopEvent.id))
      desktopEvent = null;
    if (!desktopEvent && !desktopApplied) return;
    const value =
      desktopEvent && active && !document.hidden && message?.id === desktopEvent.id
        ? host.DesketDesktopInteraction?.shake(desktopEvent, now)
        : null;
    card.style.transform = value ? `translate(${value.x}px,${value.y}px)` : '';
    host.__desktopInteraction = { event: desktopEvent, shake: value, time: now };
    desktopApplied = !!value;
  }
  api.onDesktopInteraction?.((event) => {
    desktopEvent = event;
    desktopEffect();
    if (active && !document.hidden && !hover) voice.hug(event);
  });
  const locked = () => message?.source === 'pose-repeat-easter-egg' && !ended;
  function phase(value: SpeechPhase, holdVisible = false) {
    if (message && clock) {
      // Keep animation time moving during holds without sending duplicate IPC every frame.
      if (
        value === 'play' &&
        sentProgress?.id === message.id &&
        sentProgress.offset === clock.offset &&
        sentProgress.speaking === clock.speaking &&
        clock.elapsed - sentProgress.elapsed < 80
      )
        return;
      if (value === 'play' && clock.seq === 0) starts++;
      const packet = clock.packet(value);
      if (holdVisible) {
        packet.offset = sentProgress?.id === message.id ? sentProgress.offset : 0;
        packet.elapsed = sentProgress?.id === message.id ? sentProgress.elapsed : 0;
        packet.speaking = false;
      }
      sentProgress = packet;
      api.speechPage(packet);
      voice.progress(packet);
    }
  }
  function render() {
    const text = clock?.displayText || '';
    if (textNode.textContent !== text) {
      textNode.textContent = text;
      if (follow) line.scrollTop = line.scrollHeight;
    }
  }
  function renderFailure() {
    textNode.textContent =
      window.desketI18n?.t(($) => $['core-speech-preparation-failed']) || '这次没能完成，先保持原样。';
  }
  function present(value: SpeechPhase) {
    const events =
      message?.appearanceEvents ||
      message?.appearanceEvent?.events ||
      (message?.appearanceEvent ? [message.appearanceEvent] : []);
    const due = events.filter(
      (e) =>
        (e.offset < clock.offset ||
          (e.offset === clock.offset &&
            (!clock.hasNext || !clock.textComplete || clock.current.baseOffset === e.offset))) &&
        !gated.has(e.id),
    );
    if (api.speechGate && due.length) {
      if (gating) return;
      voice.stop();
      phase('pause', true);
      const owner = clock,
        id = message.id,
        version = ++gateVersion;
      gating = true;
      Promise.resolve()
        .then(() => api.speechGate({ id, offset: owner.offset }))
        .catch(() => false)
        .then((ok) => {
          if (clock !== owner || message?.id !== id || closing || version !== gateVersion) return;
          if (!ok) {
            closing = true;
            gateFailed = true;
            clock.ended = true;
            phase('close');
            renderFailure();
            return;
          }
          for (const event of due) gated.add(event.id);
          if (active && !document.hidden && !hover) {
            render();
            phase(value);
          }
        })
        .finally(() => {
          if (version === gateVersion) {
            gating = false;
            last = 0;
          }
        });
      return;
    }
    render();
    phase(value);
    if (
      ['important-event', 'proactive'].includes(message?.source) &&
      !message.reminderAcknowledged &&
      active &&
      !document.hidden &&
      clock.offset > 0
    ) {
      message.reminderAcknowledged = true;
      api.reminderShown?.(message.id);
    }
  }
  function resetPlayback() {
    gateVersion++;
    gating = gateFailed = completed = ended = hover = false;
    gated.clear();
    sentProgress = null;
    linger = last = line.scrollTop = 0;
    follow = true;
  }
  function receive(next: DesktopLine) {
    if (next.system || next.kind === 'system' || !next.text || next.id === message?.id) return;
    resetPlayback();
    message = next;
    voice.start(next);
    clock = new DesketPlayback.ReplyClock(next);
    starts++;
    generation++;
    closing = false;
    render();
    phase('prepare');
    host.__speechReady = true;
  }
  function complete() {
    if (!clock || gating || locked()) return;
    clock.finish();
    completed = true;
    present('complete');
  }
  api.onSpeechReadThrough?.(complete);
  function clear() {
    if (clock) {
      clock.ended = true;
      phase('close');
    }
    resetPlayback();
    voice.stop();
    message = clock = null;
    closing = true;
    api.speechHover(false);
    render();
  }
  function close() {
    if (!message || locked()) return;
    if (!closing) {
      gateVersion++;
      gating = false;
      closing = true;
      if (clock) {
        clock.ended = true;
        phase('close');
      }
    }
    api.speechClose(message.id);
  }
  function nextSentence() {
    if (!clock.next()) return false;
    clock.advance(30);
    completed = false;
    ended = false;
    linger = 0;
    last = 0;
    follow = true;
    line.scrollTop = 0;
    present('play');
    return true;
  }
  function next() {
    if (!message || gating || locked()) return;
    if (closing) {
      close();
      return;
    }
    if (!clock.textComplete) complete();
    else if (!nextSentence()) close();
  }
  line.onclick = (e) => {
    if (
      e.clientX &&
      line.scrollHeight > line.clientHeight &&
      e.clientX >= line.getBoundingClientRect().left + line.clientWidth
    )
      return;
    next();
  };
  line.onscroll = () => {
    follow = line.scrollHeight - line.scrollTop - line.clientHeight < 8;
  };
  line.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if ((e.key === 'Enter' || e.key === ' ') && e.target === line) {
      e.preventDefault();
      next();
    }
  });
  document.body.onpointerenter = () => {
    if (!hover && !locked()) {
      hover = true;
      api.speechHover(true);
      activity();
    }
  };
  document.body.onpointerleave = () => {
    if (hover) {
      hover = false;
      api.speechHover(false);
      activity();
    }
  };
  new ResizeObserver(() => {
    const height = Math.min(240, Math.ceil(card.getBoundingClientRect().height + 6));
    const key = innerWidth + ':' + height;
    if (signature !== key) {
      signature = key;
      api.speechSize({ height });
    }
  }).observe(card);
  api.onUpdate((nextState) => {
    state = nextState;
    voice.configure(state.settings);
    if (
      message &&
      (!state.lastSpeech ||
        (message.interactionOwner && message.interactionOwner !== state.interactionOwner) ||
        (message.appearanceFailure &&
          state.desktopAppearance &&
          message.appearanceFailure.sessionId === state.desktopAppearance.id &&
          state.desktopAppearance.revision > message.appearanceFailure.revision &&
          !state.appearanceDiagnostic))
    )
      clear();
  });
  api.onPresentation?.((update) => {
    if (message?.id === update.id) message.presentation = update.segments;
  });
  api.onSpeech(receive);
  window.desketI18n?.on('languageChanged', () => {
    if (gateFailed) renderFailure();
  });
  function activity() {
    const next = active && !document.hidden && !hover;
    if (!next) voice.stop();
    if (clock) {
      clock.paused = !next;
      if (!gating && !closing) {
        if (next) present('resume');
        else phase('pause');
      }
    }
    last = 0;
  }
  api.onActivity((a) => {
    if (active === a.active) return;
    active = a.active;
    activity();
  });
  document.addEventListener('visibilitychange', activity);
  function tick(now: number) {
    desktopEffect();
    if (active && !document.hidden && !hover && clock && !closing && !gating) {
      const dt = last ? Math.min(100, now - last) : 0;
      last = now;
      const before = clock.visible,
        wasSpeaking = clock.speaking;
      clock.advance(dt);
      if (clock.ended) {
        if (clock.hasNext) nextSentence();
        else {
          if (!ended) {
            ended = true;
            phase('end');
          }
          if (!state.composerOpen && message.source !== 'chat') {
            linger += dt;
            if (linger >= 6500) close();
          }
        }
      } else if (clock.textComplete) {
        if (!completed) {
          completed = true;
          present('complete');
        } else present('play');
      } else if (clock.visible !== before || clock.speaking !== wasSpeaking || clock.holding) present('play');
    }
    requestAnimationFrame(tick);
  }
  if (state.lastSpeech) receive(state.lastSpeech);
  host.__speechState = () => ({
    id: message?.id,
    pages: clock?.pages || [],
    page: clock?.page || 0,
    complete: !!clock?.textComplete,
    text: clock?.displayText || '',
    generation,
    starts,
    hover,
    active,
    ended,
    progress: clock
      ? {
          offset: clock.offset,
          elapsed: clock.elapsed,
          seq: clock.seq,
          holding: clock.holding,
          stageStarted: clock.stageStarted,
          remainingHold: clock.remainingHold,
          speaking: clock.speaking,
        }
      : null,
  });
  api.speechReady();
  requestAnimationFrame(tick);
})();
