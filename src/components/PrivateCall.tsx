import React, { useEffect, useRef, useState } from "react";
import { Phone, Video, PhoneOff, Mic, MicOff, Camera, CameraOff, SwitchCamera, Bell, BellRing, Volume2 } from "lucide-react";
import type { UserProfile } from "../types/game";
import { sendChatMessage } from "../lib/cloudflareService";

type Mode = "audio" | "video";
type CallPhase = "idle" | "incoming" | "outgoing" | "connecting" | "connected";
type Signal = { type: "offer" | "answer" | "ice" | "restart" | "end" | "reject"; callId: string; fromUid: string; toUid: string; mode?: Mode; fromName?: string; payload?: any; reason?: string };
// One authenticated WebSocket carries every incoming call signal for this signed-in tab.
// Polling is retained only as a low-frequency fallback for browsers/proxies that block WebSockets.
type CallInboxHandler = (packet: any) => void;
const callInboxSubscribers = new Map<string, Set<CallInboxHandler>>();
let callInboxSocket: WebSocket | null = null;
let callInboxSocketUid: string | null = null;
let callInboxFallbackTimer: ReturnType<typeof setInterval> | null = null;
let callInboxReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let callInboxHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let callInboxBusy = false;
// One active peer-to-peer call per signed-in tab, shared by every hidden friend listener.
let activeCallFriendUid: string | null = null;

function dispatchCallInboxPacket(userUid: string, packet: any) {
  if (packet?.type !== "call:signal" || packet.toUid !== userUid || !packet.fromUid) return;
  for (const callback of [...(callInboxSubscribers.get(packet.fromUid) || [])]) callback(packet);
}

async function pollCallInbox(userUid: string) {
  if (callInboxBusy) return;
  callInboxBusy = true;
  try {
    const response = await fetch("/api/call-inbox/poll", { credentials: "include", cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    if (Array.isArray(data.events)) for (const packet of data.events) dispatchCallInboxPacket(userUid, packet);
  } catch { /* Retry only while the WebSocket is unavailable. */ }
  finally { callInboxBusy = false; }
}

function stopCallInboxTransport() {
  if (callInboxFallbackTimer) clearInterval(callInboxFallbackTimer);
  if (callInboxReconnectTimer) clearTimeout(callInboxReconnectTimer);
  if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
  callInboxFallbackTimer = null;
  callInboxReconnectTimer = null;
  callInboxHeartbeatTimer = null;
  const socket = callInboxSocket;
  callInboxSocket = null;
  callInboxSocketUid = null;
  if (socket && socket.readyState < WebSocket.CLOSING) socket.close(1000, "no call listeners");
}

function startCallInboxTransport(userUid: string) {
  if (typeof WebSocket === "undefined") {
    if (!callInboxFallbackTimer) callInboxFallbackTimer = setInterval(() => void pollCallInbox(userUid), 5000);
    void pollCallInbox(userUid);
    return;
  }
  if (callInboxSocketUid === userUid && callInboxSocket && callInboxSocket.readyState <= WebSocket.OPEN) return;
  if (callInboxSocket) stopCallInboxTransport();
  callInboxSocketUid = userUid;
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${scheme}//${window.location.host}/api/call-inbox/ws`);
  callInboxSocket = socket;
  socket.onopen = () => {
    if (callInboxSocket !== socket) return;
    if (callInboxFallbackTimer) clearInterval(callInboxFallbackTimer);
    callInboxFallbackTimer = null;
    const heartbeat = () => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "call:heartbeat" })); };
    heartbeat();
    if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
    callInboxHeartbeatTimer = setInterval(heartbeat, 25000);
    // Drain any signal queued during the WebSocket handshake.
    void pollCallInbox(userUid);
  };
  socket.onmessage = (event) => {
    try { dispatchCallInboxPacket(userUid, JSON.parse(String(event.data))); } catch { /* Ignore malformed frames. */ }
  };
  socket.onerror = () => { try { socket.close(); } catch {} };
  socket.onclose = () => {
    if (callInboxSocket !== socket || callInboxSubscribers.size === 0) return;
    callInboxSocket = null;
    callInboxSocketUid = null;
    if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
    callInboxHeartbeatTimer = null;
    if (!callInboxFallbackTimer) callInboxFallbackTimer = setInterval(() => void pollCallInbox(userUid), 5000);
    void pollCallInbox(userUid);
    if (!callInboxReconnectTimer) callInboxReconnectTimer = setTimeout(() => {
      callInboxReconnectTimer = null;
      if (callInboxSubscribers.size) startCallInboxTransport(userUid);
    }, 2500);
  };
}

function subscribeCallInbox(userUid: string, friendUid: string, handler: CallInboxHandler) {
  const listeners = callInboxSubscribers.get(friendUid) || new Set<CallInboxHandler>();
  listeners.add(handler);
  callInboxSubscribers.set(friendUid, listeners);
  startCallInboxTransport(userUid);
  return () => {
    const current = callInboxSubscribers.get(friendUid);
    current?.delete(handler);
    if (current?.size === 0) callInboxSubscribers.delete(friendUid);
    if (callInboxSubscribers.size === 0) stopCallInboxTransport();
  };
}

function mediaErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "माइक्रोफोन/क्यामेरा अनुमति रोकिएको छ। यो Browser को Site settings मा Microphone र Camera लाई Allow गरेर फेरि प्रयास गर्नुहोस्। फोनको Microphone access पनि ON हुनुपर्छ।";
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return "यो उपकरणमा आवश्यक माइक्रोफोन वा क्यामेरा भेटिएन।";
  if (name === "NotReadableError" || name === "TrackStartError") return "माइक्रोफोन/क्यामेरा अर्को App ले प्रयोग गरिरहेको हुन सक्छ। अरू App बन्द गरेर फेरि प्रयास गर्नुहोस्।";
  if (name === "OverconstrainedError") return "यो उपकरणमा मागिएको क्यामेरा सेटिङ उपलब्ध छैन।";
  return error instanceof Error ? error.message : "माइक्रोफोन वा क्यामेरा खोल्न सकिएन।";
}

async function getCallMedia(mode: Mode): Promise<MediaStream> {
  if (!window.isSecureContext) {
    throw new Error("यो Browser ले सुरक्षित HTTPS जडानमा मात्र माइक्रोफोन/क्यामेरा चलाउन सक्छ। Khelghar को HTTPS ठेगाना खोल्नुहोस्।");
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    throw new Error("यो मोबाइल Browser ले कलका लागि आवश्यक Microphone/Camera API समर्थन गर्दैन। Browser अपडेट गर्नुहोस् वा Chrome प्रयोग गर्नुहोस्।");
  }
  // Capture microphone only. The SoundCloud iframe/player audio is deliberately NOT added
  // to the outgoing WebRTC stream; browser AEC/NS/AGC reduce speaker music leaking acoustically
  // back into the microphone. Keep these as ideal/advanced processing hints for Android support.
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: { ideal: true },
      noiseSuppression: { ideal: true },
      autoGainControl: { ideal: true },
      channelCount: { ideal: 1 },
    },
    video: mode === "video"
      ? { width: { ideal: 1280, max: 1280 }, height: { ideal: 720, max: 720 }, frameRate: { ideal: 24, max: 30 } }
      : false,
  });
  const mic = stream.getAudioTracks()[0];
  if (mic) {
    mic.contentHint = "speech";
    try {
      await mic.applyConstraints({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      });
    } catch { /* Some mobile browsers expose processing but reject applyConstraints; capture hints remain. */ }
  }
  return stream;
}

export const PrivateCall: React.FC<{ currentUser: UserProfile; friend: UserProfile; backgroundOnly?: boolean }> = ({ currentUser, friend, backgroundOnly = false }) => {
  const chatId = [currentUser.uid, friend.uid].sort().join("_");
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [mode, setMode] = useState<Mode>("audio");
  const [callerName, setCallerName] = useState("");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState("");
  const [audioNeedsTap, setAudioNeedsTap] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream | null>(null);
  const callRef = useRef<{ id: string; mode: Mode; role: "caller" | "callee"; remoteUid: string; startedAt: number } | null>(null);
  const offerRef = useRef<RTCSessionDescriptionInit | null>(null);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const orphanIceRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const ringAudioRef = useRef<{ context: AudioContext; gain: GainNode; timer: ReturnType<typeof setInterval> } | null>(null);
  const loggedCallsRef = useRef<Set<string>>(new Set());
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartAttemptsRef = useRef(0);
  const iceServersRef = useRef<RTCIceServer[]>([{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }]);

  const logCall = (call: NonNullable<typeof callRef.current>, result: string) => {
    if (call.role !== "caller" || loggedCallsRef.current.has(call.id)) return;
    loggedCallsRef.current.add(call.id);
    const duration = call.startedAt ? Math.max(0, Math.floor((Date.now() - call.startedAt) / 1000)) : 0;
    const label = call.mode === "video" ? "📹 भिडियो कल" : "📞 आवाज कल";
    const time = duration ? ` · ${String(Math.floor(duration / 60)).padStart(2, "0")}:${String(duration % 60).padStart(2, "0")}` : "";
    void sendChatMessage({ sender: currentUser, recipientUid: friend.uid, text: `${label} — ${result}${time}` }).catch(() => {});
  };

  useEffect(() => {
    if (phase !== "incoming" && phase !== "outgoing") return;
    try {
      const AudioContextClass = window.AudioContext;
      const context = new AudioContextClass();
      const gain = context.createGain();
      const first = context.createOscillator();
      const second = context.createOscillator();
      first.frequency.value = 440;
      second.frequency.value = 480;
      gain.gain.value = 0.0001;
      first.connect(gain);
      second.connect(gain);
      gain.connect(context.destination);
      first.start();
      second.start();
      void context.resume().catch(() => {});
      const timer = setInterval(() => {
        const on = Date.now() % 4000 < 1700;
        gain.gain.setTargetAtTime(on ? 0.055 : 0.0001, context.currentTime, 0.04);
      }, 120);
      ringAudioRef.current = { context, gain, timer };
      return () => {
        clearInterval(timer);
        try { first.stop(); second.stop(); } catch {}
        void context.close().catch(() => {});
        ringAudioRef.current = null;
      };
    } catch {
      return;
    }
  }, [phase]);


  const signal = async (packet: { type: Signal["type"]; callId: string; toUid: string; mode?: Mode; payload?: any; reason?: string }): Promise<any> => {
    const response = await fetch("/api/call-hub/" + encodeURIComponent(chatId) + "/signal", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(packet),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "कल सिग्नल पठाउन सकिएन।");
    return data;
  };

  const clearTimer = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
  };

  const cleanup = () => {
    if (activeCallFriendUid === friend.uid) {
      activeCallFriendUid = null;
      window.dispatchEvent(new CustomEvent("khelghar:call-state", { detail: { active: false } }));
    }
    clearTimer();
    if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
    recoveryTimerRef.current = null;
    iceRestartAttemptsRef.current = 0;
    if (peerRef.current) {
      peerRef.current.ontrack = null;
      peerRef.current.onicecandidate = null;
      peerRef.current.onconnectionstatechange = null;
      peerRef.current.close();
      peerRef.current = null;
    }
    if (localRef.current) localRef.current.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    remoteRef.current = null;
    callRef.current = null;
    offerRef.current = null;
    iceQueueRef.current = [];
    setLocalStream(null);
    setRemoteStream(null);
    setPhase("idle");
    setMuted(false);
    setCameraOff(false);
    setElapsed(0);
  };

  const makePeer = (callId: string, callMode: Mode, remoteUid: string) => {
    if (peerRef.current) return peerRef.current;
    const pc = new RTCPeerConnection({
      iceServers: iceServersRef.current,
      iceCandidatePoolSize: 4,
    });
    peerRef.current = pc;
    pc.onicecandidate = (event) => {
      const active = callRef.current;
      if (event.candidate && active && active.id === callId) {
        void signal({ type: "ice", callId, toUid: remoteUid, payload: event.candidate.toJSON() }).catch(() => {});
      }
    };
    pc.ontrack = (event) => {
      let stream = event.streams[0];
      if (!stream) {
        stream = remoteRef.current || new MediaStream();
        stream.addTrack(event.track);
      }
      remoteRef.current = stream;
      setRemoteStream(stream);
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
        if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
        iceRestartAttemptsRef.current = 0;
        return;
      }
      if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") {
        if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = setTimeout(async () => {
          const active = callRef.current;
          if (!active || active.role !== "caller" || peerRef.current !== pc || iceRestartAttemptsRef.current >= 2) return;
          iceRestartAttemptsRef.current += 1;
          try {
            const offer = await pc.createOffer({ iceRestart: true });
            await pc.setLocalDescription(offer);
            await signal({ type: "restart", callId: active.id, toUid: active.remoteUid, mode: active.mode, payload: pc.localDescription });
            setPhase("connecting");
            clearTimer();
            timeoutRef.current = setTimeout(() => {
              if (callRef.current?.id === active.id && peerRef.current?.connectionState !== "connected") {
                void signal({ type: "end", callId: active.id, toUid: active.remoteUid, reason: "reconnect_failed" }).catch(() => {});
                cleanup();
                setNotice("नेटवर्क पुनः जडान हुन सकेन। कल समाप्त भयो।");
              }
            }, 15000);
          } catch { setNotice("नेटवर्क पुनः जडान हुन सकेन। कल काटेर फेरि प्रयास गर्नुहोस्।"); }
        }, pc.iceConnectionState === "failed" ? 300 : 6500);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        clearTimer();
        if (callRef.current && !callRef.current.startedAt) callRef.current.startedAt = Date.now();
        setPhase("connected");
      } else if (pc.connectionState === "failed") {
        setNotice("नेटवर्क कमजोर भयो। पुनः जडान प्रयास हुँदैछ…");
      } else if (pc.connectionState === "closed") cleanup();
    };
    if (localRef.current) localRef.current.getTracks().forEach((track) => pc.addTrack(track, localRef.current!));
    // Keep audio as the priority stream. Video is the first thing reduced when bandwidth is poor.
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== "video") continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings?.length) params.encodings = [{}];
        params.degradationPreference = "maintain-framerate";
        params.encodings[0].maxBitrate = 1_200_000;
        params.encodings[0].maxFramerate = 24;
        void sender.setParameters(params).catch(() => {});
      } catch { /* Browser may not support sender encoding controls. */ }
    }
    return pc;
  };

  const flushIce = async () => {
    const pc = peerRef.current;
    if (!pc?.remoteDescription) return;
    const pending = [...iceQueueRef.current];
    iceQueueRef.current = [];
    for (const candidate of pending) {
      try { await pc.addIceCandidate(candidate); } catch {}
    }
  };

  const handleSignalPacket = (packet: any) => {
    if (packet.type !== "call:signal" || packet.toUid !== currentUser.uid || packet.fromUid === currentUser.uid) return;
    const incoming = { ...packet, type: packet.signalType } as Signal;
    if (incoming.type === "offer") {
      if (activeCallFriendUid || callRef.current) {
        void signal({ type: "reject", callId: incoming.callId, toUid: incoming.fromUid, reason: "busy" }).catch(() => {});
        return;
      }
      activeCallFriendUid = friend.uid;
      window.dispatchEvent(new CustomEvent("khelghar:call-state", { detail: { active: true } }));
      callRef.current = { id: incoming.callId, mode: incoming.mode || "audio", role: "callee", remoteUid: incoming.fromUid, startedAt: 0 };
      offerRef.current = incoming.payload as RTCSessionDescriptionInit;
      iceQueueRef.current = [...(orphanIceRef.current[incoming.callId] || [])];
      delete orphanIceRef.current[incoming.callId];
      setMode(incoming.mode || "audio");
      setCallerName(incoming.fromName || friend.displayName);
      setPhase("incoming");
      try { navigator.vibrate?.([250, 120, 250]); } catch {}
      clearTimer();
      timeoutRef.current = setTimeout(() => {
        if (callRef.current?.id === incoming.callId && callRef.current.role === "callee") {
          void signal({ type: "reject", callId: incoming.callId, toUid: incoming.fromUid, reason: "no_answer" }).catch(() => {});
          cleanup();
          setNotice("मिस्ड कल");
        }
      }, 45000);
      return;
    }
    const active = callRef.current;
    if (!active || active.id !== incoming.callId || incoming.fromUid !== active.remoteUid) {
      if (incoming.type === "ice" && incoming.payload) {
        orphanIceRef.current[incoming.callId] = [...(orphanIceRef.current[incoming.callId] || []), incoming.payload as RTCIceCandidateInit].slice(-30);
      }
      return;
    }
    if (incoming.type === "restart" && active.role === "callee" && incoming.payload && peerRef.current) {
      void peerRef.current.setRemoteDescription(incoming.payload as RTCSessionDescriptionInit).then(flushIce).then(async () => {
        const answer = await peerRef.current!.createAnswer();
        await peerRef.current!.setLocalDescription(answer);
        await signal({ type: "answer", callId: active.id, toUid: active.remoteUid, mode: active.mode, payload: peerRef.current!.localDescription });
      }).catch(() => setNotice("नेटवर्क पुनः जडान गर्न सकिएन।"));
    } else if (incoming.type === "answer" && active.role === "caller" && incoming.payload && peerRef.current) {
      void peerRef.current.setRemoteDescription(incoming.payload as RTCSessionDescriptionInit).then(flushIce).then(() => setPhase("connecting")).catch(() => {
        setNotice("कलको जवाफ बुझ्न सकिएन।");
        cleanup();
      });
    } else if (incoming.type === "ice" && incoming.payload) {
      const candidate = incoming.payload as RTCIceCandidateInit;
      if (peerRef.current?.remoteDescription) void peerRef.current.addIceCandidate(candidate).catch(() => {});
      else iceQueueRef.current.push(candidate);
    } else if (incoming.type === "end" || incoming.type === "reject") {
      const message = incoming.reason === "busy" ? "साथी अहिले अर्को कलमा हुनुहुन्छ।" : incoming.reason === "no_answer" ? "कल उठाइएन।" : incoming.type === "reject" ? "कल अस्वीकार गरियो।" : "कल समाप्त भयो।";
      if (active.role === "caller") logCall(active, message);
      cleanup();
      setNotice(message);
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeCallInbox(currentUser.uid, friend.uid, handleSignalPacket);
    return () => {
      unsubscribe();
      cleanup();
      if (activeCallFriendUid === friend.uid) activeCallFriendUid = null;
    };
  }, [currentUser.uid, friend.uid, friend.displayName]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let live = true;
    void navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription()).then((subscription) => {
      if (live) setPushEnabled(!!subscription && "Notification" in window && Notification.permission === "granted");
    }).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = mode === "audio" ? remoteStream : null;
      if (mode === "audio" && remoteStream) {
        void remoteAudioRef.current.play().then(() => setAudioNeedsTap(false)).catch(() => setAudioNeedsTap(true));
      } else setAudioNeedsTap(false);
    }
  }, [remoteStream, phase, mode]);

  useEffect(() => {
    if (localVideoRef.current && localStream) localVideoRef.current.srcObject = localStream;
  }, [localStream, phase]);

  // Adapt outgoing video to real network conditions without sacrificing the audio track.
  // Audio is never disabled by this controller; only video bitrate/resolution is reduced.
  useEffect(() => {
    if (phase !== "connected") return;
    const pc = peerRef.current;
    if (!pc) return;
    let stopped = false;
    let busy = false;
    let lastLevel = "";
    const timer = setInterval(async () => {
      if (stopped || busy || peerRef.current !== pc) return;
      busy = true;
      try {
        const stats = await pc.getStats();
        let rtt = 0;
        let loss = 0;
        stats.forEach((item: any) => {
          if (item.type === "candidate-pair" && item.state === "succeeded" && item.nominated) rtt = Math.max(rtt, Number(item.currentRoundTripTime) || 0);
          if (item.type === "remote-inbound-rtp" && item.kind === "video") loss = Math.max(loss, Number(item.fractionLost) || 0);
        });
        const poor = rtt > 0.45 || loss > 0.08;
        const moderate = rtt > 0.25 || loss > 0.03;
        const level = poor ? "poor" : moderate ? "moderate" : "good";
        if (level !== lastLevel) {
          lastLevel = level;
          for (const sender of pc.getSenders()) {
            if (sender.track?.kind !== "video") continue;
            try {
              const params = sender.getParameters();
              if (!params.encodings?.length) params.encodings = [{}];
              params.degradationPreference = "maintain-framerate";
              params.encodings[0].maxBitrate = poor ? 180_000 : moderate ? 450_000 : 1_200_000;
              params.encodings[0].maxFramerate = poor ? 12 : moderate ? 18 : 24;
              params.encodings[0].scaleResolutionDownBy = poor ? 3 : moderate ? 2 : 1;
              void sender.setParameters(params).catch(() => {});
            } catch {}
          }
        }
      } catch {}
      finally { busy = false; }
    }, 3000);
    return () => { stopped = true; clearInterval(timer); };
  }, [phase]);

  useEffect(() => {
    if (phase !== "connected") return;
    const timer = setInterval(() => {
      const started = callRef.current?.startedAt || Date.now();
      setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Keep the display awake during an active call where the browser supports Screen Wake Lock.
  // Android may release the lock when the tab is backgrounded; reacquire it when the call tab becomes visible again.
  useEffect(() => {
    if (phase === "idle") return;
    const wakeLockApi = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!wakeLockApi) return;
    let live = true;
    let sentinel: { release: () => Promise<void> } | null = null;
    const acquire = async () => {
      if (!live || document.visibilityState !== "visible" || sentinel) return;
      try { sentinel = await wakeLockApi.request("screen"); }
      catch { /* Wake Lock is optional; the call continues without it. */ }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void acquire();
      else if (sentinel) { const current = sentinel; sentinel = null; void current.release().catch(() => {}); }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void acquire();
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel) { const current = sentinel; sentinel = null; void current.release().catch(() => {}); }
    };
  }, [phase]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const loadIceServers = async () => {
    try {
      const response = await fetch("/api/turn-credentials", { credentials: "include", cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data.iceServers) && data.iceServers.length) iceServersRef.current = data.iceServers;
    } catch { /* STUN remains as a fallback. */ }
  };

  const enableCallNotifications = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { setNotice("यो Browser ले Push Notification समर्थन गर्दैन। Chrome मा एप Install गरेर प्रयास गर्नुहोस्।"); return; }
    setPushBusy(true);
    try {
      if (pushEnabled) {
        const registration = await navigator.serviceWorker.ready;
        const existing = await registration.pushManager.getSubscription();
        if (existing) {
          const removed = await fetch("/api/push/subscribe", { method:"DELETE", credentials:"include", headers:{"content-type":"application/json"}, body:JSON.stringify({endpoint:existing.endpoint}) });
          if (!removed.ok) throw new Error("Notification बन्द गर्न सकिएन।");
          await existing.unsubscribe();
        }
        setPushEnabled(false); setNotice("कल Notification बन्द भयो।"); return;
      }
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
      if (permission !== "granted") throw new Error("कल सूचना पठाउन Notification अनुमति दिनुहोस्।");
      const registration = await navigator.serviceWorker.ready;
      const keyResponse = await fetch("/api/push/public-key", { credentials: "include", cache: "no-store" });
      const keyData = await keyResponse.json().catch(() => ({}));
      if (!keyResponse.ok || !keyData.publicKey) throw new Error(keyData.error || "Push सेवा सेटअप भएको छैन।");
      const decode = (value: string) => { const base64=value.replace(/-/g,"+").replace(/_/g,"/"); return Uint8Array.from(atob(base64+"=".repeat((4-base64.length%4)%4)),c=>c.charCodeAt(0)); };
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(keyData.publicKey) });
      const saved = await fetch("/api/push/subscribe", { method:"POST", credentials:"include", headers:{"content-type":"application/json"}, body:JSON.stringify({subscription:subscription.toJSON()}) });
      const result = await saved.json().catch(()=>({}));
      if (!saved.ok) throw new Error(result.error || "Notification दर्ता गर्न सकिएन।");
      setPushEnabled(true); setNotice("कल Notification सक्रिय भयो।");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Notification सक्रिय गर्न सकिएन।"); }
    finally { setPushBusy(false); }
  };

  const startCall = async (callMode: Mode) => {
    if (phase !== "idle") return;
    if (activeCallFriendUid && activeCallFriendUid !== friend.uid) { setNotice("別ै साथीको कल चलिरहेको छ। पहिले त्यो कल समाप्त गर्नुहोस्।"); return; }
    activeCallFriendUid = friend.uid;
    window.dispatchEvent(new CustomEvent("khelghar:call-state", { detail: { active: true } }));
    try {
      const stream = await getCallMedia(callMode);
      localRef.current = stream;
      setLocalStream(stream);
      const callId = crypto.randomUUID();
      callRef.current = { id: callId, mode: callMode, role: "caller", remoteUid: friend.uid, startedAt: 0 };
      setMode(callMode);
      await loadIceServers();
      const pc = makePeer(callId, callMode, friend.uid);
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: callMode === "video" });
      await pc.setLocalDescription(offer);
      const delivery = await signal({ type: "offer", callId, toUid: friend.uid, mode: callMode, payload: pc.localDescription });
      if (!delivery.recipientOnline) {
        void signal({ type: "end", callId, toUid: friend.uid, reason: "offline" }).catch(() => {});
        logCall(callRef.current!, "साथी अफलाइन हुनुहुन्छ");
        cleanup();
        setNotice("साथी अहिले अफलाइन हुनुहुन्छ।");
        return;
      }
      setPhase("outgoing");
      timeoutRef.current = setTimeout(() => {
        if (callRef.current?.id === callId && callRef.current.role === "caller") {
          void signal({ type: "end", callId, toUid: friend.uid, reason: "no_answer" }).catch(() => {});
          if (callRef.current) logCall(callRef.current, "उठाइएन");
          cleanup();
          setNotice("मिस्ड कल");
        }
      }, 45000);
    } catch (error) {
      cleanup();
      setNotice(mediaErrorMessage(error));
    }
  };

  const acceptCall = async () => {
    const active = callRef.current;
    const offer = offerRef.current;
    if (!active || active.role !== "callee" || !offer) return;
    try {
      clearTimer();
      const stream = await getCallMedia(active.mode);
      localRef.current = stream;
      setLocalStream(stream);
      await loadIceServers();
      const pc = makePeer(active.id, active.mode, active.remoteUid);
      await pc.setRemoteDescription(offer);
      await flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await signal({ type: "answer", callId: active.id, toUid: active.remoteUid, mode: active.mode, payload: pc.localDescription });
      setPhase("connecting");
      timeoutRef.current = setTimeout(() => {
        if (callRef.current?.id === active.id && peerRef.current?.connectionState !== "connected") {
          void signal({ type: "end", callId: active.id, toUid: active.remoteUid, reason: "connect_timeout" }).catch(() => {});
          cleanup();
          setNotice("कल जडान हुन सकेन।");
        }
      }, 25000);
    } catch (error) {
      void signal({ type: "reject", callId: active.id, toUid: active.remoteUid, reason: "media_error" }).catch(() => {});
      cleanup();
      setNotice(mediaErrorMessage(error));
    }
  };

  const rejectCall = () => {
    const active = callRef.current;
    if (active) {
      void signal({ type: "reject", callId: active.id, toUid: active.remoteUid, reason: "rejected" }).catch(() => {});
      if (active.role === "caller") logCall(active, "कल अस्वीकार गरियो");
    }
    cleanup();
  };

  const hangUp = () => {
    const active = callRef.current;
    if (active) {
      void signal({ type: "end", callId: active.id, toUid: active.remoteUid, reason: "hangup" }).catch(() => {});
      logCall(active, "कल समाप्त भयो");
    }
    cleanup();
    setNotice("कल समाप्त भयो।");
  };


  const toggleSpeaker = async () => {
    const element = mode === "video" ? remoteVideoRef.current : remoteAudioRef.current;
    if (!element) return;
    const media = element as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    if (!media.setSinkId) { setNotice("यो Browser ले Speaker routing नियन्त्रण समर्थन गर्दैन। फोनको Media volume प्रयोग गर्नुहोस्।"); return; }
    try {
      const outputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audiooutput");
      const target = speakerOn ? outputs.find((device) => device.deviceId === "default") : outputs.find((device) => /speaker|loudspeaker/i.test(device.label)) || outputs.find((device) => device.deviceId !== "default");
      if (!target && !speakerOn) { setNotice("यो Browser ले छुट्टै Speaker उपकरण देखाएको छैन। फोनको Speaker बटन प्रयोग गर्नुहोस्।"); return; }
      await media.setSinkId(target?.deviceId || "default");
      setSpeakerOn(!speakerOn);
    } catch { setNotice("Speaker output बदल्न सकिएन।"); }
  };

  const toggleMute = () => {
    const next = !muted;
    localRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };
  const toggleCamera = () => {
    const next = !cameraOff;
    localRef.current?.getVideoTracks().forEach((track) => { track.enabled = !next; });
    setCameraOff(next);
  };
  const switchCamera = async () => {
    const currentStream = localRef.current;
    const currentTrack = currentStream?.getVideoTracks()[0];
    const sender = peerRef.current?.getSenders().find((item) => item.track?.kind === "video");
    if (!currentTrack || !sender || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const nextFacing = currentTrack.getSettings().facingMode === "user" ? "environment" : "user";
      const replacementStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: nextFacing } }, audio: false });
      const replacementTrack = replacementStream.getVideoTracks()[0];
      if (!replacementTrack) throw new Error("अर्को क्यामेरा भेटिएन।");
      replacementTrack.enabled = !cameraOff;
      await sender.replaceTrack(replacementTrack);
      currentStream.removeTrack(currentTrack);
      currentTrack.stop();
      currentStream.addTrack(replacementTrack);
      setLocalStream(new MediaStream(currentStream.getTracks()));
    } catch (error) { setNotice(error instanceof Error ? error.message : "क्यामेरा बदल्न सकिएन।"); }
  };
  const formatTime = (seconds: number) => String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  // Read the active call mode from the call record so JSX narrowing in the video branch does not hide it.
  const displayMode: Mode = callRef.current?.mode ?? mode;

  return (
    <div className={backgroundOnly ? "contents" : "flex shrink-0 items-center gap-1"}>
      {!backgroundOnly && <>
      <button type="button" disabled={pushBusy} onClick={() => void enableCallNotifications()} className={"flex h-9 w-9 items-center justify-center rounded-full text-white " + (pushEnabled ? "bg-emerald-700" : "bg-white/10")} aria-label={pushEnabled ? "कल सूचना बन्द गर्नुहोस्" : "कल सूचना सक्रिय गर्नुहोस्"} title={pushEnabled ? "कल सूचना बन्द गर्नुहोस्" : "Background Call Notification"}>{pushEnabled ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}</button>
      <button type="button" disabled={phase !== "idle"} onClick={() => void startCall("audio")} className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-700/80 text-white disabled:opacity-40" aria-label="आवाज कल गर्नुहोस्" title="आवाज कल">
        <Phone className="h-4 w-4" />
      </button>
      <button type="button" disabled={phase !== "idle"} onClick={() => void startCall("video")} className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-700/80 text-white disabled:opacity-40" aria-label="भिडियो कल गर्नुहोस्" title="भिडियो कल">
        <Video className="h-4 w-4" />
      </button>
      </>}
      {notice && <><span role="status" className="sr-only">{notice}</span><div role="alert" className="fixed bottom-4 left-1/2 z-[120] w-[min(92vw,420px)] -translate-x-1/2 rounded-xl border border-amber-300/30 bg-[#211A14] px-4 py-3 text-center text-sm text-amber-100 shadow-2xl">{notice}</div></>}
      {phase !== "idle" && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 p-3">
          <div className="relative flex h-[min(88dvh,720px)] w-full max-w-md flex-col overflow-hidden rounded-3xl border border-white/15 bg-[#17130F] shadow-2xl">
            {mode === "video" ? (
              <div className="relative flex-1 min-h-0 bg-black">
                <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-contain" />
                <video ref={localVideoRef} autoPlay muted playsInline className="absolute bottom-4 right-4 h-28 w-20 rounded-xl border border-white/50 bg-black object-cover shadow-xl" />
                {!remoteStream && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/80">{phase === "incoming" ? callerName + " बाट भिडियो कल" : phase === "outgoing" ? friend.displayName + " लाई कल गर्दै…" : "कल जडान हुँदैछ…"}</div>}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 bg-gradient-to-b from-[#30251C] to-[#100D0A] text-white">
                <div className="flex h-28 w-28 items-center justify-center rounded-full border border-emerald-300/30 bg-emerald-700/30 text-4xl">{(phase === "incoming" ? callerName : friend.displayName).slice(0, 1).toUpperCase()}</div>
                <div className="text-center"><div className="text-xl font-semibold">{phase === "incoming" ? callerName : friend.displayName}</div><div className="mt-1 text-xs text-white/65">{displayMode === "video" ? "भिडियो कल" : "आवाज कल"} {phase === "incoming" ? "आउँदैछ" : phase === "outgoing" ? "गरिँदैछ…" : phase === "connected" ? "जडान भयो" : "जडान हुँदैछ…"}</div></div>
                <span className="text-sm tabular-nums text-emerald-200">{phase === "connected" ? formatTime(elapsed) : ""}</span>
              </div>
            )}
            <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
            {audioNeedsTap && mode === "audio" && remoteStream && <button type="button" onClick={() => { void remoteAudioRef.current?.play().then(() => setAudioNeedsTap(false)).catch(() => setNotice("आवाज चलाउन Browser मा Audio अनुमति दिनुहोस्।")); }} className="absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-amber-500 px-4 py-2 text-xs font-semibold text-black">आवाज सुन्न यहाँ थिच्नुहोस्</button>}
            <div className="flex shrink-0 items-center justify-center gap-4 border-t border-white/10 bg-[#211A14] px-4 py-5">
              {phase === "incoming" ? (
                <>
                  <button type="button" onClick={rejectCall} className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white" aria-label="Reject"><PhoneOff /></button>
                  <button type="button" onClick={() => void acceptCall()} className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white" aria-label={mode === "video" ? "भिडियो कल स्वीकार गर्नुहोस्" : "आवाज कल स्वीकार गर्नुहोस्"}>{mode === "video" ? <Video /> : <Phone />}</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => void toggleSpeaker()} className={"flex h-12 w-12 items-center justify-center rounded-full text-white " + (speakerOn ? "bg-emerald-700" : "bg-white/10")} aria-label="Speaker" title="Speaker"><Volume2 /></button>
                  <button type="button" onClick={toggleMute} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Mute">{muted ? <MicOff /> : <Mic />}</button>
                  {mode === "video" && localRef.current?.getVideoTracks().length ? <button type="button" onClick={() => void switchCamera()} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white" aria-label="क्यामेरा बदल्नुहोस्" title="अगाडि/पछाडिको क्यामेरा"><SwitchCamera /></button> : null}
                  {mode === "video" && <button type="button" onClick={toggleCamera} className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white" aria-label="Camera">{cameraOff ? <CameraOff /> : <Camera />}</button>}
                  <button type="button" onClick={hangUp} className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white" aria-label="End call"><PhoneOff /></button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
