import React, { useEffect, useRef, useState } from 'react';
import { Music2, Pause, Play, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import { buildAuthenticatedWsUrl } from '../lib/cloudflareAuth';

declare global { interface Window { SC?: any; } }

type MusicAction = 'play' | 'pause' | 'seek' | 'next' | 'prev' | 'track';
const PLAYLIST_URL = 'https://api.soundcloud.com/playlists/soundcloud%3Aplaylists%3A2338564695';
const PLAYER_URL = 'https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/playlists/soundcloud%253Aplaylists%253A2338564695&color=%23ff5500&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false';

export const PrivateRoomMusic: React.FC<{ chatId: string; currentUserUid: string; wsPath?: string }> = ({ chatId, wsPath }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const widgetRef = useRef<any>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const ignoreUntilRef = useRef(0);
  const pendingRef = useRef<any>(null);
  const lastTrackRef = useRef<number>(-1);
  const playingRef = useRef(false);
  const inCallRef = useRef(false);
  const trackCountRef = useRef(0);
  const trackPickedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(65);
  const [connection, setConnection] = useState('जोडिँदै…');

  const broadcastMusicState = (isReady: boolean, isPlaying: boolean) => {
    try {
      window.dispatchEvent(
        new CustomEvent('khelghar:music-state', { detail: { ready: isReady, playing: isPlaying } })
      );
    } catch {}
  };

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let widget: any = null;
    const iframe = iframeRef.current;
    if (!iframe) return;

    const applyRemote = (event: any, snapshotOnly = false) => {
      if (!widgetRef.current || !readyRef.current || !event) {
        if (!snapshotOnly) pendingRef.current = event;
        return;
      }
      const w = widgetRef.current;
      applyingRemoteRef.current = true;
      ignoreUntilRef.current = Date.now() + 1800;
      const done = () => window.setTimeout(() => { applyingRemoteRef.current = false; }, 1900);
      const position = Math.max(0, Number(event.positionMs) || 0);
      const action = event.action as MusicAction;
      if (!snapshotOnly && inCallRef.current && (action === 'play' || (action === 'track' && event.playing))) {
        done();
        return;
      }
      if (snapshotOnly) {
        // Sync position/track index silently without auto-starting audio on reconnect
        if (typeof event.trackIndex === 'number') {
          lastTrackRef.current = Math.max(0, Number(event.trackIndex) || 0);
          trackPickedRef.current = true;
          w.skip(lastTrackRef.current);
          window.setTimeout(() => {
            if (position > 0) w.seekTo(position);
            done();
          }, 500);
          return;
        }
        if (position > 0) w.seekTo(position);
        done();
        return;
      }
      if (action === 'next') { w.next(); done(); return; }
      if (action === 'prev') { w.prev(); done(); return; }
      if (action === 'track') {
        w.skip(Math.max(0, Number(event.trackIndex) || 0));
        window.setTimeout(() => {
          if (position > 0) w.seekTo(position);
          if (event.playing) w.play(); else w.pause();
          done();
        }, 700);
        return;
      }
      if (action === 'seek') { w.seekTo(position); done(); return; }
      if (action === 'pause') { w.pause(); done(); return; }
      if (action === 'play') { if (position > 0) w.seekTo(position); w.play(); done(); return; }
      done();
    };

    const send = (action: MusicAction, extra: Record<string, unknown> = {}) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN || applyingRemoteRef.current || Date.now() < ignoreUntilRef.current) return;
      socket.send(JSON.stringify({ type: 'music:control', action, ...extra, sentAt: Date.now() }));
    };

    const bindWidget = () => {
      if (!alive || !window.SC?.Widget || !iframeRef.current || widgetRef.current) return;
      widget = window.SC.Widget(iframeRef.current);
      widgetRef.current = widget;
      const events = window.SC.Widget.Events;
      widget.bind(events.READY, () => {
        if (!alive) return;
        readyRef.current = true;
        setReady(true);
        broadcastMusicState(true, playingRef.current);
        setConnection('जोडियो');
        widget.setVolume(65);
        try {
          widget.getSounds((sounds: any[]) => {
            if (Array.isArray(sounds)) trackCountRef.current = sounds.length;
          });
        } catch {}
        if (pendingRef.current) { const pending = pendingRef.current; pendingRef.current = null; applyRemote(pending, false); }
      });
      widget.bind(events.PLAY, () => {
        playingRef.current = true;
        setPlaying(true);
        broadcastMusicState(readyRef.current, true);
        if (applyingRemoteRef.current || Date.now() < ignoreUntilRef.current) return;
        widget.getPosition((position: number) => send('play', { positionMs: position }));
      });
      widget.bind(events.PAUSE, () => {
        playingRef.current = false;
        setPlaying(false);
        broadcastMusicState(readyRef.current, false);
        if (!applyingRemoteRef.current && Date.now() >= ignoreUntilRef.current) send('pause');
      });
      widget.bind(events.SEEK, (data: any) => {
        if (!applyingRemoteRef.current && Date.now() >= ignoreUntilRef.current) send('seek', { positionMs: Number(data?.currentPosition) || 0 });
      });
      widget.bind(events.PLAY_PROGRESS, () => {
        if (applyingRemoteRef.current || Date.now() < ignoreUntilRef.current) return;
        widget.getCurrentSoundIndex((index: number) => {
          if (typeof index !== 'number' || index === lastTrackRef.current) return;
          lastTrackRef.current = index;
          widget.getPosition((position: number) => widget.isPaused((paused: boolean) => {
            send('track', { trackIndex: index, positionMs: Number(position) || 0, playing: !paused });
          }));
        });
      });
      widget.bind(events.FINISH, () => {
        if (!alive || applyingRemoteRef.current || Date.now() < ignoreUntilRef.current) return;
        const count = trackCountRef.current;
        if (count > 1) {
          let nextIdx = Math.floor(Math.random() * count);
          if (nextIdx === lastTrackRef.current) nextIdx = (nextIdx + 1) % count;
          lastTrackRef.current = nextIdx;
          trackPickedRef.current = true;
          widget.skip(nextIdx);
          window.setTimeout(() => {
            widget.play();
            send('track', { trackIndex: nextIdx, positionMs: 0, playing: true });
          }, 350);
        }
      });
    };

    const loadApi = () => {
      if (window.SC?.Widget) { bindWidget(); return; }
      const existing = document.querySelector<HTMLScriptElement>('script[data-soundcloud-widget-api]');
      if (existing) {
        existing.addEventListener('load', bindWidget, { once: true });
        const check = window.setInterval(() => { if (window.SC?.Widget) { window.clearInterval(check); bindWidget(); } }, 150);
        window.setTimeout(() => window.clearInterval(check), 10000);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.async = true;
      script.dataset.soundcloudWidgetApi = 'true';
      script.onload = bindWidget;
      script.onerror = () => setConnection('SoundCloud API लोड भएन');
      document.head.appendChild(script);
    };
    loadApi();

    const connect = () => {
      if (!alive) return;
      const targetPath = wsPath || '/ws/chat/' + encodeURIComponent(chatId);
      void buildAuthenticatedWsUrl(targetPath).then((wsUrl) => {
        if (!alive) return;
        const socket = new WebSocket(wsUrl);
        socketRef.current = socket;
        socket.onopen = () => setConnection('जोडियो');
        socket.onmessage = (message) => {
          try {
            const packet = JSON.parse(String(message.data));
            if ((packet.type === 'connected' || packet.type === 'group:connected') && packet.musicState) {
              applyRemote(packet.musicState, true);
            }
            if (packet.type === 'music:control') applyRemote(packet, false);
          } catch {}
        };
        socket.onclose = () => {
          setConnection('पुनः जोडिँदै…');
          if (alive) retry = setTimeout(connect, 3000);
        };
        socket.onerror = () => socket.close();
      });
    };
    connect();

    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      if (widget) { try { widget.unbind(); } catch {} }
      widgetRef.current = null;
      readyRef.current = false;
      broadcastMusicState(false, false);
    };
  }, [chatId, wsPath]);

  useEffect(() => {
    const pickRandomIndex = (exclude: number): number => {
      const count = trackCountRef.current;
      if (count <= 1) return 0;
      let idx = Math.floor(Math.random() * count);
      if (idx === exclude) idx = (idx + 1) % count;
      return idx;
    };

    const onCallState = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean }>).detail || {};
      const active = Boolean(detail.active);
      const widget = widgetRef.current;

      if (active) {
        inCallRef.current = true;
        if (widget && readyRef.current && playingRef.current) {
          widget.pause();
        }
      } else {
        // Never auto-play music when a call ends
        inCallRef.current = false;
      }
    };

    const onMusicCommand = (event: Event) => {
      const action = (event as CustomEvent<{ action?: string }>).detail?.action;
      const widget = widgetRef.current;
      if (!widget || !readyRef.current) return;
      if (action === 'toggle') {
        if (playingRef.current) widget.pause();
        else if (!trackPickedRef.current && trackCountRef.current > 1) {
          const idx = pickRandomIndex(-1);
          lastTrackRef.current = idx;
          trackPickedRef.current = true;
          widget.skip(idx);
          window.setTimeout(() => widget.play(), 300);
        } else {
          widget.play();
        }
      } else if (action === 'prev' || action === 'next') {
        const idx = pickRandomIndex(lastTrackRef.current);
        lastTrackRef.current = idx;
        trackPickedRef.current = true;
        widget.skip(idx);
        if (playingRef.current) window.setTimeout(() => widget.play(), 300);
      }
    };

    const onMusicQuery = () => {
      broadcastMusicState(readyRef.current, playingRef.current);
    };

    window.addEventListener('khelghar:call-state', onCallState);
    window.addEventListener('khelghar:music-command', onMusicCommand);
    window.addEventListener('khelghar:music-query', onMusicQuery);
    return () => {
      window.removeEventListener('khelghar:call-state', onCallState);
      window.removeEventListener('khelghar:music-command', onMusicCommand);
      window.removeEventListener('khelghar:music-query', onMusicQuery);
    };
  }, []);

  const changeVolume = (value: number) => {
    const next = Math.max(0, Math.min(100, value));
    setVolume(next);
    if (!readyRef.current || !widgetRef.current) return;
    widgetRef.current.setVolume(next);
  };

  return (
    <section className="relative z-0 mb-1 flex h-9 min-h-9 shrink-0 items-center gap-1 overflow-hidden rounded-md border border-emerald-400/20 bg-[#141E2B] px-1.5">
      <Music2 className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
      <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-emerald-100">G Chautari Music</span>
      <span className="max-w-[40px] shrink-0 truncate text-[11px] text-slate-400">{ready ? 'जोडियो' : 'लोड…'}</span>
      <button type="button" disabled={!ready} onClick={() => { const count = trackCountRef.current; if (count > 1) { let idx = Math.floor(Math.random() * count); if (idx === lastTrackRef.current) idx = (idx + 1) % count; lastTrackRef.current = idx; trackPickedRef.current = true; widgetRef.current?.skip(idx); if (playingRef.current) window.setTimeout(() => widgetRef.current?.play(), 300); } else { widgetRef.current?.prev(); } }} aria-label="अघिल्लो गीत" className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/5 text-slate-100 disabled:opacity-40 cursor-pointer"><SkipBack className="h-3.5 w-3.5" /></button>
      <button type="button" disabled={!ready} onClick={() => { if (playing) { widgetRef.current?.pause(); } else if (!trackPickedRef.current && trackCountRef.current > 1) { const idx = Math.floor(Math.random() * trackCountRef.current); lastTrackRef.current = idx; trackPickedRef.current = true; widgetRef.current?.skip(idx); window.setTimeout(() => widgetRef.current?.play(), 300); } else { widgetRef.current?.play(); } }} aria-label={playing ? 'Pause music' : 'Play music'} className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-emerald-600/30 text-emerald-100 disabled:opacity-40 cursor-pointer">{playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}</button>
      <button type="button" disabled={!ready} onClick={() => { const count = trackCountRef.current; if (count > 1) { let idx = Math.floor(Math.random() * count); if (idx === lastTrackRef.current) idx = (idx + 1) % count; lastTrackRef.current = idx; trackPickedRef.current = true; widgetRef.current?.skip(idx); if (playingRef.current) window.setTimeout(() => widgetRef.current?.play(), 300); } else { widgetRef.current?.next(); } }} aria-label="अर्को गीत" className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white/5 text-slate-100 disabled:opacity-40 cursor-pointer"><SkipForward className="h-3.5 w-3.5" /></button>
      <Volume2 className="h-3 w-3 shrink-0 text-slate-300" />
      <input aria-label="संगीतको आवाज" type="range" min="0" max="100" step="1" value={volume} disabled={!ready} onChange={(event) => changeVolume(Number(event.target.value))} className="h-1 w-12 shrink-0 accent-emerald-500 disabled:opacity-40" />
      <iframe ref={iframeRef} title="Khelghar shared SoundCloud playlist audio" src={PLAYER_URL} width="1" height="1" scrolling="no" frameBorder="0" allow="autoplay" tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute -left-[2px] top-0 h-px w-px opacity-0" />
      <span className="sr-only">{PLAYLIST_URL}</span>
    </section>
  );
};
