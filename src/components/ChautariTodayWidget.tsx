import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  LocateFixed,
  MapPin,
  Moon,
  RefreshCw,
  Search,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Wind,
  X,
} from 'lucide-react';
import { getNepalClockSnapshot, toDevanagariDigits, type NepalClockSnapshot } from '../lib/nepaliCalendar';
import {
  fetchWeatherForecast,
  getSavedWeatherLocation,
  isWeatherCacheFresh,
  readCachedWeather,
  saveWeatherLocation,
  searchWeatherCities,
  type WeatherCityResult,
  type WeatherForecastPayload,
  type WeatherIconKind,
} from '../lib/weatherService';
import { triggerHaptic } from '../lib/haptics';

interface Props {
  displayName?: string | null;
  onRequestGpsCoords: () => Promise<{ lat: number; lng: number }>;
}

interface DayAtmosphere {
  cardSurfaceClass: string;
  borderClass: string;
  topBeamClass: string;
  primaryOrbClass: string;
  secondaryOrbClass: string;
  sheenClass: string;
  accentTextClass: string;
  badgeBgClass: string;
  dividerClass: string;
}

function getDayAtmosphere(
  periodNe: NepalClockSnapshot['periodNe'],
  iconKind?: WeatherIconKind
): DayAtmosphere {
  const isStormOrRain = iconKind === 'rain' || iconKind === 'storm';

  if (periodNe === 'बिहान') {
    return {
      cardSurfaceClass: isStormOrRain
        ? 'bg-gradient-to-br from-[#232026] via-[#132232] to-[#0B1724]'
        : 'bg-gradient-to-br from-[#2C1E14] via-[#162231] to-[#0C1926]',
      borderClass: 'border-amber-300/25',
      topBeamClass: 'via-amber-200/60',
      primaryOrbClass: 'bg-amber-400/28',
      secondaryOrbClass: 'bg-orange-400/18',
      sheenClass: 'via-amber-200/12',
      accentTextClass: 'text-amber-300',
      badgeBgClass: 'bg-amber-400/15 text-amber-200 border-amber-300/25',
      dividerClass: 'border-amber-200/15',
    };
  }

  if (periodNe === 'दिउँसो') {
    return {
      cardSurfaceClass: isStormOrRain
        ? 'bg-gradient-to-br from-[#122638] via-[#101F31] to-[#0A1725]'
        : 'bg-gradient-to-br from-[#10293E] via-[#0F2135] to-[#0B1A29]',
      borderClass: 'border-sky-300/25',
      topBeamClass: 'via-sky-200/60',
      primaryOrbClass: isStormOrRain ? 'bg-cyan-400/24' : 'bg-sky-300/26',
      secondaryOrbClass: 'bg-emerald-400/16',
      sheenClass: 'via-sky-100/12',
      accentTextClass: 'text-sky-300',
      badgeBgClass: 'bg-sky-400/15 text-sky-200 border-sky-300/25',
      dividerClass: 'border-sky-200/15',
    };
  }

  if (periodNe === 'साँझ') {
    return {
      cardSurfaceClass: 'bg-gradient-to-br from-[#2B1826] via-[#191E32] to-[#0C1726]',
      borderClass: 'border-orange-300/25',
      topBeamClass: 'via-orange-200/55',
      primaryOrbClass: 'bg-orange-400/26',
      secondaryOrbClass: 'bg-rose-400/18',
      sheenClass: 'via-orange-100/12',
      accentTextClass: 'text-orange-300',
      badgeBgClass: 'bg-orange-400/15 text-orange-200 border-orange-300/25',
      dividerClass: 'border-orange-200/15',
    };
  }

  return {
    cardSurfaceClass: 'bg-gradient-to-br from-[#141A38] via-[#0F182B] to-[#09121F]',
    borderClass: 'border-indigo-300/25',
    topBeamClass: 'via-indigo-200/50',
    primaryOrbClass: 'bg-indigo-400/24',
    secondaryOrbClass: 'bg-cyan-400/14',
    sheenClass: 'via-indigo-100/10',
    accentTextClass: 'text-indigo-200',
    badgeBgClass: 'bg-indigo-400/15 text-indigo-200 border-indigo-300/25',
    dividerClass: 'border-indigo-200/15',
  };
}

function WeatherGlyph({ kind, className = 'h-5 w-5' }: { kind: WeatherIconKind; className?: string }) {
  switch (kind) {
    case 'clear-day':
      return <Sun className={`${className} text-amber-300`} />;
    case 'clear-night':
      return <Moon className={`${className} text-sky-200`} />;
    case 'partly-cloudy':
      return <CloudSun className={`${className} text-amber-200`} />;
    case 'cloudy':
      return <Cloud className={`${className} text-slate-200`} />;
    case 'fog':
      return <CloudFog className={`${className} text-slate-300`} />;
    case 'rain':
      return <CloudRain className={`${className} text-cyan-300`} />;
    case 'storm':
      return <CloudLightning className={`${className} text-amber-300`} />;
    case 'snow':
      return <Snowflake className={`${className} text-sky-200`} />;
    default:
      return <CloudSun className={`${className} text-amber-200`} />;
  }
}

function formatHourLabel(timeIso: string): string {
  const match = timeIso.match(/T(\d{2}):(\d{2})/);
  if (!match) return timeIso;
  const h24 = Number(match[1]);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const period = h24 < 12 ? 'बि' : h24 < 17 ? 'दि' : h24 < 20 ? 'सा' : 'रा';
  return `${toDevanagariDigits(h12)} ${period}`;
}

function formatClockIso(timeIso: string): string {
  const match = timeIso.match(/T(\d{2}):(\d{2})/);
  if (!match) return '';
  const h24 = Number(match[1]);
  const m = match[2];
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toDevanagariDigits(String(h12).padStart(2, '0'))}:${toDevanagariDigits(m)}`;
}

function formatShortDayNe(dateIso: string, idx: number): string {
  if (idx === 0) return 'आज';
  if (idx === 1) return 'भोलि';
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateIso;
  const dayNames = ['आइत', 'सोम', 'मंगल', 'बुध', 'बिही', 'शुक्र', 'शनि'];
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return `${dayNames[d.getUTCDay()]} · ${toDevanagariDigits(parts[2])}`;
}

export const ChautariTodayWidget: React.FC<Props> = ({ displayName, onRequestGpsCoords }) => {
  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState<WeatherForecastPayload | null>(() => readCachedWeather());
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [weatherError, setWeatherError] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [cityQuery, setCityQuery] = useState('');
  const [searchingCity, setSearchingCity] = useState(false);
  const [cityResults, setCityResults] = useState<WeatherCityResult[]>([]);
  const [searchAttempted, setSearchAttempted] = useState(false);

  // Live Nepal clock ticking every second
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const loadWeatherInitial = useCallback(async (forceRefresh = false) => {
    const cached = readCachedWeather();
    if (!forceRefresh && isWeatherCacheFresh(cached)) {
      setWeather(cached);
      return;
    }
    setLoadingWeather(true);
    setWeatherError('');
    try {
      const saved = getSavedWeatherLocation();
      const data = saved
        ? await fetchWeatherForecast({
            lat: saved.lat,
            lon: saved.lon,
            city: saved.locationName,
            region: saved.regionName,
            source: saved.source,
          })
        : await fetchWeatherForecast({ source: 'nearest' });
      setWeather(data);
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'मौसम लोड हुन सकेन।');
    } finally {
      setLoadingWeather(false);
    }
  }, []);

  useEffect(() => {
    void loadWeatherInitial(false);
  }, [loadWeatherInitial]);

  const snapshot = useMemo(() => getNepalClockSnapshot(now), [now]);
  const atmosphere = useMemo(
    () => getDayAtmosphere(snapshot.periodNe, weather?.current.iconKind),
    [snapshot.periodNe, weather?.current.iconKind]
  );

  const firstName = useMemo(() => {
    const raw = String(displayName || '').trim();
    if (!raw) return '';
    return raw.split(/\s+/)[0].slice(0, 14);
  }, [displayName]);

  const clockDigitsNe = useMemo(() => {
    const parts = snapshot.time12StrNe.split(' ');
    return parts[0] || snapshot.time12StrNe;
  }, [snapshot.time12StrNe]);

  const bsLineCompact = useMemo(
    () =>
      `${toDevanagariDigits(snapshot.bs.year)} ${snapshot.bs.monthNameNe} ${toDevanagariDigits(snapshot.bs.day)}, ${snapshot.bs.weekdayNe}`,
    [snapshot.bs.year, snapshot.bs.monthNameNe, snapshot.bs.day, snapshot.bs.weekdayNe]
  );

  const rainChancePct = useMemo(() => {
    if (!weather) return 0;
    const h0 = weather.hourly?.[0]?.precipProb;
    if (typeof h0 === 'number' && Number.isFinite(h0)) return h0;
    const d0 = weather.daily?.[0]?.precipProbMax;
    return typeof d0 === 'number' && Number.isFinite(d0) ? d0 : 0;
  }, [weather]);

  const handleUseGps = async () => {
    triggerHaptic('medium');
    setGpsBusy(true);
    setGpsError('');
    try {
      const coords = await onRequestGpsCoords();
      const data = await fetchWeatherForecast({
        lat: coords.lat,
        lon: coords.lng,
        source: 'gps',
      });
      setWeather(data);
      saveWeatherLocation({
        source: 'gps',
        lat: data.lat,
        lon: data.lon,
        locationName: data.locationName,
        regionName: data.regionName,
      });
      setCityResults([]);
      setCityQuery('');
      setSearchAttempted(false);
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'GPS बाट ठाउँ पत्ता लगाउन सकिएन।');
    } finally {
      setGpsBusy(false);
    }
  };

  const handleResetNearest = async () => {
    triggerHaptic('light');
    saveWeatherLocation(null);
    setGpsError('');
    setCityResults([]);
    setCityQuery('');
    setSearchAttempted(false);
    setLoadingWeather(true);
    try {
      const data = await fetchWeatherForecast({ source: 'nearest' });
      setWeather(data);
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'मौसम लोड हुन सकेन।');
    } finally {
      setLoadingWeather(false);
    }
  };

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = cityQuery.trim();
    if (q.length < 2) return;
    triggerHaptic('light');
    setSearchingCity(true);
    setSearchAttempted(true);
    setGpsError('');
    try {
      const items = await searchWeatherCities(q);
      setCityResults(items);
    } finally {
      setSearchingCity(false);
    }
  };

  const handlePickCity = async (city: WeatherCityResult) => {
    triggerHaptic('light');
    setLoadingWeather(true);
    setGpsError('');
    try {
      const region = [city.admin1, city.country].filter(Boolean).join(', ');
      const data = await fetchWeatherForecast({
        lat: city.lat,
        lon: city.lon,
        city: city.name,
        region,
        source: 'search',
      });
      setWeather(data);
      saveWeatherLocation({
        source: 'search',
        lat: data.lat,
        lon: data.lon,
        locationName: data.locationName,
        regionName: data.regionName,
      });
      setCityResults([]);
      setCityQuery('');
      setSearchAttempted(false);
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : 'सहरको मौसम लोड हुन सकेन।');
    } finally {
      setLoadingWeather(false);
    }
  };

  return (
    <>
      {/* Fixed 50/50 Atmospheric Glass Card directly below Header */}
      <div className="shrink-0 border-b border-white/[0.06] bg-[#0A1420]/90 px-2.5 pb-2 pt-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setDetailsOpen(true);
            if (!weather) void loadWeatherInitial(true);
          }}
          className={`group relative w-full overflow-hidden rounded-2xl border text-left shadow-[0_10px_28px_-10px_rgba(0,0,0,0.75)] transition-transform duration-150 active:scale-[0.99] ${atmosphere.cardSurfaceClass} ${atmosphere.borderClass}`}
          aria-label="आजको नेपाली मिति, समय र लाइभ मौसम विवरण हेर्नुहोस्"
        >
          {/* Time-of-day Ambient Light Reflection Layers */}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -right-7 -top-10 h-28 w-36 rounded-full blur-2xl ${atmosphere.primaryOrbClass}`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute -bottom-10 left-4 h-24 w-32 rounded-full blur-2xl ${atmosphere.secondaryOrbClass}`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent to-transparent ${atmosphere.topBeamClass}`}
          />
          <span
            aria-hidden="true"
            className={`chautari-light-sheen pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-transparent to-transparent ${atmosphere.sheenClass}`}
          />

          {/* 50 / 50 Balanced Grid */}
          <div className="relative z-10 grid grid-cols-2 items-stretch">
            {/* Left 50%: 🙏 Namaste + Live Nepali Clock + BS/AD Date */}
            <div className={`flex min-w-0 flex-col justify-between gap-1 border-r px-3 py-2.5 ${atmosphere.dividerClass}`}>
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex min-w-0 items-center gap-1">
                  <span className="text-[13px] leading-none drop-shadow-sm" aria-hidden="true">🙏</span>
                  {firstName && (
                    <span className="truncate text-[11px] font-semibold text-white/90">
                      {firstName}
                    </span>
                  )}
                </span>
                <span
                  className={`shrink-0 rounded-md border px-1.5 py-[1px] text-[9.5px] font-bold leading-tight ${atmosphere.badgeBgClass}`}
                >
                  {snapshot.periodNe}
                </span>
              </div>

              <div className="flex items-baseline">
                <span className="font-mono text-[19px] font-extrabold leading-none tracking-tight tabular-nums text-white drop-shadow-sm">
                  {clockDigitsNe}
                </span>
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="truncate text-[11px] font-semibold leading-tight text-slate-100">
                  {bsLineCompact}
                </div>
                <div className="flex items-center gap-1 truncate text-[10px] leading-tight text-slate-300/80 tabular-nums">
                  <span className="shrink-0">{snapshot.adFormattedEn}</span>
                  {snapshot.festivalNe && (
                    <>
                      <span className="text-white/30" aria-hidden="true">·</span>
                      <span className="truncate font-semibold text-amber-300">
                        ✨ {snapshot.festivalNe}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right 50%: Expanded Live Local Weather Summary */}
            <div className="flex min-w-0 flex-col justify-between gap-1 px-3 py-2.5">
              {weather ? (
                <>
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex min-w-0 items-center gap-1">
                      <MapPin
                        className={`h-3 w-3 shrink-0 ${
                          weather.source === 'gps' ? 'text-emerald-300' : atmosphere.accentTextClass
                        }`}
                      />
                      <span className="truncate text-[11px] font-semibold text-white/95">
                        {weather.locationName}
                      </span>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/50 transition-transform group-hover:translate-x-0.5" />
                  </div>

                  <div className="flex items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-0.5 leading-none">
                        <span className="text-[22px] font-black tracking-tight tabular-nums text-white drop-shadow-sm">
                          {toDevanagariDigits(weather.current.tempC)}°
                        </span>
                        <span className="text-[11px] font-bold text-white/70">C</span>
                      </div>
                      <div className="mt-0.5 truncate text-[10.5px] font-medium leading-tight text-slate-200/90">
                        {weather.current.conditionNe}
                      </div>
                    </div>

                    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] ring-1 ring-white/10">
                      <WeatherGlyph
                        kind={weather.current.iconKind}
                        className="h-7 w-7 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1 truncate text-[9.5px] leading-tight tabular-nums text-slate-200/80">
                    <span className="truncate">महसुस {toDevanagariDigits(weather.current.feelsLikeC)}°</span>
                    <span className="shrink-0" title="पानी पर्ने सम्भावना">☔ {toDevanagariDigits(rainChancePct)}%</span>
                    <span className="shrink-0">💨{toDevanagariDigits(weather.current.windKmh)}</span>
                  </div>
                </>
              ) : (
                <div className="flex h-full flex-col justify-between gap-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span className="truncate font-semibold">लाइभ मौसम</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/50" />
                  </div>
                  <div className="flex items-center gap-2 py-1">
                    <CloudSun className={`h-7 w-7 text-amber-300 ${loadingWeather ? 'animate-pulse' : ''}`} />
                    <span className="text-xs font-medium text-slate-200">
                      {loadingWeather ? 'लोड हुँदैछ…' : weatherError ? 'पुनः प्रयास' : 'ट्याप गर्नुहोस्'}
                    </span>
                  </div>
                  <span className="truncate text-[10px] text-slate-300/75">
                    GPS वा सहर छान्नुहोस्
                  </span>
                </div>
              )}
            </div>
          </div>
        </button>
      </div>

      {/* Weather Details + City Search + Nepali Calendar Modal */}
      {detailsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[15700] flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) setDetailsOpen(false);
            }}
          >
            <section className="animate-sheet-up chautari-card flex h-[min(90dvh,720px)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl text-white sm:rounded-3xl">
              <header className="chautari-topbar flex shrink-0 items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold text-white">मौसम र नेपाली पात्रो</h2>
                  <p className="truncate text-[11px] text-slate-400 tabular-nums">
                    {snapshot.bs.formattedNe} · {snapshot.adFormattedEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
                  aria-label="बन्द गर्नुहोस्"
                >
                  <X className="h-5 w-5" />
                </button>
              </header>

              <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                {/* Compact Current Weather Hero Card inside Details */}
                {weather ? (
                  <div
                    className={`relative overflow-hidden rounded-2xl border p-3 ${atmosphere.cardSurfaceClass} ${atmosphere.borderClass}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute -right-6 -top-8 h-24 w-28 rounded-full blur-2xl ${atmosphere.primaryOrbClass}`}
                    />
                    <div className="relative z-10 space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-[11px] text-emerald-300">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span className="truncate font-semibold">
                              {weather.locationName}
                              {weather.regionName ? ` · ${weather.regionName}` : ''}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-baseline gap-2">
                            <span className="text-3xl font-black leading-none tabular-nums text-white">
                              {toDevanagariDigits(weather.current.tempC)}°C
                            </span>
                            <span className="truncate text-xs font-medium text-slate-200">
                              {weather.current.conditionNe}
                            </span>
                          </div>
                          {weather.daily[0] && (weather.daily[0].sunrise || weather.daily[0].sunset) && (
                            <div className="mt-1 flex items-center gap-3 text-[10px] text-slate-300/85 tabular-nums">
                              <span className="flex items-center gap-1">
                                <Sunrise className="h-3 w-3 text-amber-300" />
                                {formatClockIso(weather.daily[0].sunrise) || '—'}
                              </span>
                              <span className="flex items-center gap-1">
                                <Sunset className="h-3 w-3 text-orange-300" />
                                {formatClockIso(weather.daily[0].sunset) || '—'}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-white/10">
                          <WeatherGlyph kind={weather.current.iconKind} className="h-9 w-9" />
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 border-t border-white/10 pt-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="flex items-center gap-0.5 text-[10px] text-slate-400">
                            <Thermometer className="h-3 w-3 shrink-0 text-amber-300" />
                            <span className="truncate">महसुस</span>
                          </div>
                          <div className="font-semibold tabular-nums text-white">
                            {toDevanagariDigits(weather.current.feelsLikeC)}°C
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-0.5 text-[10px] text-slate-400">
                            <CloudRain className="h-3 w-3 shrink-0 text-sky-300" />
                            <span className="truncate">पानी चान्स</span>
                          </div>
                          <div className="font-semibold tabular-nums text-white">
                            {toDevanagariDigits(rainChancePct)}%
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-0.5 text-[10px] text-slate-400">
                            <Droplets className="h-3 w-3 shrink-0 text-cyan-300" />
                            <span className="truncate">आद्रता</span>
                          </div>
                          <div className="font-semibold tabular-nums text-white">
                            {toDevanagariDigits(weather.current.humidity)}%
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-0.5 text-[10px] text-slate-400">
                            <Wind className="h-3 w-3 shrink-0 text-emerald-300" />
                            <span className="truncate">हावा</span>
                          </div>
                          <div className="truncate font-semibold tabular-nums text-white">
                            {toDevanagariDigits(weather.current.windKmh)} km/h
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/10 bg-[#121D2B] p-4 text-center text-xs text-slate-300">
                    {loadingWeather ? 'लाइभ मौसम लोड हुँदैछ…' : weatherError || 'मौसम जानकारी उपलब्ध छैन।'}
                  </div>
                )}

                {/* Location Actions + Search Other Areas on Demand */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={gpsBusy}
                      onClick={() => void handleUseGps()}
                      className="chautari-btn-primary flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-white disabled:opacity-55"
                    >
                      <LocateFixed className={`h-4 w-4 ${gpsBusy ? 'animate-spin' : ''}`} />
                      <span>{gpsBusy ? 'GPS खोज्दैछ…' : 'मेरो वास्तविक ठाउँ (GPS)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingWeather}
                      onClick={() => void handleResetNearest()}
                      className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                      title="नजिकको क्षेत्र स्वतः देखाउनुहोस्"
                    >
                      <Compass className="h-4 w-4 text-cyan-300" />
                      <span>स्वतः नजिक</span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingWeather}
                      onClick={() => void loadWeatherInitial(true)}
                      className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-slate-200 hover:bg-white/10 disabled:opacity-50"
                      aria-label="मौसम रिफ्रेस गर्नुहोस्"
                      title="ताजा गर्नुहोस्"
                    >
                      <RefreshCw className={`h-4 w-4 ${loadingWeather ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  <form onSubmit={handleCitySearch} className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={cityQuery}
                        onChange={(e) => {
                          setCityQuery(e.target.value);
                          if (!e.target.value.trim()) {
                            setCityResults([]);
                            setSearchAttempted(false);
                          }
                        }}
                        placeholder="अरू ठाउँ खोज्नुहोस् (Pokhara, Jhapa, Tokyo…)"
                        className="h-10 w-full rounded-xl border border-white/10 bg-[#141F2D] pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:border-emerald-400/50 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={searchingCity || cityQuery.trim().length < 2}
                      className="h-10 shrink-0 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-45"
                    >
                      {searchingCity ? '…' : 'खोज्नुहोस्'}
                    </button>
                  </form>

                  {gpsError && <p className="text-xs text-rose-300">{gpsError}</p>}

                  {cityResults.length > 0 && (
                    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-2xl border border-emerald-400/25 bg-[#121D2B]">
                      {cityResults.map((c, idx) => (
                        <button
                          key={`${c.name}-${c.lat}-${c.lon}-${idx}`}
                          type="button"
                          onClick={() => void handlePickCity(c)}
                          className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-white/[0.06]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-white">{c.name}</div>
                            <div className="truncate text-[11px] text-slate-400">
                              {[c.admin1, c.country].filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          <span className="shrink-0 font-semibold text-emerald-300">हेर्नुहोस्</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchAttempted && !searchingCity && cityResults.length === 0 && (
                    <p className="text-xs text-slate-400">कुनै ठाउँ भेटिएन — अंग्रेजी वा सही हिज्जे लेखेर प्रयास गर्नुहोस्।</p>
                  )}
                </div>

                {/* Hourly Forecast */}
                {weather && weather.hourly.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-300">आगामी घण्टाको मौसम</h3>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {weather.hourly.slice(0, 10).map((hr) => (
                        <div
                          key={hr.timeIso}
                          className="flex min-w-[64px] shrink-0 flex-col items-center gap-1 rounded-2xl border border-white/[0.07] bg-[#121D2B] px-2 py-2 text-center"
                        >
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formatHourLabel(hr.timeIso)}
                          </span>
                          <WeatherGlyph kind={hr.iconKind} className="h-5 w-5" />
                          <span className="text-xs font-bold tabular-nums text-white">
                            {toDevanagariDigits(hr.tempC)}°
                          </span>
                          <span className="text-[10px] tabular-nums text-cyan-300">
                            {toDevanagariDigits(hr.precipProb)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 5-Day Forecast */}
                {weather && weather.daily.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-300">५ दिनको पूर्वानुमान</h3>
                    <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-[#121D2B]">
                      {weather.daily.map((d, idx) => (
                        <div key={d.dateIso} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                          <span className="w-24 shrink-0 font-semibold text-white">
                            {formatShortDayNe(d.dateIso, idx)}
                          </span>
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <WeatherGlyph kind={d.iconKind} className="h-4.5 w-4.5 shrink-0" />
                            <span className="truncate text-slate-300">{d.conditionNe}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 tabular-nums">
                            <span className="text-[11px] text-cyan-300">
                              {toDevanagariDigits(d.precipProbMax)}%
                            </span>
                            <span className="font-semibold text-white">
                              {toDevanagariDigits(d.tempMaxC)}°
                            </span>
                            <span className="text-slate-400">/ {toDevanagariDigits(d.tempMinC)}°</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Nepali Calendar & Festivals Summary */}
                <div className="space-y-2 rounded-2xl border border-white/10 bg-[#121D2B] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <CalendarDays className="h-4 w-4" />
                      <span>नेपाली समय, मिति र पर्व</span>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-white">
                      {snapshot.time12StrNe}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200">
                    {snapshot.bs.formattedNe} · {snapshot.adFormattedNe}
                  </p>
                  {snapshot.festivalNe && (
                    <p className="text-xs font-semibold text-amber-300">
                      आजको विशेष: {snapshot.festivalNe}
                    </p>
                  )}
                  {snapshot.upcomingFestivals.length > 0 && (
                    <div className="space-y-1 border-t border-white/[0.07] pt-2 text-[11px] text-slate-300">
                      <div className="font-semibold text-slate-400">आउँदै गरेका पर्वहरू:</div>
                      {snapshot.upcomingFestivals.map((f, i) => (
                        <div key={i} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {f.bsFormattedNe} · <strong className="font-medium text-white">{f.label}</strong>
                          </span>
                          <span className="shrink-0 tabular-nums text-emerald-300">
                            {toDevanagariDigits(f.daysAway)} दिनमा
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>,
          document.body
        )}
    </>
  );
};
