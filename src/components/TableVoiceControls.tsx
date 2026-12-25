import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { sendGameTableSignal } from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';
import {
  GROUP_VOICE_BITRATE_BPS,
  GroupRemoteSpeechMonitor,
  LocalMicVadController,
  attachNormalizedRemoteAudio,
  createLocalMicVadController,
  fetchCachedIceServers,
  getNetworkQualityDisplayNe,
  useRtcNetworkQuality,
} from '../lib/webrtcAudio';
import {
  ManagedPeerEntry,
  adaptMeshAudioBitrate,
  buildPeerConnectionConfig,
  closeManagedPeerEntry,
  createManagedPeerEntry,
  handleManagedRtcSignal,
  syncManagedAudioTrack,
  triggerManagedIceRestart,
} from '../lib/rtcMesh';
import {
  CloudflareSfuSession,
  isRealtimeSfuAvailable,
  sanitizeSfuTracksPayload,
} from '../lib/cloudflareSfu';
import type { GameRoom } from '../types/game';

interface Props {
  room: GameRoom;
  myUid: string;
}

const RemoteTableAudio: React.FC<{
  stream: MediaStream;
  onPlaybackBlocked?: () => void;
  onPlaybackStarted?: () => void;
}> = ({ stream, onPlaybackBlocked, onPlaybackStarted }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const detach = attachNormalizedRemoteAudio(el, stream, {
      onPlaybackStarted,
      onPlaybackBlocked,
    });
    return () => {
      detach();
    };
  }, [stream, onPlaybackBlocked, onPlaybackStarted]);

  return <audio ref={audioRef} autoPlay playsInline className="hidden" data-table-remote-audio="1" />;
};

export const TableVoiceControls: React.FC<Props> = ({ room, myUid }) => {
  const [micOn, setMicOn] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [vadEnabled, setVadEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gchautari.table.vadGate') !== '0';
    } catch {
      return true;
    }
  });
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [peerMicOn, setPeerMicOn] = useState<Record<string, boolean>>({});
  const [remoteSpeaking, setRemoteSpeaking] = useState<Record<string, boolean>>({});
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [audioNeedsTap, setAudioNeedsTap] = useState(false);
  const [err, setErr] = useState('');
  const [privateCallActive, setPrivateCallActive] = useState<boolean>(() => {
    try {
      const w = window as unknown as {
        __gchautariCallActive?: boolean;
        GChautariAndroid?: { isNativeCallActive?: () => boolean };
      };
      return Boolean(w.__gchautariCallActive || w.GChautariAndroid?.isNativeCallActive?.());
    } catch {
      return false;
    }
  });

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVadRef = useRef<LocalMicVadController | null>(null);
  const speechMonitorRef = useRef<GroupRemoteSpeechMonitor | null>(null);
  const wasAudioActiveRef = useRef(false);
  const pcsRef = useRef<Map<string, ManagedPeerEntry>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const sfuSessionRef = useRef<CloudflareSfuSession | null>(null);
  const sfuEnabledRef = useRef(false);
  const sfuPeersRef = useRef<Set<string>>(new Set());
  const sfuFallbackTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const micOnRef = useRef(false);
  micOnRef.current = micOn;

  const MIC_POS_KEY = 'gchautari.tableMicPos.v1';
  const [btnPos, setBtnPos] = useState<{ x: number; y: number } | null>(() => {
    try {
      const raw = localStorage.getItem(MIC_POS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {}
    return null;
  });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const pillContainerRef = useRef<HTMLDivElement | null>(null);

  const clampPos = useCallback((x: number, y: number) => {
    if (typeof window === 'undefined') return { x, y };
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rootStyle = getComputedStyle(document.documentElement);
    const safeTop = Math.max(8, parseFloat(rootStyle.getPropertyValue('--gchautari-safe-top')) || 0) + 4;
    const safeBottom = Math.max(8, parseFloat(rootStyle.getPropertyValue('--gchautari-safe-bottom')) || 0) + 4;
    const rect = pillContainerRef.current?.getBoundingClientRect();
    const elW = rect?.width || 96;
    const elH = rect?.height || 36;
    return {
      x: Math.max(6, Math.min(vw - elW - 6, x)),
      y: Math.max(safeTop + 44, Math.min(vh - safeBottom - elH - 6, y)),
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setBtnPos((prev) => (prev ? clampPos(prev.x, prev.y) : prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampPos]);

  const handlePillPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = pillContainerRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handlePillPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 8) return;
    d.moved = true;
    const next = clampPos(d.originX + dx, d.originY + dy);
    setBtnPos(next);
  };

  const handlePillPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.moved) {
      const next = clampPos(d.originX + (e.clientX - d.startX), d.originY + (e.clientY - d.startY));
      setBtnPos(next);
      try {
        localStorage.setItem(MIC_POS_KEY, JSON.stringify(next));
      } catch {}
    }
    const wasMoved = d.moved;
    window.setTimeout(() => {
      if (dragRef.current === null && wasMoved) {
        suppressClickRef.current = false;
      }
    }, 80);
    suppressClickRef.current = wasMoved;
    dragRef.current = null;
  };
  const suppressClickRef = useRef(false);

  const activePlayerUids = useMemo(() => {
    const forfeited = new Set<string>(
      Array.isArray((room.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids)
        ? ((room.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
        : []
    );
    return room.playerUids.filter(
      (uid) => uid && uid !== myUid && !uid.startsWith('khelghar-ai') && !forfeited.has(uid)
    );
  }, [room.playerUids, room.gameState, myUid]);

  const activePlayerKey = activePlayerUids.join(',');

  const loadIceServers = useCallback(async (forceRefresh = false) => {
    const result = await fetchCachedIceServers(forceRefresh);
    for (const entry of pcsRef.current.values()) {
      try {
        entry.pc.setConfiguration(buildPeerConnectionConfig(result.iceServers));
      } catch {}
    }
    return result;
  }, []);

  useEffect(() => {
    void loadIceServers();
    void isRealtimeSfuAvailable().then((ok) => {
      sfuEnabledRef.current = ok;
    });
  }, [room.id, loadIceServers]);

  const sendSignal = useCallback(
    (
      toUid: string,
      signalType: 'offer' | 'answer' | 'ice' | 'ice_batch' | 'bye' | 'sfu_tracks',
      payload?: unknown
    ) => {
      sendGameTableSignal(room.id, {
        type: 'room:rtc-signal',
        toUid,
        signalType,
        payload: payload ?? null,
      });
    },
    [room.id]
  );

  const ensureSfuSession = useCallback(async () => {
    if (sfuSessionRef.current) return sfuSessionRef.current;
    const ice = await fetchCachedIceServers();
    const sfu = new CloudflareSfuSession(ice.iceServers, {
      onRemoteTrack: (peerUid, _track, stream) => {
        setRemoteStreams((prev) => ({ ...prev, [peerUid]: new MediaStream(stream.getTracks()) }));
      },
    });
    sfu.pc.oniceconnectionstatechange = () => {
      if (sfuSessionRef.current !== sfu) return;
      if (sfu.pc.iceConnectionState === 'failed') {
        void sfu.renegotiateIceRestart();
      }
    };
    sfuSessionRef.current = sfu;
    return sfu;
  }, []);

  const closePeer = useCallback((peerUid: string) => {
    const entry = pcsRef.current.get(peerUid);
    if (entry) {
      closeManagedPeerEntry(entry);
      pcsRef.current.delete(peerUid);
    }
    pendingIceRef.current.delete(peerUid);
    setRemoteStreams((prev) => {
      if (!prev[peerUid]) return prev;
      const next = { ...prev };
      delete next[peerUid];
      return next;
    });
  }, []);

  const ensurePeer = useCallback(
    (peerUid: string) => {
      const existing = pcsRef.current.get(peerUid);
      if (existing) return existing;
      const entry = createManagedPeerEntry({
        peerUid,
        localStream: localStreamRef.current,
        sendSignal,
        onRemoteStream: (uid, stream) => setRemoteStreams((prev) => ({ ...prev, [uid]: stream })),
        getEntry: (uid) => pcsRef.current.get(uid),
        bitrateBps: GROUP_VOICE_BITRATE_BPS,
      });
      pcsRef.current.set(peerUid, entry);
      return entry;
    },
    [sendSignal]
  );

  // Listen to player-only table RTC & mic-state events dispatched from subscribeRoom
  useEffect(() => {
    const allowedSet = new Set(activePlayerUids);
    const onRtcEvent = async (ev: Event) => {
      const detail = (ev as CustomEvent<Record<string, any>>).detail;
      if (!detail || detail.roomId !== room.id) return;

      if (detail.type === 'room:mic-state') {
        const senderUid = String(detail.uid || '');
        if (!allowedSet.has(senderUid)) return;
        if (detail.micOn && sfuSessionRef.current?.getPublishedPayload()) {
          sendSignal(senderUid, 'sfu_tracks', sfuSessionRef.current.getPublishedPayload());
        }
        setPeerMicOn((prev) => ({ ...prev, [senderUid]: Boolean(detail.micOn) }));
        return;
      }

      if (detail.type === 'room:rtc-signal') {
        const fromUid = String(detail.fromUid || '');
        if (!fromUid || fromUid === myUid || !allowedSet.has(fromUid)) return;
        const sig = String(detail.signalType || '');
        if (sig === 'bye') {
          const t = sfuFallbackTimersRef.current.get(fromUid);
          if (t) {
            clearTimeout(t);
            sfuFallbackTimersRef.current.delete(fromUid);
          }
          sfuPeersRef.current.delete(fromUid);
          closePeer(fromUid);
          return;
        }
        if (sig === 'sfu_tracks') {
          const parsed = sanitizeSfuTracksPayload(detail.payload);
          if (!parsed) return;
          const t = sfuFallbackTimersRef.current.get(fromUid);
          if (t) {
            clearTimeout(t);
            sfuFallbackTimersRef.current.delete(fromUid);
          }
          try {
            const sfu = await ensureSfuSession();
            await sfu.subscribePeerTracks(fromUid, parsed);
            sfuPeersRef.current.add(fromUid);
            if (pcsRef.current.has(fromUid)) {
              closePeer(fromUid);
            }
            if (sfu.getPublishedPayload()) {
              sendSignal(fromUid, 'sfu_tracks', sfu.getPublishedPayload());
            }
          } catch {}
          return;
        }
        if (sfuPeersRef.current.has(fromUid)) return;
        const entry = ensurePeer(fromUid);
        await handleManagedRtcSignal({
          myUid,
          entry,
          signalType: sig,
          payload: detail.payload,
          pendingIceMap: pendingIceRef.current,
          sendSignal,
          bitrateBps: GROUP_VOICE_BITRATE_BPS,
        });
      }
    };
    window.addEventListener('khelghar:table-rtc', onRtcEvent as EventListener);
    return () => window.removeEventListener('khelghar:table-rtc', onRtcEvent as EventListener);
  }, [room.id, myUid, activePlayerKey, activePlayerUids, closePeer, ensurePeer, ensureSfuSession, sendSignal]);

  // Synchronize peer connections ONLY with active players
  useEffect(() => {
    const allowedSet = new Set(activePlayerUids);
    for (const existingUid of Array.from(pcsRef.current.keys())) {
      const keep =
        allowedSet.has(existingUid) &&
        !sfuPeersRef.current.has(existingUid) &&
        (micOn || Boolean(peerMicOn[existingUid]));
      if (!keep) closePeer(existingUid);
    }
    for (const [timerUid, timer] of Array.from(sfuFallbackTimersRef.current.entries())) {
      if (!allowedSet.has(timerUid) || sfuPeersRef.current.has(timerUid) || !(micOn || peerMicOn[timerUid])) {
        clearTimeout(timer);
        sfuFallbackTimersRef.current.delete(timerUid);
      }
    }
    for (const uid of activePlayerUids) {
      if (sfuPeersRef.current.has(uid)) continue;
      if (sfuEnabledRef.current && sfuSessionRef.current?.getPublishedPayload()) continue;
      if (micOn || peerMicOn[uid]) {
        if (!micOn && sfuEnabledRef.current && !pcsRef.current.has(uid)) {
          if (!sfuFallbackTimersRef.current.has(uid)) {
            const timer = setTimeout(() => {
              sfuFallbackTimersRef.current.delete(uid);
              if (sfuPeersRef.current.has(uid) || (sfuEnabledRef.current && sfuSessionRef.current?.getPublishedPayload())) {
                return;
              }
              const entry = ensurePeer(uid);
              syncManagedAudioTrack(entry, micOnRef.current ? localStreamRef.current : null, GROUP_VOICE_BITRATE_BPS, true);
            }, 2400);
            sfuFallbackTimersRef.current.set(uid, timer);
          }
          continue;
        }
        const entry = ensurePeer(uid);
        syncManagedAudioTrack(entry, micOn ? localStreamRef.current : null, GROUP_VOICE_BITRATE_BPS, true);
      }
    }
  }, [activePlayerKey, activePlayerUids, micOn, peerMicOn, ensurePeer, closePeer]);

  // Monitor remote speaking
  useEffect(() => {
    if (!speechMonitorRef.current) {
      speechMonitorRef.current = new GroupRemoteSpeechMonitor((map) => setRemoteSpeaking(map));
    }
    speechMonitorRef.current.syncStreams(remoteStreams);
  }, [remoteStreams]);

  useEffect(() => {
    localVadRef.current?.setGateEnabled(vadEnabled);
    try {
      localStorage.setItem('gchautari.table.vadGate', vadEnabled ? '1' : '0');
    } catch {}
  }, [vadEnabled]);

  const hasAudio = micOn || Object.keys(remoteStreams).length > 0;
  const { quality: rtcQuality, rttMs: rtcRttMs } = useRtcNetworkQuality(
    () => {
      const list = Array.from(pcsRef.current.values()).map((e) => e.pc);
      if (sfuSessionRef.current?.pc) list.push(sfuSessionRef.current.pc);
      return list;
    },
    hasAudio
  );

  useEffect(() => {
    if (!hasAudio) return;
    adaptMeshAudioBitrate(pcsRef.current.values(), rtcQuality, GROUP_VOICE_BITRATE_BPS);
  }, [hasAudio, rtcQuality]);

  useEffect(() => {
    const onBackOnline = () => {
      void loadIceServers();
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        if (
          entry.pc.iceConnectionState !== 'connected' &&
          entry.pc.iceConnectionState !== 'completed'
        ) {
          void triggerManagedIceRestart(
            entry,
            sendSignal,
            () => GROUP_VOICE_BITRATE_BPS,
            () => pcsRef.current.get(peerUid) === entry
          );
        }
      }
    };
    const onVisibilityResume = () => {
      if (document.visibilityState !== 'visible') return;
      localVadRef.current?.resume();
      speechMonitorRef.current?.resume();
      document.querySelectorAll<HTMLAudioElement>('audio[data-table-remote-audio="1"]').forEach((el) => {
        void el.play().catch(() => {});
      });
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        if (
          entry.pc.iceConnectionState === 'disconnected' ||
          entry.pc.iceConnectionState === 'failed'
        ) {
          void triggerManagedIceRestart(
            entry,
            sendSignal,
            () => GROUP_VOICE_BITRATE_BPS,
            () => pcsRef.current.get(peerUid) === entry
          );
        }
      }
    };
    window.addEventListener('online', onBackOnline);
    document.addEventListener('visibilitychange', onVisibilityResume);
    return () => {
      window.removeEventListener('online', onBackOnline);
      document.removeEventListener('visibilitychange', onVisibilityResume);
    };
  }, [loadIceServers, sendSignal]);

  useEffect(() => {
    const bridge = (window as unknown as {
      GChautariAndroid?: {
        setCallAudioState?: (active: boolean, isVideo: boolean, preferredRoute: string) => void;
        setActiveAudioCall?: (active: boolean) => void;
        reapplyAudioRoute?: () => void;
      };
    }).GChautariAndroid;
    if (!bridge) return;
    if (hasAudio) {
      wasAudioActiveRef.current = true;
      try {
        bridge.setActiveAudioCall?.(true);
        bridge.setCallAudioState?.(true, false, 'auto');
      } catch {}
    } else if (wasAudioActiveRef.current) {
      wasAudioActiveRef.current = false;
      try {
        bridge.setActiveAudioCall?.(false);
        bridge.setCallAudioState?.(false, false, 'auto');
      } catch {}
    }
  }, [hasAudio]);

  // Cleanup on unmount / room change
  useEffect(() => {
    return () => {
      localVadRef.current?.stop();
      localVadRef.current = null;
      setLocalSpeaking(false);
      speechMonitorRef.current?.destroy();
      speechMonitorRef.current = null;
      if (wasAudioActiveRef.current) {
        wasAudioActiveRef.current = false;
        const bridge = (window as unknown as {
          GChautariAndroid?: {
            setCallAudioState?: (active: boolean, isVideo: boolean, preferredRoute: string) => void;
            setActiveAudioCall?: (active: boolean) => void;
          };
        }).GChautariAndroid;
        try {
          bridge?.setActiveAudioCall?.(false);
          bridge?.setCallAudioState?.(false, false, 'auto');
        } catch {}
      }
      for (const timer of sfuFallbackTimersRef.current.values()) {
        clearTimeout(timer);
      }
      sfuFallbackTimersRef.current.clear();
      for (const peerUid of Array.from(pcsRef.current.keys())) {
        closePeer(peerUid);
      }
      if (sfuSessionRef.current) {
        sfuSessionRef.current.close();
        sfuSessionRef.current = null;
      }
      sfuPeersRef.current.clear();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (micOnRef.current) {
        sendGameTableSignal(room.id, { type: 'room:mic-state', micOn: false });
      }
    };
  }, [room.id, closePeer]);

  useEffect(() => {
    if (!err) return;
    const t = setTimeout(() => setErr(''), 3500);
    return () => clearTimeout(t);
  }, [err]);

  const forceDisableMicForPhoneCall = useCallback(() => {
    localVadRef.current?.stop();
    localVadRef.current = null;
    setLocalSpeaking(false);
    if (sfuSessionRef.current) {
      void sfuSessionRef.current.unpublishTrackKind('audio').catch(() => {});
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (micOnRef.current) {
      sendGameTableSignal(room.id, { type: 'room:mic-state', micOn: false });
      setMicOn(false);
      setErr('फोन कल चल्दैछ — खेलको माइक बन्द गरिएको छ।');
    }
    for (const [peerUid, entry] of pcsRef.current.entries()) {
      if (!peerMicOn[peerUid]) {
        sendSignal(peerUid, 'bye');
        closePeer(peerUid);
      } else {
        syncManagedAudioTrack(entry, null, GROUP_VOICE_BITRATE_BPS, true);
      }
    }
  }, [room.id, peerMicOn, sendSignal, closePeer]);

  useEffect(() => {
    const syncCallState = (active: boolean) => {
      setPrivateCallActive(active);
      if (active && (micOnRef.current || localStreamRef.current)) {
        forceDisableMicForPhoneCall();
      }
    };
    const onCallState = (evt: Event) => {
      const detail = (evt as CustomEvent<{ active?: boolean }>).detail;
      const w = window as unknown as {
        __gchautariCallActive?: boolean;
        GChautariAndroid?: { isNativeCallActive?: () => boolean };
      };
      const nextActive = Boolean(
        detail?.active || w.__gchautariCallActive || w.GChautariAndroid?.isNativeCallActive?.()
      );
      syncCallState(nextActive);
    };
    const onVisibility = () => {
      const w = window as unknown as {
        __gchautariCallActive?: boolean;
        GChautariAndroid?: { isNativeCallActive?: () => boolean };
      };
      syncCallState(Boolean(w.__gchautariCallActive || w.GChautariAndroid?.isNativeCallActive?.()));
    };
    window.addEventListener('khelghar:call-state', onCallState);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('khelghar:call-state', onCallState);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [forceDisableMicForPhoneCall]);

  const toggleMic = async () => {
    if (micBusy) return;
    if (!micOn) {
      const w = window as unknown as {
        __gchautariCallActive?: boolean;
        GChautariAndroid?: {
          isNativeCallActive?: () => boolean;
          ensureMicPermission?: () => boolean;
        };
      };
      const liveCallNow = Boolean(w.__gchautariCallActive || w.GChautariAndroid?.isNativeCallActive?.());
      if (privateCallActive && !liveCallNow) {
        setPrivateCallActive(false);
      }
      if (liveCallNow) {
        setErr('फोन कल चल्दैछ — पहिले कल सकाएर मात्र खेलको माइक अन गर्नुहोस्।');
        triggerHaptic('light');
        return;
      }
      if (w.GChautariAndroid?.ensureMicPermission) {
        const hasPerm = Boolean(w.GChautariAndroid.ensureMicPermission());
        if (!hasPerm) {
          setErr('माइक्रोफोन अनुमति दिनुहोस् र फेरि ट्याप गर्नुहोस्।');
          triggerHaptic('light');
          return;
        }
      }
    }
    setMicBusy(true);
    setErr('');
    try {
      if (!micOn) {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('यो उपकरणमा माइक उपलब्ध छैन।');
        }
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: { ideal: true },
              noiseSuppression: { ideal: true },
              autoGainControl: { ideal: true },
              channelCount: { ideal: 1 },
            },
          });
        } catch (e) {
          const name = e instanceof DOMException ? e.name : '';
          if (name === 'NotAllowedError' || name === 'SecurityError') {
            throw new Error('माइक्रोफोन अनुमति बन्द छ — कृपया App Settings बाट खोल्नुहोस्।');
          }
          if (name === 'NotReadableError') {
            throw new Error('माइक अर्को एपले प्रयोग गरिरहेको छ।');
          }
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        const track = stream.getAudioTracks()[0];
        if (track) track.contentHint = 'speech';
        localStreamRef.current = stream;
        localVadRef.current?.stop();
        localVadRef.current = createLocalMicVadController({
          stream,
          gateEnabled: vadEnabled,
          onSpeakingChange: (speaking) => setLocalSpeaking(speaking),
        });
        sendGameTableSignal(room.id, { type: 'room:mic-state', micOn: true });
        setMicOn(true);
        triggerHaptic('medium');
        let sfuPublished = false;
        if (sfuEnabledRef.current) {
          try {
            const sfu = await ensureSfuSession();
            const published = await sfu.publishTracks(stream);
            if (published) {
              sfuPublished = true;
              for (const uid of activePlayerUids) {
                sendSignal(uid, 'sfu_tracks', published);
              }
            }
          } catch {
            sfuPublished = false;
          }
        }
        if (!sfuPublished) {
          for (const entry of pcsRef.current.values()) {
            syncManagedAudioTrack(entry, stream, GROUP_VOICE_BITRATE_BPS, true);
          }
        }
      } else {
        localVadRef.current?.stop();
        localVadRef.current = null;
        setLocalSpeaking(false);
        if (sfuSessionRef.current) {
          void sfuSessionRef.current.unpublishTrackKind('audio').catch(() => {});
        }
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
        }
        sendGameTableSignal(room.id, { type: 'room:mic-state', micOn: false });
        setMicOn(false);
        triggerHaptic('light');
        for (const [peerUid, entry] of pcsRef.current.entries()) {
          if (!peerMicOn[peerUid]) {
            sendSignal(peerUid, 'bye');
            closePeer(peerUid);
          } else {
            syncManagedAudioTrack(entry, null, GROUP_VOICE_BITRATE_BPS, true);
          }
        }
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'माइक खोल्न सकिएन।');
    } finally {
      setMicBusy(false);
    }
  };

  if (activePlayerUids.length === 0) return null;

  const activeSpeakerCount = Object.values(remoteSpeaking).filter(Boolean).length;

  return (
    <>
      {Object.entries(remoteStreams).map(([uid, stream]) => (
        <RemoteTableAudio
          key={uid}
          stream={stream}
          onPlaybackBlocked={() => setAudioNeedsTap(true)}
          onPlaybackStarted={() => setAudioNeedsTap(false)}
        />
      ))}

      <div
        ref={pillContainerRef}
        onPointerDown={handlePillPointerDown}
        onPointerMove={handlePillPointerMove}
        onPointerUp={handlePillPointerUp}
        onPointerCancel={handlePillPointerUp}
        style={
          btnPos
            ? { left: btnPos.x, top: btnPos.y, touchAction: 'none' }
            : {
                right: 8,
                top: 'max(6.75rem, calc(var(--gchautari-safe-top, env(safe-area-inset-top, 0px)) + 6.4rem))',
                touchAction: 'none',
              }
        }
        className="fixed z-[65] flex flex-col items-end gap-1.5 select-none"
      >
        {err && (
          <div className="max-w-[78vw] rounded-xl border border-rose-400/35 bg-[#141E2B]/95 px-2.5 py-1.5 text-[11px] text-rose-200 shadow-lg">
            {err}
          </div>
        )}

        {audioNeedsTap && Object.keys(remoteStreams).length > 0 && (
          <button
            type="button"
            onClick={() => {
              const nodes = Array.from(document.querySelectorAll<HTMLAudioElement>('audio[data-table-remote-audio="1"]'));
              void Promise.all(nodes.map((el) => el.play()))
                .then(() => setAudioNeedsTap(false))
                .catch(() => {});
            }}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 shadow-xl"
          >
            <Volume2 className="h-3.5 w-3.5" /> आवाज सुन्न थिच्नुहोस्
          </button>
        )}

        <div className="flex items-center gap-1">
          {hasAudio && (() => {
            const nq = getNetworkQualityDisplayNe(rtcQuality);
            return (
              <div
                className={`flex items-center gap-1 rounded-full border border-white/15 bg-[#141E2B]/95 px-2 py-1.5 text-[10px] font-bold shadow-lg backdrop-blur-sm ${nq.textClass}`}
                title={rtcRttMs !== null ? `RTT: ${rtcRttMs}ms` : 'नेटवर्क अवस्था'}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${nq.dotClass}`} />
                <span>{nq.label}</span>
              </div>
            );
          })()}

          {micOn && (
            <button
              type="button"
              onClick={() => {
                if (suppressClickRef.current) return;
                triggerHaptic('light');
                setVadEnabled((v) => !v);
              }}
              title="बोल्दा मात्र माइक सूचक (Opus DTX सधैँ सक्रिय)"
              className={`rounded-full border px-2 py-1.5 text-[10px] font-bold shadow-lg backdrop-blur-sm transition ${
                vadEnabled
                  ? 'border-emerald-400/45 bg-[#141E2B]/95 text-emerald-200'
                  : 'border-white/15 bg-[#141E2B]/95 text-slate-300'
              }`}
            >
              VAD {vadEnabled ? 'ON' : 'OFF'}
            </button>
          )}

          <button
            type="button"
            disabled={micBusy}
            onClick={() => {
              if (suppressClickRef.current) return;
              void toggleMic();
            }}
            title={privateCallActive ? 'फोन कल चल्दैछ — खेलको माइक बन्द छ' : 'टेबल आवाज (सार्न थिचेर तान्नुहोस्)'}
            className={`flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-bold shadow-xl backdrop-blur-sm transition ${
              privateCallActive
                ? 'border-amber-400/40 bg-[#141E2B]/90 text-amber-200/80 opacity-85'
                : micOn
                  ? localSpeaking
                    ? 'border-emerald-300 bg-emerald-400 text-slate-950 shadow-emerald-400/35'
                    : 'border-emerald-400 bg-emerald-500 text-slate-950'
                  : 'border-emerald-400/45 bg-[#141E2B]/92 text-emerald-100 hover:bg-[#1B2A3C]'
            }`}
          >
            {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            <span>{privateCallActive ? 'कलमा' : micOn ? (localSpeaking ? 'बोल्दै' : 'ON') : 'आवाज'}</span>
            {activeSpeakerCount > 0 && (
              <span className="h-2 w-2 rounded-full bg-emerald-300 animate-ping" />
            )}
          </button>
        </div>
      </div>
    </>
  );
};
