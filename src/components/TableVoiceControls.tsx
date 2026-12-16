import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import { apiUrl, getCloudflareAccessToken } from '../lib/cloudflareAuth';
import { sendGameTableSignal } from '../lib/cloudflareService';
import { triggerHaptic } from '../lib/haptics';
import {
  GROUP_VOICE_BITRATE_BPS,
  GroupRemoteSpeechMonitor,
  LocalMicVadController,
  applyAudioSenderEncoding,
  createLocalMicVadController,
  getNetworkQualityDisplayNe,
  setLocalDescriptionWithOpusTuning,
  useRtcNetworkQuality,
} from '../lib/webrtcAudio';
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
    if (el.srcObject !== stream) el.srcObject = stream;
    const tryPlay = () => {
      void el
        .play()
        .then(() => onPlaybackStarted?.())
        .catch(() => onPlaybackBlocked?.());
    };
    tryPlay();
    el.onloadedmetadata = tryPlay;
    el.oncanplay = tryPlay;
    return () => {
      el.onloadedmetadata = null;
      el.oncanplay = null;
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

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVadRef = useRef<LocalMicVadController | null>(null);
  const speechMonitorRef = useRef<GroupRemoteSpeechMonitor | null>(null);
  const wasAudioActiveRef = useRef(false);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.cloudflare.com:3478' }]);
  const iceFetchedAtRef = useRef(0);
  const pcsRef = useRef<
    Map<
      string,
      {
        pc: RTCPeerConnection;
        makingOffer: boolean;
        ignoreOffer: boolean;
        recoveryTimer: ReturnType<typeof setTimeout> | null;
        restartAttempts: number;
      }
    >
  >(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const micOnRef = useRef(false);
  micOnRef.current = micOn;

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

  const loadIceServers = useCallback(async () => {
    try {
      const token = getCloudflareAccessToken();
      const res = await fetch(apiUrl('/api/turn-credentials'), {
        credentials: 'include',
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length) {
        iceServersRef.current = data.iceServers;
        iceFetchedAtRef.current = Date.now();
        for (const entry of pcsRef.current.values()) {
          try {
            entry.pc.setConfiguration({ iceServers: data.iceServers });
          } catch {}
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    void loadIceServers();
  }, [room.id, loadIceServers]);

  const sendSignal = useCallback(
    (toUid: string, signalType: 'offer' | 'answer' | 'ice' | 'bye', payload?: unknown) => {
      sendGameTableSignal(room.id, {
        type: 'room:rtc-signal',
        toUid,
        signalType,
        payload: payload ?? null,
      });
    },
    [room.id]
  );

  const closePeer = useCallback((peerUid: string) => {
    const entry = pcsRef.current.get(peerUid);
    if (entry) {
      if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
      try {
        entry.pc.onnegotiationneeded = null;
        entry.pc.onicecandidate = null;
        entry.pc.oniceconnectionstatechange = null;
        entry.pc.ontrack = null;
        entry.pc.close();
      } catch {}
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

  const syncLocalTracks = useCallback((pc: RTCPeerConnection, stream: MediaStream | null) => {
    const senders = pc.getSenders();
    const audioSenders = senders.filter((s) => s.track?.kind === 'audio' || s.track === null);
    if (stream) {
      const track = stream.getAudioTracks()[0] || null;
      if (!track) return;
      if (audioSenders.length > 0) {
        void audioSenders[0]
          .replaceTrack(track)
          .then(() => applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS))
          .catch(() => {});
      } else {
        pc.addTrack(track, stream);
        void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
      }
    } else {
      for (const sender of senders) {
        if (sender.track && sender.track.kind === 'audio') {
          try {
            pc.removeTrack(sender);
          } catch {}
        }
      }
      if (pc.getTransceivers().length === 0) {
        try {
          pc.addTransceiver('audio', { direction: 'recvonly' });
        } catch {}
      }
    }
  }, []);

  const ensurePeer = useCallback(
    (peerUid: string) => {
      const existing = pcsRef.current.get(peerUid);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      const entry = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        recoveryTimer: null as ReturnType<typeof setTimeout> | null,
        restartAttempts: 0,
      };
      pcsRef.current.set(peerUid, entry);
      syncLocalTracks(pc, localStreamRef.current);

      pc.onicecandidate = (e) => {
        if (e.candidate) sendSignal(peerUid, 'ice', e.candidate.toJSON());
      };

      pc.ontrack = (e) => {
        const base = e.streams?.[0] || new MediaStream([e.track]);
        if (!base.getTracks().includes(e.track)) base.addTrack(e.track);
        const refresh = () => {
          setRemoteStreams((prev) => ({ ...prev, [peerUid]: new MediaStream(base.getTracks()) }));
          try {
            (window as unknown as { GChautariAndroid?: { reapplyAudioRoute?: () => void } }).GChautariAndroid?.reapplyAudioRoute?.();
          } catch {}
        };
        refresh();
        e.track.onunmute = refresh;
        e.track.onended = refresh;
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
          if (entry.recoveryTimer) {
            clearTimeout(entry.recoveryTimer);
            entry.recoveryTimer = null;
          }
          entry.restartAttempts = 0;
          return;
        }
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          if (entry.recoveryTimer) clearTimeout(entry.recoveryTimer);
          const delay = pc.iceConnectionState === 'failed' ? 300 : 5000;
          entry.recoveryTimer = setTimeout(async () => {
            entry.recoveryTimer = null;
            if (pcsRef.current.get(peerUid) !== entry || entry.restartAttempts >= 3) return;
            entry.restartAttempts += 1;
            try {
              if (Date.now() - iceFetchedAtRef.current > 12 * 3600_000 || iceServersRef.current.length <= 1) {
                await loadIceServers();
              }
              entry.makingOffer = true;
              const offer = await pc.createOffer({ iceRestart: true });
              await setLocalDescriptionWithOpusTuning(pc, offer, {
                maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
              });
              void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
              sendSignal(peerUid, 'offer', pc.localDescription);
            } catch {
            } finally {
              entry.makingOffer = false;
            }
          }, delay);
        }
      };

      pc.onnegotiationneeded = async () => {
        try {
          entry.makingOffer = true;
          const offer = await pc.createOffer();
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
          });
          void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
          sendSignal(peerUid, 'offer', pc.localDescription);
        } catch {
        } finally {
          entry.makingOffer = false;
        }
      };

      return entry;
    },
    [loadIceServers, sendSignal, syncLocalTracks]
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
        setPeerMicOn((prev) => ({ ...prev, [senderUid]: Boolean(detail.micOn) }));
        return;
      }

      if (detail.type === 'room:rtc-signal') {
        const fromUid = String(detail.fromUid || '');
        if (!fromUid || fromUid === myUid || !allowedSet.has(fromUid)) return;
        const sig = String(detail.signalType || '');
        if (sig === 'bye') {
          closePeer(fromUid);
          return;
        }
        const entry = ensurePeer(fromUid);
        const pc = entry.pc;
        const polite = myUid > fromUid;
        try {
          if (sig === 'offer' && detail.payload) {
            const collision = entry.makingOffer || pc.signalingState !== 'stable';
            entry.ignoreOffer = !polite && collision;
            if (entry.ignoreOffer) return;
            await pc.setRemoteDescription(new RTCSessionDescription(detail.payload));
            syncLocalTracks(pc, localStreamRef.current);
            const answer = await pc.createAnswer();
            await setLocalDescriptionWithOpusTuning(pc, answer, {
              maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
            });
            void applyAudioSenderEncoding(pc, GROUP_VOICE_BITRATE_BPS);
            sendSignal(fromUid, 'answer', pc.localDescription);
            const queued = pendingIceRef.current.get(fromUid) || [];
            pendingIceRef.current.delete(fromUid);
            for (const cand of queued) await pc.addIceCandidate(cand).catch(() => {});
          } else if (sig === 'answer' && detail.payload) {
            await pc.setRemoteDescription(new RTCSessionDescription(detail.payload));
            const queued = pendingIceRef.current.get(fromUid) || [];
            pendingIceRef.current.delete(fromUid);
            for (const cand of queued) await pc.addIceCandidate(cand).catch(() => {});
          } else if (sig === 'ice' && detail.payload && !entry.ignoreOffer) {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(detail.payload).catch(() => {});
            } else {
              const list = pendingIceRef.current.get(fromUid) || [];
              list.push(detail.payload);
              pendingIceRef.current.set(fromUid, list);
            }
          }
        } catch {}
      }
    };
    window.addEventListener('khelghar:table-rtc', onRtcEvent as EventListener);
    return () => window.removeEventListener('khelghar:table-rtc', onRtcEvent as EventListener);
  }, [room.id, myUid, activePlayerKey, activePlayerUids, closePeer, ensurePeer, sendSignal, syncLocalTracks]);

  // Synchronize peer connections ONLY with active players
  useEffect(() => {
    const allowedSet = new Set(activePlayerUids);
    for (const existingUid of Array.from(pcsRef.current.keys())) {
      const keep = allowedSet.has(existingUid) && (micOn || Boolean(peerMicOn[existingUid]));
      if (!keep) closePeer(existingUid);
    }
    for (const uid of activePlayerUids) {
      if (micOn || peerMicOn[uid]) {
        const entry = ensurePeer(uid);
        syncLocalTracks(entry.pc, micOn ? localStreamRef.current : null);
      }
    }
  }, [activePlayerKey, activePlayerUids, micOn, peerMicOn, ensurePeer, closePeer, syncLocalTracks]);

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
    () => Array.from(pcsRef.current.values()).map((e) => e.pc),
    hasAudio
  );

  useEffect(() => {
    const onBackOnline = () => {
      void loadIceServers();
      for (const [peerUid, entry] of pcsRef.current.entries()) {
        if (
          entry.pc.iceConnectionState !== 'connected' &&
          entry.pc.iceConnectionState !== 'completed'
        ) {
          void (async () => {
            try {
              entry.makingOffer = true;
              const offer = await entry.pc.createOffer({ iceRestart: true });
              await setLocalDescriptionWithOpusTuning(entry.pc, offer, {
                maxAverageBitrateBps: GROUP_VOICE_BITRATE_BPS,
              });
              void applyAudioSenderEncoding(entry.pc, GROUP_VOICE_BITRATE_BPS);
              sendSignal(peerUid, 'offer', entry.pc.localDescription);
            } catch {
            } finally {
              entry.makingOffer = false;
            }
          })();
        }
      }
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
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
        bridge.setCallAudioState?.(true, false, 'speaker');
        bridge.reapplyAudioRoute?.();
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
      for (const peerUid of Array.from(pcsRef.current.keys())) {
        closePeer(peerUid);
      }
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

  const toggleMic = async () => {
    if (micBusy) return;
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
          if (name === 'NotAllowedError' || name === 'SecurityError') throw e;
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
        for (const [, entry] of pcsRef.current.entries()) {
          syncLocalTracks(entry.pc, stream);
        }
      } else {
        localVadRef.current?.stop();
        localVadRef.current = null;
        setLocalSpeaking(false);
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
            syncLocalTracks(entry.pc, null);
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

      <div className="fixed bottom-4 right-3 z-[65] flex flex-col items-end gap-1.5">
        {err && (
          <div className="rounded-xl border border-rose-400/35 bg-[#141E2B]/95 px-2.5 py-1.5 text-[11px] text-rose-200 shadow-lg">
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

        <div className="flex items-center gap-1.5">
          {hasAudio && (() => {
            const nq = getNetworkQualityDisplayNe(rtcQuality);
            return (
              <div
                className={`flex items-center gap-1 rounded-2xl border border-white/15 bg-[#141E2B]/95 px-2.5 py-2 text-[10px] font-bold shadow-lg backdrop-blur-sm ${nq.textClass}`}
                title={rtcRttMs !== null ? `RTT: ${rtcRttMs}ms` : 'नेटवर्क अवस्था'}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${nq.dotClass}`} />
                <span>{nq.label}</span>
                {rtcRttMs !== null && <span className="opacity-75">({rtcRttMs}ms)</span>}
              </div>
            );
          })()}

          {micOn && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setVadEnabled((v) => !v);
              }}
              title="बोल्दा मात्र माइक खुल्ने (VAD)"
              className={`rounded-2xl border px-2.5 py-2 text-[10px] font-bold shadow-lg backdrop-blur-sm transition ${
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
            onClick={() => void toggleMic()}
            className={`flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-bold shadow-xl backdrop-blur-sm transition ${
              micOn
                ? localSpeaking
                  ? 'border-emerald-300 bg-emerald-400 text-slate-950 shadow-emerald-400/35'
                  : 'border-emerald-400 bg-emerald-500 text-slate-950'
                : 'border-emerald-400/40 bg-[#141E2B]/95 text-emerald-100 hover:bg-[#1B2A3C]'
            }`}
          >
            {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
            <span>{micOn ? (localSpeaking ? 'बोल्दैछु' : 'टेबल माइक ON') : 'टेबल आवाज'}</span>
            {activeSpeakerCount > 0 && (
              <span className="h-2 w-2 rounded-full bg-emerald-300 animate-ping" />
            )}
          </button>
        </div>
      </div>
    </>
  );
};
