// @ts-nocheck — Legacy browser script or shared CommonJS module.
import { profiles, infer } from '../core/expression';
export * from '../core/expression';
const reactions = new Set(['wry', 'awkward', 'comic', 'comicCry']);
function selected(face = {}, settings = {}) {
  const p = profiles[settings.expression];
  if (!p || settings.expression === 'auto' || face.emotion === 'sleep' || face.dialogueActive) return face;
  const frame = String(face.mouth || '').match(/-([12])$/)?.[0] || '';
  return {
    ...face,
    emotion: settings.expression,
    eyes: 'eyes-' + p.eyes,
    mouth: 'mouth-' + p.mouth + frame,
    blush: !!p.blush,
    blushVariant: p.blushVariant,
  };
}
const aliases = { happy: 'amused', sad: 'concern' };
const valid = (x) => (profiles[aliases[x] || x] ? aliases[x] || x : 'neutral');
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
function boundaries(text) {
  return new Set([0, ...[...segmenter.segment(text)].map((s) => s.index + s.segment.length)]);
}
function readingTime(text) {
  return Math.max(4200, 2000 + [...segmenter.segment(String(text))].length * 220);
}
function isBlinking(now, sleeping = false) {
  return !sleeping && now % 5100 > 4950;
}
function breathingScale(now, sleeping = false) {
  return 1 + Math.sin(now / (sleeping ? 900 : 1300)) * 0.0025;
}
const mouthCycle = [0, 1, 0, 2, 0, 0, 1, 0];
function mouthFrame(elapsed) {
  return mouthCycle[Math.floor(Math.max(0, elapsed) / 115) % mouthCycle.length];
}
class Player {
  constructor({ policy = null } = {}) {
    this.policy = policy;
    this.pace = null;
    this.started = -Infinity;
    this.until = -Infinity;
    this.speechEnd = -Infinity;
    this.enter = 'neutral';
    this.settle = 'neutral';
    this.animation = null;
    this.idleSince = null;
  }
  paced(candidate, time, priority = false) {
    const previous = this.pace;
    if (!previous) {
      this.pace = { emotion: candidate, at: time, time, lastElapsed: time };
      this.paceReason = 'initial';
    } else if (candidate === previous.emotion) this.paceReason = 'same-face';
    else if (priority || time - previous.at >= this.policy.minimumMs) {
      this.pace = { ...previous, emotion: candidate, at: time };
      this.paceReason = priority ? 'priority' : 'minimum-reached';
    } else this.paceReason = 'short-candidate-merged';
    return this.pace.emotion;
  }
  start(line = {}, now = 0) {
    const text = String(line.spokenText ?? line.text ?? '');
    this.pace = null;
    this.expressionPriority = line.expressionPriority || null;
    this.external = null;
    this.dialogue =
      line.kind === 'dialogue' ||
      line.dialoguePlayback === true ||
      ['chat', 'local-fallback', 'important-event'].includes(line.source);
    this.held = line.holdUntilEnd === true;
    this.pausedAt = null;
    this.lineId = line.id;
    this.fullText = String(line.fullText || text);
    this.pageText = text;
    this.pageOffset = Number.isInteger(line.offset) ? line.offset : 0;
    this.presentation = null;
    this.presentationRevision = 0;
    this.segmentKey = '';
    if (line.presentation) this.patch(line.id, line.presentation, 1);
    this.pageDuration = null;
    this.enter = valid(line.face?.reaction || line.emotion || line.expression || infer(text));
    this.settle = valid(line.face?.settle || line.emotion || line.expression || this.enter);
    if (reactions.has(this.settle)) this.settle = this.settle === 'comic' ? 'amused' : 'neutral';
    this.started = now;
    this.until = now + Math.min(6500, Math.max(2600, text.length * 120));
    this.speechEnd = now + Math.min(5000, Math.max(650, text.replace(/[\s…。！？!?，,]/g, '').length * 105));
    this.silent = !text.replace(/[\s…。]/g, '');
    this.animation = line.animation;
    this.idleSince = null;
  }
  patch(id, items, revision = 1, now = null) {
    if (id !== this.lineId || revision <= this.presentationRevision || !Array.isArray(items) || !items.length)
      return false;
    let cursor = 0;
    for (const item of items) {
      if (
        item.start !== cursor ||
        !Number.isInteger(item.end) ||
        item.end <= cursor ||
        item.end > this.fullText.length ||
        !Object.hasOwn(profiles, item.emotion) ||
        !['none', 'face', 'activity'].includes(item.sweat)
      )
        return false;
      cursor = item.end;
    }
    if (cursor !== this.fullText.length) return false;
    const cursorOffset = this.external?.offset || 0;
    if (this.policy && this.presentation && cursorOffset > 0) {
      const past = this.presentation
        .filter((s) => s.start < cursorOffset)
        .map((s) => ({ ...s, end: Math.min(s.end, cursorOffset) }));
      const future = items
        .filter((s) => s.end > cursorOffset)
        .map((s) => ({ ...s, start: Math.max(s.start, cursorOffset) }));
      items = [...past, ...future];
    }
    this.presentation = items;
    this.presentationRevision = revision;
    if (Number.isFinite(now)) this.until = Math.max(this.until, now + 2600);
    return true;
  }
  stop() {
    this.pace = null;
    this.held = false;
    this.dialogue = false;
    this.pausedAt = null;
    this.until = -Infinity;
    this.speechEnd = -Infinity;
    this.presentation = null;
    if (this.external) this.external.ended = true;
  }
  prepare(line) {
    if (this.lineId === line.id && this.external?.version >= (line.playbackVersion || 1)) return false;
    const pace = this.policy && this.lineId === line.id ? this.pace : null;
    this.start({ ...line, text: line.spokenText ?? line.text }, 0);
    if (pace) this.pace = { ...pace, lastElapsed: 0 };
    this.held = !!pace;
    this.until = -Infinity;
    this.speechEnd = -Infinity;
    this.progressBoundaries = boundaries(this.fullText);
    this.external = {
      version: line.playbackVersion || 1,
      seq: -1,
      elapsed: 0,
      offset: 0,
      speaking: false,
      ended: false,
    };
    return true;
  }
  progress(page) {
    const e = this.external;
    if (
      !e ||
      e.ended ||
      page.id !== this.lineId ||
      page.version !== e.version ||
      !Number.isInteger(page.seq) ||
      page.seq <= e.seq ||
      !['prepare', 'play', 'pause', 'resume', 'complete', 'end', 'close'].includes(page.phase) ||
      !Number.isFinite(page.elapsed) ||
      page.elapsed < 0 ||
      !Number.isInteger(page.offset) ||
      page.offset < 0 ||
      page.offset > this.fullText.length ||
      !this.progressBoundaries.has(page.offset) ||
      (page.phase !== 'close' && (page.elapsed < e.elapsed || page.offset < e.offset))
    )
      return false;
    Object.assign(e, {
      seq: page.seq,
      elapsed: page.elapsed,
      offset: page.offset,
      speaking: page.speaking === true && page.phase !== 'pause',
    });
    if (page.phase === 'end' && this.policy && page.offset < this.fullText.length) {
      this.held = true;
      return true;
    }
    if (['end', 'close'].includes(page.phase)) {
      this.stop();
      return true;
    }
    this.held = page.phase === 'prepare' ? !!(this.policy && this.pace) : page.offset > 0;
    this.dialogue = true;
    this.started = 0;
    this.speechEnd = e.speaking ? Infinity : -Infinity;
    return true;
  }
  pause(now = 0) {
    if (this.pausedAt == null) this.pausedAt = now;
  }
  resume(now = 0) {
    if (this.pausedAt == null) return;
    const delta = Math.max(0, now - this.pausedAt);
    for (const key of ['started', 'until', 'speechEnd', 'segmentStarted'])
      if (Number.isFinite(this[key])) this[key] += delta;
    this.pausedAt = null;
  }
  page(line, now = 0) {
    if (line.version) return this.progress(line);
    if (line.phase === 'pause') {
      this.pause(now);
      return;
    }
    if (line.phase === 'start') {
      if (this.lineId === line.id && this.pausedAt != null) {
        this.resume(now);
        return;
      }
      this.start(line, now);
      this.pageDuration = Math.max(130, line.duration || 0);
      this.speechEnd = now + this.pageDuration;
      this.until = Math.max(this.until, this.speechEnd + 1400);
    } else {
      this.speechEnd = now;
      this.until = Math.min(this.until, now + 1400);
    }
  }
  sample(now = 0, sleeping = false, energy = 100) {
    const e = this.external && !this.external.ended ? this.external : null;
    now = e ? e.elapsed : (this.pausedAt ?? now);
    const elapsed = now - this.started,
      active = this.held || now < this.until;
    let segment = null;
    if (active && this.presentation) {
      const duration = this.pageDuration || Math.max(1, this.speechEnd - this.started),
        offset = e
          ? Math.max(0, e.offset - 1)
          : this.pageOffset +
            Math.min(
              this.pageText.length - 1,
              Math.floor((Math.max(0, now - this.started) / duration) * this.pageText.length),
            );
      segment = this.presentation.find((s) => offset >= s.start && offset < s.end);
      if (segment) {
        const key = segment.start + ':' + segment.sweat;
        if (key !== this.segmentKey) {
          this.segmentKey = key;
          this.segmentStarted = now;
        }
      }
    }
    const candidate = sleeping
      ? 'sleep'
      : active
        ? segment?.emotion || (elapsed < 500 ? this.enter : this.settle)
        : energy < 18
          ? 'tired'
          : 'neutral';
    let emotion = candidate;
    if (this.policy && this.dialogue && !sleeping) {
      if (active) {
        let time = now;
        if (e && this.pace) {
          time = this.pace.time + Math.max(0, now - this.pace.lastElapsed);
          this.pace.time = time;
          this.pace.lastElapsed = now;
        }
        const priority =
          (this.expressionPriority === 'boundary' && ['displeased', 'angry'].includes(candidate)) ||
          (this.expressionPriority === 'harm' && candidate === 'concern');
        emotion = this.paced(candidate, time, priority);
        if (this.pace) {
          this.pace.time = time;
          this.pace.lastElapsed = now;
        }
      } else if (e && this.pace) emotion = this.pace.emotion;
    } else if (sleeping) this.pace = null;
    const p = profiles[emotion];
    const transition = active && !e && elapsed < 110;
    const blink = !sleeping && (transition || isBlinking(now));
    const speaking =
      active &&
      !sleeping &&
      !this.silent &&
      this.pausedAt == null &&
      (e ? e.speaking : elapsed >= 130 && now < this.speechEnd);
    const frame = speaking ? mouthFrame(elapsed - 130) : 0;
    const base = this.animation === 'eat' && speaking ? 'eat' : p.mouth;
    let gaze = null;
    if (active || sleeping || energy < 18) this.idleSince = null;
    else {
      if (this.idleSince === null) this.idleSince = now;
      const idle = now - this.idleSince;
      if (idle >= 12000) {
        const turn = Math.floor(idle / 12000);
        if (idle % 12000 < 600) gaze = turn % 2 ? 'look-left' : 'look-right';
      }
    }
    return {
      dialogueActive: active && this.dialogue && !sleeping,
      candidateEmotion: candidate,
      paceReason: this.paceReason,
      faceUntil:
        !sleeping && emotion === 'awkward' && segment?.sweat === 'face'
          ? Date.now() + Math.max(0, 3000 - (now - this.segmentStarted))
          : 0,
      emotion,
      eyes: 'eyes-' + (blink ? 'blink' : gaze || p.eyes),
      mouth: 'mouth-' + base + (frame ? '-' + frame : ''),
      blush: p.blush && !sleeping,
      blushVariant: p.blushVariant,
      speaking,
      active,
    };
  }
}
// Absolute deadlines are shared by windows, but never stored in the pet save.
class Effects {
  constructor() {
    this.clear();
  }
  clear() {
    this.faceUntil = 0;
    this.activityUntil = 0;
  }
  speak(line = {}, now = Date.now(), { sleeping = false, bathing = false } = {}) {
    if (sleeping || bathing) {
      this.clear();
      return;
    }
    this.faceUntil = line.face?.reaction === 'awkward' ? now + 3000 : 0;
    if (line.effects?.activitySweat === true) this.activityUntil = now + 12000;
  }
  snapshot(now = Date.now(), { sleeping = false, bathing = false } = {}) {
    if (sleeping || bathing) this.clear();
    return {
      faceUntil: this.faceUntil > now ? this.faceUntil : 0,
      activityUntil: this.activityUntil > now ? this.activityUntil : 0,
    };
  }
}
export { Player, Effects, selected, valid, boundaries, readingTime, isBlinking, breathingScale, mouthFrame };
