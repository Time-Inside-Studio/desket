import { useEffect, useState } from 'react';
import { command } from './api';

export type PortraitItem = { characterId: string; version: string; name: string };
const portraitCache = new Map<string, Promise<{ url: string | null }>>();

export function Portrait({ item }: { item: PortraitItem; key?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const key = item.characterId + '|' + item.version;
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!portraitCache.has(key)) {
      if (portraitCache.size >= 256) portraitCache.delete(portraitCache.keys().next().value!);
      portraitCache.set(key, command('portrait', { characterId: item.characterId, version: item.version }).catch(() => ({ url: null })));
    }
    portraitCache.get(key)!.then((result) => {
      if (alive) setUrl(result.url);
    });
    return () => { alive = false; };
  }, [key]);
  return (
    <span className="avatar grid size-[46px] shrink-0 place-items-center overflow-hidden rounded-panel border border-border bg-secondary text-[20px] font-semibold text-secondary-foreground">
      {url ? <img src={url} alt="" onError={() => { portraitCache.delete(key); setUrl(null); }} /> : item.name.slice(0, 1)}
    </span>
  );
}
