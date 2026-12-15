import { apiUrl } from './cloudflareAuth';

export type WeatherIconKind =
  | 'clear-day'
  | 'clear-night'
  | 'partly-cloudy'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'storm'
  | 'snow';

export interface WeatherHourlyPoint {
  timeIso: string;
  tempC: number;
  precipProb: number;
  weatherCode: number;
  conditionNe: string;
  iconKind: WeatherIconKind;
}

export interface WeatherDailyPoint {
  dateIso: string;
  tempMaxC: number;
  tempMinC: number;
  precipProbMax: number;
  weatherCode: number;
  conditionNe: string;
  iconKind: WeatherIconKind;
  sunrise: string;
  sunset: string;
}

export interface WeatherForecastPayload {
  locationName: string;
  regionName: string;
  source: 'nearest' | 'gps' | 'search';
  lat: number;
  lon: number;
  timezone: string;
  updatedAt: number;
  current: {
    tempC: number;
    feelsLikeC: number;
    humidity: number;
    windKmh: number;
    weatherCode: number;
    isDay: boolean;
    conditionNe: string;
    iconKind: WeatherIconKind;
  };
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
}

export interface WeatherCityResult {
  name: string;
  admin1: string;
  country: string;
  lat: number;
  lon: number;
}

const WEATHER_CACHE_KEY = 'gchautari.weather.cache.v1';
const SAVED_WEATHER_LOC_KEY = 'gchautari.weather.savedLoc.v1';
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface SavedWeatherLocation {
  source: 'gps' | 'search';
  lat: number;
  lon: number;
  locationName: string;
  regionName?: string;
}

export function getSavedWeatherLocation(): SavedWeatherLocation | null {
  try {
    const raw = localStorage.getItem(SAVED_WEATHER_LOC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedWeatherLocation>;
    if (
      (parsed.source === 'gps' || parsed.source === 'search') &&
      typeof parsed.lat === 'number' &&
      typeof parsed.lon === 'number' &&
      typeof parsed.locationName === 'string'
    ) {
      return parsed as SavedWeatherLocation;
    }
  } catch {}
  return null;
}

export function saveWeatherLocation(loc: SavedWeatherLocation | null): void {
  try {
    if (!loc) localStorage.removeItem(SAVED_WEATHER_LOC_KEY);
    else localStorage.setItem(SAVED_WEATHER_LOC_KEY, JSON.stringify(loc));
  } catch {}
}

export function readCachedWeather(): WeatherForecastPayload | null {
  try {
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WeatherForecastPayload;
    if (parsed && typeof parsed.updatedAt === 'number' && parsed.current) {
      return parsed;
    }
  } catch {}
  return null;
}

export function isWeatherCacheFresh(cached: WeatherForecastPayload | null): boolean {
  if (!cached) return false;
  return Date.now() - cached.updatedAt < CACHE_TTL_MS;
}

function writeCachedWeather(payload: WeatherForecastPayload): void {
  try {
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

export async function fetchWeatherForecast(params?: {
  lat?: number;
  lon?: number;
  city?: string;
  region?: string;
  source?: 'nearest' | 'gps' | 'search';
}): Promise<WeatherForecastPayload> {
  const qs = new URLSearchParams();
  if (typeof params?.lat === 'number' && typeof params?.lon === 'number') {
    qs.set('lat', params.lat.toFixed(4));
    qs.set('lon', params.lon.toFixed(4));
  }
  if (params?.city) qs.set('city', params.city);
  if (params?.region) qs.set('region', params.region);
  if (params?.source) qs.set('source', params.source);

  const queryStr = qs.toString();
  const res = await fetch(apiUrl(`/api/weather${queryStr ? `?${queryStr}` : ''}`), {
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || 'मौसम जानकारी लोड हुन सकेन।');
  }
  const data = (await res.json()) as WeatherForecastPayload;
  writeCachedWeather(data);
  return data;
}

export async function searchWeatherCities(query: string): Promise<WeatherCityResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const res = await fetch(apiUrl(`/api/weather/search?q=${encodeURIComponent(q)}`), {
    cache: 'no-store',
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: WeatherCityResult[] };
  return Array.isArray(data.results) ? data.results : [];
}
