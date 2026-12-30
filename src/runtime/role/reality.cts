import type { RealitySnapshot } from '../../shared/core/reality-context';
import type { defaults } from '../../shared/core/proactive-config';

type Preferences = ReturnType<typeof defaults>['reality'];
type LocalData = Pick<RealitySnapshot, 'city' | 'weather'>;
const services = {
  networkCity: 'https://get.geojs.io/v1/ip/geo.json',
  searchCity: 'https://geocoding-api.open-meteo.com/v1/search',
  forecast: 'https://api.open-meteo.com/v1/forecast',
};
const lookupTimeoutMs = 3000;
const refreshMs = 15 * 60_000;
const retryMs = 60_000;

// One in-memory cache per running character. A network lookup is optional for every turn.
export function createRealitySource(now: () => number, request: typeof fetch = require('./system-proxy.cjs').networkFetch, urls = services) {
  let cached: { key: string; at: number; ttl: number; data: LocalData } | undefined;
  async function read(preferences: Preferences, signal: AbortSignal) {
    const city = preferences.city;
    if (!preferences.location) return {};
    if (city && !preferences.weather) return { city };
    const key = JSON.stringify([city, preferences.weather]);
    const time = now();
    if (cached?.key === key && time >= cached.at && time - cached.at < cached.ttl) return cached.data;
    const data: LocalData = city ? { city } : {};
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(lookupTimeoutMs)]);
    async function json(url: URL) {
      const response = await request(url, { signal: deadline, redirect: 'error' });
      if (!response.ok) throw Error('lookup-failed');
      return response.json();
    }
    try {
      const url = new URL(city ? urls.searchCity : urls.networkCity);
      if (city) url.search = new URLSearchParams({ name: city, count: '1', language: 'zh' }).toString();
      const result = await json(url);
      const place = city ? result.results?.[0] : result;
      if (!city && typeof place?.city === 'string') data.city = place.city;
      const lat = Number.parseFloat(place?.latitude);
      const lon = Number.parseFloat(place?.longitude);
      if (preferences.weather && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        const forecast = new URL(urls.forecast);
        forecast.search = new URLSearchParams({ latitude: lat.toFixed(1), longitude: lon.toFixed(1),
          current: 'temperature_2m,weather_code', timeformat: 'unixtime' }).toString();
        const { current } = await json(forecast);
        if (current) data.weather = { observedAt: current.time * 1000, temperatureC: current.temperature_2m, code: current.weather_code };
      }
    } catch { /* Keep the city when only the weather service fails. */ }
    const ttl = data.city && (!preferences.weather || data.weather) ? refreshMs : retryMs;
    if (!signal.aborted) cached = { key, at: time, ttl, data };
    return data;
  }
  return {
    clear() { cached = undefined; },
    async snapshot(settings: Preferences, signal: AbortSignal, clockOnly = false): Promise<RealitySnapshot> {
      const local = clockOnly && settings.weather
        ? (settings.location && settings.city ? { city: settings.city } : {})
        : await read(settings, signal);
      signal.throwIfAborted();
      const generatedAt = now();
      return { ...local, generatedAt, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        offsetMinutes: -new Date(generatedAt).getTimezoneOffset(), important: !clockOnly && settings.important };
    },
  };
}
