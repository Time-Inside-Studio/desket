import React, { useEffect, useState } from 'react';

const glyphTime = 40;
const voiceInterval = 100;
const graphemes = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });

function timeline(text: string) {
  let end = 0;
  return text.split(/([，、；：。！？…,.!?;:\n]+)/u).flatMap((phrase, index) => {
    if (!phrase) return [];
    const pause = index % 2 === 1 || !/[\p{L}\p{N}]/u.test(phrase);
    const glyphs = Array.from(graphemes.segment(phrase), (glyph) => glyph.segment);
    const start = end;
    end += pause ? (/[。！？…\n.!?]/u.test(phrase) ? 240 : 160) : glyphs.length * glyphTime;
    return [{ phrase, glyphs, pause, start, end }];
  });
}

export function ScenarioLine({ id, text, fullText }: { id: string; text: string; fullText: string }) {
  const [visible, setVisible] = useState('');
  const prefix = fullText.endsWith(text) ? fullText.slice(0, fullText.length - text.length) : '';

  useEffect(() => {
    const parts = timeline(text);
    const scale = Math.max(1, (parts.at(-1)?.end || 0) / 9000);
    const sources = new Set<AudioBufferSourceNode>();
    let context: AudioContext | undefined, buffer: AudioBuffer | undefined, output: GainNode | undefined;
    let closed = false,
      frame = 0,
      index = 0,
      previous = '',
      began = 0,
      nextVoice = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loadingLimit: ReturnType<typeof setTimeout> | undefined;

    function silence() {
      for (const source of sources) source.stop();
      sources.clear();
    }

    const voiceReady = window.platform
      .chat('scenario-voice', { id })
      .then(async (asset) => {
        if (closed || !asset?.bytes) return;
        context = new AudioContext();
        output = context.createGain();
        output.gain.value = asset.volume * 0.55;
        output.connect(context.destination);
        const bytes = Uint8Array.from(atob(asset.bytes), (value) => value.charCodeAt(0));
        await context.resume();
        buffer = await context.decodeAudioData(bytes.buffer);
      })
      .catch(() => {});

    function tick(now: number) {
      if (closed || document.hidden) return;
      if (!began) began = now;
      const elapsed = (now - began) * scale;
      while (parts[index]?.end <= elapsed) {
        previous += parts[index++].phrase;
        nextVoice = now;
      }
      const part = parts[index];
      if (!part) {
        setVisible(text);
        silence();
        const reading = Math.min(8000, 1000 + Array.from(graphemes.segment(text)).length * (5000 / 60));
        timer = setTimeout(() => {
          if (!document.hidden) void window.platform.chat('ack', { id }).catch(() => {});
        }, reading);
        return;
      }
      if (part.pause) silence();
      else if (now >= nextVoice && context?.state === 'running' && buffer && output) {
        nextVoice = now + voiceInterval;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = (90 + Math.floor(Math.random() * 21)) / 100;
        source.connect(output);
        sources.add(source);
        source.onended = () => {
          sources.delete(source);
          source.disconnect();
        };
        source.start();
      }
      setVisible(
        previous +
          (part.pause
            ? part.phrase
            : part.glyphs.slice(0, 1 + Math.floor((elapsed - part.start) / glyphTime)).join('')),
      );
      frame = requestAnimationFrame(tick);
    }

    const onHidden = () => {
      if (document.hidden) silence();
    };
    document.addEventListener('visibilitychange', onHidden);
    function reveal() {
      clearTimeout(loadingLimit);
      if (!closed && !frame) frame = requestAnimationFrame(tick);
    }
    loadingLimit = setTimeout(reveal, 250);
    void voiceReady.then(reveal);
    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onHidden);
      cancelAnimationFrame(frame);
      clearTimeout(loadingLimit);
      clearTimeout(timer);
      silence();
      if (context) void context.close().catch(() => {});
    };
  }, [id, text]);

  return (
    <span>
      {prefix}
      {visible}
    </span>
  );
}
