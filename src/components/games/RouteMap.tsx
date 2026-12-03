import { useEffect, useRef } from 'react';
import { KATHMANDU, checkpointIndex, geoDistance } from '../../game/districts';
import type { Checkpoint, District, Place } from '../../game/types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletLib = any;

let leafletPromise: Promise<LeafletLib> | null = null;

function loadLeaflet(): Promise<LeafletLib> {
  const win = window as unknown as { L?: LeafletLib };
  if (win.L) return Promise.resolve(win.L);
  if (!leafletPromise) {
    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-yatra-leaflet]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        l.dataset.yatraLeaflet = '1';
        document.head.appendChild(l);
      }
      const existing = document.querySelector('script[data-yatra-leaflet]') as HTMLScriptElement | null;
      if (existing) {
        existing.addEventListener('load', () => resolve(win.L));
        existing.addEventListener('error', reject);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      s.dataset.yatraLeaflet = '1';
      s.onload = () => resolve(win.L);
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return leafletPromise;
}

interface RouteMapProps {
  district: District;
  route: number[][];
  routeIsApproximate: boolean;
  checkpoints: Checkpoint[];
  places: Place[];
  journeyProgress: number;
  level: number;
  won: boolean;
  onPlayNextLevel?: () => void;
  onMapError?: (msg: string) => void;
}

export function RouteMap({
  district,
  route,
  routeIsApproximate,
  checkpoints,
  places,
  journeyProgress,
  level,
  won,
  onPlayNextLevel,
  onMapError,
}: RouteMapProps) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapInstanceRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const layerGroupRef = useRef<any>(null);
  const leafletRef = useRef<LeafletLib>(null);
  const prevCheckpointRef = useRef<{ lat: number; lon: number } | null>(null);
  const animTimerRef = useRef<number | null>(null);
  const onPlayNextRef = useRef(onPlayNextLevel);
  onPlayNextRef.current = onPlayNextLevel;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapDivRef.current) return;
    let cancelled = false;

    loadLeaflet()
      .then((L) => {
        if (cancelled || !mapDivRef.current || mapInstanceRef.current) return;
        leafletRef.current = L;
        const map = L.map(mapDivRef.current, {
          zoomControl: false,
          scrollWheelZoom: true,
          dragging: true,
          doubleClickZoom: true,
          touchZoom: true,
          boxZoom: false,
          keyboard: true,
          zoomAnimation: true,
          fadeAnimation: false,
        }).setView([district.lat, district.lon], 10);

        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap · OSRM',
        }).addTo(map);

        L.control.zoom({ position: 'bottomright' }).addTo(map);

        const group = L.layerGroup().addTo(map);
        mapInstanceRef.current = map;
        layerGroupRef.current = group;

        setTimeout(() => {
          map.invalidateSize();
        }, 160);
      })
      .catch(() => {
        onMapError?.('नक्सा लोड भएन; इन्टरनेट जडान जाँच गर्नुहोस्।');
      });

    return () => {
      cancelled = true;
      if (animTimerRef.current) {
        window.clearInterval(animTimerRef.current);
        animTimerRef.current = null;
      }
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerGroupRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset previous checkpoint when district changes
  useEffect(() => {
    prevCheckpointRef.current = null;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([district.lat, district.lon], 10, { animate: true });
    }
  }, [district]);

  // Update route, checkpoints, locks, and animated vehicle
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!L || !map || !group) return;

    if (animTimerRef.current) {
      window.clearInterval(animTimerRef.current);
      animTimerRef.current = null;
    }

    group.clearLayers();

    const activeProgress = won ? level : journeyProgress;
    const cpIndex =
      activeProgress > 0 && checkpoints.length
        ? checkpointIndex(activeProgress, checkpoints.length)
        : -1;
    const active = cpIndex >= 0 ? checkpoints[cpIndex] : null;
    const nextCpIndex =
      checkpoints.length > 0 ? checkpointIndex(Math.min(100, level + (won ? 1 : 0)), checkpoints.length) : -1;
    const nextCp = nextCpIndex >= 0 && nextCpIndex !== cpIndex ? checkpoints[nextCpIndex] : null;

    // Route polylines
    if (route.length > 1) {
      L.polyline(
        route.map((p) => [p[1], p[0]]),
        {
          color: routeIsApproximate ? '#64748b' : '#f59e0b',
          weight: 5,
          opacity: 0.88,
          dashArray: routeIsApproximate ? '8 10' : undefined,
        }
      ).addTo(group);

      if (!routeIsApproximate && cpIndex >= 0 && checkpoints.length > 1) {
        const uptoCount = Math.max(2, Math.floor((route.length * cpIndex) / Math.max(1, checkpoints.length - 1)));
        const upto = route.slice(0, uptoCount);
        L.polyline(
          upto.map((p) => [p[1], p[0]]),
          {
            color: '#16a34a',
            weight: 7,
            opacity: 0.96,
          }
        ).addTo(group);
      }
    }

    // Start & Destination markers
    L.marker([district.lat, district.lon])
      .addTo(group)
      .bindPopup(`यात्रा सुरु: ${district.ne} (${district.hq})`);

    L.marker([KATHMANDU.lat, KATHMANDU.lon])
      .addTo(group)
      .bindPopup('गन्तव्य: काठमाडौं');

    // Nearby real OpenStreetMap places
    const centerPoint = active ?? { lat: district.lat, lon: district.lon };
    const nearby = places
      .map((p) => ({ ...p, dist: geoDistance([centerPoint.lon, centerPoint.lat], [p.lon, p.lat]) }))
      .filter((p) => p.dist < 10000)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 12);

    nearby.forEach((p) => {
      L.marker([p.lat, p.lon])
        .addTo(group)
        .bindTooltip(p.name, { direction: 'top', permanent: false })
        .bindPopup(`<b>${p.name}</b><br/>${p.type}`);
    });

    // Show locked upcoming checkpoint while playing (before winning)
    if (!won && nextCp) {
      L.marker([nextCp.lat, nextCp.lon], {
        icon: L.divIcon({
          className: 'yatra-locked-cp',
          html: `<div style="display:flex;align-items:center;gap:4px;background:rgba(15,23,42,0.9);color:#cbd5e1;border:2px solid #94a3b8;border-radius:999px;padding:4px 9px;font-size:11px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.45)">🔒 चरण ${level} · ${nextCp.name}</div>`,
          iconAnchor: [55, 16],
        }),
      }).addTo(group);
    }

    const carIcon = L.divIcon({
      className: 'yatra-player',
      html: '<div style="font-size:30px;filter:drop-shadow(0 3px 5px rgba(0,0,0,0.85))">🚙</div>',
      iconAnchor: [15, 15],
    });

    if (!active) {
      const startCar = L.marker([district.lat, district.lon], { icon: carIcon }).addTo(group);
      map.setView([district.lat, district.lon], 10, { animate: false });
      void startCar;
      return;
    }

    const previous = prevCheckpointRef.current || { lat: district.lat, lon: district.lon };
    const player = L.marker([previous.lat, previous.lon], { icon: carIcon }).addTo(group);

    // On win: show glowing clickable unlocked checkpoint marker right on the map!
    if (won) {
      const nextStageNum = level >= 100 ? 1 : level + 1;
      const unlockedMarker = L.marker([active.lat, active.lon], {
        zIndexOffset: 900,
        icon: L.divIcon({
          className: 'yatra-unlocked-checkpoint',
          html: `
            <button type="button" style="cursor:pointer;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-105%);background:none;border:none;padding:0;">
              <div style="background:linear-gradient(135deg,#fde047,#f59e0b);color:#111827;border:3px solid #ffffff;border-radius:16px;padding:7px 13px;font-size:13px;font-weight:900;white-space:nowrap;box-shadow:0 8px 24px rgba(0,0,0,0.65),0 0 18px rgba(251,191,36,0.9);">
                🔓 ${active.name} · खुल्यो!
                <div style="font-size:11px;font-weight:800;color:#4c1d95;margin-top:2px;">▶ चरण ${nextStageNum} खेल्न यहाँ टच गर्नुहोस्</div>
              </div>
              <div style="width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-top:9px solid #ffffff;"></div>
            </button>
          `,
          iconAnchor: [0, 0],
        }),
      }).addTo(group);

      unlockedMarker.on('click', () => {
        onPlayNextRef.current?.();
      });
      player.on('click', () => {
        onPlayNextRef.current?.();
      });
    } else {
      L.marker([active.lat, active.lon], {
        icon: L.divIcon({
          className: 'yatra-checkpoint-label',
          html: `<div style="background:#190c33;color:#fff;border:2px solid #fbbf24;border-radius:12px;padding:4px 9px;font-size:11px;font-weight:800;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,0.6)">📍 ${active.name}</div>`,
          iconAnchor: [10, 22],
        }),
      })
        .addTo(group)
        .bindPopup(`हालको चौतारी: ${active.name}`);
    }

    const from = prevCheckpointRef.current
      ? Math.floor((Math.max(0, cpIndex - 1) / Math.max(1, checkpoints.length - 1)) * (route.length - 1))
      : 0;
    const to = Math.floor((Math.max(0, cpIndex) / Math.max(1, checkpoints.length - 1)) * (route.length - 1));
    const segment = route.length > 1 ? route.slice(Math.min(from, to), Math.max(from, to) + 1) : [];

    const targetZoom = won ? 12 : 10;

    if (segment.length > 1 && !routeIsApproximate) {
      let step = 0;
      map.setView([previous.lat, previous.lon], targetZoom, { animate: true });
      animTimerRef.current = window.setInterval(() => {
        step++;
        const pos = Math.min(segment.length - 1, Math.floor((step / 16) * (segment.length - 1)));
        const latLng: [number, number] = [segment[pos][1], segment[pos][0]];
        player.setLatLng(latLng);
        map.panTo(latLng, { animate: true, duration: 0.14 });
        if (step >= 16) {
          if (animTimerRef.current) {
            window.clearInterval(animTimerRef.current);
            animTimerRef.current = null;
          }
          player.setLatLng([active.lat, active.lon]);
          map.setView([active.lat, active.lon], targetZoom, { animate: true });
          prevCheckpointRef.current = { lat: active.lat, lon: active.lon };
        }
      }, 50);
    } else {
      player.setLatLng([active.lat, active.lon]);
      map.setView([active.lat, active.lon], targetZoom, { animate: true });
      prevCheckpointRef.current = { lat: active.lat, lon: active.lon };
    }
  }, [district, route, routeIsApproximate, checkpoints, places, journeyProgress, level, won]);

  return <div ref={mapDivRef} className="w-full h-full" />;
}
