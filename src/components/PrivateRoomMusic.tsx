import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Music2, Pause, Play, SkipForward } from 'lucide-react';

declare global {
  interface Window { SC?: any; }
}

type MusicAction = 'play' | 'pause' | 'seek' | 'next' | 'prev' | 'track';
const PLAYLIST_URL = 'https://api.soundcloud.com/playlists/soundcloud%3Aplaylists%3A2338564695';
const PLAYER_URL = 'https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/playlists/soundcloud%253Aplaylists%253A2338564695&color=%23ff5500&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false';

export const PrivateRoomMusic: React.FC<{ chatId: string; currentUserUid: string }> = ({ chatId }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const widgetRef = useRef<any>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const ignoreUntilRef = useRef(0);
  const pendingRef = useRef<any>(null);
  const lastTrackRef = useRef<number>(-1);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [connection, setConnection] = useState('जोडिँदै…');

  useEffect(() => {
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let widget: any = null;
    const iframe = iframeRef.current;
    if (!iframe) return;

    const applyRemote = (event: any) => {
      if (!widgetRef.current || !readyRef.current || !event) { pendingRef.current = event; return; }
      const w = widgetRef.current;
      applyingRemoteRef.current = true;
      ignoreUntilRef.current = Date.now() + 1800;
      const done = () => window.setTimeout(() => { applyingRemoteRef.current = false; }, 1900);
      const position = Math.max(0, Number(event.positionMs) || 0);
      const action = event.action as MusicAction;
      if (action === 'next') { w.next(); done(); return; }
      if (action === 'prev') { w.prev(); done(); return; }
      if (action === 'track') {
        const index = Math.max(0, Number(event.trackIndex) || 0);
        w.skip(index);
        window.setTimeout(() => {
          if (position > 0) w.seekTo(position);
          if (event.playing) w.play(); else w.pause();
          done();
        }, 700);
        return;
      }
      if (action === 'seek') { w.seekTo(position); done(); return; }
      if (action === 'pause') { w.pause(); done(); return; }
      if (action === 'play') {
        if (position > 0) w.seekTo(position);
        w.play();
        done();
        return;
      }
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
        setConnection('Playlist तयार');
        const pending = pendingRef.current;
        if (pending) { pendingRef.current = null; applyRemote(pending); }
      });
      widget.bind(events.PLAY, () => {
        setPlaying(true);
        if (applyingRemoteRef.current || Date.now() < ignoreUntilRef.current) return;
        widget.getPosition((position: number) => send('play', { positionMs: position }));
      });
      widget.bind(events.PAUSE, () => {
        setPlaying(false);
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
    };

    const loadApi = () => {
      if (window.SC?.Widget) { bindWidget(); return; }
      const existing = document.querySelector<HTMLScriptElement>('script[data-soundcloud-widget-api]');
      if (existing) {
        existing.addEventListener('load', bindWidget, { once: true });
        const check = window.setInterval(() => {
          if (window.SC?.Widget) { window.clearInterval(check); bindWidget(); }
        }, 150);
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
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(protocol + '//' + location.host + '/ws/chat/' + encodeURIComponent(chatId));
      socketRef.current = socket;
      socket.onopen = () => setConnection('दुवैको संगीत नियन्त्रण जोडियो');
      socket.onmessage = (message) => {
        try {
          const packet = JSON.parse(String(message.data));
          if (packet.type === 'connected' && packet.musicState) applyRemote(packet.musicState);
          if (packet.type === 'music:control') applyRemote(packet);
        } catch {}
      };
      socket.onclose = () => {
        setConnection('पुनः जोडिँदै…');
        if (alive) retry = setTimeout(connect, 3000);
      };
      socket.onerror = () => socket.close();
    };
    connect();

    return () => {
      alive = false;
      if (retry) clearTimeout(retry);
      socketRef.current?.close();
      socketRef.current = null;
      if (widget) {
        try { widget.unbind(window.SC?.Widget?.Events?.READY); } catch {}
      }
      widgetRef.current = null;
      readyRef.current = false;
    };
  }, [chatId]);

  return (
    <section className="shrink-0 mb-2 rounded-lg border border-orange-400/25 bg-[#211811] px-2 py-1.5">
      <div className="flex items-center gap-2 min-h-8">
        <Music2 className="h-4 w-4 shrink-0 text-orange-300" />
        <a href="https://soundcloud.com/gopal-koirala-461742432/sets/khelghar-hindi" target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[10px] font-semibold text-orange-100">Khelghar Music · Hindi Playlist</a>
        <span className="text-[9px] text-[#A89682]">{ready ? connection : 'लोड हुँदैछ…'}</span>
        <button type="button" disabled={!ready} onClick={() => { if (playing) widgetRef.current?.pause(); else widgetRef.current?.play(); }} aria-label={playing ? 'Pause music' : 'Play music'} className="rounded-md bg-orange-600/25 p-1.5 text-orange-100 disabled:opacity-40">
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button type="button" disabled={!ready} onClick={() => widgetRef.current?.next()} aria-label="Next song" className="rounded-md bg-white/10 p-1.5 text-[#F5EFE6] disabled:opacity-40">
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <button type="button" onClick={() => setExpanded(value => !value)} aria-label={expanded ? 'Hide player' : 'Show player'} className="rounded-md bg-white/10 p-1.5 text-[#F5EFE6]">
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
      <div className={expanded ? 'mt-1 h-[166px] overflow-hidden rounded-md' : 'h-0 overflow-hidden'}>
        <iframe
          ref={iframeRef}
          title="Khelghar shared SoundCloud playlist"
          src={PLAYER_URL}
          width="100%"
          height="166"
          scrolling="no"
          frameBorder="0"
          allow="autoplay"
          className="block w-full rounded-md"
        />
      </div>
      <span className="sr-only">{PLAYLIST_URL} · SoundCloud</span>
    </section>
  );
};
