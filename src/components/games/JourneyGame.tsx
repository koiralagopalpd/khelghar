import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bomb,
  ChevronRight,
  Hammer,
  Map as MapIcon,
  RefreshCw,
  Rocket,
  ShoppingBag,
  Shuffle,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DISTRICTS,
  KATHMANDU,
  POPULAR_DISTRICT_NAMES,
  checkpointIndex,
  makeCheckpoints,
  normText,
  sampleLine,
} from '../../game/districts';
import {
  CANDY_COLORS,
  CANDY_HEX,
  CANDY_NE_NAME,
  buildLevelConfig,
  createPlayableBoard,
  findHintPair,
  findMatchGroups,
  isAdjacent,
  newCandy,
  shufflePlayableBoard,
} from '../../game/engine';
import { soundFX } from '../../game/sound';
import type {
  BeamFX,
  BoardState,
  BoosterType,
  CandyColor,
  Checkpoint,
  District,
  FloatingTextFX,
  Inventory,
  LevelConfig,
  ParticleFX,
  Place,
  ShockwaveFX,
} from '../../game/types';
import { BoardEffectsLayer, CandySVG } from './CandyVisuals';
import { RouteMap } from './RouteMap';
import { GameTopMenu } from './GameTopMenu';
import { GAME_SETTINGS_EVENT } from '../../lib/gameSettings';
import { soundFX as globalSoundFX } from '../../lib/sound';

const STORE_KEY = 'khelghar.yatra.progress.v2';
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const COMBO_WORDS = ['', '', 'मीठो! Sweet!', 'वाह! Tasty!', 'कमाल! Divine!', 'अद्भुत! Delicious!'];

interface StoredYatraProgress {
  level: number;
  stars: number;
  inventory: Inventory;
  district: string | null;
  progress: number;
}

function readStoredYatraProgress(): StoredYatraProgress {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        level: Number.isFinite(p.level) ? Math.max(1, Math.min(100, p.level)) : 1,
        stars: Number.isFinite(p.stars) ? Math.max(0, p.stars) : 0,
        inventory: {
          hammer: Number.isFinite(p?.inventory?.hammer) ? Math.max(0, p.inventory.hammer) : 2,
          bomb: Number.isFinite(p?.inventory?.bomb) ? Math.max(0, p.inventory.bomb) : 1,
          rocket: Number.isFinite(p?.inventory?.rocket) ? Math.max(0, p.inventory.rocket) : 1,
        },
        district: typeof p.district === 'string' && p.district ? p.district : null,
        progress: Number.isFinite(p.progress) ? Math.max(0, Math.min(100, p.progress)) : 0,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    level: 1,
    stars: 0,
    inventory: { hammer: 2, bomb: 1, rocket: 1 },
    district: null,
    progress: 0,
  };
}

export function JourneyGame({ onExit }: { onExit?: () => void }) {
  const initialStored = useMemo(() => readStoredYatraProgress(), []);
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState<District | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<{
    district: string;
    level: number;
    stars: number;
    progress: number;
  } | null>(() =>
    initialStored.district
      ? {
          district: initialStored.district,
          level: initialStored.level,
          stars: initialStored.stars,
          progress: initialStored.progress,
        }
      : null
  );

  const [route, setRoute] = useState<number[][]>([]);
  const [routeIsApproximate, setRouteIsApproximate] = useState(false);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [mapStatus, setMapStatus] = useState('');
  const [loadingRoute, setLoadingRoute] = useState(false);

  const [level, setLevel] = useState(initialStored.level);
  const [stars, setStars] = useState(initialStored.stars);
  const [inventory, setInventory] = useState<Inventory>(initialStored.inventory);
  const [journeyProgress, setJourneyProgress] = useState(initialStored.progress);

  const [levelConfig, setLevelConfig] = useState<LevelConfig>(() => buildLevelConfig(initialStored.level));
  const [board, setBoard] = useState<BoardState>(createPlayableBoard);
  const [jelly, setJelly] = useState<number[]>(() => new Array(64).fill(0));
  const [score, setScore] = useState(0);
  const [collected, setCollected] = useState(0);
  const [moves, setMoves] = useState(26);

  const [selected, setSelected] = useState<number | null>(null);
  const [invalidPair, setInvalidPair] = useState<[number, number] | null>(null);
  const [hintPair, setHintPair] = useState<[number, number] | null>(null);
  const [booster, setBooster] = useState<BoosterType | null>(null);
  const [resolving, setResolving] = useState(false);
  const [sugarCrushing, setSugarCrushing] = useState(false);
  const [won, setWon] = useState(false);
  const [lost, setLost] = useState(false);
  const [earnedStars, setEarnedStars] = useState(1);
  const [showShop, setShowShop] = useState(false);
  const [mapPeek, setMapPeek] = useState(false);
  const [swappingPair, setSwappingPair] = useState<{
    a: number;
    b: number;
    dx: number;
    dy: number;
  } | null>(null);

  // Visual FX states
  const [particles, setParticles] = useState<ParticleFX[]>([]);
  const [beams, setBeams] = useState<BeamFX[]>([]);
  const [shockwaves, setShockwaves] = useState<ShockwaveFX[]>([]);
  const [floatingTexts, setFloatingTexts] = useState<FloatingTextFX[]>([]);
  const [comboBanner, setComboBanner] = useState('');
  const [comboId, setComboId] = useState(0);
  const [boardShaking, setBoardShaking] = useState(false);

  // Authoritative refs to avoid stale closures inside async cascade loops
  const boardRef = useRef(board);
  boardRef.current = board;
  const jellyRef = useRef(jelly);
  jellyRef.current = jelly;
  const scoreRef = useRef(score);
  scoreRef.current = score;
  const collectedRef = useRef(collected);
  collectedRef.current = collected;
  const movesRef = useRef(moves);
  movesRef.current = moves;
  const levelConfigRef = useRef(levelConfig);
  levelConfigRef.current = levelConfig;

  const fxSeq = useRef(1);
  const runTokenRef = useRef(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ index: number; x: number; y: number; fired: boolean } | null>(null);

  // Persist progress
  useEffect(() => {
    try {
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          level,
          stars,
          inventory,
          district: district?.en || savedSnapshot?.district || null,
          progress: journeyProgress,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [level, stars, inventory, district, journeyProgress, savedSnapshot]);

  const popularDistricts = useMemo(
    () => POPULAR_DISTRICT_NAMES.map((name) => DISTRICTS.find((d) => d.en === name)).filter(Boolean) as District[],
    []
  );

  const suggestions = useMemo(() => {
    const q = normText(query.trim());
    if (!q) return [];
    return DISTRICTS.filter((d) => [d.ne, d.en, d.hq, ...d.aliases].some((x) => normText(x).includes(q))).slice(0, 8);
  }, [query]);

  const spawnFX = useCallback(
    (opts: {
      clearedIndices?: number[];
      boardSnapshot?: BoardState;
      newBeams?: Omit<BeamFX, 'id'>[];
      newShockwaves?: Omit<ShockwaveFX, 'id'>[];
      floatText?: { index: number; text: string; color: string };
      shake?: boolean;
    }) => {
      const idPrefix = `${fxSeq.current++}-`;
      const createdParticles: ParticleFX[] = [];
      if (opts.clearedIndices && opts.boardSnapshot) {
        opts.clearedIndices.forEach((idx) => {
          const piece = opts.boardSnapshot![idx];
          if (!piece) return;
          const r = Math.floor(idx / 8);
          const c = idx % 8;
          const hex = CANDY_HEX[piece.color];
          for (let k = 0; k < 4; k++) {
            const angle = (Math.PI * 2 * k) / 4 + Math.random() * 0.8;
            const dist = 18 + Math.random() * 28;
            createdParticles.push({
              id: `${idPrefix}p-${idx}-${k}`,
              row: r,
              col: c,
              color: hex,
              tx: Math.round(Math.cos(angle) * dist),
              ty: Math.round(Math.sin(angle) * dist),
              size: 5 + Math.round(Math.random() * 4),
            });
          }
        });
      }

      if (createdParticles.length) {
        setParticles((prev) => [...prev.slice(-48), ...createdParticles]);
        window.setTimeout(() => {
          const ids = new Set(createdParticles.map((p) => p.id));
          setParticles((prev) => prev.filter((p) => !ids.has(p.id)));
        }, 500);
      }

      if (opts.newBeams?.length) {
        const bList = opts.newBeams.map((b, idx) => ({ ...b, id: `${idPrefix}b-${idx}` }));
        setBeams((prev) => [...prev, ...bList]);
        window.setTimeout(() => {
          const ids = new Set(bList.map((b) => b.id));
          setBeams((prev) => prev.filter((b) => !ids.has(b.id)));
        }, 360);
      }

      if (opts.newShockwaves?.length) {
        const sList = opts.newShockwaves.map((s, idx) => ({ ...s, id: `${idPrefix}s-${idx}` }));
        setShockwaves((prev) => [...prev, ...sList]);
        window.setTimeout(() => {
          const ids = new Set(sList.map((s) => s.id));
          setShockwaves((prev) => prev.filter((s) => !ids.has(s.id)));
        }, 440);
      }

      if (opts.floatText) {
        const ft: FloatingTextFX = {
          id: `${idPrefix}f`,
          row: Math.floor(opts.floatText.index / 8),
          col: opts.floatText.index % 8,
          text: opts.floatText.text,
          color: opts.floatText.color,
        };
        setFloatingTexts((prev) => [...prev.slice(-10), ft]);
        window.setTimeout(() => {
          setFloatingTexts((prev) => prev.filter((x) => x.id !== ft.id));
        }, 860);
      }

      if (opts.shake) {
        setBoardShaking(true);
        window.setTimeout(() => setBoardShaking(false), 320);
      }
    },
    []
  );

  const showComboCallout = useCallback((text: string) => {
    if (!text) return;
    setComboId((v) => v + 1);
    setComboBanner(text);
    window.setTimeout(() => {
      setComboBanner((cur) => (cur === text ? '' : cur));
    }, 1150);
  }, []);

  const loadJourney = useCallback(async (d: District, startLevel = 1) => {
    setLoadingRoute(true);
    setMapStatus('वास्तविक सडक मार्ग खोजिँदैछ…');
    setRoute([]);
    setPlaces([]);
    setCheckpoints([]);
    setDistrict(d);
    setLevel(startLevel);
    setQuery(d.ne);

    try {
      const response = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${d.lon},${d.lat};${KATHMANDU.lon},${KATHMANDU.lat}?overview=full&geometries=geojson&steps=true`
      );
      if (!response.ok) throw new Error('route');
      const data = await response.json();
      if (data.code !== 'Ok' || !data.routes?.[0]?.geometry?.coordinates?.length) throw new Error('route');
      const coords = data.routes[0].geometry.coordinates as number[][];
      setRoute(coords);
      setRouteIsApproximate(false);
      setMapStatus('OpenStreetMap सडक र उचाइ जाँच हुँदैछ…');

      let elevations: number[] = [];
      try {
        const ep = sampleLine(coords, 100);
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${ep.map((p) => p[1]).join(',')}&longitude=${ep.map((p) => p[0]).join(',')}`;
        const er = await fetch(url);
        if (er.ok) {
          const ed = await er.json();
          if (Array.isArray(ed.elevation) && ed.elevation.length === 100) elevations = ed.elevation;
        }
      } catch {
        // Optional elevation data
      }

      let found: Place[] = [];
      let landmarksLoaded = false;
      try {
        const picks = sampleLine(coords, Math.min(20, Math.max(8, Math.floor(coords.length / 15))));
        const clauses = picks.map(
          (p) => `node(around:1300,${p[1]},${p[0]})[name];way(around:1300,${p[1]},${p[0]})[name];`
        );
        const ql = `[out:json][timeout:18];(${clauses.join('')});out center tags;`;
        const pr = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: 'data=' + encodeURIComponent(ql),
        });
        if (pr.ok) {
          const pd = await pr.json();
          found = (pd.elements || [])
            .map((e: { tags?: Record<string, string>; lat?: number; lon?: number; center?: { lat: number; lon: number } }) => ({
              name: e.tags?.['name:ne'] || e.tags?.name || e.tags?.['name:en'] || '',
              type: e.tags?.bridge
                ? 'पुल'
                : e.tags?.tourism === 'hotel' || e.tags?.tourism === 'guest_house'
                ? 'होटल'
                : e.tags?.leisure === 'garden'
                ? 'बगैँचा'
                : e.tags?.leisure === 'park'
                ? 'पार्क'
                : e.tags?.tourism
                ? 'पर्यटकीय स्थल'
                : e.tags?.amenity === 'restaurant' || e.tags?.amenity === 'cafe'
                ? 'रेस्टुरेन्ट'
                : e.tags?.amenity === 'hospital'
                ? 'अस्पताल'
                : e.tags?.amenity === 'fuel'
                ? 'पेट्रोल पम्प'
                : e.tags?.amenity === 'place_of_worship'
                ? 'मन्दिर'
                : e.tags?.highway
                ? 'सडक/चोक'
                : 'चिनिएको स्थान',
              lat: e.lat ?? e.center?.lat ?? NaN,
              lon: e.lon ?? e.center?.lon ?? NaN,
            }))
            .filter((p: Place) => Boolean(p.name) && Number.isFinite(p.lat) && Number.isFinite(p.lon));
          landmarksLoaded = true;
        }
      } catch {
        // Overpass optional
      }

      setPlaces(found);
      setCheckpoints(makeCheckpoints(coords, found, elevations));
      const landmarkStatus = landmarksLoaded
        ? found.length
          ? `${found.length} वटा नाम भएका वास्तविक स्थान भेटिए।`
          : 'नजिकका नाम भएका वास्तविक स्थान भेटिएनन्।'
        : 'सडक मार्ग तयार भयो।';
      setMapStatus(
        `${landmarkStatus} ${
          elevations.length === 100 ? 'भू-उचाइका आधारमा कठिनाइ निर्धारण भयो।' : 'कठिनाइ चरणअनुसार बढ्छ।'
        }`
      );
    } catch {
      const coords = [
        [d.lon, d.lat],
        [KATHMANDU.lon, KATHMANDU.lat],
      ];
      setRoute(coords);
      setRouteIsApproximate(true);
      setPlaces([]);
      setCheckpoints(makeCheckpoints(coords, []));
      setMapStatus('सडक रुट सेवा अहिले उपलब्ध भएन; अनुमानित मार्ग देखाइएको छ।');
    } finally {
      setLoadingRoute(false);
    }
  }, []);

  const initLevel = useCallback(
    (n: number) => {
      runTokenRef.current += 1;
      const cp = checkpoints[checkpointIndex(n, checkpoints.length)];
      const cfg = buildLevelConfig(n, cp?.difficulty);
      const freshBoard = createPlayableBoard();

      setLevelConfig(cfg);
      levelConfigRef.current = cfg;

      setBoard(freshBoard);
      boardRef.current = freshBoard;

      setJelly([...cfg.initialJelly]);
      jellyRef.current = [...cfg.initialJelly];

      setScore(0);
      scoreRef.current = 0;

      setCollected(0);
      collectedRef.current = 0;

      setMoves(cfg.moves);
      movesRef.current = cfg.moves;

      setSelected(null);
      setHintPair(null);
      setInvalidPair(null);
      setWon(false);
      setLost(false);
      setBooster(null);
      setResolving(false);
      setSugarCrushing(false);
      setShowShop(false);
      setMapPeek(false);
      setSwappingPair(null);
      setComboBanner('');
      setParticles([]);
      setBeams([]);
      setShockwaves([]);
      setFloatingTexts([]);
    },
    [checkpoints]
  );

  useEffect(() => {
    if (district) {
      initLevel(level);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [district, level]);

  // Idle 3.8-second hint pulse just like Candy Crush
  useEffect(() => {
    if (!district || resolving || won || lost || booster || sugarCrushing) {
      setHintPair(null);
      return;
    }
    const t = window.setTimeout(() => {
      const hint = findHintPair(boardRef.current);
      if (hint) setHintPair(hint);
    }, 3800);
    return () => window.clearTimeout(t);
  }, [district, board, resolving, won, lost, booster, sugarCrushing]);

  const checkWinOrLoss = useCallback(
    async (
      token: number,
      curBoard: BoardState,
      curScore: number,
      curCollected: number,
      curJelly: number[],
      curMoves: number
    ) => {
      if (runTokenRef.current !== token) return;
      const cfg = levelConfigRef.current;

      const jellyLeft = curJelly.reduce((acc, v) => acc + v, 0);
      const scoreOk = curScore >= cfg.goalScore;
      const collectOk = curCollected >= cfg.targetCount;
      const jellyOk = jellyLeft === 0;

      const objectiveDone =
        cfg.mode === 'jelly'
          ? jellyOk
          : cfg.mode === 'collect'
          ? collectOk
          : cfg.mode === 'both'
          ? scoreOk && collectOk
          : scoreOk;

      if (objectiveDone) {
        let finalScore = curScore;
        if (curMoves > 0) {
          setSugarCrushing(true);
          showComboCallout('सुगर क्रश! Sugar Crush!');
          soundFX.sugarCrush();
          const working = [...curBoard];
          for (let m = curMoves; m > 0; m--) {
            if (runTokenRef.current !== token) return;
            const nonNull = working.map((p, idx) => (p ? idx : -1)).filter((idx) => idx >= 0);
            const pick = nonNull[Math.floor(Math.random() * nonNull.length)] ?? Math.floor(Math.random() * 64);
            const colorHex = working[pick] ? CANDY_HEX[working[pick]!.color] : '#facc15';
            spawnFX({
              clearedIndices: [pick],
              boardSnapshot: working,
              newShockwaves: [{ row: Math.floor(pick / 8), col: pick % 8, color: colorHex }],
              floatText: { index: pick, text: '+150', color: '#fde047' },
            });
            soundFX.match(Math.min(6, m));
            finalScore += 150;
            setScore(finalScore);
            scoreRef.current = finalScore;
            setMoves(m - 1);
            movesRef.current = m - 1;
            await sleep(105);
          }
          setSugarCrushing(false);
        }

        if (runTokenRef.current !== token) return;
        const starsNow =
          finalScore >= cfg.starThresholds[2] ? 3 : finalScore >= cfg.starThresholds[1] ? 2 : 1;
        setEarnedStars(starsNow);
        setWon(true);
        setJourneyProgress((prev) => Math.max(prev, cfg.level));
        setStars((prev) => prev + starsNow);
        soundFX.win();
        return;
      }

      if (curMoves <= 0) {
        setLost(true);
        soundFX.lose();
      }
    },
    [showComboCallout, spawnFX]
  );

  const settleBoard = useCallback(
    async (
      initialBoard: BoardState,
      options: {
        initialBonus?: number;
        preCleared?: Set<number>;
        pivotIndices?: number[];
        forceDropFirst?: boolean;
        preBeams?: Omit<BeamFX, 'id'>[];
        preShockwaves?: Omit<ShockwaveFX, 'id'>[];
        alreadyActivated?: Set<number>;
        shakeFirst?: boolean;
      } = {}
    ) => {
      const token = runTokenRef.current;
      setResolving(true);
      setHintPair(null);

      let b: BoardState = initialBoard.map((c) => (c ? { ...c, isNew: false } : null));
      const j = [...jellyRef.current];
      let accScore = scoreRef.current + (options.initialBonus ?? 0);
      let accCollected = collectedRef.current;
      const cfg = levelConfigRef.current;

      const detonateSpecialIntoSet = (
        index: number,
        piece: NonNullable<BoardState[number]>,
        clearedSet: Set<number>,
        beamsOut: Omit<BeamFX, 'id'>[],
        shockwavesOut: Omit<ShockwaveFX, 'id'>[]
      ) => {
        const r = Math.floor(index / 8);
        const c = index % 8;
        const hex = CANDY_HEX[piece.color];
        if (piece.special === 'striped-h') {
          beamsOut.push({ orientation: 'h', index: r, color: hex });
          soundFX.striped();
          for (let x = 0; x < 8; x++) clearedSet.add(r * 8 + x);
        } else if (piece.special === 'striped-v') {
          beamsOut.push({ orientation: 'v', index: c, color: hex });
          soundFX.striped();
          for (let y = 0; y < 8; y++) clearedSet.add(y * 8 + c);
        } else if (piece.special === 'wrapped') {
          shockwavesOut.push({ row: r, col: c, color: hex, large: false });
          soundFX.bomb();
          for (let y = Math.max(0, r - 1); y <= Math.min(7, r + 1); y++) {
            for (let x = Math.max(0, c - 1); x <= Math.min(7, c + 1); x++) {
              clearedSet.add(y * 8 + x);
            }
          }
        } else if (piece.special === 'color-bomb') {
          soundFX.colorBomb();
          shockwavesOut.push({ row: r, col: c, color: '#f472b6', large: true });
          const counts = CANDY_COLORS.map((col) => ({
            col,
            count: b.filter((cell) => cell?.color === col).length,
          })).sort((x, y) => y.count - x.count);
          const bestColor = counts[0]?.col;
          if (bestColor) {
            b.forEach((cell, idx) => {
              if (cell?.color === bestColor) clearedSet.add(idx);
            });
          }
        }
      };

      if (options.preCleared && options.preCleared.size > 0) {
        const clearedSet = new Set<number>(options.preCleared);
        const queue = [...clearedSet];
        const activated = new Set<number>(options.alreadyActivated ?? []);
        const beamsOut: Omit<BeamFX, 'id'>[] = [...(options.preBeams ?? [])];
        const shocksOut: Omit<ShockwaveFX, 'id'>[] = [...(options.preShockwaves ?? [])];
        let hadBomb = Boolean(options.shakeFirst);

        while (queue.length) {
          const idx = queue.shift()!;
          const piece = b[idx];
          if (!piece || piece.special === 'none' || activated.has(idx)) continue;
          activated.add(idx);
          if (piece.special === 'wrapped' || piece.special === 'color-bomb') hadBomb = true;
          const prevSize = clearedSet.size;
          detonateSpecialIntoSet(idx, piece, clearedSet, beamsOut, shocksOut);
          if (clearedSet.size > prevSize) {
            clearedSet.forEach((nIdx) => {
              if (!activated.has(nIdx) && b[nIdx]?.special !== 'none') queue.push(nIdx);
            });
          }
        }

        let jellyBroken = false;
        clearedSet.forEach((idx) => {
          const piece = b[idx];
          if (piece && piece.color === cfg.targetColor) accCollected += 1;
          if (j[idx] > 0) {
            j[idx] -= 1;
            jellyBroken = true;
          }
        });
        if (jellyBroken) soundFX.jellyCrack();

        const points = clearedSet.size * 45 + activated.size * 60;
        accScore += points;

        spawnFX({
          clearedIndices: [...clearedSet],
          boardSnapshot: b,
          newBeams: beamsOut,
          newShockwaves: shocksOut,
          floatText: { index: [...clearedSet][0], text: `+${points}`, color: '#fde047' },
          shake: hadBomb || activated.size > 0,
        });

        clearedSet.forEach((idx) => {
          b[idx] = null;
        });

        setBoard([...b]);
        boardRef.current = b;
        setJelly([...j]);
        jellyRef.current = j;
        setScore(accScore);
        scoreRef.current = accScore;
        setCollected(accCollected);
        collectedRef.current = accCollected;
        await sleep(220);
        if (runTokenRef.current !== token) return;
      }

      let cascade = 0;
      let forceDrop = Boolean(options.forceDropFirst || (options.preCleared && options.preCleared.size > 0));
      let loops = 0;

      while (loops++ < 22) {
        if (runTokenRef.current !== token) return;

        if (forceDrop || b.some((c) => c === null)) {
          for (let col = 0; col < 8; col++) {
            const stack: NonNullable<BoardState[number]>[] = [];
            for (let r = 7; r >= 0; r--) {
              const cell = b[r * 8 + col];
              if (cell) stack.push({ ...cell, isNew: false });
            }
            for (let r = 7; r >= 0; r--) {
              const idxFromBottom = 7 - r;
              b[r * 8 + col] = stack[idxFromBottom] ?? newCandy(undefined, 'none', true);
            }
          }
          forceDrop = false;
          setBoard([...b]);
          boardRef.current = b;
          await sleep(195);
          if (runTokenRef.current !== token) return;
        }

        const groups = findMatchGroups(b, loops === 1 ? options.pivotIndices ?? [] : []);
        if (groups.length === 0) break;

        cascade += 1;
        soundFX.match(cascade);

        const clearedSet = new Set<number>();
        const spawns: { idx: number; color: CandyColor; special: NonNullable<BoardState[number]>['special'] }[] = [];

        groups.forEach((g) => {
          g.indices.forEach((idx) => clearedSet.add(idx));
          if (g.specialToSpawn !== 'none') {
            spawns.push({ idx: g.spawnIndex, color: g.color, special: g.specialToSpawn });
          }
        });

        const queue = [...clearedSet];
        const activated = new Set<number>();
        const beamsOut: Omit<BeamFX, 'id'>[] = [];
        const shocksOut: Omit<ShockwaveFX, 'id'>[] = [];
        let hadBomb = false;

        while (queue.length) {
          const idx = queue.shift()!;
          const piece = b[idx];
          if (!piece || piece.special === 'none' || activated.has(idx)) continue;
          activated.add(idx);
          if (piece.special === 'wrapped' || piece.special === 'color-bomb') hadBomb = true;
          detonateSpecialIntoSet(idx, piece, clearedSet, beamsOut, shocksOut);
          clearedSet.forEach((nIdx) => {
            if (!activated.has(nIdx) && b[nIdx]?.special !== 'none') queue.push(nIdx);
          });
        }

        if (spawns.length > 0) soundFX.createSpecial();

        let jellyBroken = false;
        clearedSet.forEach((idx) => {
          const piece = b[idx];
          if (piece && piece.color === cfg.targetColor) accCollected += 1;
          if (j[idx] > 0) {
            j[idx] -= 1;
            jellyBroken = true;
          }
        });
        if (jellyBroken) soundFX.jellyCrack();

        const cascadePoints = clearedSet.size * (30 + cascade * 18) + spawns.length * 60 + activated.size * 80;
        accScore += cascadePoints;

        const focusIdx = spawns[0]?.idx ?? [...clearedSet][0];
        spawnFX({
          clearedIndices: [...clearedSet],
          boardSnapshot: b,
          newBeams: beamsOut,
          newShockwaves: shocksOut,
          floatText: {
            index: focusIdx,
            text: `+${cascadePoints}`,
            color: cascade >= 2 ? '#f472b6' : '#fef08a',
          },
          shake: hadBomb || cascade >= 3,
        });

        if (cascade >= 2) {
          showComboCallout(COMBO_WORDS[Math.min(COMBO_WORDS.length - 1, cascade)]);
        }

        clearedSet.forEach((idx) => {
          b[idx] = null;
        });
        spawns.forEach((sp) => {
          b[sp.idx] = newCandy(sp.color, sp.special, true);
        });

        setBoard([...b]);
        boardRef.current = b;
        setJelly([...j]);
        jellyRef.current = j;
        setScore(accScore);
        scoreRef.current = accScore;
        setCollected(accCollected);
        collectedRef.current = accCollected;

        await sleep(170);
      }

      if (runTokenRef.current !== token) return;

      if (!findHintPair(b)) {
        b = shufflePlayableBoard(b);
        setBoard([...b]);
        boardRef.current = b;
        showComboCallout('चाल मिलाइयो! Shuffled!');
        await sleep(260);
      }

      if (runTokenRef.current !== token) return;
      setResolving(false);
      await checkWinOrLoss(token, b, accScore, accCollected, j, movesRef.current);
    },
    [checkWinOrLoss, showComboCallout, spawnFX]
  );

  const performSwap = useCallback(
    async (a: number, bIdx: number) => {
      if (resolving || won || lost || sugarCrushing || booster) return;
      if (!isAdjacent(a, bIdx)) return;

      const cur = boardRef.current;
      const pa = cur[a];
      const pb = cur[bIdx];
      if (!pa || !pb) return;

      setSelected(null);
      setHintPair(null);
      soundFX.swap();

      // Smooth slide animation between the two adjacent candies
      const ar = Math.floor(a / 8);
      const ac = a % 8;
      const br = Math.floor(bIdx / 8);
      const bc = bIdx % 8;
      setSwappingPair({ a, b: bIdx, dx: bc - ac, dy: br - ar });
      await sleep(85);
      setSwappingPair(null);

      const next: BoardState = cur.map((c) => (c ? { ...c, isNew: false } : null));
      next[a] = pb;
      next[bIdx] = pa;

      const aSpecial = pa.special;
      const bSpecial = pb.special;

      if (aSpecial !== 'none' && bSpecial !== 'none') {
        const nextMoves = Math.max(0, movesRef.current - 1);
        setMoves(nextMoves);
        movesRef.current = nextMoves;
        setBoard(next);
        boardRef.current = next;

        const preCleared = new Set<number>([a, bIdx]);
        const preBeams: Omit<BeamFX, 'id'>[] = [];
        const preShocks: Omit<ShockwaveFX, 'id'>[] = [];

        if (aSpecial === 'color-bomb' && bSpecial === 'color-bomb') {
          soundFX.colorBomb();
          showComboCallout('मेगा ब्लास्ट! MEGA CLEAR!');
          for (let i = 0; i < 64; i++) preCleared.add(i);
          preShocks.push({ row: Math.floor(bIdx / 8), col: bIdx % 8, color: '#f472b6', large: true });
          await settleBoard(next, {
            initialBonus: 900,
            preCleared,
            preShockwaves: preShocks,
            alreadyActivated: new Set([a, bIdx]),
            forceDropFirst: true,
            shakeFirst: true,
          });
          return;
        }

        if (aSpecial === 'color-bomb' || bSpecial === 'color-bomb') {
          const other = aSpecial === 'color-bomb' ? pb : pa;
          const colorBombIdx = aSpecial === 'color-bomb' ? bIdx : a;
          const targetColor =
            other.color === 'rainbow'
              ? CANDY_COLORS[Math.floor(Math.random() * CANDY_COLORS.length)]
              : other.color;
          const transformKind = other.special === 'wrapped' ? 'wrapped' : 'striped-h';

          soundFX.colorBomb();
          showComboCallout('कमाल कम्बो! SUPER COMBO!');

          const transformed = [...next];
          transformed.forEach((cell, idx) => {
            if (cell && cell.color === targetColor) {
              const kind =
                transformKind === 'wrapped'
                  ? 'wrapped'
                  : idx % 2 === 0
                  ? 'striped-h'
                  : 'striped-v';
              transformed[idx] = { ...cell, special: kind, isNew: true };
              preCleared.add(idx);
            }
          });

          setBoard(transformed);
          boardRef.current = transformed;
          await sleep(240);

          await settleBoard(transformed, {
            initialBonus: 450,
            preCleared,
            alreadyActivated: new Set([colorBombIdx]),
            forceDropFirst: true,
            shakeFirst: true,
          });
          return;
        }

        if (aSpecial === 'wrapped' && bSpecial === 'wrapped') {
          const r = Math.floor(bIdx / 8);
          const c = bIdx % 8;
          soundFX.bomb();
          showComboCallout('डबल बम! MEGA BOOM!');
          for (let y = Math.max(0, r - 2); y <= Math.min(7, r + 2); y++) {
            for (let x = Math.max(0, c - 2); x <= Math.min(7, c + 2); x++) {
              preCleared.add(y * 8 + x);
            }
          }
          preShocks.push({ row: r, col: c, color: '#facc15', large: true });
          await settleBoard(next, {
            initialBonus: 400,
            preCleared,
            preShockwaves: preShocks,
            alreadyActivated: new Set([a, bIdx]),
            forceDropFirst: true,
            shakeFirst: true,
          });
          return;
        }

        if (
          (aSpecial === 'wrapped' && (bSpecial === 'striped-h' || bSpecial === 'striped-v')) ||
          (bSpecial === 'wrapped' && (aSpecial === 'striped-h' || aSpecial === 'striped-v'))
        ) {
          const r = Math.floor(bIdx / 8);
          const c = bIdx % 8;
          soundFX.striped();
          soundFX.bomb();
          showComboCallout('महा-रकेट! GIANT CROSS!');
          for (let y = Math.max(0, r - 1); y <= Math.min(7, r + 1); y++) {
            preBeams.push({ orientation: 'h', index: y, color: '#fb7185' });
            for (let x = 0; x < 8; x++) preCleared.add(y * 8 + x);
          }
          for (let x = Math.max(0, c - 1); x <= Math.min(7, c + 1); x++) {
            preBeams.push({ orientation: 'v', index: x, color: '#38bdf8' });
            for (let y = 0; y < 8; y++) preCleared.add(y * 8 + x);
          }
          await settleBoard(next, {
            initialBonus: 450,
            preCleared,
            preBeams,
            alreadyActivated: new Set([a, bIdx]),
            forceDropFirst: true,
            shakeFirst: true,
          });
          return;
        }

        const r = Math.floor(bIdx / 8);
        const c = bIdx % 8;
        soundFX.striped();
        preBeams.push({ orientation: 'h', index: r, color: '#fde047' });
        preBeams.push({ orientation: 'v', index: c, color: '#38bdf8' });
        for (let x = 0; x < 8; x++) preCleared.add(r * 8 + x);
        for (let y = 0; y < 8; y++) preCleared.add(y * 8 + c);
        await settleBoard(next, {
          initialBonus: 260,
          preCleared,
          preBeams,
          alreadyActivated: new Set([a, bIdx]),
          forceDropFirst: true,
        });
        return;
      }

      if (aSpecial === 'color-bomb' || bSpecial === 'color-bomb') {
        const nextMoves = Math.max(0, movesRef.current - 1);
        setMoves(nextMoves);
        movesRef.current = nextMoves;
        setBoard(next);
        boardRef.current = next;

        const bombIdx = aSpecial === 'color-bomb' ? bIdx : a;
        const otherPiece = aSpecial === 'color-bomb' ? pa : pb;
        const targetColor = otherPiece.color === 'rainbow' ? CANDY_COLORS[0] : otherPiece.color;
        const preCleared = new Set<number>([bombIdx]);
        next.forEach((cell, idx) => {
          if (cell && cell.color === targetColor) preCleared.add(idx);
        });
        soundFX.colorBomb();
        showComboCallout('रङ्गीन धमाका! COLOR BLAST!');
        await settleBoard(next, {
          initialBonus: 280,
          preCleared,
          preShockwaves: [
            { row: Math.floor(bombIdx / 8), col: bombIdx % 8, color: CANDY_HEX[targetColor], large: true },
          ],
          alreadyActivated: new Set([bombIdx]),
          forceDropFirst: true,
          shakeFirst: true,
        });
        return;
      }

      const matchGroups = findMatchGroups(next, [a, bIdx]);
      if (matchGroups.length === 0) {
        soundFX.invalid();
        setResolving(true);
        setBoard(next);
        setInvalidPair([a, bIdx]);
        await sleep(220);
        setBoard(cur);
        setInvalidPair(null);
        setResolving(false);
        return;
      }

      const nextMoves = Math.max(0, movesRef.current - 1);
      setMoves(nextMoves);
      movesRef.current = nextMoves;
      setBoard(next);
      boardRef.current = next;
      await settleBoard(next, { pivotIndices: [bIdx, a] });
    },
    [booster, lost, resolving, settleBoard, showComboCallout, sugarCrushing, won]
  );

  const activateBoosterOnCell = useCallback(
    async (i: number) => {
      if (!booster || resolving || won || lost || sugarCrushing) return;
      if (booster === 'shuffle') {
        setBooster(null);
        return;
      }
      if (inventory[booster] <= 0) {
        setBooster(null);
        return;
      }

      setInventory((prev) => ({ ...prev, [booster]: prev[booster] - 1 }));
      const chosen = booster;
      setBooster(null);
      setSelected(null);

      const preCleared = new Set<number>();
      const preBeams: Omit<BeamFX, 'id'>[] = [];
      const preShocks: Omit<ShockwaveFX, 'id'>[] = [];
      const r = Math.floor(i / 8);
      const c = i % 8;

      if (chosen === 'hammer') {
        preCleared.add(i);
        soundFX.bomb();
        preShocks.push({ row: r, col: c, color: '#fbbf24' });
      } else if (chosen === 'bomb') {
        soundFX.bomb();
        preShocks.push({ row: r, col: c, color: '#f43f5e', large: true });
        for (let y = Math.max(0, r - 1); y <= Math.min(7, r + 1); y++) {
          for (let x = Math.max(0, c - 1); x <= Math.min(7, c + 1); x++) {
            preCleared.add(y * 8 + x);
          }
        }
      } else if (chosen === 'rocket') {
        soundFX.striped();
        preBeams.push({ orientation: 'h', index: r, color: '#38bdf8' });
        preBeams.push({ orientation: 'v', index: c, color: '#fb7185' });
        for (let x = 0; x < 8; x++) preCleared.add(r * 8 + x);
        for (let y = 0; y < 8; y++) preCleared.add(y * 8 + c);
      }

      await settleBoard(boardRef.current, {
        initialBonus: 120,
        preCleared,
        preBeams,
        preShockwaves: preShocks,
        forceDropFirst: true,
        shakeFirst: chosen === 'bomb',
      });
    },
    [booster, inventory, lost, resolving, settleBoard, sugarCrushing, won]
  );

  const handleCellClick = (i: number) => {
    if (resolving || won || lost || sugarCrushing) return;
    if (booster) {
      void activateBoosterOnCell(i);
      return;
    }
    if (selected === null) {
      setSelected(i);
      return;
    }
    if (selected === i) {
      setSelected(null);
      return;
    }
    if (isAdjacent(selected, i)) {
      void performSwap(selected, i);
    } else {
      setSelected(i);
    }
  };

  const handleShuffleBoard = () => {
    if (resolving || won || lost || sugarCrushing) return;
    soundFX.swap();
    const shuffled = shufflePlayableBoard(boardRef.current);
    setBoard(shuffled);
    boardRef.current = shuffled;
    setSelected(null);
    showComboCallout('बोर्ड मिलाइयो!');
  };

  useEffect(() => {
    const syncMute = () => {
      soundFX.muted = globalSoundFX.isMuted();
    };
    syncMute();
    window.addEventListener(GAME_SETTINGS_EVENT, syncMute);
    return () => window.removeEventListener(GAME_SETTINGS_EVENT, syncMute);
  }, []);

  const buyBooster = (item: 'hammer' | 'bomb' | 'rocket') => {
    const cost = item === 'hammer' ? 3 : item === 'bomb' ? 5 : 7;
    if (stars < cost) return;
    soundFX.createSpecial();
    setStars((v) => v - cost);
    setInventory((v) => ({ ...v, [item]: v[item] + 1 }));
  };

  const nextStage = useCallback(() => {
    if (level >= 100) {
      setLevel(1);
      setJourneyProgress(0);
      setStars((v) => v + 5);
    } else {
      setLevel((v) => Math.min(100, v + 1));
    }
  }, [level]);

  const handleBackToSelect = () => {
    if (district) {
      setDistrict(null);
    } else if (onExit) {
      onExit();
    }
  };

  const currentCp =
    checkpoints.length > 0
      ? checkpoints[checkpointIndex(Math.max(1, won ? level : journeyProgress || level), checkpoints.length)]
      : null;

  const remainingJellyLayers = jelly.reduce((acc, v) => acc + v, 0);
  const scorePct = Math.min(100, (score / levelConfig.starThresholds[2]) * 100);
  const star1Pct = (levelConfig.starThresholds[0] / levelConfig.starThresholds[2]) * 100;
  const star2Pct = (levelConfig.starThresholds[1] / levelConfig.starThresholds[2]) * 100;

  const objectiveLabel =
    levelConfig.mode === 'jelly'
      ? `जेली हटाउनुहोस् (${levelConfig.totalJellyLayers - remainingJellyLayers}/${levelConfig.totalJellyLayers})`
      : levelConfig.mode === 'collect'
      ? `${CANDY_NE_NAME[levelConfig.targetColor]} सङ्कलन (${Math.min(collected, levelConfig.targetCount)}/${levelConfig.targetCount})`
      : levelConfig.mode === 'both'
      ? `लक्ष्य ${levelConfig.goalScore} + ${CANDY_NE_NAME[levelConfig.targetColor]} ${Math.min(collected, levelConfig.targetCount)}/${levelConfig.targetCount}`
      : `स्कोर लक्ष्य (${Math.min(score, levelConfig.goalScore)}/${levelConfig.goalScore})`;

  const difficultyLabel =
    levelConfig.difficulty === 'hard'
      ? 'अप्ठ्यारो बाटो'
      : levelConfig.difficulty === 'medium'
      ? 'मध्यम बाटो'
      : 'सजिलो बाटो';

  // Screen 1: District Selection / Title Menu
  if (!district) {
    const resumeTarget = savedSnapshot ? DISTRICTS.find((d) => d.en === savedSnapshot.district) : null;

    return (
      <div className="h-full w-full overflow-y-auto bg-[radial-gradient(circle_at_top,#4c1d95_0%,#25104b_48%,#120826_100%)] text-white flex flex-col">
        <header className="flex items-center justify-between px-4 md:px-8 py-4 border-b border-white/10 bg-black/20 backdrop-blur-md">
          <div className="flex items-center gap-3">
            {onExit && (
              <button
                onClick={onExit}
                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 transition-colors cursor-pointer"
                aria-label="पछाडि फर्कनुहोस्"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <div>
              <h1 className="text-xl md:text-2xl font-black tracking-tight text-amber-300">
                यात्रा क्रश 🍬🇳🇵
              </h1>
              <p className="text-xs text-purple-200/80">७७ जिल्लाबाट काठमाडौंसम्मको म्याच-३ पजल यात्रा</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-amber-300 font-bold text-sm tabular-nums">
              <Star size={16} fill="currentColor" />
              <span>{stars}</span>
            </div>
            <GameTopMenu gameType="yatra" compact />
          </div>
        </header>

        <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 md:py-12 flex flex-col justify-center">
          <div className="text-center mb-8">
            <h2 className="text-3xl md:text-5xl font-black text-white leading-tight [text-wrap:balance]">
              तपाईंको यात्रा कहाँबाट सुरु गर्ने?
            </h2>
            <p className="text-purple-100/80 text-sm md:text-base mt-3 max-w-xl mx-auto">
              नेपालको कुनै पनि जिल्ला छान्नुहोस्। खेलको पछाडि लाइभ सडक नक्सा देखिन्छ, र हरेक चरण जित्दा नयाँ चौतारी खुल्छ।
            </p>
          </div>

          {resumeTarget && savedSnapshot && (
            <div className="mb-6 p-4 rounded-2xl bg-gradient-to-r from-amber-500/20 via-pink-500/20 to-purple-500/20 border border-amber-300/40 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold text-amber-300">अघिल्लो यात्रा जारी राख्नुहोस्</div>
                <div className="text-lg font-black">
                  {resumeTarget.ne} → काठमाडौं · चरण {savedSnapshot.level}/100
                </div>
              </div>
              <button
                onClick={() => void loadJourney(resumeTarget, savedSnapshot.level)}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black shadow-lg hover:brightness-105 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
              >
                यात्रा जारी राख्नुहोस् →
              </button>
            </div>
          )}

          <div className="relative mb-6">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="जिल्लाको नाम लेख्नुहोस् (जस्तै: कास्की / Kaski / Jhapa / Pokhara)"
              className="w-full rounded-2xl bg-white text-slate-900 px-5 py-4 text-base md:text-lg font-semibold shadow-2xl outline-none ring-2 ring-pink-400/50 focus:ring-amber-300"
              autoComplete="off"
            />
            {query && suggestions.length > 0 && (
              <div className="absolute z-30 top-full mt-2 w-full bg-white text-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-purple-200">
                {suggestions.map((d) => (
                  <button
                    key={d.en}
                    onClick={() => {
                      setJourneyProgress(0);
                      void loadJourney(d, 1);
                    }}
                    className="w-full text-left px-5 py-3.5 border-b border-slate-100 hover:bg-pink-50 flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="font-bold text-base">{d.ne}</span>
                    <span className="text-slate-500 text-sm">
                      {d.en} · {d.hq}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-bold text-purple-200/80 mb-3">लोकप्रिय सुरुवात बिन्दुहरू</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {popularDistricts.map((d) => (
                <button
                  key={d.en}
                  onClick={() => {
                    setJourneyProgress(0);
                    void loadJourney(d, 1);
                  }}
                  className="text-left p-4 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 hover:border-amber-300/60 transition-all active:scale-95 cursor-pointer"
                >
                  <div className="font-black text-base md:text-lg text-white">{d.ne}</div>
                  <div className="text-xs text-purple-200/75 mt-0.5">
                    {d.en} · {d.hq}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Screen 2: Full-Screen Live Nepal Map BEHIND the Translucent Candy Crush Board
  return (
    <div className="relative h-full w-full bg-[#101c18] text-white flex flex-col overflow-hidden">
      {/* Full-Viewport Background Map Layer (Live behind board & clear during Win or Map Peek!) */}
      <div className="absolute inset-0 z-0 pointer-events-auto">
        <RouteMap
          district={district}
          route={route}
          routeIsApproximate={routeIsApproximate}
          checkpoints={checkpoints}
          places={places}
          journeyProgress={journeyProgress}
          level={level}
          won={won}
          onPlayNextLevel={nextStage}
          onMapError={setMapStatus}
        />
        {/* Rich Royal Sugar Kingdom translucent veil while playing so glossy candies pop sharply */}
        {!won && !mapPeek && (
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(69,22,126,0.82)_0%,rgba(28,10,60,0.88)_65%,rgba(14,4,34,0.92)_100%)]" />
        )}
      </div>

      {/* Slim Royal Top Header */}
      <header className="relative z-20 shrink-0 flex items-center justify-between gap-2 px-3 md:px-5 py-1.5 bg-gradient-to-r from-[#4b187a]/95 via-[#88216c]/90 to-[#4b187a]/95 backdrop-blur-md border-b border-amber-300/60 shadow-lg">
        <div className="flex items-center gap-2 min-w-0">
          <button
            onClick={handleBackToSelect}
            className="p-1.5 rounded-xl bg-black/30 hover:bg-black/50 transition-colors cursor-pointer shrink-0"
            aria-label="जिल्ला छनोटमा फर्कनुहोस्"
          >
            <ArrowLeft size={17} />
          </button>
          <div className="min-w-0">
            <div className="font-black text-sm md:text-base leading-tight truncate">
              यात्रा क्रश · <span className="text-amber-200">{district.ne}</span>
            </div>
            <div className="text-[10px] text-purple-100/90 truncate">
              चरण {level}/100 · {difficultyLabel}
              {currentCp ? ` · ${currentCp.name}` : ''}
              {loadingRoute ? ' · नक्सा लोड…' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!won && (
            <button
              type="button"
              onClick={() => setMapPeek((v) => !v)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                mapPeek
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-black/30 hover:bg-black/50 text-sky-200'
              }`}
              title="सडक नक्सा हेर्नुहोस्"
            >
              <MapIcon size={14} />
              <span className="hidden xs:inline">{mapPeek ? 'बोर्ड' : 'नक्सा'}</span>
            </button>
          )}
          <button
            onClick={() => setShowShop((v) => !v)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-black/30 hover:bg-black/50 text-amber-200 text-xs font-bold cursor-pointer"
            title="स्टार पसल"
          >
            <ShoppingBag size={14} />
          </button>
          <div className="flex items-center gap-1 rounded-xl bg-black/35 px-2.5 py-1.5 text-amber-300 text-xs font-black tabular-nums">
            <Star size={14} fill="currentColor" />
            <span>{stars}</span>
          </div>
          <GameTopMenu
            gameType="yatra"
            compact
            onRestart={() => initLevel(level)}
            restartLabel="यो चरण पुनः सुरु गर्नुहोस्"
            settingsContent={
              <button
                type="button"
                onClick={() => setDistrict(null)}
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-purple-100 hover:bg-white/15"
              >
                जिल्ला छनोटमा फर्कनुहोस् ({district.ne})
              </button>
            }
          />
        </div>
      </header>

      {/* Star Shop Popover */}
      {showShop && (
        <div className="fixed right-3 top-14 z-[650] w-72 rounded-2xl bg-[#240f44]/95 backdrop-blur-xl border-2 border-amber-300/70 p-4 shadow-2xl">
          <div className="flex items-center justify-between mb-3">
            <span className="font-black text-amber-300 text-sm">स्टार पसल ({stars} ⭐)</span>
            <button
              onClick={() => setShowShop(false)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              aria-label="पसल बन्द गर्नुहोस्"
            >
              <X size={15} />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <button
              onClick={() => buyBooster('hammer')}
              disabled={stars < 3}
              className="flex flex-col items-center gap-1 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 cursor-pointer"
            >
              <Hammer size={16} className="text-amber-300" />
              <span className="font-bold">हथौडा</span>
              <span className="text-amber-200">३ ⭐</span>
            </button>
            <button
              onClick={() => buyBooster('bomb')}
              disabled={stars < 5}
              className="flex flex-col items-center gap-1 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 cursor-pointer"
            >
              <Bomb size={16} className="text-pink-300" />
              <span className="font-bold">बम</span>
              <span className="text-amber-200">५ ⭐</span>
            </button>
            <button
              onClick={() => buyBooster('rocket')}
              disabled={stars < 7}
              className="flex flex-col items-center gap-1 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 cursor-pointer"
            >
              <Rocket size={16} className="text-cyan-300" />
              <span className="font-bold">रकेट</span>
              <span className="text-amber-200">७ ⭐</span>
            </button>
          </div>
          {mapStatus && <p className="mt-3 text-[11px] text-purple-100/75">{mapStatus}</p>}
        </div>
      )}

      {/* Map Peek Floating Return Pill */}
      {!won && mapPeek && (
        <div className="pointer-events-none absolute inset-x-3 bottom-4 z-[600] flex justify-center">
          <button
            type="button"
            onClick={() => setMapPeek(false)}
            className="pointer-events-auto px-5 py-2.5 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-sm shadow-2xl border-2 border-white cursor-pointer"
          >
            🍬 खेलमा फर्कनुहोस्
          </button>
        </div>
      )}

      {/* Playing Overlay: Slim HUD + Large Responsive Candy Crush Board */}
      {!won && !mapPeek && (
        <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-between px-2 sm:px-4 py-1.5 sm:py-2 pointer-events-none">
          {/* Compact Candy Objective & Moves HUD */}
          <div className="pointer-events-auto w-full max-w-[560px] shrink-0 rounded-2xl bg-[#240b49]/88 backdrop-blur-md border border-pink-300/35 px-3 py-1.5 shadow-xl">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="min-w-0 flex items-center gap-2">
                {levelConfig.mode === 'collect' || levelConfig.mode === 'both' ? (
                  <div className="w-6 h-6 shrink-0">
                    <CandySVG piece={{ id: 0, color: levelConfig.targetColor, special: 'none' }} />
                  </div>
                ) : null}
                <span className="text-xs sm:text-sm font-extrabold text-amber-100 truncate">
                  {objectiveLabel}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div className="px-2.5 py-0.5 rounded-lg bg-amber-300 text-slate-950 font-black text-xs tabular-nums shadow">
                  {score.toLocaleString()}
                </div>
                <div
                  className={`px-2.5 py-0.5 rounded-lg font-black text-xs tabular-nums shadow ${
                    moves <= 5 ? 'bg-rose-500 text-white animate-pulse' : 'bg-pink-500 text-white'
                  }`}
                >
                  चाल {moves}
                </div>
              </div>
            </div>

            {/* 3-Star Sugar Progress Bar */}
            <div className="relative h-2.5 rounded-full bg-[#120526]/90 border border-white/20 overflow-visible">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-300 via-pink-400 to-cyan-300 transition-all duration-300"
                style={{ width: `${scorePct}%` }}
              />
              {[
                { pct: star1Pct, reached: score >= levelConfig.starThresholds[0] },
                { pct: star2Pct, reached: score >= levelConfig.starThresholds[1] },
                { pct: 99, reached: score >= levelConfig.starThresholds[2] },
              ].map((s, idx) => (
                <div
                  key={idx}
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2"
                  style={{ left: `${s.pct}%` }}
                >
                  <Star
                    size={13}
                    className={s.reached ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(253,224,71,0.95)]' : 'text-white/35'}
                    fill={s.reached ? 'currentColor' : 'none'}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Active Booster Hint Banner */}
          {booster && (
            <div className="pointer-events-auto my-0.5 px-3.5 py-1 rounded-full bg-amber-300 text-slate-950 font-black text-xs shadow-lg flex items-center gap-2">
              <span>
                {booster === 'hammer'
                  ? '🔨 हथौडा तयार छ — फोड्ने मिठाईमा टच गर्नुहोस्'
                  : booster === 'bomb'
                  ? '💣 बम तयार छ — ३×३ क्षेत्र फोड्न टच गर्नुहोस्'
                  : '🚀 रकेट तयार छ — पङ्क्ति/स्तम्भ उडाउन टच गर्नुहोस्'}
              </span>
              <button
                type="button"
                onClick={() => setBooster(null)}
                className="underline text-[11px] cursor-pointer"
              >
                रद्द
              </button>
            </div>
          )}

          {/* Full-Presence 8x8 Royal Candy Crush Board */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center py-1">
            <div
              className={`pointer-events-auto relative w-[min(97vw,560px,calc(100dvh-10.4rem))] max-w-full aspect-square p-1.5 sm:p-2 rounded-[22px] bg-gradient-to-b from-[#341463]/95 to-[#1f0a3f]/95 border-[3.5px] ${
                booster ? 'border-emerald-300 ring-4 ring-amber-300/60' : 'border-amber-300/90'
              } shadow-[0_18px_46px_rgba(0,0,0,0.68),inset_0_2px_12px_rgba(255,255,255,0.22)] ${
                boardShaking ? 'animate-board-shake' : ''
              }`}
            >
              <div
                ref={gridRef}
                role="grid"
                style={{ touchAction: 'none' }}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  if (resolving || won || lost || sugarCrushing) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const col = Math.max(0, Math.min(7, Math.floor(((e.clientX - rect.left) / rect.width) * 8)));
                  const row = Math.max(0, Math.min(7, Math.floor(((e.clientY - rect.top) / rect.height) * 8)));
                  const idx = row * 8 + col;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  dragRef.current = { index: idx, x: e.clientX, y: e.clientY, fired: false };
                }}
                onPointerMove={(e) => {
                  const drag = dragRef.current;
                  if (!drag || drag.fired || resolving || won || lost || sugarCrushing || booster) return;
                  const dx = e.clientX - drag.x;
                  const dy = e.clientY - drag.y;
                  if (Math.hypot(dx, dy) < 11) return;

                  drag.fired = true;
                  const r = Math.floor(drag.index / 8);
                  const c = drag.index % 8;
                  let target = -1;
                  if (Math.abs(dx) > Math.abs(dy)) {
                    if (dx > 0 && c < 7) target = drag.index + 1;
                    else if (dx < 0 && c > 0) target = drag.index - 1;
                  } else {
                    if (dy > 0 && r < 7) target = drag.index + 8;
                    else if (dy < 0 && r > 0) target = drag.index - 8;
                  }
                  if (target >= 0) {
                    void performSwap(drag.index, target);
                  }
                }}
                onPointerUp={() => {
                  if (dragRef.current && !dragRef.current.fired) {
                    const clicked = dragRef.current.index;
                    dragRef.current = null;
                    handleCellClick(clicked);
                    return;
                  }
                  dragRef.current = null;
                }}
                onPointerCancel={() => {
                  dragRef.current = null;
                }}
                className="grid grid-cols-8 grid-rows-8 gap-[2.5px] sm:gap-1 w-full h-full touch-none select-none cursor-pointer"
              >
                {board.map((piece, idx) => {
                  const isSelected = selected === idx;
                  const isInvalid = invalidPair?.includes(idx);
                  const isHint = hintPair?.includes(idx);
                  const jellyLayers = jelly[idx] || 0;
                  const isDarkTile = (Math.floor(idx / 8) + (idx % 8)) % 2 === 1;

                  let swapTransform = '';
                  if (swappingPair) {
                    if (swappingPair.a === idx) {
                      swapTransform = `translate(${swappingPair.dx * 105}%, ${swappingPair.dy * 105}%)`;
                    } else if (swappingPair.b === idx) {
                      swapTransform = `translate(${-swappingPair.dx * 105}%, ${-swappingPair.dy * 105}%)`;
                    }
                  }

                  return (
                    <div
                      key={idx}
                      role="gridcell"
                      data-candy-index={idx}
                      aria-label={`टायल ${idx + 1}`}
                      className={`pointer-events-none relative rounded-xl flex items-center justify-center transition-transform duration-100 select-none ${
                        isDarkTile ? 'bg-[#361666]/85' : 'bg-[#522491]/78'
                      } border border-white/15 shadow-[inset_0_1px_4px_rgba(255,255,255,0.2)] ${
                        isSelected ? 'ring-3 ring-amber-300 scale-94 brightness-125 z-10' : ''
                      } ${isInvalid ? 'animate-invalid-shake ring-2 ring-rose-400' : ''} ${
                        booster ? 'ring-1 ring-amber-300/40' : ''
                      }`}
                    >
                      {jellyLayers > 0 && (
                        <span
                          className={`pointer-events-none absolute inset-[2px] rounded-[9px] border-2 ${
                            jellyLayers === 2
                              ? 'border-pink-200 bg-pink-400/50 shadow-[inset_0_0_10px_rgba(255,255,255,0.9)]'
                              : 'border-cyan-100/90 bg-cyan-300/35 shadow-[inset_0_0_6px_rgba(255,255,255,0.7)]'
                          }`}
                        />
                      )}

                      {piece && (
                        <div
                          key={piece.id}
                          style={{
                            transform: swapTransform || undefined,
                            transition: swapTransform ? 'transform 85ms cubic-bezier(0.22, 1, 0.36, 1)' : undefined,
                          }}
                          className={`w-full h-full flex items-center justify-center ${
                            isHint ? 'animate-candy-hint' : ''
                          }`}
                        >
                          <CandySVG piece={piece} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <BoardEffectsLayer
                particles={particles}
                beams={beams}
                shockwaves={shockwaves}
                floatingTexts={floatingTexts}
                comboBanner={comboBanner}
                comboId={comboId}
              />
            </div>
          </div>

          {/* Slim Bottom Boosters Bar */}
          <div className="pointer-events-auto w-full max-w-[560px] shrink-0 flex items-center justify-between gap-2 rounded-2xl bg-[#240b49]/90 backdrop-blur-md border border-white/20 px-2.5 py-1.5 shadow-lg">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => {
                  if (resolving) return;
                  if (inventory.hammer <= 0) {
                    setShowShop(true);
                    return;
                  }
                  setBooster(booster === 'hammer' ? null : 'hammer');
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  booster === 'hammer'
                    ? 'bg-amber-400 text-slate-950 ring-2 ring-white'
                    : inventory.hammer <= 0
                    ? 'bg-white/5 text-white/55 hover:bg-white/15'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Hammer size={13} />
                <span>हथौडा {inventory.hammer}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (resolving) return;
                  if (inventory.bomb <= 0) {
                    setShowShop(true);
                    return;
                  }
                  setBooster(booster === 'bomb' ? null : 'bomb');
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  booster === 'bomb'
                    ? 'bg-amber-400 text-slate-950 ring-2 ring-white'
                    : inventory.bomb <= 0
                    ? 'bg-white/5 text-white/55 hover:bg-white/15'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Bomb size={13} />
                <span>बम {inventory.bomb}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (resolving) return;
                  if (inventory.rocket <= 0) {
                    setShowShop(true);
                    return;
                  }
                  setBooster(booster === 'rocket' ? null : 'rocket');
                }}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                  booster === 'rocket'
                    ? 'bg-amber-400 text-slate-950 ring-2 ring-white'
                    : inventory.rocket <= 0
                    ? 'bg-white/5 text-white/55 hover:bg-white/15'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                <Rocket size={13} />
                <span>रकेट {inventory.rocket}</span>
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={handleShuffleBoard}
                disabled={resolving || won || lost}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-purple-100 cursor-pointer disabled:opacity-40"
                title="बोर्ड मिलाउनुहोस्"
                aria-label="बोर्ड मिलाउनुहोस्"
              >
                <Shuffle size={15} />
              </button>
              <button
                onClick={() => {
                  if (!resolving) initLevel(level);
                }}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-purple-100 cursor-pointer"
                title="फेरि सुरु गर्नुहोस्"
                aria-label="फेरि सुरु गर्नुहोस्"
              >
                <RefreshCw size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Win State: Board disappears completely so FULL MAP is visible + bottom celebration strip! */}
      {won && (
        <div className="pointer-events-none absolute inset-x-3 bottom-4 z-[600] flex justify-center">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-[#190a34]/90 backdrop-blur-xl border-2 border-amber-300/85 px-4 py-3.5 shadow-2xl flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {[1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    size={18}
                    className={s <= earnedStars ? 'text-amber-300' : 'text-white/25'}
                    fill={s <= earnedStars ? 'currentColor' : 'none'}
                  />
                ))}
                <span className="text-sm font-black text-amber-200 ml-1 truncate">
                  {level >= 100 ? 'काठमाडौं पुगियो!' : `${currentCp?.name ?? 'नयाँ चौतारी'} खुल्यो!`}
                </span>
              </div>
              <p className="text-[11px] text-purple-100/85 mt-1 truncate">
                नक्सामा खुलेको 🔓 चौतारीमा टच गरी अर्को चरण खेल्नुहोस् · अंक {score.toLocaleString()}
              </p>
            </div>
            <button
              onClick={nextStage}
              className="shrink-0 flex items-center gap-1 px-4 py-2.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-xs sm:text-sm shadow-lg hover:brightness-105 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
            >
              <span>अर्को</span>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Out of Moves Modal */}
      {lost && (
        <div className="fixed inset-0 z-[800] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-gradient-to-b from-[#3b156d] to-[#190933] border-2 border-rose-400/70 p-6 text-center shadow-2xl">
            <div className="text-5xl mb-2">🍬</div>
            <h2 className="text-2xl font-black text-white">चाल सकियो!</h2>
            <p className="text-sm text-purple-100/80 mt-2">
              अझै प्रयास गर्नुहोस् — स्ट्राइप्ड र कलर-बम कम्बो बनाएर लक्ष्य छिट्टै पूरा गर्न सकिन्छ।
            </p>
            <button
              onClick={() => initLevel(level)}
              className="mt-5 w-full rounded-2xl bg-gradient-to-b from-emerald-400 to-emerald-600 text-slate-950 font-black py-3.5 shadow-lg hover:brightness-105 active:scale-95 transition-all cursor-pointer"
            >
              फेरि खेल्नुहोस्
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
