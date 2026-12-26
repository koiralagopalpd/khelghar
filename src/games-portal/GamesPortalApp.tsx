import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Download, Gamepad2, MessageCircle, Search, Smartphone, Users, WifiOff } from 'lucide-react';
import { GAMES_CATALOG, type GameCategory, type GameMeta, type GameType } from '../games/catalog';
import { STANDALONE_GAME_COMPONENTS } from './gamesRegistry';

const APK_DOWNLOAD_URL =
  'https://github.com/koiralagopalpd/khelghar/releases/download/android-latest/g-chautari-latest.apk';

const VALID_GAME_IDS = new Set<string>(GAMES_CATALOG.map((g) => g.id));

const CATEGORY_TABS: Array<{ id: 'all' | GameCategory; label: string }> = [
  { id: 'all', label: 'सबै खेल' },
  { id: 'nepali', label: 'नेपाली मौलिक' },
  { id: 'board_cards', label: 'बोर्ड र तास' },
  { id: 'kids', label: 'बालमैत्री र ज्ञान' },
];

function resolveInitialRoute(): { game: GameType | null; embed: boolean } {
  if (typeof window === 'undefined') return { game: null, embed: false };
  const params = new URLSearchParams(window.location.search);
  const embed = params.get('embed') === '1';

  const queryGame = (params.get('game') || '').trim();
  if (VALID_GAME_IDS.has(queryGame)) {
    return { game: queryGame as GameType, embed };
  }

  const hashGame = window.location.hash.replace(/^#\/?/, '').trim();
  if (VALID_GAME_IDS.has(hashGame)) {
    return { game: hashGame as GameType, embed };
  }

  const seg = window.location.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean)
    .pop();
  if (seg && VALID_GAME_IDS.has(seg)) {
    return { game: seg as GameType, embed };
  }

  return { game: null, embed };
}

function resolvePortalImage(src: string): string {
  return src.startsWith('/') ? `.${src}` : src;
}

function updateUrlForGame(game: GameType | null, embed: boolean) {
  if (typeof window === 'undefined') return;
  const nextParams = new URLSearchParams();
  if (game) nextParams.set('game', game);
  if (embed) nextParams.set('embed', '1');
  const qs = nextParams.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
  try {
    window.history.pushState({ game }, '', nextUrl);
  } catch {
    // Ignore history restrictions in sandboxed iframes
  }
}

export function GamesPortalApp() {
  const initial = useMemo(() => resolveInitialRoute(), []);
  const [activeGame, setActiveGame] = useState<GameType | null>(initial.game);
  const [isEmbed] = useState<boolean>(initial.embed);
  const [category, setCategory] = useState<'all' | GameCategory>('all');
  const [query, setQuery] = useState('');

  const activeMeta: GameMeta | null = useMemo(
    () => (activeGame ? GAMES_CATALOG.find((g) => g.id === activeGame) || null : null),
    [activeGame]
  );

  useEffect(() => {
    const onPop = () => {
      const next = resolveInitialRoute();
      setActiveGame(next.game);
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  useEffect(() => {
    document.title = activeMeta
      ? `${activeMeta.titleNe} (${activeMeta.titleEn}) · निःशुल्क खेल`
      : 'निःशुल्क नेपाली खेलहरू · Gopal Koirala Games';
  }, [activeMeta]);

  const openGame = (id: GameType) => {
    setActiveGame(id);
    updateUrlForGame(id, isEmbed);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exitGame = () => {
    setActiveGame(null);
    updateUrlForGame(null, isEmbed);
  };

  const filteredGames = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAMES_CATALOG.filter((g) => {
      if (category !== 'all' && g.category !== category) return false;
      if (!q) return true;
      return (
        g.titleNe.toLowerCase().includes(q) ||
        g.titleEn.toLowerCase().includes(q) ||
        g.subtitle.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  if (activeGame) {
    const ActiveGameComp = STANDALONE_GAME_COMPONENTS[activeGame];
    return (
      <div className="min-h-dvh flex flex-col bg-[#08111B] text-slate-100">
        <div className="sticky top-0 z-50 flex items-center justify-between gap-2 border-b border-emerald-400/15 bg-[#0D1826]/95 px-3 py-2 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={exitGame}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>सबै खेल</span>
            </button>
            <div className="min-w-0 truncate text-sm font-bold text-white">
              {activeMeta?.titleNe || 'खेल'}
            </div>
          </div>
          <a
            href={APK_DOWNLOAD_URL}
            download="g-chautari-latest.apk"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-[#052319] shadow-sm hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isEmbed ? 'APK डाउनलोड' : 'अनलाइन खेल्न APK डाउनलोड'}</span>
          </a>
        </div>

        <div className="relative flex-1 overflow-auto">
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
                <Gamepad2 className="h-10 w-10 animate-pulse text-emerald-400" />
                <div className="text-sm font-medium text-slate-200">
                  {activeMeta?.titleNe || 'खेल'} लोड हुँदैछ…
                </div>
                <div className="text-xs text-slate-400">तपाईंको ब्राउजरमै निःशुल्क चल्दैछ</div>
              </div>
            }
          >
            <ActiveGameComp onExit={exitGame} />
          </Suspense>
        </div>

        {!isEmbed && (
          <div className="border-t border-emerald-400/15 bg-[#0C1724] px-4 py-3">
            <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-white">साथीसँग अनलाइन खेल्न र च्याट/कल गर्न</span>{' '}
                G Chautari Android APK डाउनलोड गर्नुहोस्।
              </div>
              <a
                href={APK_DOWNLOAD_URL}
                download="g-chautari-latest.apk"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>APK डाउनलोड गर्नुहोस्</span>
              </a>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="chautari-canopy-bg min-h-dvh text-slate-100">
      <header className="sticky top-0 z-30 border-b border-emerald-400/15 bg-[#0B1624]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
              <Gamepad2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight text-white">
                निःशुल्क नेपाली खेलहरू
              </h1>
              <p className="truncate text-[11px] text-slate-400">
                gopalkoirala.com.np/games · ब्राउजरमै सिधै खेल्नुहोस्
              </p>
            </div>
          </div>
          <a
            href={APK_DOWNLOAD_URL}
            download="g-chautari-latest.apk"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-[#052319] shadow-lg shadow-emerald-950/40 hover:bg-emerald-400"
          >
            <Download className="h-4 w-4" />
            <span>APK डाउनलोड</span>
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <section className="chautari-card rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                कुनै लगइन बिना, ब्राउजरमै निःशुल्क खेल्नुहोस्
              </h2>
              <p className="text-sm leading-relaxed text-slate-300">
                नेपालका मौलिक र लोकप्रिय सबै खेल कम्प्युटरसँग वा एकल रूपमा यही वेबसाइटमै खेल्न सकिन्छ —
                डाटा सुरक्षित रहन्छ र कुनै खाता बनाउनु पर्दैन।
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs text-emerald-200/90">
                <span className="inline-flex items-center gap-1.5">
                  <WifiOff className="h-3.5 w-3.5" />
                  सर्भर लोड बिना ब्राउजरमै चल्ने
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  साथीसँग अनलाइन खेल्न G Chautari APK
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MessageCircle className="h-3.5 w-3.5" />
                  च्याट र आवाज/भिडियो कल एपभित्रै
                </span>
              </div>
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:min-w-[230px]">
              <a
                href={APK_DOWNLOAD_URL}
                download="g-chautari-latest.apk"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-[#052319] shadow-lg shadow-emerald-950/50 hover:bg-emerald-400"
              >
                <Download className="h-4 w-4" />
                <span>G Chautari APK डाउनलोड</span>
              </a>
              <p className="text-center text-[11px] text-slate-400">
                अनलाइन साथीसँग खेल्न र च्याट गर्न Android एपमा खाता बनाउनुहोस्
              </p>
            </div>
          </div>
        </section>

        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  category === tab.id
                    ? 'bg-emerald-500 text-[#052319] shadow-sm'
                    : 'border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <label className="relative block sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="खेल खोज्नुहोस्…"
              className="w-full rounded-xl border border-white/10 bg-[#0F1B2B] py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-400 focus:border-emerald-400/50 focus:outline-none"
            />
          </label>
        </section>

        {filteredGames.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0F1B2B]/70 px-6 py-12 text-center text-sm text-slate-300">
            खोजिएको नाममा कुनै खेल भेटिएन।
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredGames.map((game) => (
              <button
                key={game.id}
                type="button"
                onClick={() => openGame(game.id)}
                className="group flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101C2C] text-left shadow-lg transition hover:-translate-y-0.5 hover:border-emerald-400/40"
              >
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#0A1320]">
                  <img
                    src={resolvePortalImage(game.image)}
                    alt={`${game.titleNe} (${game.titleEn})`}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#101C2C] to-transparent" />
                </div>
                <div className="flex flex-1 flex-col gap-1.5 p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-base font-bold text-white">{game.titleNe}</h3>
                    <span className="shrink-0 text-[11px] font-medium text-emerald-300">
                      एकल / कम्प्युटर
                    </span>
                  </div>
                  <p className="line-clamp-2 flex-1 text-xs leading-relaxed text-slate-300">
                    {game.subtitle}
                  </p>
                  <div className="flex items-center justify-between pt-2 text-xs font-semibold text-emerald-300">
                    <span>अहिले खेल्नुहोस्</span>
                    <span className="transition group-hover:translate-x-0.5">→</span>
                  </div>
                </div>
              </button>
            ))}
          </section>
        )}
      </main>

      <footer className="mt-8 border-t border-white/10 bg-[#09121D] px-4 py-6 text-center text-xs text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 sm:flex-row">
          <span>© {new Date().getFullYear()} Gopal Koirala Games · १००% निःशुल्क मनोरञ्जन</span>
          <a
            href={APK_DOWNLOAD_URL}
            download="g-chautari-latest.apk"
            rel="noopener noreferrer"
            className="font-semibold text-emerald-300 hover:text-emerald-200"
          >
            अनलाइन खेल्न G Chautari APK डाउनलोड गर्नुहोस् →
          </a>
        </div>
      </footer>
    </div>
  );
}
