type TextSpan = { start: number; end: number };
type Sentence = TextSpan & { text: string };

(function (root: typeof globalThis, factory: () => SentenceOutputApi) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else Reflect.set(root, 'DesketSentences', api);
})(globalThis, function () {
  const glyphs = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
  function split(value: unknown, breaks: number[] = []): Sentence[] {
    const text = String(value || ''),
      items: Sentence[] = [];
    const urls: TextSpan[] = [...text.matchAll(/https?:\/\/[^\s<>“”"'，。！？]+/g)].map((match) => ({
      start: match.index!,
      end: match.index! + match[0].length,
    }));
    let start = 0,
      url = 0;
    function push(end: number): void {
      const raw = text.slice(start, end),
        left = raw.length - raw.trimStart().length,
        right = raw.trimEnd().length;
      if (right > left) {
        const item: Sentence = { text: raw.slice(left, right), start: start + left, end: start + right };
        if (!/[\p{L}\p{N}\p{S}]/u.test(item.text) && items.length) {
          const previous = items.at(-1)!;
          previous.end = item.end;
          previous.text = text.slice(previous.start, previous.end);
        } else if (/[\p{L}\p{N}\p{S}]/u.test(item.text)) items.push(item);
      }
      start = end;
    }
    for (let i = 0; i < text.length; i++) {
      while (urls[url] && urls[url].end <= i) url++;
      if (urls[url] && i >= urls[url].start && i < urls[url].end) {
        i = urls[url].end - 1;
        continue;
      }
      if (text[i] === '\n' || text[i] === '\r') {
        push(i);
        start = i + 1;
        continue;
      }
      const period =
        text[i] === '.' &&
        text[i - 1] !== '.' &&
        text[i + 1] !== '.' &&
        (!text[i + 1] || /[\s”’」』）)\]]/.test(text[i + 1]));
      if (!/[。！？!?]/.test(text[i]) && !period) continue;
      let end = i + 1;
      while (end < text.length && /[。！？!?….”’」』）)\]]/.test(text[end])) end++;
      push(end);
      i = end - 1;
    }
    push(text.length);
    const boundaries = new Set([...glyphs.segment(text)].map((segment) => segment.index));
    const cuts = [...new Set(breaks)]
      .filter((position) => Number.isInteger(position) && boundaries.has(position))
      .sort((a, b) => a - b);
    return items.flatMap((item) => {
      const points = [item.start, ...cuts.filter((position) => position > item.start && position < item.end), item.end];
      return points.slice(1).map((end, index) => ({ text: text.slice(points[index], end), start: points[index], end }));
    });
  }
  function qqDelay(text: unknown): number {
    return Math.max(1000, Math.min(4000, 600 + [...glyphs.segment(String(text))].length * 80));
  }
  return { split, qqDelay };
});

type SentenceOutputApi = {
  split(value: unknown, breaks?: number[]): Sentence[];
  qqDelay(text: unknown): number;
};
