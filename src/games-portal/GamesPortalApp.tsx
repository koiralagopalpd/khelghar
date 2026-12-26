import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, Gamepad2, Menu, Smartphone, X } from 'lucide-react';
import { GAMES_CATALOG, type GameCategory, type GameMeta, type GameType } from '../games/catalog';
import { STANDALONE_GAME_COMPONENTS } from './gamesRegistry';

const APK_DOWNLOAD_URL =
  'https://github.com/koiralagopalpd/khelghar/releases/download/android-latest/g-chautari-latest.apk';
const SITE_HOME_URL = 'https://gopalkoirala.com.np/';
const LANG_STORAGE_KEY = 'granshi-games-lang';

type PortalLang = 'en' | 'ne';

const VALID_GAME_IDS = new Set<string>(GAMES_CATALOG.map((g) => g.id));

const COPY: Record<
  PortalLang,
  {
    brand: string;
    langSwitch: string;
    heading: string;
    searchPlaceholder: string;
    searchButton: string;
    allGames: string;
    catNepali: string;
    catBoard: string;
    catKids: string;
    empty: string;
    loading: string;
    loadingSub: string;
    menuHome: string;
    menuTools: string;
    menuApk: string;
    ctaTitle: string;
    ctaDesc: string;
    ctaButton: string;
    playBarNote: string;
    playBarNoteBold: string;
    playBarButton: string;
    footer: string;
  }
> = {
  en: {
    brand: 'Granshi',
    langSwitch: 'नेपाली',
    heading: 'Free games & classics',
    searchPlaceholder: 'Search games... (e.g. ludo, bagh)',
    searchButton: 'Search',
    allGames: 'All',
    catNepali: 'Nepali',
    catBoard: 'Board & Cards',
    catKids: 'Kids & Quiz',
    empty: 'No games matched your search.',
    loading: 'Loading...',
    loadingSub: 'Running free inside your browser',
    menuHome: 'Granshi Home',
    menuTools: 'Everyday Tools',
    menuApk: 'Download G Chautari APK',
    ctaTitle: 'Want to play online with friends?',
    ctaDesc: 'Single-player games run free here with zero login. Download the G Chautari Android APK for multiplayer, chat & voice/video calls.',
    ctaButton: 'Download APK',
    playBarNoteBold: 'Play online with friends & chat/call',
    playBarNote: 'inside the G Chautari Android APK.',
    playBarButton: 'Download APK',
    footer: 'Granshi · gopalkoirala.com.np',
  },
  ne: {
    brand: 'Granshi',
    langSwitch: 'EN',
    heading: 'निःशुल्क खेल र मनोरञ्जन',
    searchPlaceholder: 'खेल खोज्नुहोस्... (जस्तै: लुडो, बाघचाल)',
    searchButton: 'खोज',
    allGames: 'सबै',
    catNepali: 'नेपाली मौलिक',
    catBoard: 'बोर्ड र तास',
    catKids: 'बालमैत्री र ज्ञान',
    empty: 'खोजिएको नाममा कुनै खेल भेटिएन।',
    loading: 'लोड हुँदैछ…',
    loadingSub: 'तपाईंको ब्राउजरमै निःशुल्क चल्दैछ',
    menuHome: 'मुख्य वेबसाइट',
    menuTools: 'दैनिक टुलहरू',
    menuApk: 'G Chautari APK डाउनलोड',
    ctaTitle: 'साथीसँग अनलाइन खेल्ने हो?',
    ctaDesc: 'एकल र कम्प्युटरसँगका खेल यही ब्राउजरमै निःशुल्क चल्छन्। साथीसँग अनलाइन खेल्न र च्याट/कल गर्न G Chautari APK डाउनलोड गर्नुहोस्।',
    ctaButton: 'APK डाउनलोड गर्नुहोस्',
    playBarNoteBold: 'साथीसँग अनलाइन खेल्न र च्याट/कल गर्न',
    playBarNote: 'G Chautari Android APK डाउनलोड गर्नुहोस्।',
    playBarButton: 'APK डाउनलोड गर्नुहोस्',
    footer: 'Granshi · gopalkoirala.com.np',
  },
};

function resolveInitialLang(): PortalLang {
  if (typeof window === 'undefined') return 'en';
  const params = new URLSearchParams(window.location.search);
  const queryLang = params.get('lang');
  if (queryLang === 'ne' || queryLang === 'en') return queryLang;
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'ne' || saved === 'en') return saved;
  } catch {
    // Ignore storage restrictions
  }
  return 'en';
}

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
  const nextParams = new URLSearchParams(window.location.search);
  if (game) {
    nextParams.set('game', game);
  } else {
    nextParams.delete('game');
  }
  if (embed) {
    nextParams.set('embed', '1');
  }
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
  const [lang, setLang] = useState<PortalLang>(() => resolveInitialLang());
  const [category, setCategory] = useState<'all' | GameCategory>('all');
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const t = COPY[lang];

  const activeMeta: GameMeta | null = useMemo(
    () => (activeGame ? GAMES_CATALOG.find((g) => g.id === activeGame) || null : null),
    [activeGame]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | GameCategory, number> = {
      all: GAMES_CATALOG.length,
      nepali: 0,
      board_cards: 0,
      kids: 0,
    };
    for (const g of GAMES_CATALOG) {
      counts[g.category] += 1;
    }
    return counts;
  }, []);

  const categoryTabs: Array<{ id: 'all' | GameCategory; label: string; count: number }> = useMemo(
    () => [
      { id: 'all', label: t.allGames, count: categoryCounts.all },
      { id: 'nepali', label: t.catNepali, count: categoryCounts.nepali },
      { id: 'board_cards', label: t.catBoard, count: categoryCounts.board_cards },
      { id: 'kids', label: t.catKids, count: categoryCounts.kids },
    ],
    [categoryCounts, t.allGames, t.catBoard, t.catKids, t.catNepali]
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
    if (!menuOpen) return;
    const onClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [menuOpen]);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage restrictions
    }
  }, [lang]);

  useEffect(() => {
    if (activeMeta) {
      document.title =
        lang === 'ne'
          ? `${activeMeta.titleNe} · Granshi Games`
          : `${activeMeta.titleEn} · Granshi Games`;
    } else {
      document.title =
        lang === 'ne'
          ? 'Granshi Games · निःशुल्क नेपाली खेलहरू'
          : 'Granshi Games · Free Nepali Games & Classics';
    }
  }, [activeMeta, lang]);

  const toggleLang = () => {
    setLang((prev) => (prev === 'en' ? 'ne' : 'en'));
  };

  const openGame = (id: GameType) => {
    setMenuOpen(false);
    setActiveGame(id);
    updateUrlForGame(id, isEmbed);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exitGame = () => {
    setActiveGame(null);
    updateUrlForGame(null, isEmbed);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    searchInputRef.current?.blur();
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
        <div className="sticky top-0 z-50 flex items-center justify-between gap-2 border-b border-white/10 bg-[#0D1826]/95 px-3 py-2 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={exitGame}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{t.allGames}</span>
            </button>
            <div className="min-w-0 truncate text-sm font-bold text-white">
              {lang === 'ne'
                ? activeMeta?.titleNe || 'खेल'
                : activeMeta?.titleEn || 'Game'}
            </div>
          </div>
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex shrink-0 items-center rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            {t.langSwitch}
          </button>
        </div>

        <div className="relative flex-1 overflow-auto">
          <Suspense
            fallback={
              <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
                <Gamepad2 className="h-10 w-10 animate-pulse text-emerald-400" />
                <div className="text-sm font-medium text-slate-200">
                  {lang === 'ne'
                    ? `${activeMeta?.titleNe || 'खेल'} ${t.loading}`
                    : `${t.loading} ${activeMeta?.titleEn || 'game'}`}
                </div>
                <div className="text-xs text-slate-400">{t.loadingSub}</div>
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
                <span className="font-semibold text-white">{t.playBarNoteBold}</span>{' '}
                {t.playBarNote}
              </div>
              <a
                href={APK_DOWNLOAD_URL}
                download="g-chautari-latest.apk"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>{t.playBarButton}</span>
              </a>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#FAF9F6] text-[#0F1D2F]">
      <header className="sticky top-0 z-30 border-b border-[#E8E5DE] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <a
            href={SITE_HOME_URL}
            className="flex min-w-0 items-center gap-2.5 text-[#0F1D2F] no-underline"
          >
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#0F1D2F] text-lg font-bold text-white"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              G
            </span>
            <span
              className="truncate text-[21px] font-bold tracking-tight text-[#0F1D2F]"
              style={{ fontFamily: "'Fraunces', Georgia, serif" }}
            >
              {t.brand}
            </span>
          </a>

          <div className="relative flex shrink-0 items-center gap-2" ref={menuRef}>
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex h-9 items-center justify-center rounded-[10px] border border-[#DFDCD4] bg-white px-3.5 text-sm font-medium text-[#0F1D2F] transition hover:border-[#0F1D2F]/35 hover:bg-[#F4F2ED]"
            >
              {t.langSwitch}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Menu"
              aria-expanded={menuOpen}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#DFDCD4] bg-white text-[#0F1D2F] transition hover:border-[#0F1D2F]/35 hover:bg-[#F4F2ED]"
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-11 z-40 w-56 overflow-hidden rounded-xl border border-[#E6E3DC] bg-white py-1.5 shadow-lg shadow-[#0F1D2F]/10">
                <a
                  href={SITE_HOME_URL}
                  className="flex items-center justify-between px-3.5 py-2.5 text-sm font-medium text-[#0F1D2F] hover:bg-[#F4F2ED]"
                >
                  <span>{t.menuHome}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#647082]" />
                </a>
                <a
                  href={`${SITE_HOME_URL}tools/`}
                  className="flex items-center justify-between px-3.5 py-2.5 text-sm font-medium text-[#0F1D2F] hover:bg-[#F4F2ED]"
                >
                  <span>{t.menuTools}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#647082]" />
                </a>
                <div className="my-1 border-t border-[#ECE9E2]" />
                <a
                  href={APK_DOWNLOAD_URL}
                  download="g-chautari-latest.apk"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-[#0F1D2F] hover:bg-[#F4F2ED]"
                >
                  <Download className="h-4 w-4 text-[#0F1D2F]" />
                  <span>{t.menuApk}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-10 pt-5 sm:pt-7">
        <h1
          className="text-[28px] font-bold leading-tight tracking-tight text-[#0F1D2F] sm:text-[34px]"
          style={{
            fontFamily:
              lang === 'ne'
                ? "'Noto Sans Devanagari', 'Fraunces', sans-serif"
                : "'Fraunces', Georgia, serif",
          }}
        >
          {t.heading}
        </h1>

        <form onSubmit={handleSearchSubmit} className="mt-4 flex items-center gap-2.5">
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="min-w-0 flex-1 rounded-xl border border-[#DFDCD4] bg-white px-4 py-3 text-[15px] text-[#0F1D2F] placeholder:text-[#7B8494] focus:border-[#0F1D2F] focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 rounded-xl bg-[#0F1D2F] px-5 py-3 text-[15px] font-semibold text-white transition hover:bg-[#192B44]"
          >
            {t.searchButton}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap gap-2">
          {categoryTabs.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-[10px] border px-3.5 py-1.5 text-[13px] font-medium transition ${
                  active
                    ? 'border-[#0F1D2F] bg-[#0F1D2F] text-white'
                    : 'border-[#DFDCD4] bg-white text-[#273446] hover:border-[#0F1D2F]/35 hover:bg-[#F5F3EE]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={active ? 'text-white/75' : 'text-[#7B8494]'}>
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {filteredGames.length === 0 ? (
          <div className="mt-6 rounded-xl border border-[#E6E3DC] bg-white px-6 py-12 text-center text-sm text-[#5A6472]">
            {t.empty}
          </div>
        ) : (
          <section className="mt-5 grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 md:grid-cols-5">
            {filteredGames.map((game) => (
              <button
                key={game.id}
                type="button"
                onClick={() => openGame(game.id)}
                className="group flex h-full flex-col overflow-hidden rounded-xl border border-[#E6E3DC] bg-white text-center shadow-[0_1px_2px_rgba(15,29,47,0.04)] transition hover:-translate-y-0.5 hover:border-[#0F1D2F]/35 hover:shadow-[0_6px_18px_rgba(15,29,47,0.08)]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#0F1D2F]">
                  <img
                    src={resolvePortalImage(game.image)}
                    alt={`${game.titleEn} (${game.titleNe})`}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                  />
                </div>
                <div className="flex flex-1 items-center justify-center px-1.5 py-2.5 sm:px-2">
                  <span className="line-clamp-2 text-[12px] font-semibold leading-snug text-[#0F1D2F] sm:text-[13px]">
                    {lang === 'ne' ? game.titleNe : game.titleEn}
                  </span>
                </div>
              </button>
            ))}
          </section>
        )}

        <section className="mt-8 rounded-2xl border border-[#E6E3DC] bg-white p-4 sm:p-5">
          <div className="flex flex-col items-center justify-between gap-3 text-center sm:flex-row sm:text-left">
            <div className="max-w-xl space-y-1">
              <h2 className="text-[15px] font-bold text-[#0F1D2F]">{t.ctaTitle}</h2>
              <p className="text-xs leading-relaxed text-[#5A6472]">{t.ctaDesc}</p>
            </div>
            <a
              href={APK_DOWNLOAD_URL}
              download="g-chautari-latest.apk"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#0F1D2F] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#192B44]"
            >
              <Download className="h-4 w-4" />
              <span>{t.ctaButton}</span>
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E8E5DE] bg-white px-4 py-4 text-center text-xs text-[#647082]">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row">
          <span>© {new Date().getFullYear()} {t.footer}</span>
          <a
            href={APK_DOWNLOAD_URL}
            download="g-chautari-latest.apk"
            rel="noopener noreferrer"
            className="font-semibold text-[#0F1D2F] hover:underline"
          >
            {t.menuApk} →
          </a>
        </div>
      </footer>
    </div>
  );
}
