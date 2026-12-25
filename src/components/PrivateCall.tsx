import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Phone,
  Video,
  PhoneOff,
  Mic,
  MicOff,
  Camera,
  CameraOff,
  SwitchCamera,
  Volume2,
  VolumeX,
  Minimize2,
  Maximize2,
  Lock,
  MonitorUp,
  MonitorOff,
  Hand,
  ShieldAlert,
  PictureInPicture2,
  Expand,
  Shrink,
  ArrowLeft,
  Circle,
  Square,
  ShieldCheck,
  Music2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Gamepad2,
  X,
  Bluetooth,
  Headphones,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { GAMES_CATALOG, type AppFeatures, type GameType, type UserProfile } from "../types/game";
import { sendChatMessage, sendLiveGameChallenge } from "../lib/cloudflareService";
import { apiUrl, buildAuthenticatedWsUrl, getCloudflareAccessToken, notifyWsSessionRevoked } from "../lib/cloudflareAuth";
import { triggerHaptic } from "../lib/haptics";
import { buildRoomInitialState } from "../lib/gameInitialStates";
import {
  MUSIC_CALL_BITRATE_BPS,
  VIDEO_CALL_FAIR_BITRATE_BPS,
  VIDEO_CALL_GOOD_BITRATE_BPS,
  VIDEO_CALL_INITIAL_BITRATE_BPS,
  VIDEO_CALL_MAX_SDP_KBPS,
  VIDEO_CALL_POOR_BITRATE_BPS,
  VOICE_CALL_BITRATE_BPS,
  applyAudioSenderEncoding,
  applyLowLatencyPlayout,
  attachNormalizedRemoteAudio,
  fetchCachedIceServers,
  getAdaptiveAudioBitrateBps,
  getCachedIceServersSync,
  getNetworkQualityDisplayNe,
  preferStableVideoCodec,
  setLocalDescriptionWithOpusTuning,
  useNetworkOnlineStatus,
  useRtcNetworkQuality,
} from "../lib/webrtcAudio";
import { buildPeerConnectionConfig, isPolitePeer } from "../lib/rtcMesh";
import {
  CloudflareSfuSession,
  isRealtimeSfuAvailable,
  sanitizeSfuTracksPayload,
  sfuApiFetch,
  type SfuTracksPayload,
} from "../lib/cloudflareSfu";

declare global {
  interface Window {
    GChautariAndroid?: {
      setCallAudioMode?: (active: boolean, speakerOn: boolean) => void;
      setCallAudioState?: (active: boolean, isVideo: boolean, preferredRoute: string) => void;
      setAudioRoute?: (route: string) => void;
      getAudioRouteState?: () => string;
      hasBluetoothPermission?: () => boolean;
      requestBluetoothPermission?: () => void;
      keepScreenOn?: (keepOn: boolean) => void;
      showIncomingCall?: (callId: string, callerName: string, mode: string) => void;
      showIncomingCallWithContext?: (
        callId: string,
        chatId: string,
        peerUid: string,
        callerName: string,
        mode: string
      ) => void;
      clearIncomingCall?: (callId: string) => void;
      isTelecomSupported?: () => boolean;
      reportOutgoingCallTelecom?: (
        callId: string,
        chatId: string,
        peerUid: string,
        peerName: string,
        mode: string
      ) => boolean;
      setTelecomCallActive?: (callId: string) => void;
      endTelecomCall?: (callId: string) => void;
      startCallService?: (peerName: string, isVideo: boolean) => void;
      stopCallService?: () => void;
      setActiveVideoCall?: (active: boolean) => void;
      setActiveAudioCall?: (active: boolean) => void;
      setActiveScreenShare?: (active: boolean) => void;
      reapplyAudioRoute?: () => void;
      moveToBackground?: () => void;
      startIncomingRingtone?: (callId: string) => void;
      stopIncomingRingtone?: () => void;
      setImmersiveMode?: (enabled: boolean) => void;
      enterVideoPiP?: () => void;
      requestScreenShare?: () => void;
      stopScreenShare?: () => void;
      isScreenSharing?: () => boolean;
      isHelperInstalled?: () => boolean;
      isAccessibilityEnabled?: () => boolean;
      openHelperApp?: () => void;
      openHelperAppSettings?: () => void;
      openAccessibilitySettings?: () => void;
      canDrawOverlays?: () => boolean;
      openOverlaySettings?: () => void;
      openAppSettings?: () => void;
      startApkUpdate?: (downloadUrl: string) => void;
      setRemoteHelpActive?: (active: boolean, peerName: string) => void;
      performRemoteGesture?: (jsonPayload: string) => boolean;
      isNativeWebRtcSupported?: () => boolean;
      isNativeCallActive?: () => boolean;
      getNativeCallStateJson?: () => string;
      setNativeUserUid?: (uid: string) => void;
      startNativeCall?: (configJson: string) => boolean;
      deliverNativeCallSignal?: (signalJson: string) => void;
      deliverNativeSfuResponse?: (reqId: string, status: number, bodyJson: string) => void;
      endNativeCall?: (callId: string) => void;
      focusNativeCall?: () => void;
      setNativeCallMuted?: (muted: boolean) => void;
      deliverNativeCallWaiting?: (waitingJson: string) => void;
      clearNativeCallWaiting?: (callId: string) => void;
    };
    __gchautariCallActive?: boolean;
    __gchautariPendingCallAction?: {
      callId?: string;
      peerUid?: string;
      action?: string;
      at?: number;
    } | null;
    __gchautariOnScreenFrame?: (dataUrl: string, width: number, height: number) => void;
  }
}

type Mode = "audio" | "video";
type CallPhase = "idle" | "incoming" | "outgoing" | "connecting" | "connected";
type SignalType =
  | "offer"
  | "ringing"
  | "answer"
  | "ice"
  | "ice_batch"
  | "restart"
  | "end"
  | "reject"
  | "screen_state"
  | "cam_state"
  | "call_hold"
  | "sfu_tracks"
  | "remote_req"
  | "remote_accept"
  | "remote_reject"
  | "remote_stop"
  | "remote_gesture";

type Signal = {
  type: SignalType;
  callId: string;
  fromUid: string;
  toUid: string;
  mode?: Mode;
  fromName?: string;
  payload?: any;
  reason?: string;
};

type RemoteRole = "none" | "requesting" | "controller" | "controlled";
type RemoteGesturePayload = {
  action: "tap" | "swipe" | "back" | "home" | "recents";
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  durationMs?: number;
};

type CallInboxHandler = (packet: any) => void;
const callInboxSubscribers = new Map<string, Set<CallInboxHandler>>();
const pendingInboxPackets = new Map<string, Array<{ packet: any; bufferedAt: number }>>();
let callInboxSocket: WebSocket | null = null;
let callInboxSocketUid: string | null = null;
let callInboxFallbackTimer: ReturnType<typeof setInterval> | null = null;
let callInboxReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let callInboxHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let callInboxBusy = false;
let callInboxConnectSeq = 0;

const seenSignalKeys = new Set<string>();
const endedCallIds = new Set<string>();
let activeCallFriendUid: string | null = null;

function rememberSeenKey(key: string): boolean {
  if (seenSignalKeys.has(key)) return false;
  seenSignalKeys.add(key);
  if (seenSignalKeys.size > 500) {
    const oldest = seenSignalKeys.values().next().value;
    if (oldest) seenSignalKeys.delete(oldest);
  }
  return true;
}

function markCallEnded(callId: string | undefined | null) {
  if (!callId) return;
  endedCallIds.add(callId);
  if (endedCallIds.size > 120) {
    const oldest = endedCallIds.values().next().value;
    if (oldest) endedCallIds.delete(oldest);
  }
}

function signalDedupeKey(packet: any): string {
  if (packet?.signalId) return `id:${packet.signalId}`;
  if (packet?.signalType === "ice") {
    const cand = packet?.payload?.candidate || "";
    return `ice:${packet.callId}:${packet.fromUid}:${cand}`;
  }
  if (packet?.signalType === "remote_gesture") {
    return `rg:${packet.callId}:${packet.createdAt || Date.now()}:${Math.random()}`;
  }
  return `sig:${packet.callId}:${packet.signalType}:${packet.fromUid}:${packet.reason || ""}`;
}

const pendingAckSignalIds = new Set<string>();
let pendingAckTimer: ReturnType<typeof setTimeout> | null = null;

function flushCallInboxAcks() {
  if (pendingAckTimer) {
    clearTimeout(pendingAckTimer);
    pendingAckTimer = null;
  }
  if (pendingAckSignalIds.size === 0) return;
  const ids = Array.from(pendingAckSignalIds).slice(0, 100);
  for (const id of ids) pendingAckSignalIds.delete(id);
  if (callInboxSocket && callInboxSocket.readyState === WebSocket.OPEN) {
    try {
      callInboxSocket.send(JSON.stringify({ type: "call:ack", signalIds: ids }));
      return;
    } catch {}
  }
  const token = getCloudflareAccessToken();
  void fetch(apiUrl("/api/call-inbox/ack"), {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ signalIds: ids }),
  }).catch(() => {});
}

function queueCallInboxAck(signalId?: string) {
  if (!signalId) return;
  pendingAckSignalIds.add(String(signalId));
  if (pendingAckSignalIds.size >= 12) {
    flushCallInboxAcks();
    return;
  }
  if (!pendingAckTimer) {
    pendingAckTimer = setTimeout(flushCallInboxAcks, 150);
  }
}

function dispatchCallInboxPacket(userUid: string, packet: any) {
  if (packet?.type !== "call:signal" || packet.toUid !== userUid || !packet.fromUid) return;
  if (packet?.signalId) queueCallInboxAck(String(packet.signalId));
  if (packet.callId && endedCallIds.has(packet.callId) && packet.signalType !== "end" && packet.signalType !== "reject") {
    return;
  }
  if (!rememberSeenKey(signalDedupeKey(packet))) return;
  const listeners = callInboxSubscribers.get(packet.fromUid);
  const wildcard = callInboxSubscribers.get("*");
  const targets: CallInboxHandler[] = [];
  if (listeners?.size) targets.push(...listeners);
  if (wildcard?.size) targets.push(...wildcard);
  if (!targets.length) {
    const now = Date.now();
    const existing = (pendingInboxPackets.get(packet.fromUid) || []).filter((item) => now - item.bufferedAt < 45000);
    existing.push({ packet, bufferedAt: now });
    pendingInboxPackets.set(packet.fromUid, existing.slice(-40));
    return;
  }
  for (const callback of targets) {
    callback(packet);
  }
}

async function pollCallInbox(userUid: string, force = false) {
  if (callInboxBusy) return;
  if (!force && typeof document !== "undefined" && document.visibilityState === "hidden" && !activeCallFriendUid) {
    return;
  }
  callInboxBusy = true;
  try {
    const token = getCloudflareAccessToken();
    const ackIds = Array.from(pendingAckSignalIds).slice(0, 60);
    for (const id of ackIds) pendingAckSignalIds.delete(id);
    const ackQuery = ackIds.length ? `?ack=${encodeURIComponent(ackIds.join(","))}` : "";
    const response = await fetch(apiUrl(`/api/call-inbox/poll${ackQuery}`), {
      credentials: "include",
      cache: "no-store",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) return;
    const data = await response.json();
    if (Array.isArray(data.events)) {
      for (const packet of data.events) dispatchCallInboxPacket(userUid, packet);
    }
  } catch {
  } finally {
    callInboxBusy = false;
  }
}

function stopCallInboxTransport() {
  callInboxConnectSeq += 1;
  if (callInboxFallbackTimer) clearInterval(callInboxFallbackTimer);
  if (callInboxReconnectTimer) clearTimeout(callInboxReconnectTimer);
  if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
  if (pendingAckTimer) clearTimeout(pendingAckTimer);
  callInboxFallbackTimer = null;
  callInboxReconnectTimer = null;
  callInboxHeartbeatTimer = null;
  pendingAckTimer = null;
  const socket = callInboxSocket;
  callInboxSocket = null;
  callInboxSocketUid = null;
  if (socket && socket.readyState < WebSocket.CLOSING) {
    socket.close(1000, "no call listeners");
  }
}

function startCallInboxTransport(userUid: string) {
  const isHiddenIdle = typeof document !== "undefined" && document.visibilityState === "hidden" && !activeCallFriendUid;
  if (typeof WebSocket === "undefined") {
    if (!isHiddenIdle) {
      if (!callInboxFallbackTimer) callInboxFallbackTimer = setInterval(() => void pollCallInbox(userUid), 4000);
      void pollCallInbox(userUid);
    }
    return;
  }
  if (callInboxSocketUid === userUid && callInboxSocket && callInboxSocket.readyState <= WebSocket.OPEN) return;
  if (callInboxSocket) stopCallInboxTransport();
  callInboxSocketUid = userUid;
  const seq = ++callInboxConnectSeq;

  void buildAuthenticatedWsUrl("/api/call-inbox/ws").then((wsUrl) => {
    if (seq !== callInboxConnectSeq || callInboxSubscribers.size === 0 || callInboxSocketUid !== userUid) {
      return;
    }
    const socket = new WebSocket(wsUrl);
    callInboxSocket = socket;
    socket.onopen = () => {
      if (callInboxSocket !== socket) return;
      if (callInboxFallbackTimer) clearInterval(callInboxFallbackTimer);
      callInboxFallbackTimer = null;
      const heartbeat = () => {
        if (
          socket.readyState === WebSocket.OPEN &&
          (typeof document === "undefined" || document.visibilityState === "visible" || activeCallFriendUid !== null)
        ) {
          socket.send(JSON.stringify({ type: "call:heartbeat" }));
        }
      };
      heartbeat();
      if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
      callInboxHeartbeatTimer = setInterval(heartbeat, 25000);
      void pollCallInbox(userUid);
    };
    socket.onmessage = (event) => {
      try {
        const packet = JSON.parse(String(event.data));
        if (packet?.type === "session:revoked") {
          stopCallInboxTransport();
          notifyWsSessionRevoked();
          return;
        }
        dispatchCallInboxPacket(userUid, packet);
      } catch {}
    };
    socket.onerror = () => {
      try {
        socket.close();
      } catch {}
    };
    socket.onclose = (event) => {
      if (callInboxSocket !== socket) return;
      callInboxSocket = null;
      callInboxSocketUid = null;
      if (callInboxHeartbeatTimer) clearInterval(callInboxHeartbeatTimer);
      callInboxHeartbeatTimer = null;
      if (event.code === 4001) {
        stopCallInboxTransport();
        notifyWsSessionRevoked();
        return;
      }
      if (callInboxSubscribers.size === 0) return;
      const hiddenIdle = typeof document !== "undefined" && document.visibilityState === "hidden" && !activeCallFriendUid;
      if (hiddenIdle) return;
      if (!callInboxFallbackTimer) {
        callInboxFallbackTimer = setInterval(() => void pollCallInbox(userUid), 4000);
      }
      void pollCallInbox(userUid);
      if (!callInboxReconnectTimer) {
        callInboxReconnectTimer = setTimeout(() => {
          callInboxReconnectTimer = null;
          if (callInboxSubscribers.size) startCallInboxTransport(userUid);
        }, 2500);
      }
    };
  }).catch(() => {
    if (seq !== callInboxConnectSeq || callInboxSubscribers.size === 0) return;
    const hiddenIdle = typeof document !== "undefined" && document.visibilityState === "hidden" && !activeCallFriendUid;
    if (hiddenIdle) return;
    if (!callInboxFallbackTimer) {
      callInboxFallbackTimer = setInterval(() => void pollCallInbox(userUid), 4000);
    }
    if (!callInboxReconnectTimer) {
      callInboxReconnectTimer = setTimeout(() => {
        callInboxReconnectTimer = null;
        if (callInboxSubscribers.size) startCallInboxTransport(userUid);
      }, 3000);
    }
  });
}

let callInboxVisibilityListener: (() => void) | null = null;
let callInboxPushListener: (() => void) | null = null;

function subscribeCallInbox(userUid: string, friendUid: string, handler: CallInboxHandler) {
  const listeners = callInboxSubscribers.get(friendUid) || new Set<CallInboxHandler>();
  listeners.add(handler);
  callInboxSubscribers.set(friendUid, listeners);
  if (friendUid === "*") {
    const now = Date.now();
    for (const [key, list] of Array.from(pendingInboxPackets.entries())) {
      pendingInboxPackets.delete(key);
      for (const item of list) {
        if (now - item.bufferedAt < 45000) {
          try {
            handler(item.packet);
          } catch {}
        }
      }
    }
  } else {
    const buffered = pendingInboxPackets.get(friendUid);
    if (buffered?.length) {
      pendingInboxPackets.delete(friendUid);
      const now = Date.now();
      for (const item of buffered) {
        if (now - item.bufferedAt < 45000) {
          try {
            handler(item.packet);
          } catch {}
        }
      }
    }
  }
  if (!callInboxVisibilityListener && typeof document !== "undefined") {
    callInboxVisibilityListener = () => {
      if (document.visibilityState === "visible" && callInboxSubscribers.size > 0) {
        startCallInboxTransport(userUid);
        void pollCallInbox(userUid, true);
      }
    };
    document.addEventListener("visibilitychange", callInboxVisibilityListener);
  }
  if (!callInboxPushListener && typeof window !== "undefined") {
    callInboxPushListener = () => {
      if (callInboxSubscribers.size > 0) {
        void pollCallInbox(userUid, true);
      }
    };
    window.addEventListener("khelghar:incoming-call-push", callInboxPushListener);
  }
  startCallInboxTransport(userUid);
  return () => {
    const current = callInboxSubscribers.get(friendUid);
    current?.delete(handler);
    if (current?.size === 0) callInboxSubscribers.delete(friendUid);
    if (callInboxSubscribers.size === 0) {
      if (callInboxVisibilityListener && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", callInboxVisibilityListener);
        callInboxVisibilityListener = null;
      }
      if (callInboxPushListener && typeof window !== "undefined") {
        window.removeEventListener("khelghar:incoming-call-push", callInboxPushListener);
        callInboxPushListener = null;
      }
      stopCallInboxTransport();
    }
  };
}

function mediaErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "माइक्रोफोन/क्यामेरा अनुमति रोकिएको छ। फोनको App Settings वा Browser Settings मा Microphone र Camera Allow गरेर फेरि प्रयास गर्नुहोस्।";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "यो उपकरणमा आवश्यक माइक्रोफोन वा क्यामेरा भेटिएन।";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "माइक्रोफोन/क्यामेरा अर्को App ले प्रयोग गरिरहेको हुन सक्छ। अरू App बन्द गरेर फेरि प्रयास गर्नुहोस्।";
  }
  if (name === "OverconstrainedError") {
    return "यो उपकरणमा मागिएको क्यामेरा सेटिङ उपलब्ध छैन।";
  }
  return error instanceof Error ? error.message : "माइक्रोफोन वा क्यामेरा खोल्न सकिएन।";
}

async function getCallMedia(mode: Mode): Promise<{ stream: MediaStream; videoFallbackAudioOnly: boolean }> {
  if (!window.isSecureContext) {
    throw new Error("यो उपकरणमा सुरक्षित HTTPS जडानमा मात्र माइक्रोफोन/क्यामेरा चलाउन सकिन्छ।");
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    throw new Error("यो उपकरणले कलका लागि आवश्यक Microphone/Camera API समर्थन गर्दैन।");
  }
  const audioIdeal: MediaTrackConstraints = {
    echoCancellation: { ideal: true },
    noiseSuppression: { ideal: true },
    autoGainControl: { ideal: true },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
  let stream: MediaStream | null = null;
  let videoFallbackAudioOnly = false;
  if (mode === "video") {
    const attempts: MediaStreamConstraints[] = [
      {
        audio: audioIdeal,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 640, max: 1280 },
          height: { ideal: 480, max: 720 },
          frameRate: { ideal: 20, max: 24 },
        },
      },
      {
        audio: audioIdeal,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
      },
      { audio: true, video: true },
    ];
    let lastErr: unknown = null;
    for (const constraints of attempts) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastErr = err;
        const name = err instanceof DOMException ? err.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") break;
      }
    }
    if (!stream) {
      const name = lastErr instanceof DOMException ? lastErr.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        throw lastErr;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioIdeal, video: false });
        videoFallbackAudioOnly = true;
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        videoFallbackAudioOnly = true;
      }
    }
  } else {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioIdeal, video: false });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") throw err;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
  }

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
    } catch {}
  }
  return { stream, videoFallbackAudioOnly };
}

function makeFallbackPeer(uid: string, name?: string): UserProfile {
  return {
    uid,
    displayName: name || "साथी",
    username: "",
    avatarColor: "#059669",
  } as UserProfile;
}

export const PrivateCall: React.FC<{
  currentUser: UserProfile;
  friend?: UserProfile;
  friends?: UserProfile[];
  resolveFriendProfile?: (uid: string) => Promise<UserProfile | null>;
  backgroundOnly?: boolean;
  appFeatures?: AppFeatures | null;
}> = ({ currentUser, friend: propFriend, friends = [], resolveFriendProfile, backgroundOnly = false, appFeatures }) => {
  const [activePeer, setActivePeer] = useState<UserProfile | null>(() => propFriend || null);
  const friendsRef = useRef<UserProfile[]>(friends);
  friendsRef.current = friends;
  const activePeerRef = useRef<UserProfile | null>(activePeer);
  activePeerRef.current = activePeer;
  const resolveFriendProfileRef = useRef(resolveFriendProfile);
  resolveFriendProfileRef.current = resolveFriendProfile;

  const findFriendByUid = (uid: string, fallbackName?: string): UserProfile => {
    if (activePeerRef.current?.uid === uid) return activePeerRef.current;
    if (propFriend?.uid === uid) return propFriend;
    const match = friendsRef.current.find((f) => f.uid === uid);
    if (match) return match;
    return makeFallbackPeer(uid, fallbackName);
  };

  const ensurePeerProfile = (uid: string, fallbackName?: string): UserProfile => {
    const initial = findFriendByUid(uid, fallbackName);
    setActivePeer(initial);
    activePeerRef.current = initial;
    if (!initial.username && resolveFriendProfileRef.current) {
      void resolveFriendProfileRef.current(uid)
        .then((prof) => {
          if (prof && activePeerRef.current?.uid === uid) {
            setActivePeer(prof);
            activePeerRef.current = prof;
          }
        })
        .catch(() => {});
    }
    return initial;
  };

  const peerForUi = activePeer || propFriend || makeFallbackPeer("", "साथी");
  const getChatIdForUid = (peerUid: string) => [currentUser.uid, peerUid].sort().join("_");
  const [phase, setPhase] = useState<CallPhase>("idle");
  const [outgoingRingState, setOutgoingRingState] = useState<"calling" | "ringing">("calling");
  const [mode, setMode] = useState<Mode>("audio");
  const [callerName, setCallerName] = useState("");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [isFrontCamera, setIsFrontCamera] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState("");
  const [audioNeedsTap, setAudioNeedsTap] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [preferredRoute, setPreferredRoute] = useState<"auto" | "earpiece" | "speaker" | "bluetooth" | "wired">("auto");
  const [audioRouteState, setAudioRouteState] = useState<{
    activeRoute: "earpiece" | "speaker" | "bluetooth" | "wired";
    bluetoothAvailable: boolean;
    wiredAvailable: boolean;
    bluetoothName: string;
    interrupted: boolean;
  }>({
    activeRoute: "earpiece",
    bluetoothAvailable: false,
    wiredAvailable: false,
    bluetoothName: "",
    interrupted: false,
  });
  const [showAudioPicker, setShowAudioPicker] = useState(false);
  const [audioInterrupted, setAudioInterrupted] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isImmersive, setIsImmersive] = useState(false);
  const [inPiP, setInPiP] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden"
  );
  const [hideControlsInImmersive, setHideControlsInImmersive] = useState(false);

  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [peerScreenSharing, setPeerScreenSharing] = useState(false);
  const [peerCameraOff, setPeerCameraOff] = useState(false);
  const [waitingCall, setWaitingCall] = useState<{
    callId: string;
    fromUid: string;
    fromName: string;
    mode: Mode;
    offer: RTCSessionDescriptionInit;
    receivedAt: number;
  } | null>(null);

  const [remoteRole, setRemoteRole] = useState<RemoteRole>("none");
  const [pendingRemoteReq, setPendingRemoteReq] = useState<{ fromName: string } | null>(null);
  const [legalAgreed, setLegalAgreed] = useState(false);
  const [helperInstalled, setHelperInstalled] = useState(false);
  const [accessibilityOk, setAccessibilityOk] = useState(false);
  const [overlayOk, setOverlayOk] = useState(false);
  const [touchRipple, setTouchRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [musicState, setMusicState] = useState<{ ready: boolean; playing: boolean }>({ ready: false, playing: false });
  const musicPlayingRef = useRef(false);
  musicPlayingRef.current = musicState.playing;
  const [showGamePicker, setShowGamePicker] = useState(false);
  const [startingGame, setStartingGame] = useState(false);

  const { online: netOnline } = useNetworkOnlineStatus();
  const { quality: rtcQuality, rttMs: rtcRttMs } = useRtcNetworkQuality(
    () => (peerRef.current ? [peerRef.current] : []),
    phase === "connected"
  );

  const callContainerRef = useRef<HTMLDivElement | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const remoteRef = useRef<MediaStream | null>(null);
  const screenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const screenFrameImgRef = useRef<HTMLImageElement | null>(null);
  const screenFrameDecodingRef = useRef(false);
  const screenFrameLatestUrlRef = useRef<string | null>(null);
  const screenKeepaliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const screenHasDrawnFrameRef = useRef(false);
  const screenShareRenegotiatingRef = useRef(false);
  const callRef = useRef<{ id: string; mode: Mode; role: "caller" | "callee"; remoteUid: string; startedAt: number } | null>(null);
  const offerRef = useRef<RTCSessionDescriptionInit | null>(null);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const orphanIceRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const loggedCallsRef = useRef<Set<string>>(new Set());
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iceRestartAttemptsRef = useRef(0);
  const dialingRef = useRef(false);
  const acceptingRef = useRef(false);
  const callCancelledRef = useRef(false);
  const wasActiveAndroidRef = useRef(false);
  const acceptCallRef = useRef<(() => Promise<void>) | null>(null);
  const hangUpRef = useRef<(() => void) | null>(null);
  const mutedRef = useRef(false);
  mutedRef.current = muted;
  const wasMutedBeforeInterruptRef = useRef(false);
  const remoteRoleRef = useRef<RemoteRole>("none");
  remoteRoleRef.current = remoteRole;
  const pointerDownRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const pendingCameraRestoreRef = useRef(false);
  const cameraFlippingRef = useRef(false);
  const scheduleIceRecoveryRef = useRef<((immediate?: boolean) => void) | null>(null);
  const triggerVideoStallRecoveryRef = useRef<(() => void) | null>(null);
  const isScreenSharingRef = useRef(false);
  isScreenSharingRef.current = isScreenSharing;
  const isFrontCameraRef = useRef(true);
  isFrontCameraRef.current = isFrontCamera;
  const cameraOffRef = useRef(false);
  cameraOffRef.current = cameraOff;
  const isImmersiveRef = useRef(false);
  isImmersiveRef.current = isImmersive;

  const iceServersRef = useRef<RTCIceServer[]>(getCachedIceServersSync().iceServers);
  const hasTurnRelayRef = useRef<boolean>(getCachedIceServersSync().hasTurnRelay);
  const outgoingIceBatchRef = useRef<RTCIceCandidateInit[]>([]);
  const outgoingIceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSettingRemoteAnswerPendingRef = useRef(false);
  const iceServersFetchedAtRef = useRef(getCachedIceServersSync().fetchedAt);
  const nativeCallActiveRef = useRef(false);
  const nativeCallLaunchedAtRef = useRef(0);
  const waitingCallRef = useRef<typeof waitingCall>(null);
  waitingCallRef.current = waitingCall;
  const waitingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waitingIceQueueRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const declineWaitingCallRef = useRef<((reason?: string) => void) | null>(null);
  const acceptWaitingCallRef = useRef<(() => Promise<void>) | null>(null);
  const [webSfuActive, setWebSfuActive] = useState(false);
  const webSfuSessionRef = useRef<CloudflareSfuSession | null>(null);
  const webSfuActiveRef = useRef(false);
  const webSfuInitRef = useRef(false);
  const webSfuPendingRemoteRef = useRef<SfuTracksPayload | null>(null);

  const requestBluetoothPermissionOnce = () => {
    try {
      if (window.GChautariAndroid?.hasBluetoothPermission && !window.GChautariAndroid.hasBluetoothPermission()) {
        window.GChautariAndroid.requestBluetoothPermission?.();
      }
    } catch {}
  };

  const isNativeWebRtcAvailable = () => {
    try {
      return Boolean(
        window.GChautariAndroid?.isNativeWebRtcSupported?.() &&
          window.GChautariAndroid?.startNativeCall
      );
    } catch {
      return false;
    }
  };

  const isAndroidNative = typeof window !== "undefined" && Boolean(window.GChautariAndroid?.isAccessibilityEnabled || window.GChautariAndroid?.requestScreenShare);
  const remoteHelpEnabledByAdmin = appFeatures?.remoteHelpEnabled !== false && currentUser.remoteHelpAllowed !== false;
  const screenShareEnabledByAdmin = appFeatures?.screenShareEnabled !== false;

  const refreshNativeRemotePerms = () => {
    try {
      setHelperInstalled(Boolean(window.GChautariAndroid?.isHelperInstalled?.()));
      setAccessibilityOk(Boolean(window.GChautariAndroid?.isAccessibilityEnabled?.()));
      setOverlayOk(Boolean(window.GChautariAndroid?.canDrawOverlays?.()));
    } catch {}
  };

  useEffect(() => {
    const onPiPChange = (e: Event) => {
      const detail = (e as CustomEvent<{ inPiP?: boolean }>).detail;
      const nextPiP = Boolean(detail?.inPiP);
      setInPiP(nextPiP);
      if (nextPiP) {
        setIsImmersive(false);
        setHideControlsInImmersive(false);
        try {
          window.GChautariAndroid?.setImmersiveMode?.(false);
        } catch {}
      }
    };
    const onFullscreenChange = () => {
      if (!window.GChautariAndroid?.setImmersiveMode) {
        const fsActive = Boolean(document.fullscreenElement);
        setIsImmersive(fsActive);
        if (!fsActive) setHideControlsInImmersive(false);
      }
    };
    const restoreForegroundCallMedia = async () => {
      const active = callRef.current;
      if (!active) return;
      try {
        window.GChautariAndroid?.reapplyAudioRoute?.();
        window.GChautariAndroid?.setImmersiveMode?.(isImmersiveRef.current);
      } catch {}
      void remoteVideoRef.current?.play().catch(() => {});
      void remoteAudioRef.current?.play().catch(() => {});
      void localVideoRef.current?.play().catch(() => {});

      const pc = peerRef.current;
      if (
        pc &&
        (pc.iceConnectionState === "disconnected" ||
          pc.iceConnectionState === "failed" ||
          pc.connectionState === "disconnected" ||
          pc.connectionState === "failed")
      ) {
        scheduleIceRecoveryRef.current?.(true);
      }

      if (active.mode === "video" && !isScreenSharingRef.current) {
        const currentTracks = localRef.current?.getVideoTracks() || [];
        const needsCamRestore =
          pendingCameraRestoreRef.current ||
          currentTracks.length === 0 ||
          currentTracks.every((t) => t.readyState === "ended");
        if (needsCamRestore && pc && navigator.mediaDevices?.getUserMedia) {
          pendingCameraRestoreRef.current = false;
          try {
            let camStream: MediaStream | null = null;
            try {
              camStream = await navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: { ideal: isFrontCameraRef.current ? "user" : "environment" },
                  width: { ideal: 640, max: 1280 },
                  height: { ideal: 480, max: 720 },
                  frameRate: { ideal: 20, max: 24 },
                },
                audio: false,
              });
            } catch {
              camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            }
            const newCamTrack = camStream?.getVideoTracks()[0];
            if (newCamTrack && callRef.current?.id === active.id) {
              newCamTrack.enabled = !cameraOffRef.current;
              localRef.current?.getVideoTracks().forEach((t) => {
                localRef.current?.removeTrack(t);
                t.stop();
              });
              localRef.current?.addTrack(newCamTrack);
              const sender = findVideoSender(pc);
              if (sender) {
                await sender.replaceTrack(newCamTrack).catch(() => {});
              }
              if (localRef.current) {
                const updated = new MediaStream(localRef.current.getTracks());
                setLocalStream(updated);
                if (localVideoRef.current) {
                  localVideoRef.current.srcObject = updated;
                  void localVideoRef.current.play().catch(() => {});
                }
              }
            } else {
              camStream?.getTracks().forEach((t) => t.stop());
            }
          } catch {
            pendingCameraRestoreRef.current = true;
          }
        }
      }
    };
    const onVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      setPageHidden(hidden);
      if (!hidden) {
        void restoreForegroundCallMedia();
      }
    };
    const onOnline = () => {
      const active = callRef.current;
      if (!active) return;
      void pollCallInbox(currentUser.uid);
      if (webSfuActiveRef.current && webSfuSessionRef.current) {
        const st = webSfuSessionRef.current.pc.iceConnectionState;
        if (st !== "connected" && st !== "completed") {
          setNotice("नेटवर्क फर्कियो — SFU कल पुनः जडान हुँदैछ…");
          void webSfuSessionRef.current.renegotiateIceRestart();
        }
        return;
      }
      const pc = peerRef.current;
      if (pc && pc.iceConnectionState !== "connected" && pc.iceConnectionState !== "completed") {
        setNotice("नेटवर्क फर्कियो — कल पुनः जडान हुँदैछ…");
        scheduleIceRecoveryRef.current?.(true);
      }
    };
    window.addEventListener("khelghar:pip-changed", onPiPChange);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("khelghar:pip-changed", onPiPChange);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [currentUser.uid]);

  useEffect(() => {
    const onMusicState = (evt: Event) => {
      const detail = (evt as CustomEvent<{ ready?: boolean; playing?: boolean }>).detail;
      const playing = Boolean(detail?.playing);
      setMusicState({ ready: Boolean(detail?.ready), playing });
      if (peerRef.current) {
        void applyAudioSenderEncoding(
          peerRef.current,
          playing ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS
        );
      }
    };
    window.addEventListener("khelghar:music-state", onMusicState);
    if (phase === "connected") {
      window.dispatchEvent(new CustomEvent("khelghar:music-query"));
    }
    return () => window.removeEventListener("khelghar:music-state", onMusicState);
  }, [phase]);

  useEffect(() => {
    const setCallBarOffset = (px: string) => {
      try {
        document.documentElement.style.setProperty("--gchautari-call-bar-offset", px);
      } catch {}
    };
    if (phase === "idle") {
      window.__gchautariCallActive = false;
      setCallBarOffset("0px");
      return;
    }
    window.__gchautariCallActive = true;
    setCallBarOffset(isMinimized && !inPiP ? "66px" : "0px");
    window.dispatchEvent(
      new CustomEvent("khelghar:call-state", {
        detail: {
          active: true,
          connected: phase === "connected",
          expanded: !isMinimized && !inPiP,
          mode,
          peerUid: activePeerRef.current?.uid || propFriend?.uid || "",
        },
      })
    );
    return () => {
      setCallBarOffset("0px");
    };
  }, [phase, isMinimized, inPiP, mode, activePeer?.uid, propFriend?.uid]);

  useEffect(() => {
    if (phase === "idle") return;
    const onMinimizeCall = () => {
      setShowGamePicker(false);
      setIsMinimized(true);
    };
    window.addEventListener("khelghar:minimize-call", onMinimizeCall);
    return () => window.removeEventListener("khelghar:minimize-call", onMinimizeCall);
  }, [phase]);

  useEffect(() => {
    if (!pendingRemoteReq && remoteRole === "none") return;
    refreshNativeRemotePerms();
    const onVis = () => {
      if (document.visibilityState === "visible") refreshNativeRemotePerms();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [pendingRemoteReq, remoteRole]);

  const logCall = (call: NonNullable<typeof callRef.current>, result: string) => {
    if (call.role !== "caller" || loggedCallsRef.current.has(call.id)) return;
    loggedCallsRef.current.add(call.id);
    const duration = call.startedAt ? Math.max(0, Math.floor((Date.now() - call.startedAt) / 1000)) : 0;
    const missed = result.includes("उठाइएन");
    const offline = result.includes("अफलाइन");
    const busy = result.includes("अर्को कल");
    const rejected = result.includes("अस्वीकार");
    const label = missed
      ? "📞 मिस्ड कल"
      : offline
        ? "📞 अफलाइन"
        : busy
          ? "📞 व्यस्त"
          : rejected
            ? "📞 अस्वीकार"
            : call.mode === "video"
              ? "📹 भिडियो कल"
              : "📞 आवाज कल";
    const time =
      !missed && !offline && !busy && !rejected && duration
        ? ` · ${String(Math.floor(duration / 60)).padStart(2, "0")}:${String(duration % 60).padStart(2, "0")}`
        : "";
    void sendChatMessage({ sender: currentUser, recipientUid: call.remoteUid, text: `${label}${time}`, inviteGameType: "CALL_LOG" }).catch(() => {});
  };

  useEffect(() => {
    const parseNativeDetail = <T,>(raw: unknown): T | null => {
      try {
        if (!raw) return null;
        if (typeof raw === "string") return JSON.parse(raw) as T;
        if (typeof raw === "object") return raw as T;
      } catch {}
      return null;
    };

    const onAudioRouteChanged = (evt: Event) => {
      const data = parseNativeDetail<{
        activeRoute?: string;
        bluetoothAvailable?: boolean;
        wiredAvailable?: boolean;
        bluetoothName?: string;
        interrupted?: boolean;
        speakerOn?: boolean;
      }>((evt as CustomEvent).detail);
      if (!data) return;
      const route =
        data.activeRoute === "bluetooth" ||
        data.activeRoute === "wired" ||
        data.activeRoute === "speaker" ||
        data.activeRoute === "earpiece"
          ? data.activeRoute
          : "earpiece";
      setAudioRouteState({
        activeRoute: route,
        bluetoothAvailable: Boolean(data.bluetoothAvailable),
        wiredAvailable: Boolean(data.wiredAvailable),
        bluetoothName: String(data.bluetoothName || ""),
        interrupted: Boolean(data.interrupted),
      });
      setSpeakerOn(route === "speaker");
    };

    const onAudioInterruption = (evt: Event) => {
      const data = parseNativeDetail<{ interrupted?: boolean; reason?: string }>((evt as CustomEvent).detail);
      if (!data || typeof data.interrupted !== "boolean") return;
      if (data.interrupted) {
        wasMutedBeforeInterruptRef.current = mutedRef.current;
        localRef.current?.getAudioTracks().forEach((track) => {
          track.enabled = false;
        });
        if (remoteAudioRef.current) remoteAudioRef.current.muted = true;
        if (remoteVideoRef.current) remoteVideoRef.current.muted = true;
        setAudioInterrupted(true);
        if (callRef.current) {
          setNotice("अर्को फोन कल वा अडियोका कारण आवाज अस्थायी रूपमा रोकिएको छ।");
        }
      } else {
        const shouldMute = wasMutedBeforeInterruptRef.current;
        localRef.current?.getAudioTracks().forEach((track) => {
          track.enabled = !shouldMute;
        });
        setAudioInterrupted(false);
        if (callRef.current) {
          setNotice("कलको आवाज पुनः सुचारु भयो।");
        }
      }
    };

    window.addEventListener("khelghar:audio-route-changed", onAudioRouteChanged);
    window.addEventListener("khelghar:audio-interruption", onAudioInterruption);
    return () => {
      window.removeEventListener("khelghar:audio-route-changed", onAudioRouteChanged);
      window.removeEventListener("khelghar:audio-interruption", onAudioInterruption);
    };
  }, []);

  useEffect(() => {
    const active = phase !== "idle";
    if (nativeCallActiveRef.current) {
      // NativeCallActivity is its own task — never leave MainActivity stuck in edge-to-edge or immersive mode.
      try {
        window.GChautariAndroid?.setActiveVideoCall?.(false);
        window.GChautariAndroid?.setImmersiveMode?.(false);
      } catch {}
      return;
    }
    try {
      if (active) {
        wasActiveAndroidRef.current = true;
        const activeMode = callRef.current?.mode ?? mode;
        const peerName = callerName || peerForUi.displayName;
        const activePeerUid = callRef.current?.remoteUid || peerForUi.uid;
        const activeChatId = activePeerUid ? getChatIdForUid(activePeerUid) : "";
        const hasVideoStage = activeMode === "video" || isScreenSharing || peerScreenSharing;
        window.GChautariAndroid?.setActiveAudioCall?.(true);
        window.GChautariAndroid?.setActiveVideoCall?.(
          hasVideoStage && (phase === "connecting" || phase === "connected")
        );
        window.GChautariAndroid?.setActiveScreenShare?.(isScreenSharing);
        if (phase === "outgoing" || phase === "connecting" || phase === "connected") {
          if (window.GChautariAndroid?.setCallAudioState) {
            window.GChautariAndroid.setCallAudioState(true, activeMode === "video", preferredRoute);
          } else {
            window.GChautariAndroid?.setCallAudioMode?.(true, speakerOn);
          }
        } else {
          if (window.GChautariAndroid?.setCallAudioState) {
            window.GChautariAndroid.setCallAudioState(false, false, "auto");
          } else {
            window.GChautariAndroid?.setCallAudioMode?.(false, false);
          }
        }
        if (phase === "incoming" && callRef.current?.id) {
          const pending = window.__gchautariPendingCallAction;
          const autoAccepting =
            pending &&
            pending.action === "accept_call" &&
            pending.callId === callRef.current.id &&
            Date.now() - Number(pending.at || 0) < 45000;
          const webViewHidden = typeof document !== "undefined" && document.visibilityState !== "visible";
          if (!autoAccepting && webViewHidden) {
            if (window.GChautariAndroid?.showIncomingCallWithContext) {
              window.GChautariAndroid.showIncomingCallWithContext(
                callRef.current.id,
                activeChatId,
                activePeerUid,
                peerName,
                activeMode
              );
            } else {
              window.GChautariAndroid?.showIncomingCall?.(callRef.current.id, peerName, activeMode);
            }
          }
        } else {
          if (callRef.current?.id) {
            window.GChautariAndroid?.clearIncomingCall?.(callRef.current.id);
            if (phase === "connected") {
              window.GChautariAndroid?.setTelecomCallActive?.(callRef.current.id);
            }
          }
          window.GChautariAndroid?.startCallService?.(peerName, hasVideoStage);
        }
      } else if (wasActiveAndroidRef.current) {
        wasActiveAndroidRef.current = false;
        if (window.GChautariAndroid?.setCallAudioState) {
          window.GChautariAndroid.setCallAudioState(false, false, "auto");
        } else {
          window.GChautariAndroid?.setCallAudioMode?.(false, false);
        }
        window.GChautariAndroid?.keepScreenOn?.(false);
        window.GChautariAndroid?.setActiveAudioCall?.(false);
        window.GChautariAndroid?.setActiveVideoCall?.(false);
        window.GChautariAndroid?.setActiveScreenShare?.(false);
        window.GChautariAndroid?.setImmersiveMode?.(false);
        window.GChautariAndroid?.stopCallService?.();
      }
    } catch {}
  }, [
    phase,
    preferredRoute,
    callerName,
    peerForUi.displayName,
    peerForUi.uid,
    mode,
    isMinimized,
    inPiP,
    localStream,
    isScreenSharing,
    peerScreenSharing,
  ]);

  useEffect(() => {
    if (phase !== "connected") return;
    try {
      window.GChautariAndroid?.reapplyAudioRoute?.();
    } catch {}
    if (!nativeCallActiveRef.current && callRef.current?.role === "callee" && !webSfuActiveRef.current && !webSfuInitRef.current) {
      void startWebSfuUpgrade(null);
    }
  }, [phase]);

  useEffect(() => {
    try {
      if (phase === "idle") {
        window.GChautariAndroid?.keepScreenOn?.(false);
        return;
      }
      const activeMode = callRef.current?.mode ?? mode;
      const shouldKeepScreenOn =
        activeMode === "video" || isScreenSharing || peerScreenSharing || phase === "incoming" || audioRouteState.activeRoute !== "earpiece";
      window.GChautariAndroid?.keepScreenOn?.(shouldKeepScreenOn);
    } catch {}
  }, [phase, mode, isScreenSharing, peerScreenSharing, audioRouteState.activeRoute]);

  useEffect(() => {
    if (phase !== "incoming" && phase !== "outgoing") return;
    if (phase === "incoming" && window.GChautariAndroid?.startIncomingRingtone) {
      try {
        window.GChautariAndroid.startIncomingRingtone(callRef.current?.id || "");
      } catch {}
      return () => {
        try {
          window.GChautariAndroid?.stopIncomingRingtone?.();
        } catch {}
      };
    }
    let vibTimer: ReturnType<typeof setInterval> | null = null;
    if (phase === "incoming") {
      try {
        navigator.vibrate?.([350, 200, 350, 600]);
        vibTimer = setInterval(() => {
          try {
            navigator.vibrate?.([350, 200, 350, 600]);
          } catch {}
        }, 2200);
      } catch {}
    }

    let context: AudioContext | null = null;
    let first: OscillatorNode | null = null;
    let second: OscillatorNode | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    try {
      const AudioContextClass = window.AudioContext;
      context = new AudioContextClass();
      const gain = context.createGain();
      first = context.createOscillator();
      second = context.createOscillator();
      if (phase === "incoming") {
        first.frequency.value = 523.25;
        second.frequency.value = 659.25;
      } else {
        first.frequency.value = 440;
        second.frequency.value = 480;
      }
      gain.gain.value = 0.0001;
      first.connect(gain);
      second.connect(gain);
      gain.connect(context.destination);
      first.start();
      second.start();
      void context.resume().catch(() => {});
      timer = setInterval(() => {
        if (!context) return;
        const cycle = phase === "incoming" ? Date.now() % 2200 < 950 : Date.now() % 4000 < 1600;
        gain.gain.setTargetAtTime(cycle ? 0.06 : 0.0001, context.currentTime, 0.035);
      }, 100);
    } catch {}

    return () => {
      if (vibTimer) clearInterval(vibTimer);
      try {
        navigator.vibrate?.(0);
      } catch {}
      if (timer) clearInterval(timer);
      try {
        first?.stop();
        second?.stop();
      } catch {}
      if (context) void context.close().catch(() => {});
    };
  }, [phase]);

  const signal = async (packet: {
    type: SignalType;
    callId: string;
    toUid: string;
    mode?: Mode;
    payload?: any;
    reason?: string;
  }): Promise<any> => {
    const token = getCloudflareAccessToken();
    const targetChatId = getChatIdForUid(packet.toUid);
    const response = await fetch(apiUrl("/api/call-hub/" + encodeURIComponent(targetChatId) + "/signal"), {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(packet),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "कल सिग्नल पठाउन सकिएन।");
    return data;
  };

  const flushOutgoingIceBatch = (callId: string, toUid: string) => {
    if (outgoingIceFlushTimerRef.current) {
      clearTimeout(outgoingIceFlushTimerRef.current);
      outgoingIceFlushTimerRef.current = null;
    }
    if (!outgoingIceBatchRef.current.length) return;
    const batch = outgoingIceBatchRef.current.splice(0, 25);
    if (batch.length === 1) {
      void signal({ type: "ice", callId, toUid, payload: batch[0] }).catch(() => {});
    } else {
      void signal({ type: "ice_batch", callId, toUid, payload: batch }).catch(() => {});
    }
    if (outgoingIceBatchRef.current.length > 0) {
      flushOutgoingIceBatch(callId, toUid);
    }
  };

  const clearTimer = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
  };

  const executeIncomingGesture = (payload: RemoteGesturePayload) => {
    if (remoteRoleRef.current !== "controlled") return;
    if (payload.x !== undefined && payload.y !== undefined) {
      setTouchRipple({ x: payload.x, y: payload.y, key: Date.now() });
      setTimeout(() => setTouchRipple(null), 500);
    }
    try {
      window.GChautariAndroid?.performRemoteGesture?.(JSON.stringify(payload));
    } catch {}
  };

  const clearWaitingState = () => {
    const existing = waitingCallRef.current;
    if (waitingTimerRef.current) {
      clearTimeout(waitingTimerRef.current);
      waitingTimerRef.current = null;
    }
    if (existing?.callId) {
      delete waitingIceQueueRef.current[existing.callId];
      try {
        window.GChautariAndroid?.clearNativeCallWaiting?.(existing.callId);
      } catch {}
    }
    waitingCallRef.current = null;
    setWaitingCall(null);
  };

  const cleanup = (preserveWaiting = false) => {
    if (!preserveWaiting) {
      const w = waitingCallRef.current;
      if (w) {
        void signal({ type: "reject", callId: w.callId, toUid: w.fromUid, reason: "busy" }).catch(() => {});
        markCallEnded(w.callId);
      }
      clearWaitingState();
    }
    const endingCallId = callRef.current?.id;
    const endingRemoteUid = callRef.current?.remoteUid;
    const wasNativeCall = nativeCallActiveRef.current;
    nativeCallActiveRef.current = false;
    if (wasNativeCall && endingCallId) {
      try {
        window.GChautariAndroid?.endNativeCall?.(endingCallId);
      } catch {}
    }
    markCallEnded(endingCallId);
    callCancelledRef.current = true;
    dialingRef.current = false;
    acceptingRef.current = false;
    if (outgoingIceFlushTimerRef.current) {
      clearTimeout(outgoingIceFlushTimerRef.current);
      outgoingIceFlushTimerRef.current = null;
    }
    outgoingIceBatchRef.current = [];
    isSettingRemoteAnswerPendingRef.current = false;
    if (activeCallFriendUid && (!endingRemoteUid || activeCallFriendUid === endingRemoteUid)) {
      activeCallFriendUid = null;
      window.__gchautariCallActive = false;
      window.dispatchEvent(
        new CustomEvent("khelghar:call-state", {
          detail: { active: false, connected: false, expanded: false, mode: "audio", peerUid: "" },
        })
      );
    }
    clearTimer();
    pendingCameraRestoreRef.current = false;
    cameraFlippingRef.current = false;
    scheduleIceRecoveryRef.current = null;
    triggerVideoStallRecoveryRef.current = null;
    if (screenKeepaliveTimerRef.current) {
      clearInterval(screenKeepaliveTimerRef.current);
      screenKeepaliveTimerRef.current = null;
    }
    screenHasDrawnFrameRef.current = false;
    if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
    recoveryTimerRef.current = null;
    iceRestartAttemptsRef.current = 0;
    setOutgoingRingState("calling");

    try {
      window.GChautariAndroid?.stopIncomingRingtone?.();
      window.GChautariAndroid?.stopScreenShare?.();
      window.GChautariAndroid?.setActiveScreenShare?.(false);
      window.GChautariAndroid?.setRemoteHelpActive?.(false, "");
      window.GChautariAndroid?.setActiveVideoCall?.(false);
      window.GChautariAndroid?.setImmersiveMode?.(false);
      try { document.documentElement.style.setProperty("--gchautari-call-bar-offset", "0px"); } catch {}
    } catch {}
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((t) => t.stop());
      displayStreamRef.current = null;
    }
    screenFrameDecodingRef.current = false;
    screenFrameLatestUrlRef.current = null;
    screenShareRenegotiatingRef.current = false;

    if (dataChannelRef.current) {
      try {
        dataChannelRef.current.close();
      } catch {}
      dataChannelRef.current = null;
    }
    if (webSfuSessionRef.current) {
      webSfuSessionRef.current.close();
      webSfuSessionRef.current = null;
    }
    webSfuActiveRef.current = false;
    webSfuInitRef.current = false;
    webSfuPendingRemoteRef.current = null;
    setWebSfuActive(false);
    if (peerRef.current) {
      peerRef.current.ontrack = null;
      peerRef.current.onicecandidate = null;
      peerRef.current.oniceconnectionstatechange = null;
      peerRef.current.onconnectionstatechange = null;
      peerRef.current.ondatachannel = null;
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
    setIsMinimized(false);
    setIsImmersive(false);
    setHideControlsInImmersive(false);
    setInPiP(false);
    setIsScreenSharing(false);
    setPeerScreenSharing(false);
    setPeerCameraOff(false);
    setRemoteRole("none");
    setPendingRemoteReq(null);
    setLegalAgreed(false);
    setMuted(false);
    setCameraOff(false);
    setSpeakerOn(false);
    setPreferredRoute("auto");
    setAudioRouteState({
      activeRoute: "earpiece",
      bluetoothAvailable: false,
      wiredAvailable: false,
      bluetoothName: "",
      interrupted: false,
    });
    setShowAudioPicker(false);
    setAudioInterrupted(false);
    wasMutedBeforeInterruptRef.current = false;
    if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
    if (remoteVideoRef.current) remoteVideoRef.current.muted = true;
    setIsFrontCamera(true);
    setElapsed(0);
    setAudioNeedsTap(false);
    setShowGamePicker(false);
    setStartingGame(false);
    try {
      if (endingCallId) {
        navigator.serviceWorker?.controller?.postMessage({ type: "DISMISS_CALL_PUSH", callId: endingCallId });
      }
      if (!wasNativeCall && (endingCallId || wasActiveAndroidRef.current)) {
        wasActiveAndroidRef.current = false;
        if (window.GChautariAndroid?.setCallAudioState) {
          window.GChautariAndroid.setCallAudioState(false, false, "auto");
        } else {
          window.GChautariAndroid?.setCallAudioMode?.(false, false);
        }
        window.GChautariAndroid?.keepScreenOn?.(false);
        window.GChautariAndroid?.setActiveAudioCall?.(false);
        window.GChautariAndroid?.setActiveVideoCall?.(false);
        window.GChautariAndroid?.stopCallService?.();
      } else if (wasNativeCall) {
        wasActiveAndroidRef.current = false;
      }
      if (endingCallId) {
        window.GChautariAndroid?.clearIncomingCall?.(endingCallId);
        window.GChautariAndroid?.endTelecomCall?.(endingCallId);
      }
    } catch {}
  };

  const attachDataChannel = (dc: RTCDataChannel) => {
    dataChannelRef.current = dc;
    dc.onmessage = (evt) => {
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg?.type === "remote_gesture" && msg.payload) {
          executeIncomingGesture(msg.payload as RemoteGesturePayload);
        }
      } catch {}
    };
    dc.onclose = () => {
      if (dataChannelRef.current === dc) dataChannelRef.current = null;
    };
  };

  const findVideoSender = (pc: RTCPeerConnection | null): RTCRtpSender | null => {
    if (!pc) return null;
    const byTransceiver = pc
      .getTransceivers()
      .find((t) => t.sender?.track?.kind === "video" || t.receiver?.track?.kind === "video");
    if (byTransceiver?.sender) return byTransceiver.sender;
    return pc.getSenders().find((s) => s.track?.kind === "video") || null;
  };

  const attachRemoteTrackToStableStream = (incomingTrack: MediaStreamTrack) => {
    if (!remoteRef.current) {
      remoteRef.current = new MediaStream();
    }
    const stableStream = remoteRef.current;
    const alreadyPresent = stableStream.getTracks().some((t) => t.id === incomingTrack.id);
    let changed = false;
    if (!alreadyPresent) {
      for (const existing of stableStream.getTracks()) {
        if (existing.kind === incomingTrack.kind && existing.readyState === "ended") {
          stableStream.removeTrack(existing);
        }
      }
      stableStream.addTrack(incomingTrack);
      changed = true;
    }
    if (changed) {
      setRemoteStream(stableStream);
    } else {
      setRemoteStream((prev) => (prev === stableStream ? prev : stableStream));
    }
    if (incomingTrack.kind === "video") {
      incomingTrack.enabled = true;
    }
  };

  const startWebSfuUpgrade = async (remotePayload?: SfuTracksPayload | null) => {
    const active = callRef.current;
    if (!active || nativeCallActiveRef.current || !localRef.current) return;
    if (remotePayload) {
      webSfuPendingRemoteRef.current = remotePayload;
    }
    if (webSfuActiveRef.current || webSfuInitRef.current) {
      if (remotePayload && webSfuSessionRef.current?.sessionId) {
        void webSfuSessionRef.current.subscribePeerTracks(active.remoteUid, remotePayload).catch(() => {});
        webSfuPendingRemoteRef.current = null;
      }
      return;
    }
    webSfuInitRef.current = true;
    const callId = active.id;
    const oldPc = peerRef.current;
    try {
      const available = await isRealtimeSfuAvailable();
      if (!available || callRef.current?.id !== callId || nativeCallActiveRef.current || !localRef.current) {
        webSfuInitRef.current = false;
        return;
      }
      const sfu = new CloudflareSfuSession(iceServersRef.current, {
        onRemoteTrack: (_peerUid, track) => {
          if (callRef.current?.id !== callId) return;
          attachRemoteTrackToStableStream(track);
          applyLowLatencyPlayout(sfu.pc);
        },
      });
      webSfuSessionRef.current = sfu;

      const swapToSfu = () => {
        if (callRef.current?.id !== callId || webSfuActiveRef.current) return;
        webSfuActiveRef.current = true;
        webSfuInitRef.current = false;
        peerRef.current = sfu.pc;
        setWebSfuActive(true);
        if (oldPc && oldPc !== sfu.pc) {
          oldPc.ontrack = null;
          oldPc.onicecandidate = null;
          oldPc.oniceconnectionstatechange = null;
          oldPc.onconnectionstatechange = null;
          oldPc.ondatachannel = null;
          try {
            oldPc.close();
          } catch {}
        }
        setNotice((prev) => (prev.includes("नेटवर्क") || prev.includes("पुनः जडान") ? "" : prev));
      };

      sfu.pc.oniceconnectionstatechange = () => {
        if (callRef.current?.id !== callId) return;
        const st = sfu.pc.iceConnectionState;
        if (st === "connected" || st === "completed") {
          swapToSfu();
        } else if (st === "disconnected" && webSfuActiveRef.current) {
          setNotice("SFU नेटवर्क कमजोर भयो — पुनः जडान हुँदैछ…");
        } else if (st === "failed" && webSfuActiveRef.current) {
          setNotice("SFU जडान टुट्यो — पुनः जडान प्रयास हुँदैछ…");
          void sfu.renegotiateIceRestart();
        }
      };
      sfu.pc.onconnectionstatechange = () => {
        if (callRef.current?.id !== callId) return;
        if (sfu.pc.connectionState === "connected") {
          swapToSfu();
        } else if (sfu.pc.connectionState === "failed" && webSfuActiveRef.current) {
          void sfu.renegotiateIceRestart();
        }
      };

      const published = await sfu.publishTracks(localRef.current);
      if (!published || callRef.current?.id !== callId) {
        sfu.close();
        if (webSfuSessionRef.current === sfu) webSfuSessionRef.current = null;
        webSfuInitRef.current = false;
        return;
      }

      preferStableVideoCodec(sfu.pc);
      const targetAudioBitrate = musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS;
      void applyAudioSenderEncoding(sfu.pc, targetAudioBitrate);
      for (const sender of sfu.pc.getSenders()) {
        if (sender.track?.kind !== "video") continue;
        try {
          const params = sender.getParameters();
          if (!params.encodings?.length) params.encodings = [{}];
          params.degradationPreference = "maintain-framerate";
          params.encodings[0].maxBitrate = VIDEO_CALL_GOOD_BITRATE_BPS;
          params.encodings[0].maxFramerate = 24;
          void sender.setParameters(params).catch(() => {});
        } catch {}
      }

      await signal({
        type: "sfu_tracks",
        callId: active.id,
        toUid: active.remoteUid,
        mode: active.mode,
        payload: published,
      });

      const pendingRemote = webSfuPendingRemoteRef.current;
      if (pendingRemote && callRef.current?.id === callId) {
        webSfuPendingRemoteRef.current = null;
        await sfu.subscribePeerTracks(active.remoteUid, pendingRemote);
      }
      if (sfu.pc.iceConnectionState === "connected" || sfu.pc.iceConnectionState === "completed" || sfu.pc.connectionState === "connected") {
        swapToSfu();
      }
    } catch {
      if (webSfuSessionRef.current && !webSfuActiveRef.current) {
        webSfuSessionRef.current.close();
        webSfuSessionRef.current = null;
      }
      webSfuInitRef.current = false;
    }
  };

  const makePeer = (callId: string, _callMode: Mode, remoteUid: string, isCaller: boolean) => {
    if (peerRef.current) return peerRef.current;
    const pc = new RTCPeerConnection(buildPeerConnectionConfig(iceServersRef.current));
    peerRef.current = pc;
    if (isCaller) {
      const dc = pc.createDataChannel("remote-control", { ordered: true });
      attachDataChannel(dc);
    } else {
      pc.ondatachannel = (evt) => {
        if (evt.channel.label === "remote-control") {
          attachDataChannel(evt.channel);
        }
      };
    }
    pc.onicecandidate = (event) => {
      const active = callRef.current;
      if (!active || active.id !== callId) return;
      if (!event.candidate) {
        flushOutgoingIceBatch(callId, remoteUid);
        return;
      }
      outgoingIceBatchRef.current.push(event.candidate.toJSON());
      if (outgoingIceBatchRef.current.length >= 16) {
        flushOutgoingIceBatch(callId, remoteUid);
        return;
      }
      if (!outgoingIceFlushTimerRef.current) {
        outgoingIceFlushTimerRef.current = setTimeout(() => flushOutgoingIceBatch(callId, remoteUid), 75);
      }
    };
    pc.ontrack = (event) => {
      // Keep ONE persistent MediaStream per call so Android WebView NEVER resets
      // the hardware MediaCodec video decoder or tears down audio on track unmute.
      if (!remoteRef.current) {
        remoteRef.current = new MediaStream();
      }
      const stableStream = remoteRef.current;
      const incomingTrack = event.track;
      const alreadyPresent = stableStream.getTracks().some((t) => t.id === incomingTrack.id);
      let changed = false;
      if (!alreadyPresent) {
        for (const existing of stableStream.getTracks()) {
          if (existing.kind === incomingTrack.kind && existing.readyState === "ended") {
            stableStream.removeTrack(existing);
          }
        }
        stableStream.addTrack(incomingTrack);
        changed = true;
      }
      applyLowLatencyPlayout(pc);
      if (changed) {
        setRemoteStream(stableStream);
      } else {
        setRemoteStream((prev) => (prev === stableStream ? prev : stableStream));
      }
      if (incomingTrack.kind === "video") {
        void remoteVideoRef.current?.play().catch(() => {});
      }
      incomingTrack.onunmute = () => {
        if (callRef.current?.id !== callId) return;
        if (incomingTrack.kind === "video") {
          void remoteVideoRef.current?.play().catch(() => {});
        } else {
          void remoteAudioRef.current?.play().catch(() => {});
        }
      };
      incomingTrack.onended = () => {
        if (callRef.current?.id !== callId) return;
        if (stableStream.getTracks().some((t) => t.id === incomingTrack.id)) {
          stableStream.removeTrack(incomingTrack);
        }
      };
    };
    const scheduleIceRecovery = (immediate = false) => {
      if (peerRef.current !== pc || callRef.current?.id !== callId) return;
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") return;
      if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
      const attempt = iceRestartAttemptsRef.current;
      const backoffTable = [400, 2200, 4500, 8000, 12000, 15000];
      const baseDelay = immediate
        ? 250
        : callRef.current?.role === "callee" && attempt === 0
          ? pc.iceConnectionState === "failed"
            ? 1400
            : 5200
          : backoffTable[Math.min(attempt, backoffTable.length - 1)];

      recoveryTimerRef.current = setTimeout(async () => {
        const active = callRef.current;
        if (!active || active.id !== callId || peerRef.current !== pc) return;
        if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") return;
        iceRestartAttemptsRef.current += 1;
        setNotice("नेटवर्क कमजोर छ — कल पुनः जडान हुँदैछ…");
        try {
          if (
            !hasTurnRelayRef.current ||
            Date.now() - iceServersFetchedAtRef.current > 10 * 3600_000
          ) {
            await loadIceServers(!hasTurnRelayRef.current);
            try {
              pc.setConfiguration(buildPeerConnectionConfig(iceServersRef.current));
            } catch {}
          }
          if (pc.signalingState !== "stable") {
            try {
              await pc.setLocalDescription({ type: "rollback" } as RTCSessionDescriptionInit);
            } catch {}
          }
          const targetAudioBitrate = musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS;
          const offer = await pc.createOffer({ iceRestart: true });
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: targetAudioBitrate,
            stereo: musicPlayingRef.current,
            ...(active.mode === "video" || isScreenSharingRef.current
              ? { videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS }
              : {}),
          });
          void applyAudioSenderEncoding(pc, targetAudioBitrate);
          await signal({
            type: "restart",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pc.localDescription,
          });
        } catch {
        } finally {
          // Never auto-hangup an active call: keep retrying cleanly until network recovers or user hangs up.
          const currentPeer = peerRef.current;
          if (
            callRef.current?.id === callId &&
            currentPeer === pc &&
            currentPeer.iceConnectionState !== "connected" &&
            currentPeer.iceConnectionState !== "completed"
          ) {
            scheduleIceRecovery(false);
          }
        }
      }, baseDelay);
    };
    scheduleIceRecoveryRef.current = scheduleIceRecovery;

    // Dedicated video-stall recovery that STILL runs when iceConnectionState is "connected"
    // (fixes the bug where video froze while voice kept flowing and scheduleIceRecovery returned early).
    triggerVideoStallRecoveryRef.current = () => {
      const active = callRef.current;
      if (!active || active.id !== callId || peerRef.current !== pc) return;
      if (webSfuActiveRef.current && webSfuSessionRef.current) {
        void webSfuSessionRef.current.renegotiateIceRestart();
        return;
      }
      if (pc.signalingState !== "stable" || isSettingRemoteAnswerPendingRef.current) return;
      void (async () => {
        try {
          if (
            !hasTurnRelayRef.current ||
            Date.now() - iceServersFetchedAtRef.current > 10 * 3600_000
          ) {
            await loadIceServers(!hasTurnRelayRef.current);
            try {
              pc.setConfiguration(buildPeerConnectionConfig(iceServersRef.current));
            } catch {}
          }
          preferStableVideoCodec(pc);
          const targetAudioBitrate = musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS;
          const offer = await pc.createOffer({ iceRestart: true });
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: targetAudioBitrate,
            stereo: musicPlayingRef.current,
            videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
          });
          void applyAudioSenderEncoding(pc, targetAudioBitrate);
          await signal({
            type: "restart",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pc.localDescription,
          });
        } catch {}
      })();
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
        if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
        iceRestartAttemptsRef.current = 0;
        clearTimer();
        if (callRef.current && !callRef.current.startedAt) callRef.current.startedAt = Date.now();
        setPhase("connected");
        setNotice((prev) => (prev.includes("नेटवर्क") || prev.includes("पुनः जडान") ? "" : prev));
        try {
          window.GChautariAndroid?.reapplyAudioRoute?.();
        } catch {}
        return;
      }
      if (pc.iceConnectionState === "disconnected" || pc.iceConnectionState === "failed") {
        scheduleIceRecovery(false);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
        iceRestartAttemptsRef.current = 0;
        clearTimer();
        if (callRef.current && !callRef.current.startedAt) callRef.current.startedAt = Date.now();
        setPhase("connected");
        setNotice((prev) => (prev.includes("नेटवर्क") || prev.includes("पुनः जडान") ? "" : prev));
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        scheduleIceRecovery(pc.connectionState === "failed");
      } else if (pc.connectionState === "closed" && peerRef.current === pc && !callRef.current?.startedAt) {
        cleanup();
      }
    };
    if (localRef.current) {
      localRef.current.getTracks().forEach((track) => pc.addTrack(track, localRef.current!));
    }
    preferStableVideoCodec(pc);
    const initialAudioBitrate = musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS;
    void applyAudioSenderEncoding(pc, initialAudioBitrate);
    for (const sender of pc.getSenders()) {
      if (sender.track?.kind !== "video") continue;
      try {
        const params = sender.getParameters();
        if (!params.encodings?.length) params.encodings = [{}];
        params.degradationPreference = "maintain-framerate";
        params.encodings[0].maxBitrate = VIDEO_CALL_INITIAL_BITRATE_BPS;
        params.encodings[0].maxFramerate = 20;
        void sender.setParameters(params).catch(() => {});
      } catch {}
    }
    return pc;
  };

  const flushIce = async () => {
    const pc = peerRef.current;
    if (!pc?.remoteDescription) return;
    const pending = [...iceQueueRef.current];
    iceQueueRef.current = [];
    for (const candidate of pending) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {}
    }
  };

  const handleSignalPacket = (packet: any) => {
    if (packet.type !== "call:signal" || packet.toUid !== currentUser.uid || packet.fromUid === currentUser.uid) return;
    const incoming = { ...packet, type: packet.signalType } as Signal;
    if (incoming.type === "offer") {
      if (endedCallIds.has(incoming.callId)) return;
      const offerAgeMs = packet.createdAt ? Date.now() - Number(packet.createdAt) : 0;
      if (offerAgeMs > 45000) {
        markCallEnded(incoming.callId);
        return;
      }
      if (activeCallFriendUid || callRef.current || dialingRef.current || acceptingRef.current) {
        if (callRef.current?.id === incoming.callId) return;
        if (waitingCallRef.current?.callId === incoming.callId) return;
        const curCall = callRef.current;
        // Simultaneous call glare: A calls B and B calls A at the exact same time!
        if (curCall && incoming.fromUid === curCall.remoteUid) {
          // If already connected with this exact same peer, silently drop duplicate offer
          if (curCall.startedAt > 0) {
            markCallEnded(incoming.callId);
            void signal({ type: "end", callId: incoming.callId, toUid: incoming.fromUid, reason: "glare_merged" }).catch(() => {});
            return;
          }
          // Deterministic tie-breaker: smaller UID keeps outgoing, larger UID cancels outgoing and accepts incoming!
          const keepMyOutgoing = currentUser.uid < incoming.fromUid;
          if (curCall.role === "caller" && keepMyOutgoing) {
            markCallEnded(incoming.callId);
            void signal({ type: "end", callId: incoming.callId, toUid: incoming.fromUid, reason: "glare_merged" }).catch(() => {});
            return;
          }
          if (curCall.role === "caller" && !keepMyOutgoing) {
            const losingId = curCall.id;
            markCallEnded(losingId);
            void signal({ type: "end", callId: losingId, toUid: curCall.remoteUid, reason: "glare_merged" }).catch(() => {});
            cleanup(true);
            // Fall through below to accept the peer's winning incoming call seamlessly!
            callCancelledRef.current = false;
            activeCallFriendUid = incoming.fromUid;
            const winPeer = ensurePeerProfile(incoming.fromUid, incoming.fromName);
            const winMode: Mode = incoming.mode || "audio";
            window.__gchautariCallActive = true;
            window.dispatchEvent(
              new CustomEvent("khelghar:call-state", {
                detail: { active: true, connected: false, expanded: true, mode: winMode, peerUid: incoming.fromUid },
              })
            );
            callRef.current = { id: incoming.callId, mode: winMode, role: "callee", remoteUid: incoming.fromUid, startedAt: 0 };
            offerRef.current = incoming.payload as RTCSessionDescriptionInit;
            iceQueueRef.current = [...(orphanIceRef.current[incoming.callId] || [])];
            delete orphanIceRef.current[incoming.callId];
            setMode(winMode);
            setCameraOff(winMode !== "video");
            setSpeakerOn(false);
            setCallerName(incoming.fromName || winPeer.displayName);
            setPhase("connecting");
            setTimeout(() => {
              void acceptCallRef.current?.();
            }, 120);
            return;
          }
          // Already callee for this same peer: keep current call, ignore duplicate offer
          markCallEnded(incoming.callId);
          void signal({ type: "end", callId: incoming.callId, toUid: incoming.fromUid, reason: "glare_merged" }).catch(() => {});
          return;
        }
        if (waitingCallRef.current) {
          void signal({ type: "reject", callId: incoming.callId, toUid: incoming.fromUid, reason: "busy" }).catch(() => {});
          return;
        }
        const waitingPeer = findFriendByUid(incoming.fromUid, incoming.fromName);
        const waitingMode: Mode = incoming.mode || "audio";
        const waitingName = incoming.fromName || waitingPeer.displayName;
        waitingIceQueueRef.current[incoming.callId] = [...(orphanIceRef.current[incoming.callId] || [])];
        delete orphanIceRef.current[incoming.callId];
        const nextWaiting = {
          callId: incoming.callId,
          fromUid: incoming.fromUid,
          fromName: waitingName,
          mode: waitingMode,
          offer: incoming.payload as RTCSessionDescriptionInit,
          receivedAt: Date.now(),
        };
        waitingCallRef.current = nextWaiting;
        setWaitingCall(nextWaiting);
        void signal({ type: "ringing", callId: incoming.callId, toUid: incoming.fromUid, mode: waitingMode }).catch(() => {});
        if (waitingTimerRef.current) clearTimeout(waitingTimerRef.current);
        const remainingWaitMs = Math.max(5000, 45000 - Math.max(0, offerAgeMs));
        waitingTimerRef.current = setTimeout(() => {
          if (waitingCallRef.current?.callId === incoming.callId) {
            void signal({ type: "reject", callId: incoming.callId, toUid: incoming.fromUid, reason: "no_answer" }).catch(() => {});
            markCallEnded(incoming.callId);
            clearWaitingState();
          }
        }, remainingWaitMs);
        if (nativeCallActiveRef.current) {
          try {
            window.GChautariAndroid?.deliverNativeCallWaiting?.(
              JSON.stringify({ callId: incoming.callId, callerName: waitingName, mode: waitingMode })
            );
          } catch {}
        }
        return;
      }
      callCancelledRef.current = false;
      activeCallFriendUid = incoming.fromUid;
      const incomingPeer = ensurePeerProfile(incoming.fromUid, incoming.fromName);
      const incomingMode = incoming.mode || "audio";
      window.dispatchEvent(
        new CustomEvent("khelghar:call-state", {
          detail: { active: true, connected: false, expanded: true, mode: incomingMode, peerUid: incoming.fromUid },
        })
      );
      callRef.current = { id: incoming.callId, mode: incomingMode, role: "callee", remoteUid: incoming.fromUid, startedAt: 0 };
      offerRef.current = incoming.payload as RTCSessionDescriptionInit;
      iceQueueRef.current = [...(orphanIceRef.current[incoming.callId] || [])];
      delete orphanIceRef.current[incoming.callId];
      setMode(incomingMode);
      setCameraOff(incomingMode !== "video");
      setSpeakerOn(incomingMode === "video");
      setCallerName(incoming.fromName || incomingPeer.displayName);
      setPhase("incoming");
      // WhatsApp/Messenger-style immediate ringing receipt so caller upgrades from "Calling…" to "Ringing…"
      void signal({ type: "ringing", callId: incoming.callId, toUid: incoming.fromUid, mode: incomingMode }).catch(() => {});
      clearTimer();
      const remainingRingMs = Math.max(5000, 45000 - Math.max(0, offerAgeMs));
      timeoutRef.current = setTimeout(() => {
        if (callRef.current?.id === incoming.callId && callRef.current.role === "callee") {
          void signal({ type: "reject", callId: incoming.callId, toUid: incoming.fromUid, reason: "no_answer" }).catch(() => {});
          cleanup();
          setNotice("मिस्ड कल");
        }
      }, remainingRingMs);
      const pendingAction = window.__gchautariPendingCallAction;
      if (
        pendingAction &&
        pendingAction.action === "accept_call" &&
        pendingAction.callId === incoming.callId &&
        Date.now() - Number(pendingAction.at || 0) < 45000
      ) {
        window.__gchautariPendingCallAction = null;
        setTimeout(() => {
          void acceptCallRef.current?.();
        }, 0);
      }
      return;
    }

    const pendingWait = waitingCallRef.current;
    if (pendingWait && incoming.callId === pendingWait.callId && incoming.fromUid === pendingWait.fromUid) {
      if ((incoming.type === "ice" || incoming.type === "ice_batch") && incoming.payload) {
        const list: RTCIceCandidateInit[] =
          incoming.type === "ice_batch" && Array.isArray(incoming.payload)
            ? incoming.payload
            : [incoming.payload as RTCIceCandidateInit];
        waitingIceQueueRef.current[pendingWait.callId] = [
          ...(waitingIceQueueRef.current[pendingWait.callId] || []),
          ...list,
        ].slice(-40);
      } else if (incoming.type === "end" || incoming.type === "reject") {
        markCallEnded(pendingWait.callId);
        clearWaitingState();
      }
      return;
    }

    const active = callRef.current;
    if (!active || active.id !== incoming.callId || incoming.fromUid !== active.remoteUid) {
      if ((incoming.type === "ice" || incoming.type === "ice_batch") && incoming.payload && !endedCallIds.has(incoming.callId)) {
        const list: RTCIceCandidateInit[] =
          incoming.type === "ice_batch" && Array.isArray(incoming.payload)
            ? incoming.payload
            : [incoming.payload as RTCIceCandidateInit];
        orphanIceRef.current[incoming.callId] = [
          ...(orphanIceRef.current[incoming.callId] || []),
          ...list,
        ].slice(-40);
      }
      return;
    }

    if (nativeCallActiveRef.current) {
      if (
        incoming.type === "ringing" ||
        incoming.type === "restart" ||
        incoming.type === "answer" ||
        incoming.type === "ice" ||
        incoming.type === "ice_batch" ||
        incoming.type === "screen_state" ||
        incoming.type === "cam_state" ||
        incoming.type === "sfu_tracks" ||
        incoming.type === "end" ||
        incoming.type === "reject"
      ) {
        try {
          window.GChautariAndroid?.deliverNativeCallSignal?.(JSON.stringify(incoming));
        } catch {}
        if (incoming.type === "end" || incoming.type === "reject") {
          if (incoming.reason === "glare_merged") {
            markCallEnded(incoming.callId);
            cleanup();
            return;
          }
          const reason = incoming.reason === "busy" ? "साथी अर्को कलमा व्यस्त हुनुहुन्छ" : incoming.reason === "rejected" ? "कल अस्वीकार गरियो" : incoming.reason === "no_answer" ? "उठाइएन" : incoming.reason === "offline" ? "साथी अफलाइन हुनुहुन्छ" : "कल समाप्त भयो";
          logCall(active, reason);
          cleanup();
          setNotice(reason);
        }
        return;
      }
    }

    if (incoming.type === "ringing") {
      if (active.role === "caller") {
        setOutgoingRingState("ringing");
      }
      return;
    }

    if (incoming.type === "sfu_tracks" && !nativeCallActiveRef.current) {
      const clean = sanitizeSfuTracksPayload(incoming.payload);
      if (clean) {
        void startWebSfuUpgrade(clean);
      }
      return;
    }

    if (
      webSfuActiveRef.current &&
      (incoming.type === "restart" || incoming.type === "answer" || incoming.type === "ice" || incoming.type === "ice_batch")
    ) {
      return;
    }

    if (incoming.type === "restart" && incoming.payload && peerRef.current) {
      const pc = peerRef.current;
      const polite = isPolitePeer(currentUser.uid, active.remoteUid);
      const offerCollision = pc.signalingState !== "stable" && !isSettingRemoteAnswerPendingRef.current;
      if (!polite && offerCollision) return;
      void (async () => {
        try {
          if (offerCollision && pc.signalingState === "have-local-offer") {
            await pc.setLocalDescription({ type: "rollback" } as RTCSessionDescriptionInit);
          }
          await pc.setRemoteDescription(incoming.payload as RTCSessionDescriptionInit);
          await flushIce();
          preferStableVideoCodec(pc);
          const targetAudioBitrate = musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS;
          const answer = await pc.createAnswer();
          await setLocalDescriptionWithOpusTuning(pc, answer, {
            maxAverageBitrateBps: targetAudioBitrate,
            stereo: musicPlayingRef.current,
            ...(active.mode === "video" || isScreenSharingRef.current
              ? { videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS }
              : {}),
          });
          void applyAudioSenderEncoding(pc, targetAudioBitrate);
          await signal({
            type: "answer",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pc.localDescription,
          });
        } catch {
          setNotice("नेटवर्क पुनः जडान गर्न सकिएन।");
        }
      })();
    } else if (incoming.type === "answer" && incoming.payload && peerRef.current) {
      if (peerRef.current.signalingState === "have-local-offer") {
        isSettingRemoteAnswerPendingRef.current = true;
        void peerRef.current
          .setRemoteDescription(incoming.payload as RTCSessionDescriptionInit)
          .then(flushIce)
          .then(() => setPhase((prev) => (prev === "connected" ? prev : "connecting")))
          .catch(() => {
            if (callRef.current?.startedAt) {
              scheduleIceRecoveryRef.current?.(true);
            } else {
              setNotice("कलको जवाफ बुझ्न सकिएन।");
              cleanup();
            }
          })
          .finally(() => {
            isSettingRemoteAnswerPendingRef.current = false;
          });
      }
    } else if ((incoming.type === "ice" || incoming.type === "ice_batch") && incoming.payload) {
      const candidates: RTCIceCandidateInit[] =
        incoming.type === "ice_batch" && Array.isArray(incoming.payload)
          ? incoming.payload
          : [incoming.payload as RTCIceCandidateInit];
      for (const candidate of candidates) {
        if (!candidate || typeof candidate.candidate !== "string") continue;
        if (peerRef.current?.remoteDescription) {
          void peerRef.current.addIceCandidate(candidate).catch(() => {});
        } else {
          iceQueueRef.current.push(candidate);
        }
      }
    } else if (incoming.type === "screen_state") {
      setPeerScreenSharing(Boolean(incoming.payload?.sharing));
    } else if (incoming.type === "cam_state") {
      const off = Boolean(incoming.payload?.cameraOff);
      setPeerCameraOff(off);
      if (!off && active.mode === "audio") {
        active.mode = "video";
        setMode("video");
      }
    } else if (incoming.type === "remote_req") {
      if (!remoteHelpEnabledByAdmin) {
        void signal({ type: "remote_reject", callId: active.id, toUid: active.remoteUid, reason: "disabled" }).catch(() => {});
        return;
      }
      refreshNativeRemotePerms();
      setLegalAgreed(false);
      setPendingRemoteReq({ fromName: incoming.fromName || activePeerRef.current?.displayName || "साथी" });
    } else if (incoming.type === "remote_accept") {
      setRemoteRole("controller");
      setNotice(`${activePeerRef.current?.displayName || "साथी"} ले Remote Help स्वीकार गर्नुभयो! अब तपाईं स्क्रिनमा ट्याप/स्वाइप गर्न सक्नुहुन्छ।`);
    } else if (incoming.type === "remote_reject") {
      setRemoteRole("none");
      setNotice(incoming.reason === "disabled" ? "Remote Help अनुमति उपलब्ध छैन।" : "साथीले Remote Help अस्वीकार गर्नुभयो।");
    } else if (incoming.type === "remote_stop") {
      setRemoteRole("none");
      setPendingRemoteReq(null);
      try { window.GChautariAndroid?.setRemoteHelpActive?.(false, ""); } catch {}
      setNotice("Remote Help बन्द गरियो।");
    } else if (incoming.type === "remote_gesture" && incoming.payload) {
      executeIncomingGesture(incoming.payload as RemoteGesturePayload);
    } else if (incoming.type === "end" || incoming.type === "reject") {
      const message =
        incoming.reason === "busy"
          ? "साथी अहिले अर्को कलमा हुनुहुन्छ।"
          : incoming.reason === "no_answer"
            ? "कल उठाइएन।"
            : incoming.reason === "cancelled"
              ? "कल रद्द भयो।"
              : incoming.type === "reject"
                ? "कल अस्वीकार गरियो।"
                : "कल समाप्त भयो।";
      if (active.role === "caller") logCall(active, message);
      cleanup();
      setNotice(message);
    }
  };

  const signalHandlerRef = useRef(handleSignalPacket);
  signalHandlerRef.current = handleSignalPacket;

  useEffect(() => {
    const channelKey = propFriend ? propFriend.uid : "*";
    const unsubscribe = subscribeCallInbox(currentUser.uid, channelKey, (packet) => signalHandlerRef.current(packet));
    const onNativeCallAction = (event: Event) => {
      const detail = (event as CustomEvent<{ callId?: string; peerUid?: string; action?: string; at?: number }>).detail;
      if (!detail || !detail.action) return;
      if (detail.action === "hangup_call") {
        if (!detail.callId || callRef.current?.id === detail.callId) {
          hangUpRef.current?.();
        }
        return;
      }
      if (detail.action !== "accept_call" || !detail.callId) return;
      if (callRef.current?.id === detail.callId && callRef.current.role === "callee" && offerRef.current) {
        window.__gchautariPendingCallAction = null;
        void acceptCallRef.current?.();
      }
    };
    const onNativeRemoteStop = () => {
      const active = callRef.current;
      setRemoteRole("none");
      if (active) {
        void signal({ type: "remote_stop", callId: active.id, toUid: active.remoteUid }).catch(() => {});
      }
      setNotice("तपाईंले Remote Help तुरुन्तै रोक्नुभयो।");
    };
    window.addEventListener("khelghar:native-call-action", onNativeCallAction);
    window.addEventListener("khelghar:remote-help-stopped", onNativeRemoteStop);
    return () => {
      window.removeEventListener("khelghar:native-call-action", onNativeCallAction);
      window.removeEventListener("khelghar:remote-help-stopped", onNativeRemoteStop);
      unsubscribe();
      cleanup();
      if (activeCallFriendUid && propFriend && activeCallFriendUid === propFriend.uid) activeCallFriendUid = null;
    };
  }, [currentUser.uid, propFriend?.uid]);

  // Native Android MediaProjection Screen Capture Listener
  useEffect(() => {
    const attachTrackAndMaybeRenegotiate = async (track: MediaStreamTrack, stream: MediaStream) => {
      const pc = peerRef.current;
      const active = callRef.current;
      if (!pc || !active) return;

      const sender = findVideoSender(pc);
      const matchingTransceiver = sender
        ? pc.getTransceivers().find((t) => t.sender === sender)
        : pc.getTransceivers().find((t) => t.receiver?.track?.kind === "video");

      if (sender) {
        const needsDirectionUpgrade =
          matchingTransceiver &&
          matchingTransceiver.direction !== "sendrecv" &&
          matchingTransceiver.direction !== "sendonly";
        if (matchingTransceiver && needsDirectionUpgrade) {
          try {
            matchingTransceiver.direction = "sendrecv";
          } catch {}
        }
        await sender.replaceTrack(track).catch(() => {});
        preferStableVideoCodec(pc);
        try {
          const params = sender.getParameters();
          if (!params.encodings?.length) params.encodings = [{}];
          params.degradationPreference = "maintain-resolution";
          params.encodings[0].maxBitrate = 520_000;
          params.encodings[0].maxFramerate = 12;
          params.encodings[0].scaleResolutionDownBy = 1;
          void sender.setParameters(params).catch(() => {});
        } catch {}
        // Force one immediate redraw + requestFrame after replaceTrack so WebRTC sends a fresh keyframe
        setTimeout(() => {
          const canvas = screenCanvasRef.current;
          const img = screenFrameImgRef.current;
          const ctx = canvas?.getContext("2d");
          if (canvas && ctx && img && img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          }
          try {
            (track as MediaStreamTrack & { requestFrame?: () => void }).requestFrame?.();
          } catch {}
        }, 60);

        if (!needsDirectionUpgrade) return;
        if (screenShareRenegotiatingRef.current) return;
        screenShareRenegotiatingRef.current = true;
        try {
          const offer = await pc.createOffer();
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS,
            videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
          });
          await signal({
            type: "restart",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pc.localDescription,
          });
        } catch {
        } finally {
          screenShareRenegotiatingRef.current = false;
        }
        return;
      }

      if (screenShareRenegotiatingRef.current) return;
      screenShareRenegotiatingRef.current = true;
      try {
        if (webSfuActiveRef.current && webSfuSessionRef.current) {
          const pub = await webSfuSessionRef.current.publishTracks(new MediaStream([track]));
          if (pub) {
            await signal({
              type: "sfu_tracks",
              callId: active.id,
              toUid: active.remoteUid,
              mode: active.mode,
              payload: pub,
            });
          }
          return;
        }
        pc.addTrack(track, stream);
        preferStableVideoCodec(pc);
        const offer = await pc.createOffer();
        await setLocalDescriptionWithOpusTuning(pc, offer, {
          maxAverageBitrateBps: musicPlayingRef.current ? MUSIC_CALL_BITRATE_BPS : VOICE_CALL_BITRATE_BPS,
          videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
        });
        await signal({
          type: "restart",
          callId: active.id,
          toUid: active.remoteUid,
          mode: active.mode,
          payload: pc.localDescription,
        });
      } catch {
      } finally {
        screenShareRenegotiatingRef.current = false;
      }
    };

    const ensureScreenCaptureStreamStarted = (canvas: HTMLCanvasElement, _w: number, _h: number) => {
      const existingTrack = displayStreamRef.current?.getVideoTracks()[0];
      if (existingTrack && existingTrack.readyState === "live") {
        // Reuse the live captureStream track across rotations/resizes instead of churning replaceTrack.
        try {
          (existingTrack as MediaStreamTrack & { requestFrame?: () => void }).requestFrame?.();
        } catch {}
        return;
      }
      const captureFn = (canvas as HTMLCanvasElement & { captureStream?: (fps: number) => MediaStream }).captureStream;
      if (!captureFn) {
        setNotice("यो Android WebView मा Screen Share stream समर्थित छैन। Chrome/WebView अपडेट गर्नुहोस्।");
        return;
      }
      const stream = captureFn.call(canvas, 12);
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        setNotice("Screen Share भिडियो track सुरु गर्न सकिएन।");
        return;
      }
      track.contentHint = "detail";
      displayStreamRef.current?.getTracks().forEach((t) => t.stop());
      displayStreamRef.current = stream;
      void attachTrackAndMaybeRenegotiate(track, stream);
    };

    const startScreenCanvasKeepalive = () => {
      if (screenKeepaliveTimerRef.current) return;
      screenKeepaliveTimerRef.current = setInterval(() => {
        if (!isScreenSharingRef.current && !displayStreamRef.current) {
          if (screenKeepaliveTimerRef.current) {
            clearInterval(screenKeepaliveTimerRef.current);
            screenKeepaliveTimerRef.current = null;
          }
          return;
        }
        const canvas = screenCanvasRef.current;
        const img = screenFrameImgRef.current;
        const ctx = canvas?.getContext("2d");
        if (canvas && ctx && img && screenHasDrawnFrameRef.current && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
      }, 250);
    };

    const onNativeScreenState = (evt: Event) => {
      const detail = (evt as CustomEvent<{ sharing?: boolean; error?: string }>).detail;
      if (detail?.error) {
        setNotice(detail.error);
        if (isScreenSharingRef.current || displayStreamRef.current) {
          void stopScreenShare(true);
        } else {
          setIsScreenSharing(false);
          try {
            window.GChautariAndroid?.setActiveScreenShare?.(false);
          } catch {}
        }
        return;
      }
      if (detail?.sharing === false) {
        if (isScreenSharingRef.current || displayStreamRef.current) {
          void stopScreenShare(true);
        }
      } else if (detail?.sharing === true) {
        screenHasDrawnFrameRef.current = false;
        setIsScreenSharing(true);
        try {
          window.GChautariAndroid?.setActiveScreenShare?.(true);
        } catch {}
        const active = callRef.current;
        if (active) {
          void signal({ type: "screen_state", callId: active.id, toUid: active.remoteUid, payload: { sharing: true } }).catch(() => {});
        }
        startScreenCanvasKeepalive();
        setTimeout(() => {
          if (isScreenSharingRef.current && !screenHasDrawnFrameRef.current) {
            setNotice("Screen फ्रेम अझै आएन — स्क्रिन अलिकति सार्नुहोस् वा 'Entire screen' छानेर फेरि प्रयास गर्नुहोस्।");
          }
        }, 4500);
      }
    };

    const pumpNextFrame = () => {
      const nextUrl = screenFrameLatestUrlRef.current;
      if (!nextUrl || screenFrameDecodingRef.current) return;
      screenFrameLatestUrlRef.current = null;
      screenFrameDecodingRef.current = true;
      if (!screenFrameImgRef.current) {
        screenFrameImgRef.current = new Image();
      }
      const img = screenFrameImgRef.current;
      img.onload = () => {
        screenFrameDecodingRef.current = false;
        const canvas = screenCanvasRef.current;
        if (canvas && peerRef.current) {
          const w = Math.max(240, img.naturalWidth || canvas.width || 360);
          const h = Math.max(240, img.naturalHeight || canvas.height || 640);
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            screenHasDrawnFrameRef.current = true;
            // Only create & attach captureStream AFTER the first real frame is drawn onto the mounted canvas!
            ensureScreenCaptureStreamStarted(canvas, w, h);
            startScreenCanvasKeepalive();
          }
        }
        if (screenFrameLatestUrlRef.current) pumpNextFrame();
      };
      img.onerror = () => {
        screenFrameDecodingRef.current = false;
        if (screenFrameLatestUrlRef.current) pumpNextFrame();
      };
      img.src = nextUrl;
    };

    const handleNativeScreenFrame = (dataUrl: string) => {
      if (!dataUrl || !peerRef.current) return;
      screenFrameLatestUrlRef.current = dataUrl;
      pumpNextFrame();
    };

    const onNativeFrame = (evt: Event) => {
      const detail = (evt as CustomEvent<{ dataUrl?: string; width?: number; height?: number }>).detail;
      if (detail?.dataUrl) {
        handleNativeScreenFrame(detail.dataUrl);
      }
    };

    window.__gchautariOnScreenFrame = handleNativeScreenFrame;
    window.addEventListener("khelghar:native-screen-state", onNativeScreenState);
    window.addEventListener("khelghar:native-screen-frame", onNativeFrame);
    return () => {
      if (window.__gchautariOnScreenFrame === handleNativeScreenFrame) {
        delete window.__gchautariOnScreenFrame;
      }
      if (screenKeepaliveTimerRef.current) {
        clearInterval(screenKeepaliveTimerRef.current);
        screenKeepaliveTimerRef.current = null;
      }
      window.removeEventListener("khelghar:native-screen-state", onNativeScreenState);
      window.removeEventListener("khelghar:native-screen-frame", onNativeFrame);
    };
  }, []);

  // Permanent single-path audio routing: remoteVideoRef is ALWAYS muted (visual only),
  // and remoteAudioRef ALWAYS owns remote audio playback so minimize/background/PiP/screen-share
  // NEVER swaps srcObject or drops a single syllable of audio.
  useEffect(() => {
    if (remoteVideoRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      remoteVideoRef.current.muted = true;
      if (remoteStream) {
        let lastRetryAt = 0;
        const tryPlayVid = () => {
          const now = Date.now();
          if (now - lastRetryAt < 500) return;
          lastRetryAt = now;
          void remoteVideoRef.current?.play().catch(() => {});
        };
        tryPlayVid();
        remoteVideoRef.current.onloadedmetadata = tryPlayVid;
        remoteVideoRef.current.oncanplay = tryPlayVid;
        remoteVideoRef.current.onstalled = tryPlayVid;
        remoteVideoRef.current.onwaiting = tryPlayVid;
      } else {
        remoteVideoRef.current.onloadedmetadata = null;
        remoteVideoRef.current.oncanplay = null;
        remoteVideoRef.current.onstalled = null;
        remoteVideoRef.current.onwaiting = null;
      }
    }
    const el = remoteAudioRef.current;
    if (!el) return;
    if (!remoteStream) {
      el.onloadedmetadata = null;
      el.oncanplay = null;
      el.srcObject = null;
      setAudioNeedsTap(false);
      return;
    }
    const detach = attachNormalizedRemoteAudio(el, remoteStream, {
      muted: audioInterrupted,
      onPlaybackStarted: () => setAudioNeedsTap(false),
      onPlaybackBlocked: () => setAudioNeedsTap(true),
    });
    return () => {
      detach();
    };
  }, [remoteStream, phase, audioInterrupted]);

  useEffect(() => {
    const syncLocalVideo = () => {
      const el = localVideoRef.current;
      if (!el || !localStream) return;
      if (el.srcObject !== localStream) {
        el.srcObject = localStream;
      }
      void el.play().catch(() => {});
    };
    syncLocalVideo();
    const rafId = typeof requestAnimationFrame === "function" ? requestAnimationFrame(syncLocalVideo) : 0;
    const retryTimer = setTimeout(syncLocalVideo, 140);
    return () => {
      if (rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      clearTimeout(retryTimer);
    };
  }, [
    localStream,
    phase,
    mode,
    isMinimized,
    inPiP,
    isImmersive,
    hideControlsInImmersive,
    cameraOff,
    isScreenSharing,
    peerScreenSharing,
  ]);

  useEffect(() => {
    if (phase !== "connected") return;
    const pc = peerRef.current;
    if (!pc) return;
    let stopped = false;
    let busy = false;
    let lastLevel: "" | "poor" | "moderate" | "good" = "";
    let goodStreak = 0;
    let lastFramesDecoded = -1;
    let lastBytesReceived = -1;
    let lastPacketsReceived = -1;
    let lastPacketsLost = -1;
    let lastFreezeCount = 0;
    let stalledTicks = 0;
    let stallRecoveries = 0;
    let lastRecoveryAt = 0;
    const timer = setInterval(async () => {
      if (stopped || busy || peerRef.current !== pc) return;
      busy = true;
      try {
        const stats = await pc.getStats();
        let rtt = 0;
        let loss = 0;
        let framesDecoded = -1;
        let bytesReceived = -1;
        let freezeCount = 0;
        let packetsReceived = -1;
        let packetsLost = -1;
        stats.forEach((item: any) => {
          if (item.type === "candidate-pair" && item.state === "succeeded" && item.nominated) {
            rtt = Math.max(rtt, Number(item.currentRoundTripTime) || 0);
          }
          if (item.type === "remote-inbound-rtp" && item.kind === "video") {
            loss = Math.max(loss, Number(item.fractionLost) || 0);
          }
          if (item.type === "inbound-rtp" && item.kind === "video") {
            if (typeof item.framesDecoded === "number") {
              framesDecoded = Math.max(framesDecoded, item.framesDecoded);
            }
            if (typeof item.bytesReceived === "number") {
              bytesReceived = Math.max(bytesReceived, item.bytesReceived);
            }
            if (typeof item.freezeCount === "number") {
              freezeCount = Math.max(freezeCount, item.freezeCount);
            }
            if (typeof item.packetsReceived === "number") {
              packetsReceived = Math.max(packetsReceived, item.packetsReceived);
            }
            if (typeof item.packetsLost === "number") {
              packetsLost = Math.max(packetsLost, item.packetsLost);
            }
          }
        });
        if (lastPacketsReceived >= 0 && lastPacketsLost >= 0 && packetsReceived >= lastPacketsReceived) {
          const dRec = packetsReceived - lastPacketsReceived;
          const dLost = Math.max(0, packetsLost - lastPacketsLost);
          if (dRec + dLost >= 10) {
            loss = Math.max(loss, dLost / (dRec + dLost));
          }
        }
        if (packetsReceived >= 0) lastPacketsReceived = packetsReceived;
        if (packetsLost >= 0) lastPacketsLost = packetsLost;

        const freezeIncreased = freezeCount > lastFreezeCount;
        lastFreezeCount = freezeCount;

        // Detect stalled/frozen incoming video stream while audio continues normally.
        // CRITICAL: Do NOT filter out track.muted — Chromium automatically sets track.muted=true
        // when incoming video RTP packets pause, which previously blinded the watchdog!
        const liveRemoteVideoTrack = remoteRef.current
          ?.getVideoTracks()
          .find((t) => t.readyState === "live");
        const videoExpected = Boolean(liveRemoteVideoTrack) && (callRef.current?.mode === "video" || peerScreenSharing);
        if (videoExpected) {
          const framesStalled = framesDecoded >= 0 && framesDecoded === lastFramesDecoded;
          const bytesStalled = bytesReceived >= 0 && bytesReceived === lastBytesReceived;
          if (framesStalled || (bytesStalled && liveRemoteVideoTrack?.muted)) {
            stalledTicks += 1;
            if (stalledTicks === 2) {
              void remoteVideoRef.current?.play().catch(() => {});
            } else if (
              stalledTicks >= 3 &&
              !isSettingRemoteAnswerPendingRef.current &&
              Date.now() - lastRecoveryAt > 12_000
            ) {
              lastRecoveryAt = Date.now();
              stalledTicks = 0;
              stallRecoveries += 1;
              const vidEl = remoteVideoRef.current;
              // Re-bind ONLY the muted <video> element on repeated stalls to flush wedged
              // Android WebView hardware MediaCodec without touching <audio>.
              if (stallRecoveries >= 2 && vidEl && remoteRef.current) {
                try {
                  vidEl.srcObject = null;
                  vidEl.srcObject = remoteRef.current;
                  vidEl.muted = true;
                } catch {}
              }
              void vidEl?.play().catch(() => {});
              triggerVideoStallRecoveryRef.current?.();
            }
          } else {
            const vidEl = remoteVideoRef.current;
            if (vidEl && vidEl.paused && vidEl.srcObject) {
              void vidEl.play().catch(() => {});
            }
            stalledTicks = 0;
            stallRecoveries = 0;
          }
        } else {
          stalledTicks = 0;
          stallRecoveries = 0;
        }
        if (framesDecoded >= 0) lastFramesDecoded = framesDecoded;
        if (bytesReceived >= 0) lastBytesReceived = bytesReceived;

        const poor = rtt > 0.38 || loss > 0.06 || freezeIncreased || stalledTicks >= 2;
        const moderate = rtt > 0.21 || loss > 0.025;
        let level: "poor" | "moderate" | "good" = poor ? "poor" : moderate ? "moderate" : "good";
        if (level === "good") {
          goodStreak += 1;
          // Require 2 consecutive clean samples before stepping video bitrate back up
          if (lastLevel && lastLevel !== "good" && goodStreak < 2) {
            level = lastLevel;
          }
        } else {
          goodStreak = 0;
        }
        if (level !== lastLevel) {
          lastLevel = level;
          const targetAudioBps = getAdaptiveAudioBitrateBps(
            level === "moderate" ? "fair" : level,
            VOICE_CALL_BITRATE_BPS,
            musicPlayingRef.current
          );
          void applyAudioSenderEncoding(pc, targetAudioBps);
          for (const sender of pc.getSenders()) {
            if (sender.track?.kind !== "video") continue;
            try {
              const params = sender.getParameters();
              if (!params.encodings?.length) params.encodings = [{}];
              if (isScreenSharingRef.current) {
                params.degradationPreference = "maintain-resolution";
                params.encodings[0].maxBitrate = level === "poor" ? 220_000 : level === "moderate" ? 400_000 : 580_000;
                params.encodings[0].maxFramerate = level === "poor" ? 6 : level === "moderate" ? 10 : 12;
                params.encodings[0].scaleResolutionDownBy = 1;
              } else {
                params.degradationPreference = "maintain-framerate";
                params.encodings[0].maxBitrate =
                  level === "poor"
                    ? VIDEO_CALL_POOR_BITRATE_BPS
                    : level === "moderate"
                      ? VIDEO_CALL_FAIR_BITRATE_BPS
                      : VIDEO_CALL_GOOD_BITRATE_BPS;
                params.encodings[0].maxFramerate = level === "poor" ? 12 : level === "moderate" ? 15 : 20;
                params.encodings[0].scaleResolutionDownBy = level === "poor" ? 2.5 : level === "moderate" ? 1.5 : 1;
              }
              void sender.setParameters(params).catch(() => {});
            } catch {}
          }
        }
      } catch {
      } finally {
        busy = false;
      }
    }, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [phase, peerScreenSharing]);

  useEffect(() => {
    if (phase !== "connected") return;
    const timer = setInterval(() => {
      const started = callRef.current?.startedAt || Date.now();
      setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => {
    if (phase === "idle") return;
    if (mode === "audio" && phase !== "incoming" && audioRouteState.activeRoute === "earpiece") {
      return;
    }
    const wakeLockApi = (
      navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }
    ).wakeLock;
    if (!wakeLockApi) return;
    let live = true;
    let sentinel: { release: () => Promise<void> } | null = null;
    const acquire = async () => {
      if (!live || document.visibilityState !== "visible" || sentinel) return;
      try {
        sentinel = await wakeLockApi.request("screen");
      } catch {}
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void acquire();
      else if (sentinel) {
        const current = sentinel;
        sentinel = null;
        void current.release().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void acquire();
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (sentinel) {
        const current = sentinel;
        sentinel = null;
        void current.release().catch(() => {});
      }
    };
  }, [phase, mode, audioRouteState.activeRoute]);

  useEffect(() => {
    if (!notice) return;
    const isErrorNotice = /सकिएन|त्रुटि|अस्वीकृत|उपलब्ध छैन|बन्द गर्यो/.test(notice);
    const timer = setTimeout(() => setNotice(""), isErrorNotice ? 8000 : 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const loadIceServers = async (forceRefresh = false) => {
    const result = await fetchCachedIceServers(forceRefresh);
    iceServersRef.current = result.iceServers;
    hasTurnRelayRef.current = result.hasTurnRelay;
    iceServersFetchedAtRef.current = result.fetchedAt;
    if (peerRef.current && result.iceServers.length) {
      try {
        peerRef.current.setConfiguration(buildPeerConnectionConfig(result.iceServers));
      } catch {}
    }
    return result;
  };

  const startCall = async (callMode: Mode, targetUid?: string) => {
    const resolvedTargetUid = targetUid || propFriend?.uid || "";
    if (!resolvedTargetUid || phase !== "idle" || dialingRef.current || callRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setNotice("इन्टरनेट छैन (No Internet) — कल गर्न नेटवर्क जडान गर्नुहोस्।");
      return;
    }
    if (appFeatures?.callsEnabled === false) {
      setNotice("कल सुविधा हाल Admin द्वारा बन्द गरिएको छ।");
      return;
    }
    if (callMode === "video" && appFeatures?.videoCallsEnabled === false) {
      setNotice("भिडियो कल सुविधा हाल Admin द्वारा बन्द गरिएको छ।");
      return;
    }
    if (activeCallFriendUid && activeCallFriendUid !== resolvedTargetUid) {
      setNotice("अर्कै साथीको कल चलिरहेको छ। पहिले त्यो कल समाप्त गर्नुहोस्।");
      return;
    }
    const targetPeer = ensurePeerProfile(resolvedTargetUid);
    const targetChatId = getChatIdForUid(resolvedTargetUid);
    dialingRef.current = true;
    callCancelledRef.current = false;
    activeCallFriendUid = resolvedTargetUid;
    const callId = crypto.randomUUID();
    callRef.current = { id: callId, mode: callMode, role: "caller", remoteUid: resolvedTargetUid, startedAt: 0 };
    setOutgoingRingState("calling");
    setMode(callMode);
    setCameraOff(callMode !== "video");
    setSpeakerOn(callMode === "video");
    setCallerName(targetPeer.displayName);
    setPhase("outgoing");
    requestBluetoothPermissionOnce();
    try {
      window.GChautariAndroid?.reportOutgoingCallTelecom?.(callId, targetChatId, resolvedTargetUid, targetPeer.displayName, callMode);
    } catch {}
    window.dispatchEvent(
      new CustomEvent("khelghar:call-state", {
        detail: { active: true, connected: false, expanded: true, mode: callMode, peerUid: resolvedTargetUid },
      })
    );

    try {
      if (isNativeWebRtcAvailable()) {
        const [iceResult, sfuEnabled] = await Promise.all([loadIceServers(), isRealtimeSfuAvailable()]);
        if (callCancelledRef.current || callRef.current?.id !== callId) return;
        const launched = Boolean(
          window.GChautariAndroid?.startNativeCall?.(
            JSON.stringify({
              callId,
              chatId: targetChatId,
              myUid: currentUser.uid,
              peerUid: resolvedTargetUid,
              peerName: targetPeer.displayName,
              role: "caller",
              mode: callMode,
              sfuEnabled,
              authToken: getCloudflareAccessToken() || "",
              iceServers: iceResult.iceServers,
            })
          )
        );
        if (launched) {
          nativeCallActiveRef.current = true;
          nativeCallLaunchedAtRef.current = Date.now();
          setIsMinimized(true);
          return;
        }
      }
      const [{ stream, videoFallbackAudioOnly }, iceResult] = await Promise.all([getCallMedia(callMode), loadIceServers()]);
      if (callCancelledRef.current || callRef.current?.id !== callId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (videoFallbackAudioOnly) {
        setNotice("क्यामेरा नखुलेकाले अडियो मोडमा कल सुरु हुँदैछ।");
      } else if (!iceResult.hasTurnRelay) {
        setNotice("TURN रिले उपलब्ध छैन — कमजोर नेटवर्कमा कल जडान हुन समय लाग्न सक्छ।");
      }
      localRef.current = stream;
      setLocalStream(stream);
      const pc = makePeer(callId, callMode, resolvedTargetUid, true);
      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: callMode === "video" });
      await setLocalDescriptionWithOpusTuning(pc, offer, {
        maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
        ...(callMode === "video" ? { videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS } : {}),
      });
      void applyAudioSenderEncoding(pc, VOICE_CALL_BITRATE_BPS);
      if (callCancelledRef.current || callRef.current?.id !== callId) return;
      const delivery = await signal({ type: "offer", callId, toUid: resolvedTargetUid, mode: callMode, payload: pc.localDescription }) as {
        recipientOnline?: boolean;
        ringMode?: string;
        glareResolved?: string;
        peerOffer?: {
          callId?: string;
          fromUid?: string;
          fromName?: string;
          mode?: Mode;
          payload?: RTCSessionDescriptionInit;
        };
      };
      if (callCancelledRef.current || callRef.current?.id !== callId) return;
      if (delivery?.glareResolved === "accept_peer" && delivery.peerOffer?.callId && delivery.peerOffer?.fromUid) {
        const po = delivery.peerOffer;
        markCallEnded(callId);
        cleanup(true);
        callCancelledRef.current = false;
        activeCallFriendUid = String(po.fromUid);
        const winPeer = ensurePeerProfile(String(po.fromUid), po.fromName);
        const winMode: Mode = po.mode === "video" ? "video" : "audio";
        window.__gchautariCallActive = true;
        callRef.current = { id: String(po.callId), mode: winMode, role: "callee", remoteUid: String(po.fromUid), startedAt: 0 };
        offerRef.current = po.payload || null;
        iceQueueRef.current = [...(orphanIceRef.current[String(po.callId)] || [])];
        delete orphanIceRef.current[String(po.callId)];
        setMode(winMode);
        setCameraOff(winMode !== "video");
        setSpeakerOn(false);
        setCallerName(po.fromName || winPeer.displayName);
        setPhase("connecting");
        setNotice("एकैसाथ कल मिल्यो — जडान हुँदैछ…");
        setTimeout(() => {
          void acceptCallRef.current?.();
        }, 80);
        return;
      }
      if (!delivery.recipientOnline) {
        void signal({ type: "end", callId, toUid: resolvedTargetUid, reason: "offline" }).catch(() => {});
        if (callRef.current) logCall(callRef.current, "साथी अफलाइन हुनुहुन्छ");
        cleanup();
        setNotice("साथी अहिले अफलाइन हुनुहुन्छ।");
        return;
      }
      setOutgoingRingState(delivery.ringMode === "live" ? "ringing" : "calling");
      clearTimer();
      timeoutRef.current = setTimeout(() => {
        if (callRef.current?.id === callId && callRef.current.role === "caller") {
          void signal({ type: "end", callId, toUid: resolvedTargetUid, reason: "no_answer" }).catch(() => {});
          if (callRef.current) logCall(callRef.current, "उठाइएन");
          cleanup();
          setNotice("मिस्ड कल");
        }
      }, 45000);
    } catch (error) {
      if (!callCancelledRef.current) {
        cleanup();
        setNotice(mediaErrorMessage(error));
      }
    } finally {
      dialingRef.current = false;
    }
  };

  useEffect(() => {
    const onStartCall = (event: Event) => {
      const detail = (event as CustomEvent<{ friendUid?: string; mode?: Mode }>).detail;
      if (!detail?.friendUid || (detail.mode !== "audio" && detail.mode !== "video")) return;
      if (propFriend && detail.friendUid !== propFriend.uid) return;
      void startCall(detail.mode, detail.friendUid);
    };
    window.addEventListener("khelghar:start-call", onStartCall);
    return () => window.removeEventListener("khelghar:start-call", onStartCall);
  }, [propFriend?.uid, phase]);

  const acceptCall = async () => {
    const active = callRef.current;
    const offer = offerRef.current;
    if (!active || active.role !== "callee" || !offer || acceptingRef.current) return;
    triggerHaptic("success");
    acceptingRef.current = true;
    callCancelledRef.current = false;
    clearTimer();
    setCameraOff(active.mode !== "video");
    setPhase("connecting");
    requestBluetoothPermissionOnce();
    try {
      if (isNativeWebRtcAvailable()) {
        const [iceResult, sfuEnabled] = await Promise.all([loadIceServers(), isRealtimeSfuAvailable()]);
        if (callCancelledRef.current || callRef.current?.id !== active.id) return;
        const launched = Boolean(
          window.GChautariAndroid?.startNativeCall?.(
            JSON.stringify({
              callId: active.id,
              chatId: getChatIdForUid(active.remoteUid),
              myUid: currentUser.uid,
              peerUid: active.remoteUid,
              peerName: activePeerRef.current?.displayName || callerName || "साथी",
              role: "callee",
              mode: active.mode,
              sfuEnabled,
              authToken: getCloudflareAccessToken() || "",
              offer: { type: offer.type, sdp: offer.sdp },
              iceServers: iceResult.iceServers,
            })
          )
        );
        if (launched) {
          nativeCallActiveRef.current = true;
          nativeCallLaunchedAtRef.current = Date.now();
          setIsMinimized(true);
          try {
            window.GChautariAndroid?.clearIncomingCall?.(active.id);
          } catch {}
          if (iceQueueRef.current.length) {
            const queued = iceQueueRef.current.splice(0, iceQueueRef.current.length);
            try {
              window.GChautariAndroid?.deliverNativeCallSignal?.(
                JSON.stringify({ type: "ice_batch", callId: active.id, payload: queued })
              );
            } catch {}
          }
          return;
        }
      }
      const [{ stream, videoFallbackAudioOnly }] = await Promise.all([getCallMedia(active.mode), loadIceServers()]);
      if (callCancelledRef.current || callRef.current?.id !== active.id) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      if (videoFallbackAudioOnly) {
        setNotice("तपाईंको क्यामेरा नखुलेकाले अडियोबाट जडान हुँदैछ।");
      }
      localRef.current = stream;
      setLocalStream(stream);
      const pc = makePeer(active.id, active.mode, active.remoteUid, false);
      await pc.setRemoteDescription(offer);
      await flushIce();
      const answer = await pc.createAnswer();
      await setLocalDescriptionWithOpusTuning(pc, answer, {
        maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
        ...(active.mode === "video" ? { videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS } : {}),
      });
      void applyAudioSenderEncoding(pc, VOICE_CALL_BITRATE_BPS);
      if (callCancelledRef.current || callRef.current?.id !== active.id) return;
      await signal({
        type: "answer",
        callId: active.id,
        toUid: active.remoteUid,
        mode: active.mode,
        payload: pc.localDescription,
      });
      timeoutRef.current = setTimeout(() => {
        const cur = peerRef.current;
        const isAlive =
          cur?.connectionState === "connected" ||
          cur?.iceConnectionState === "connected" ||
          cur?.iceConnectionState === "completed";
        if (callRef.current?.id === active.id && !callRef.current.startedAt && !isAlive) {
          scheduleIceRecoveryRef.current?.(true);
        }
      }, 15000);
    } catch (error) {
      if (!callCancelledRef.current) {
        void signal({ type: "reject", callId: active.id, toUid: active.remoteUid, reason: "media_error" }).catch(() => {});
        cleanup();
        setNotice(mediaErrorMessage(error));
      }
    } finally {
      acceptingRef.current = false;
    }
  };
  acceptCallRef.current = acceptCall;

  const rejectCall = () => {
    triggerHaptic("heavy");
    const active = callRef.current;
    if (active) {
      void signal({ type: "reject", callId: active.id, toUid: active.remoteUid, reason: "rejected" }).catch(() => {});
      if (active.role === "caller") logCall(active, "कल अस्वीकार गरियो");
    }
    cleanup();
  };

  const hangUp = () => {
    triggerHaptic("heavy");
    const active = callRef.current;
    if (active && active.role === "callee" && phase === "incoming") {
      rejectCall();
      return;
    }
    if (active) {
      const endReason = active.role === "caller" && !active.startedAt ? "cancelled" : "hangup";
      void signal({ type: "end", callId: active.id, toUid: active.remoteUid, reason: endReason }).catch(() => {});
      logCall(active, endReason === "cancelled" ? "कल रद्द भयो" : "कल समाप्त भयो");
    }
    cleanup();
    setNotice("कल समाप्त भयो।");
  };
  hangUpRef.current = hangUp;

  useEffect(() => {
    const parseEvt = (raw: unknown): any => {
      try {
        if (!raw) return null;
        if (typeof raw === "string") return JSON.parse(raw);
        if (typeof raw === "object") return raw;
      } catch {}
      return null;
    };

    const onNativeCallSignal = (evt: Event) => {
      const data = parseEvt((evt as CustomEvent).detail);
      if (!data || !data.type || !data.callId || !data.toUid || data.nativeDirect === true) return;
      void signal({
        type: data.type as SignalType,
        callId: String(data.callId),
        toUid: String(data.toUid),
        ...(data.mode ? { mode: data.mode as Mode } : {}),
        ...(data.payload !== undefined ? { payload: data.payload } : {}),
        ...(data.reason ? { reason: String(data.reason) } : {}),
      })
        .then((delivery) => {
          if (data.type === "offer") {
            const d = delivery as {
              recipientOnline?: boolean;
              ringMode?: string;
              glareResolved?: string;
              peerOffer?: {
                callId?: string;
                fromUid?: string;
                fromName?: string;
                mode?: Mode;
                payload?: RTCSessionDescriptionInit;
              };
            };
            if (d?.glareResolved === "accept_peer" && d.peerOffer?.callId && d.peerOffer?.fromUid) {
              const po = d.peerOffer;
              try {
                window.GChautariAndroid?.endNativeCall?.(String(data.callId));
              } catch {}
              nativeCallActiveRef.current = false;
              markCallEnded(String(data.callId));
              cleanup(true);
              callCancelledRef.current = false;
              activeCallFriendUid = String(po.fromUid);
              const winPeer = ensurePeerProfile(String(po.fromUid), po.fromName);
              const winMode: Mode = po.mode === "video" ? "video" : "audio";
              window.__gchautariCallActive = true;
              callRef.current = { id: String(po.callId), mode: winMode, role: "callee", remoteUid: String(po.fromUid), startedAt: 0 };
              offerRef.current = po.payload || null;
              iceQueueRef.current = [...(orphanIceRef.current[String(po.callId)] || [])];
              delete orphanIceRef.current[String(po.callId)];
              setMode(winMode);
              setCameraOff(winMode !== "video");
              setSpeakerOn(false);
              setCallerName(po.fromName || winPeer.displayName);
              setPhase("connecting");
              setNotice("एकैसाथ कल मिल्यो — जडान हुँदैछ…");
              setTimeout(() => {
                void acceptCallRef.current?.();
              }, 120);
              return;
            }
            if (!d?.recipientOnline) {
              try {
                window.GChautariAndroid?.endNativeCall?.(String(data.callId));
              } catch (err) {
                console.warn("[GChautariCall] endNativeCall (offline) failed", err);
              }
              const cur = callRef.current;
              if (cur && cur.id === String(data.callId)) {
                logCall(cur, "साथी अफलाइन हुनुहुन्छ");
                cleanup();
              }
              setNotice("साथी अहिले अफलाइन हुनुहुन्छ।");
            } else if (d?.ringMode === "live") {
              try {
                window.GChautariAndroid?.deliverNativeCallSignal?.(
                  JSON.stringify({ type: "ringing", callId: String(data.callId) })
                );
              } catch (err) {
                console.warn("[GChautariCall] deliverNativeCallSignal (ringing) failed", err);
              }
            }
          }
        })
        .catch((err) => {
          console.warn("[GChautariCall] onNativeCallSignal fallback failed", data.type, err);
          if (data.type === "offer") {
            try {
              window.GChautariAndroid?.endNativeCall?.(String(data.callId));
            } catch (endErr) {
              console.warn("[GChautariCall] endNativeCall (signal error) failed", endErr);
            }
            cleanup();
            setNotice("कल सिग्नल पठाउन सकिएन।");
          }
        });
    };

    const declineWaitingCall = (reason = "rejected") => {
      const w = waitingCallRef.current;
      if (!w) return;
      void signal({ type: "reject", callId: w.callId, toUid: w.fromUid, reason }).catch((err) => {
        console.warn("[GChautariCall] declineWaitingCall signal failed", err);
      });
      markCallEnded(w.callId);
      clearWaitingState();
    };
    declineWaitingCallRef.current = declineWaitingCall;

    const acceptWaitingCallAfterEndingCurrent = async () => {
      const w = waitingCallRef.current;
      if (!w) return;
      const savedIce = [...(waitingIceQueueRef.current[w.callId] || [])];
      if (waitingTimerRef.current) {
        clearTimeout(waitingTimerRef.current);
        waitingTimerRef.current = null;
      }
      delete waitingIceQueueRef.current[w.callId];
      waitingCallRef.current = null;
      setWaitingCall(null);
      try {
        window.GChautariAndroid?.clearNativeCallWaiting?.(w.callId);
      } catch (err) {
        console.warn("[GChautariCall] clearNativeCallWaiting failed", err);
      }

      const cur = callRef.current;
      if (cur) {
        const endReason = cur.role === "caller" && !cur.startedAt ? "cancelled" : "hangup";
        void signal({ type: "end", callId: cur.id, toUid: cur.remoteUid, reason: endReason }).catch((err) => {
          console.warn("[GChautariCall] end current call on waiting switch failed", err);
        });
        logCall(cur, "कल समाप्त भयो");
      }
      cleanup(true);

      callCancelledRef.current = false;
      activeCallFriendUid = w.fromUid;
      const nextPeer = ensurePeerProfile(w.fromUid, w.fromName);
      callRef.current = { id: w.callId, mode: w.mode, role: "callee", remoteUid: w.fromUid, startedAt: 0 };
      offerRef.current = w.offer;
      iceQueueRef.current = savedIce;
      setMode(w.mode);
      setCameraOff(w.mode !== "video");
      setSpeakerOn(w.mode === "video");
      setCallerName(w.fromName || nextPeer.displayName);
      setPhase("incoming");
      setTimeout(() => {
        void acceptCallRef.current?.();
      }, 180);
    };
    acceptWaitingCallRef.current = acceptWaitingCallAfterEndingCurrent;

    const onNativeCallState = (evt: Event) => {
      const data = parseEvt((evt as CustomEvent).detail);
      if (!data || !data.callId) return;
      const cur = callRef.current;
      if (cur && cur.id !== String(data.callId)) return;
      if (typeof data.muted === "boolean") {
        setMuted(data.muted);
      }
      if (data.mode === "audio" || data.mode === "video") {
        setMode(data.mode);
        if (cur) cur.mode = data.mode;
      }
      if (data.state === "glare_switch" && data.peerOffer) {
        const po = data.peerOffer as {
          callId?: string;
          fromUid?: string;
          fromName?: string;
          mode?: Mode;
          payload?: RTCSessionDescriptionInit;
        };
        if (po.callId && po.fromUid) {
          nativeCallActiveRef.current = false;
          markCallEnded(String(data.callId));
          cleanup(true);
          callCancelledRef.current = false;
          activeCallFriendUid = String(po.fromUid);
          const winPeer = ensurePeerProfile(String(po.fromUid), po.fromName);
          const winMode: Mode = po.mode === "video" ? "video" : "audio";
          window.__gchautariCallActive = true;
          callRef.current = { id: String(po.callId), mode: winMode, role: "callee", remoteUid: String(po.fromUid), startedAt: 0 };
          offerRef.current = po.payload || null;
          iceQueueRef.current = [...(orphanIceRef.current[String(po.callId)] || [])];
          delete orphanIceRef.current[String(po.callId)];
          setMode(winMode);
          setCameraOff(winMode !== "video");
          setSpeakerOn(false);
          setCallerName(po.fromName || winPeer.displayName);
          setPhase("connecting");
          setNotice("एकैसाथ कल मिल्यो — जडान हुँदैछ…");
          setTimeout(() => {
            void acceptCallRef.current?.();
          }, 120);
        }
        return;
      }
      if (data.state === "connected") {
        if (cur && !cur.startedAt) {
          cur.startedAt = Number(data.startedAt || Date.now());
        }
        setPhase("connected");
      } else if (data.state === "ended" && nativeCallActiveRef.current) {
        const reason = String(data.reason || "hangup");
        nativeCallActiveRef.current = false;
        if (cur && reason !== "glare_merged") {
          const msg =
            reason === "no_answer"
              ? "उठाइएन"
              : reason === "offline"
                ? "साथी अफलाइन हुनुहुन्छ"
                : reason === "rejected"
                  ? "कल अस्वीकार गरियो"
                  : reason === "cancelled"
                    ? "कल रद्द भयो"
                    : "कल समाप्त भयो";
          logCall(cur, msg);
        }
        cleanup();
      }
    };

    const reconcileNativeCall = () => {
      if (!nativeCallActiveRef.current) return;
      const bridge = window.GChautariAndroid;
      if (!bridge?.isNativeCallActive && !bridge?.getNativeCallStateJson) return;
      try {
        const activeNow = bridge.isNativeCallActive ? Boolean(bridge.isNativeCallActive()) : true;
        // Startup grace period: never dismiss a call that was just launched while NativeCallActivity is still initializing.
        if (!activeNow && Date.now() - nativeCallLaunchedAtRef.current < 12000) return;
        const rawJson = bridge.getNativeCallStateJson ? bridge.getNativeCallStateJson() : "";
        let parsed: { active?: boolean; callId?: string; connected?: boolean; startedAt?: number; mode?: string; muted?: boolean } | null = null;
        if (rawJson) {
          try { parsed = JSON.parse(rawJson); } catch {}
        }
        if (parsed?.active === false && Date.now() - nativeCallLaunchedAtRef.current < 12000) return;
        const cur = callRef.current;
        const stillSameCall =
          activeNow &&
          parsed?.active !== false &&
          (!cur || !parsed?.callId || String(parsed.callId) === cur.id);
        if (!stillSameCall) {
          // Native call ended while WebView was paused/backgrounded — dismiss stuck floating bar!
          nativeCallActiveRef.current = false;
          cleanup();
          return;
        }
        if (parsed?.connected && cur) {
          if (!cur.startedAt) cur.startedAt = Number(parsed.startedAt || Date.now());
          setPhase("connected");
        }
        if (typeof parsed?.muted === "boolean") setMuted(parsed.muted);
        if (parsed?.mode === "audio" || parsed?.mode === "video") {
          setMode(parsed.mode);
          if (cur) cur.mode = parsed.mode;
        }
      } catch (err) {
        console.warn("[GChautariCall] reconcileNativeCall failed", err);
      }
    };

    const syncFromNativeIfActive = () => {
      if (nativeCallActiveRef.current || callRef.current) return;
      const bridge = window.GChautariAndroid;
      if (!bridge?.getNativeCallStateJson) return;
      try {
        const rawJson = bridge.getNativeCallStateJson();
        if (!rawJson) return;
        const st = JSON.parse(rawJson) as {
          active?: boolean;
          callId?: string;
          peerUid?: string;
          peerName?: string;
          mode?: string;
          role?: string;
          muted?: boolean;
          connected?: boolean;
          startedAt?: number;
        };
        if (!st?.active || !st.callId || !st.peerUid) return;
        const nextMode: Mode = st.mode === "video" ? "video" : "audio";
        const nextRole: "caller" | "callee" = st.role === "callee" ? "callee" : "caller";
        const peerProfile = ensurePeerProfile(String(st.peerUid), st.peerName ? String(st.peerName) : undefined);
        activeCallFriendUid = String(st.peerUid);
        window.__gchautariCallActive = true;
        nativeCallActiveRef.current = true;
        nativeCallLaunchedAtRef.current = Date.now();
        callRef.current = {
          id: String(st.callId),
          mode: nextMode,
          role: nextRole,
          remoteUid: String(st.peerUid),
          startedAt: st.connected ? Number(st.startedAt || Date.now()) : 0,
        };
        setMode(nextMode);
        setMuted(Boolean(st.muted));
        setCallerName(st.peerName || peerProfile.displayName);
        setIsMinimized(true);
        setPhase(st.connected ? "connected" : "connecting");
      } catch (err) {
        console.warn("[GChautariCall] syncFromNativeIfActive failed", err);
      }
    };

    try {
      window.GChautariAndroid?.setNativeUserUid?.(currentUser.uid);
    } catch {}
    syncFromNativeIfActive();

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        if (!nativeCallActiveRef.current) syncFromNativeIfActive();
        else reconcileNativeCall();
      }
    };
    const reconcileTimer = window.setInterval(reconcileNativeCall, 2500);

    const onNativeWaitingAction = (evt: Event) => {
      const data = parseEvt((evt as CustomEvent).detail);
      if (!data || !data.action) return;
      if (data.action === "decline") {
        declineWaitingCall("rejected");
      } else if (data.action === "switch") {
        void acceptWaitingCallAfterEndingCurrent();
      }
    };

    const onNativeSfuRequest = (evt: Event) => {
      const data = parseEvt((evt as CustomEvent).detail);
      if (!data || !data.reqId || !data.method || !data.path) return;
      const method = String(data.method).toUpperCase();
      if (method !== "GET" && method !== "POST" && method !== "PUT") return;
      void sfuApiFetch(method, String(data.path), data.body).then((res) => {
        try {
          window.GChautariAndroid?.deliverNativeSfuResponse?.(
            String(data.reqId),
            res.status,
            JSON.stringify(res.data ?? {})
          );
        } catch (err) {
          console.warn("[GChautariCall] deliverNativeSfuResponse failed", err);
        }
      });
    };

    window.addEventListener("khelghar:native-call-signal", onNativeCallSignal);
    window.addEventListener("khelghar:native-call-state", onNativeCallState);
    window.addEventListener("khelghar:native-waiting-action", onNativeWaitingAction);
    window.addEventListener("khelghar:native-sfu-request", onNativeSfuRequest);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);
    window.addEventListener("focus", onVisibilityOrFocus);
    return () => {
      window.clearInterval(reconcileTimer);
      window.removeEventListener("khelghar:native-call-signal", onNativeCallSignal);
      window.removeEventListener("khelghar:native-call-state", onNativeCallState);
      window.removeEventListener("khelghar:native-waiting-action", onNativeWaitingAction);
      window.removeEventListener("khelghar:native-sfu-request", onNativeSfuRequest);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      window.removeEventListener("focus", onVisibilityOrFocus);
    };
  }, [currentUser.uid]);

  const toggleImmersive = async () => {
    triggerHaptic("light");
    const next = !isImmersive;
    setIsImmersive(next);
    setHideControlsInImmersive(false);
    try {
      if (window.GChautariAndroid?.setImmersiveMode) {
        window.GChautariAndroid.setImmersiveMode(next);
      } else if (next && callContainerRef.current?.requestFullscreen && !document.fullscreenElement) {
        await callContainerRef.current.requestFullscreen().catch(() => {});
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
    } catch {}
  };

  const toggleScreenShare = async () => {
    const active = callRef.current;
    if (!active || phase !== "connected") return;
    if (!screenShareEnabledByAdmin) {
      setNotice("Screen Share सुविधा हाल Admin द्वारा बन्द गरिएको छ।");
      return;
    }
    triggerHaptic("medium");
    if (isScreenSharing) {
      await stopScreenShare(false);
      return;
    }
    if (window.GChautariAndroid?.requestScreenShare) {
      window.GChautariAndroid.requestScreenShare();
      return;
    }
    const navMedia = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: (c: MediaStreamConstraints) => Promise<MediaStream> };
    if (!navMedia?.getDisplayMedia) {
      setNotice("यो ब्राउजरमा Screen Share समर्थित छैन (Android APK वा Desktop Browser प्रयोग गर्नुहोस्)।");
      return;
    }
    try {
      const displayStream = await navMedia.getDisplayMedia({ video: { frameRate: { ideal: 18, max: 24 } }, audio: false });
      const screenTrack = displayStream.getVideoTracks()[0];
      const pc = peerRef.current;
      if (!screenTrack || !pc) {
        displayStream.getTracks().forEach((t) => t.stop());
        throw new Error("भिडियो च्यानल उपलब्ध छैन।");
      }
      screenTrack.contentHint = "detail";
      displayStreamRef.current = displayStream;
      screenTrack.onended = () => {
        void stopScreenShare(false);
      };
      const sender = findVideoSender(pc);
      const matchingTransceiver = sender
        ? pc.getTransceivers().find((t) => t.sender === sender)
        : pc.getTransceivers().find((t) => t.receiver?.track?.kind === "video");

      if (sender) {
        const needsDirectionUpgrade =
          matchingTransceiver &&
          matchingTransceiver.direction !== "sendrecv" &&
          matchingTransceiver.direction !== "sendonly";
        if (matchingTransceiver && needsDirectionUpgrade) {
          try {
            matchingTransceiver.direction = "sendrecv";
          } catch {}
        }
        await sender.replaceTrack(screenTrack);
        if (needsDirectionUpgrade) {
          const offer = await pc.createOffer();
          await setLocalDescriptionWithOpusTuning(pc, offer, {
            maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
            videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
          });
          await signal({
            type: "restart",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pc.localDescription,
          });
        }
      } else if (webSfuActiveRef.current && webSfuSessionRef.current) {
        const pub = await webSfuSessionRef.current.publishTracks(new MediaStream([screenTrack]));
        if (pub) {
          await signal({
            type: "sfu_tracks",
            callId: active.id,
            toUid: active.remoteUid,
            mode: active.mode,
            payload: pub,
          });
        }
      } else {
        pc.addTrack(screenTrack, displayStream);
        const offer = await pc.createOffer();
        await setLocalDescriptionWithOpusTuning(pc, offer, {
          maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
          videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
        });
        await signal({
          type: "restart",
          callId: active.id,
          toUid: active.remoteUid,
          mode: active.mode,
          payload: pc.localDescription,
        });
      }
      setIsScreenSharing(true);
      await signal({ type: "screen_state", callId: active.id, toUid: active.remoteUid, payload: { sharing: true } }).catch(() => {});
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Screen Share सुरु गर्न सकिएन।");
    }
  };

  const stopScreenShare = async (alreadyStoppedNative = false) => {
    if (!alreadyStoppedNative) {
      try {
        window.GChautariAndroid?.stopScreenShare?.();
        window.GChautariAndroid?.setActiveScreenShare?.(false);
      } catch {}
    }
    if (screenKeepaliveTimerRef.current) {
      clearInterval(screenKeepaliveTimerRef.current);
      screenKeepaliveTimerRef.current = null;
    }
    screenHasDrawnFrameRef.current = false;
    screenFrameDecodingRef.current = false;
    screenFrameLatestUrlRef.current = null;
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((t) => t.stop());
      displayStreamRef.current = null;
    }
    setIsScreenSharing(false);
    const active = callRef.current;
    if (active) {
      void signal({ type: "screen_state", callId: active.id, toUid: active.remoteUid, payload: { sharing: false } }).catch(() => {});
      const sender = findVideoSender(peerRef.current);
      if (active.mode === "video" && peerRef.current && navigator.mediaDevices?.getUserMedia) {
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          pendingCameraRestoreRef.current = true;
          if (sender) await sender.replaceTrack(null).catch(() => {});
          return;
        }
        try {
          let camStream: MediaStream | null = null;
          try {
            camStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: isFrontCameraRef.current ? "user" : "environment" },
                width: { ideal: 640, max: 1280 },
                height: { ideal: 480, max: 720 },
                frameRate: { ideal: 20, max: 24 },
              },
              audio: false,
            });
          } catch {
            camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          }
          const newCamTrack = camStream?.getVideoTracks()[0];
          if (newCamTrack && sender) {
            pendingCameraRestoreRef.current = false;
            newCamTrack.enabled = !cameraOffRef.current;
            localRef.current?.getVideoTracks().forEach((t) => {
              localRef.current?.removeTrack(t);
              t.stop();
            });
            localRef.current?.addTrack(newCamTrack);
            await sender.replaceTrack(newCamTrack);
            if (localRef.current) {
              const updated = new MediaStream(localRef.current.getTracks());
              setLocalStream(updated);
              if (localVideoRef.current) {
                localVideoRef.current.srcObject = updated;
                void localVideoRef.current.play().catch(() => {});
              }
            }
          }
        } catch {
          pendingCameraRestoreRef.current = true;
        }
      } else if (sender) {
        await sender.replaceTrack(null).catch(() => {});
      }
    }
  };

  const requestRemoteHelp = async () => {
    const active = callRef.current;
    if (!active || phase !== "connected") return;
    if (!remoteHelpEnabledByAdmin) {
      setNotice("Remote Help सुविधा Admin द्वारा बन्द गरिएको छ।");
      return;
    }
    triggerHaptic("medium");
    if (remoteRole === "controller" || remoteRole === "requesting") {
      await stopRemoteHelp();
      return;
    }
    setRemoteRole("requesting");
    try {
      await signal({ type: "remote_req", callId: active.id, toUid: active.remoteUid });
      setNotice(`${peerForUi.displayName} सँग Remote Help अनुरोध पठाइयो…`);
    } catch (e) {
      setRemoteRole("none");
      setNotice(e instanceof Error ? e.message : "Remote Help अनुरोध पठाउन सकिएन।");
    }
  };

  const stopRemoteHelp = async () => {
    triggerHaptic("heavy");
    const active = callRef.current;
    setRemoteRole("none");
    setPendingRemoteReq(null);
    try {
      window.GChautariAndroid?.setRemoteHelpActive?.(false, "");
    } catch {}
    if (active) {
      await signal({ type: "remote_stop", callId: active.id, toUid: active.remoteUid }).catch(() => {});
    }
  };

  const acceptPendingRemoteHelp = async () => {
    const active = callRef.current;
    if (!active || !legalAgreed) return;
    triggerHaptic("success");
    const fullControl = Boolean(window.GChautariAndroid?.isAccessibilityEnabled?.());
    try {
      window.GChautariAndroid?.setRemoteHelpActive?.(true, pendingRemoteReq?.fromName || peerForUi.displayName);
      setPendingRemoteReq(null);
      setRemoteRole("controlled");
      await signal({ type: "remote_accept", callId: active.id, toUid: active.remoteUid });
      // Automatically start screen share on target phone if not already sharing so helper sees the whole phone!
      if (!isScreenSharing && window.GChautariAndroid?.requestScreenShare) {
        window.GChautariAndroid.requestScreenShare();
      }
      setNotice(
        fullControl
          ? "Full Remote Help सक्रिय भयो — जुनसुकै बेला रातो STOP बटन थिचेर रोक्न सक्नुहुन्छ।"
          : "Live Pointer Guide सक्रिय भयो — साथीले देखाएको ठाउँमा तपाईंको स्क्रिनमा चिन्ह देखिनेछ।"
      );
    } catch (e) {
      setRemoteRole("none");
      window.GChautariAndroid?.setRemoteHelpActive?.(false, "");
      setNotice(e instanceof Error ? e.message : "Remote Help सुरु गर्न सकिएन।");
    }
  };

  const declinePendingRemoteHelp = async () => {
    const active = callRef.current;
    setPendingRemoteReq(null);
    setLegalAgreed(false);
    if (active) {
      await signal({ type: "remote_reject", callId: active.id, toUid: active.remoteUid, reason: "rejected" }).catch(() => {});
    }
  };

  const sendRemoteGesture = (payload: RemoteGesturePayload) => {
    const active = callRef.current;
    if (!active || remoteRoleRef.current !== "controller") return;
    if (payload.x !== undefined && payload.y !== undefined) {
      setTouchRipple({ x: payload.x, y: payload.y, key: Date.now() });
      setTimeout(() => setTouchRipple(null), 350);
    }
    const dc = dataChannelRef.current;
    if (dc && dc.readyState === "open") {
      try {
        dc.send(JSON.stringify({ type: "remote_gesture", payload }));
        return;
      } catch {}
    }
    void signal({ type: "remote_gesture", callId: active.id, toUid: active.remoteUid, payload }).catch(() => {});
  };

  const getNormalizedVideoCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const vid = remoteVideoRef.current;
    if (!vid) return null;
    const rect = vid.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const vw = vid.videoWidth || rect.width;
    const vh = vid.videoHeight || rect.height;
    const containerRatio = rect.width / rect.height;
    const videoRatio = vw / vh;
    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (peerScreenSharing || remoteRole === "controller") {
      if (videoRatio > containerRatio) {
        renderW = rect.width;
        renderH = rect.width / videoRatio;
        offsetY = (rect.height - renderH) / 2;
      } else {
        renderH = rect.height;
        renderW = rect.height * videoRatio;
        offsetX = (rect.width - renderW) / 2;
      }
    }
    const nx = Math.max(0.005, Math.min(0.995, (clientX - rect.left - offsetX) / Math.max(1, renderW)));
    const ny = Math.max(0.005, Math.min(0.995, (clientY - rect.top - offsetY) / Math.max(1, renderH)));
    return { x: Number(nx.toFixed(4)), y: Number(ny.toFixed(4)) };
  };

  const selectAudioRoute = (nextRoute: "earpiece" | "speaker" | "bluetooth" | "wired") => {
    triggerHaptic("light");
    setShowAudioPicker(false);
    setPreferredRoute(nextRoute);
    setSpeakerOn(nextRoute === "speaker");
    setAudioRouteState((prev) => ({ ...prev, activeRoute: nextRoute }));
    if (window.GChautariAndroid?.setAudioRoute) {
      window.GChautariAndroid.setAudioRoute(nextRoute);
    } else if (window.GChautariAndroid?.setCallAudioMode) {
      window.GChautariAndroid.setCallAudioMode(true, nextRoute === "speaker");
    }
  };

  const toggleSpeaker = async () => {
    triggerHaptic("light");
    if (window.GChautariAndroid?.setAudioRoute || window.GChautariAndroid?.setCallAudioMode) {
      if (audioRouteState.bluetoothAvailable || audioRouteState.wiredAvailable) {
        setShowAudioPicker((prev) => !prev);
        return;
      }
      const nextRoute = audioRouteState.activeRoute === "speaker" || speakerOn ? "earpiece" : "speaker";
      selectAudioRoute(nextRoute);
      return;
    }
    const element = remoteAudioRef.current || remoteVideoRef.current;
    if (!element) {
      setSpeakerOn((s) => !s);
      return;
    }
    const media = element as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    if (!media.setSinkId) {
      setNotice("Speaker routing फोनको Volume/Audio मेनुबाट छान्नुहोस्।");
      return;
    }
    try {
      const outputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audiooutput");
      const target = speakerOn
        ? outputs.find((device) => device.deviceId === "default")
        : outputs.find((device) => /speaker|loudspeaker/i.test(device.label)) ||
          outputs.find((device) => device.deviceId !== "default");
      if (!target && !speakerOn) {
        setNotice("अर्को छुट्टै Speaker उपकरण फेला परेन।");
        return;
      }
      await media.setSinkId(target?.deviceId || "default");
      setSpeakerOn(!speakerOn);
    } catch {
      setNotice("Speaker output बदल्न सकिएन।");
    }
  };

  const toggleMute = () => {
    triggerHaptic("light");
    if (nativeCallActiveRef.current && window.GChautariAndroid?.setNativeCallMuted) {
      const next = !muted;
      setMuted(next);
      try {
        window.GChautariAndroid.setNativeCallMuted(next);
      } catch {}
      return;
    }
    if (audioInterrupted) {
      const next = !wasMutedBeforeInterruptRef.current;
      wasMutedBeforeInterruptRef.current = next;
      setMuted(next);
      setNotice("बाहिरी कल चलिरहेकाले आवाज अहिले रोकिएको छ; सकिएपछि लागू हुनेछ।");
      return;
    }
    const next = !muted;
    localRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCamera = async () => {
    triggerHaptic("light");
    const active = callRef.current;
    const existingVideo = (localRef.current?.getVideoTracks() || []).filter((t) => t.readyState === "live");
    if (existingVideo.length === 0) {
      if (!active || phase !== "connected") return;
      if (appFeatures?.videoCallsEnabled === false) {
        setNotice("भिडियो कल सुविधा हाल Admin द्वारा बन्द गरिएको छ।");
        return;
      }
      try {
        let camStream: MediaStream | null = null;
        try {
          camStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: isFrontCameraRef.current ? "user" : "environment" },
              width: { ideal: 640, max: 1280 },
              height: { ideal: 480, max: 720 },
              frameRate: { ideal: 20, max: 24 },
            },
            audio: false,
          });
        } catch {
          camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        const camTrack = camStream?.getVideoTracks()[0];
        if (!camTrack) throw new Error("क्यामेरा खोल्न सकिएन।");
        if (!localRef.current) localRef.current = new MediaStream();
        localRef.current.addTrack(camTrack);
        const updatedStream = new MediaStream(localRef.current.getTracks());
        setLocalStream(updatedStream);
        active.mode = "video";
        setMode("video");
        setCameraOff(false);
        const pc = peerRef.current;
        if (webSfuActiveRef.current && webSfuSessionRef.current) {
          const pub = await webSfuSessionRef.current.publishTracks(new MediaStream([camTrack]));
          if (pub) {
            await signal({ type: "sfu_tracks", callId: active.id, toUid: active.remoteUid, mode: "video", payload: pub });
          }
        } else if (pc) {
          const sender = findVideoSender(pc);
          if (sender) {
            await sender.replaceTrack(camTrack);
            const tcvr = pc.getTransceivers().find((t) => t.sender === sender);
            if (tcvr && tcvr.direction !== "sendrecv" && tcvr.direction !== "sendonly") {
              try { tcvr.direction = "sendrecv"; } catch {}
              const offer = await pc.createOffer();
              await setLocalDescriptionWithOpusTuning(pc, offer, {
                maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
                videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
              });
              await signal({ type: "restart", callId: active.id, toUid: active.remoteUid, mode: "video", payload: pc.localDescription });
            }
          } else {
            pc.addTrack(camTrack, localRef.current);
            preferStableVideoCodec(pc);
            const offer = await pc.createOffer();
            await setLocalDescriptionWithOpusTuning(pc, offer, {
              maxAverageBitrateBps: VOICE_CALL_BITRATE_BPS,
              videoMaxBandwidthKbps: VIDEO_CALL_MAX_SDP_KBPS,
            });
            await signal({ type: "restart", callId: active.id, toUid: active.remoteUid, mode: "video", payload: pc.localDescription });
          }
        }
        await signal({ type: "cam_state", callId: active.id, toUid: active.remoteUid, payload: { cameraOff: false } }).catch(() => {});
      } catch (err) {
        setNotice(mediaErrorMessage(err));
      }
      return;
    }

    const next = !cameraOff;
    existingVideo.forEach((track) => {
      track.enabled = !next;
    });
    setCameraOff(next);
    if (active) {
      void signal({ type: "cam_state", callId: active.id, toUid: active.remoteUid, payload: { cameraOff: next } }).catch(() => {});
    }
  };

  const switchCamera = async () => {
    if (cameraFlippingRef.current || isScreenSharing) return;
    const currentStream = localRef.current;
    const pc = peerRef.current;
    const sender = findVideoSender(pc);
    if (!currentStream || !navigator.mediaDevices?.getUserMedia) return;

    cameraFlippingRef.current = true;
    triggerHaptic("medium");

    const currentTrack = currentStream.getVideoTracks()[0];
    const currentSettings = currentTrack?.getSettings?.() || {};
    const currentDeviceId = currentSettings.deviceId || "";
    const currentFacing = currentSettings.facingMode;
    const nextFront =
      currentFacing === "environment" ? true : currentFacing === "user" ? false : !isFrontCameraRef.current;
    const nextFacing = nextFront ? "user" : "environment";

    let targetDeviceId = "";
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((d) => d.kind === "videoinput" && d.deviceId);
      const wantBackRegex = /back|rear|environment/i;
      const wantFrontRegex = /front|user|selfie|facetime/i;
      const preferred = videoInputs.find((d) =>
        d.deviceId !== currentDeviceId && (nextFront ? wantFrontRegex.test(d.label) : wantBackRegex.test(d.label))
      );
      const other = videoInputs.find((d) => d.deviceId !== currentDeviceId);
      targetDeviceId = preferred?.deviceId || other?.deviceId || "";
    } catch {}

    // Android Camera2/WebView locks the active camera hardware until the track is detached and stopped.
    if (sender) {
      await sender.replaceTrack(null).catch(() => {});
    }
    if (currentTrack) {
      try {
        currentStream.removeTrack(currentTrack);
        currentTrack.stop();
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 180));
    }

    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { exact: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      },
      { video: { facingMode: { exact: nextFacing } }, audio: false },
      ...(targetDeviceId
        ? [
            {
              video: {
                deviceId: { exact: targetDeviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 24, max: 30 },
              },
              audio: false,
            } as MediaStreamConstraints,
            { video: { deviceId: { exact: targetDeviceId } }, audio: false } as MediaStreamConstraints,
          ]
        : []),
      { video: { facingMode: { ideal: nextFacing }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false },
    ];

    let replacementStream: MediaStream | null = null;
    let lastError: unknown = null;
    for (const constraints of attempts) {
      try {
        replacementStream = await navigator.mediaDevices.getUserMedia(constraints);
        const track = replacementStream.getVideoTracks()[0];
        if (track) break;
        replacementStream.getTracks().forEach((t) => t.stop());
        replacementStream = null;
      } catch (err) {
        lastError = err;
      }
    }

    try {
      if (replacementStream) {
        const replacementTrack = replacementStream.getVideoTracks()[0];
        if (!replacementTrack) throw new Error("अर्को क्यामेरा भेटिएन।");
        replacementTrack.enabled = !cameraOffRef.current;
        if (sender) {
          await sender.replaceTrack(replacementTrack);
        }
        currentStream.addTrack(replacementTrack);
        const newSettings = replacementTrack.getSettings?.() || {};
        const actualFront =
          newSettings.facingMode === "user"
            ? true
            : newSettings.facingMode === "environment"
              ? false
              : /back|rear|environment/i.test(replacementTrack.label || "")
                ? false
                : /front|user|selfie/i.test(replacementTrack.label || "")
                  ? true
                  : nextFront;
        setIsFrontCamera(actualFront);
        const updatedStream = new MediaStream(currentStream.getTracks());
        setLocalStream(updatedStream);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = updatedStream;
          void localVideoRef.current.play().catch(() => {});
        }
        return;
      }

      // Restore previous camera if switching hardware failed so the video feed is not lost.
      try {
        const restoreStream = await navigator.mediaDevices.getUserMedia({
          video: currentDeviceId
            ? { deviceId: { exact: currentDeviceId } }
            : { facingMode: { ideal: currentFacing === "environment" ? "environment" : "user" } },
          audio: false,
        });
        const restoreTrack = restoreStream.getVideoTracks()[0];
        if (restoreTrack) {
          restoreTrack.enabled = !cameraOffRef.current;
          if (sender) await sender.replaceTrack(restoreTrack).catch(() => {});
          currentStream.addTrack(restoreTrack);
          const restored = new MediaStream(currentStream.getTracks());
          setLocalStream(restored);
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = restored;
            void localVideoRef.current.play().catch(() => {});
          }
        }
      } catch {
        pendingCameraRestoreRef.current = true;
      }
      setNotice(
        lastError instanceof Error && !lastError.message.includes("denied")
          ? "पछाडिको क्यामेरा खुल्न सकेन, फेरि प्रयास गर्नुहोस्।"
          : mediaErrorMessage(lastError)
      );
    } finally {
      cameraFlippingRef.current = false;
    }
  };

  const twoPlayerGames = GAMES_CATALOG.filter((g) => g.playerCounts.includes(2));

  const handleInviteGameInCall = async (gameType: GameType) => {
    if (startingGame || phase !== "connected") return;
    triggerHaptic("medium");
    setStartingGame(true);
    try {
      const res = await sendLiveGameChallenge({
        targetUid: callRef.current?.remoteUid || peerForUi.uid,
        gameType,
        gameState: buildRoomInitialState(gameType, 2),
        requireInChat: false,
      });
      setShowGamePicker(false);
      setIsMinimized(true);
      window.dispatchEvent(
        new CustomEvent("khelghar:outgoing-challenge", {
          detail: { room: res.room, targetUser: peerForUi },
        })
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "खेल अनुरोध पठाउन सकिएन।");
    } finally {
      setStartingGame(false);
    }
  };

  const formatTime = (seconds: number) =>
    String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
  const displayMode: Mode = callRef.current?.mode ?? mode;
  const peerLabel = phase === "incoming" ? callerName || peerForUi.displayName : peerForUi.displayName;
  const phaseLabel =
    phase === "incoming"
      ? displayMode === "video"
        ? "भिडियो कल आउँदैछ…"
        : "आवाज कल आउँदैछ…"
      : phase === "outgoing"
        ? outgoingRingState === "ringing"
          ? "घण्टी बज्दैछ…"
          : "पुकारिँदैछ…"
        : phase === "connected"
          ? formatTime(elapsed)
          : "जडान हुँदैछ…";

  const showVideoStage = mode === "video" || peerScreenSharing || isScreenSharing;

  return (
    <div className={backgroundOnly ? "contents" : "flex shrink-0 items-center gap-1"}>
      {!backgroundOnly && (
        <>
          <button
            type="button"
            disabled={phase !== "idle"}
            onClick={() => void startCall("audio")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600/90 text-white shadow-sm disabled:opacity-40"
            aria-label="आवाज कल गर्नुहोस्"
            title="आवाज कल"
          >
            <Phone className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={phase !== "idle"}
            onClick={() => void startCall("video")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-600/90 text-white shadow-sm disabled:opacity-40"
            aria-label="भिडियो कल गर्नुहोस्"
            title="भिडियो कल"
          >
            <Video className="h-4 w-4" />
          </button>
        </>
      )}

      {notice && (!backgroundOnly || phase !== "idle") && (
        <>
          <span role="status" className="sr-only">
            {notice}
          </span>
          <div
            role="alert"
            className="fixed bottom-20 left-1/2 z-[14100] w-[min(92vw,420px)] -translate-x-1/2 rounded-2xl border border-emerald-400/30 bg-[#141E2B]/95 px-4 py-3 text-center text-sm text-emerald-100 shadow-2xl backdrop-blur-md"
          >
            {notice}
          </div>
        </>
      )}

      {phase !== "idle" &&
        createPortal(
          <div
            ref={callContainerRef}
            className={
              inPiP
                ? "fixed inset-0 z-[14000] bg-black"
                : isMinimized
                  ? "pointer-events-none fixed left-2.5 right-2.5 top-[calc(var(--gchautari-safe-top,env(safe-area-inset-top,0px))+0.375rem)] z-[14000] flex justify-center"
                  : "fixed inset-0 z-[14000] flex items-center justify-center bg-black/95 " + (isImmersive || showVideoStage ? "p-0" : "sm:p-4")
            }
          >
            <div
              className={
                "pointer-events-auto relative flex w-full flex-col overflow-hidden bg-[#0E1621] shadow-2xl " +
                (inPiP
                  ? "h-full"
                  : isMinimized
                    ? "max-w-md rounded-2xl border border-emerald-400/35 bg-[#121D2B]/95 backdrop-blur-xl"
                    : isImmersive
                      ? "h-full"
                      : showVideoStage
                        ? "h-full bg-black sm:h-[min(92dvh,800px)] sm:max-w-md sm:rounded-3xl sm:border sm:border-white/15"
                        : "h-full pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] sm:h-[min(92dvh,800px)] sm:max-w-md sm:rounded-3xl sm:border sm:border-white/15 sm:pt-0 sm:pb-0")
              }
            >
              {/* Minimized floating bar */}
              {isMinimized && !inPiP && (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (nativeCallActiveRef.current && window.GChautariAndroid?.focusNativeCall) {
                      window.GChautariAndroid.focusNativeCall();
                    } else {
                      setIsMinimized(false);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      if (nativeCallActiveRef.current && window.GChautariAndroid?.focusNativeCall) {
                        window.GChautariAndroid.focusNativeCall();
                      } else {
                        setIsMinimized(false);
                      }
                    }
                  }}
                  className="flex h-[54px] cursor-pointer items-center justify-between gap-2.5 px-3 py-1.5 text-white"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white ring-2 ring-emerald-400/50"
                      style={{ backgroundColor: peerForUi.avatarColor || "#059669" }}
                    >
                      {peerForUi.avatarUrl ? (
                        <img src={apiUrl(peerForUi.avatarUrl)} alt="" className="h-full w-full object-cover" />
                      ) : (
                        peerLabel.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{peerLabel}</div>
                      <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-300 tabular-nums">
                        <span>{phaseLabel}</span>
                        {(phase === "connected" || !netOnline) && (() => {
                          const nq = getNetworkQualityDisplayNe(netOnline ? rtcQuality : "offline");
                          return (
                            <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${nq.textClass}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${nq.dotClass}`} />
                              <span>{nq.label}</span>
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={toggleMute}
                      className={
                        "flex h-10 w-10 items-center justify-center rounded-full text-white " +
                        (muted ? "bg-amber-500 text-black" : "bg-white/10")
                      }
                      aria-label={muted ? "Unmute" : "Mute"}
                    >
                      {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (nativeCallActiveRef.current && window.GChautariAndroid?.focusNativeCall) {
                          window.GChautariAndroid.focusNativeCall();
                        } else {
                          setIsMinimized(false);
                        }
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white"
                      aria-label="कल खोल्नुहोस्"
                    >
                      <Maximize2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={hangUp}
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-600 text-white"
                      aria-label="कल काट्नुहोस्"
                    >
                      <PhoneOff className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* Call Waiting Incoming Overlay Banner */}
              {waitingCall && !inPiP && (
                <div className="border-b border-emerald-400/30 bg-[#102230] px-3.5 py-2.5 text-white">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        अर्को कल प्रतीक्षामा ({waitingCall.mode === "video" ? "भिडियो" : "आवाज"})
                      </div>
                      <div className="truncate text-sm font-bold">{waitingCall.fromName}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => declineWaitingCallRef.current?.("rejected")}
                        className="rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white active:scale-95"
                      >
                        काट्नुहोस्
                      </button>
                      <button
                        type="button"
                        onClick={() => void acceptWaitingCallRef.current?.()}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 active:scale-95"
                      >
                        यो काटेर उठाउनुहोस्
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Full / PiP Call Screen */}
              <div className={isMinimized && !inPiP ? "hidden" : "relative flex min-h-0 flex-1 flex-col"}>
                {/* Top bar overlay (hidden in PiP or when immersive tapped away) */}
                {!inPiP && !(isImmersive && hideControlsInImmersive) && (
                  <div
                    className={
                      "absolute left-0 right-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/80 via-black/40 to-transparent px-3 pb-6 " +
                      (showVideoStage && !isImmersive
                        ? "pt-[max(0.75rem,var(--gchautari-video-safe-top,env(safe-area-inset-top,0px)))]"
                        : "pt-3")
                    }
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsMinimized(true)}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md active:scale-95"
                        aria-label="कल सानो बनाउनुहोस्"
                        title="सानो बनाउनुहोस्"
                      >
                        <Minimize2 className="h-4 w-4" />
                      </button>
                      {showVideoStage && window.GChautariAndroid?.enterVideoPiP && (
                        <button
                          type="button"
                          onClick={() => window.GChautariAndroid?.enterVideoPiP?.()}
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md active:scale-95"
                          aria-label="PiP मोड"
                          title="Floating PiP"
                        >
                          <PictureInPicture2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 rounded-full bg-black/45 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                      <Lock className="h-3 w-3 text-emerald-400" />
                      <span>
                        {peerScreenSharing
                          ? "Screen Share हेरिँदैछ"
                          : isScreenSharing
                            ? "तपाईंको Screen Share हुँदैछ"
                            : "G Chautari सुरक्षित कल"}
                      </span>
                      {(phase === "connected" || !netOnline) && (() => {
                        const nq = getNetworkQualityDisplayNe(netOnline ? rtcQuality : "offline");
                        return (
                          <span
                            className={`ml-1 inline-flex items-center gap-1 border-l border-white/15 pl-1.5 text-[10px] font-semibold ${nq.textClass}`}
                            title={rtcRttMs !== null ? `RTT: ${rtcRttMs}ms` : "नेटवर्क अवस्था"}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${nq.dotClass}`} />
                            <span>{webSfuActive ? `SFU · ${nq.label}` : nq.label}</span>
                            {netOnline && rtcRttMs !== null && <span className="opacity-75">({rtcRttMs}ms)</span>}
                          </span>
                        );
                      })()}
                    </div>

                    {showVideoStage ? (
                      <button
                        type="button"
                        onClick={() => void toggleImmersive()}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-md active:scale-95"
                        aria-label={isImmersive ? "Fullscreen बन्द" : "Fullscreen"}
                        title={isImmersive ? "Exit Fullscreen" : "Immersive Fullscreen"}
                      >
                        {isImmersive ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
                      </button>
                    ) : (
                      <div className="w-10" aria-hidden="true" />
                    )}
                  </div>
                )}

                {/* Emergency Remote Help Stop Banner */}
                {!inPiP && (remoteRole === "controlled" || remoteRole === "controller") && (
                  <div className="absolute left-3 right-3 top-14 z-30 flex items-center justify-between gap-2 rounded-2xl border border-rose-400/40 bg-rose-950/90 px-3 py-2 text-xs text-rose-100 shadow-lg backdrop-blur-md">
                    <div className="flex min-w-0 items-center gap-2">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-rose-300" />
                      <span className="truncate font-semibold">
                        {remoteRole === "controlled"
                          ? `${peerForUi.displayName} ले तपाईंको फोन चलाउँदै हुनुहुन्छ`
                          : `${peerForUi.displayName} को फोन नियन्त्रण सक्रिय (स्क्रिन ट्याप/स्वाइप गर्नुहोस्)`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void stopRemoteHelp()}
                      className="shrink-0 rounded-xl bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-500"
                    >
                      रोक्नुहोस्
                    </button>
                  </div>
                )}

                {showVideoStage ? (
                  <div
                    className="relative isolate min-h-0 flex-1 bg-black"
                    onClick={() => {
                      if (remoteRole !== "controller" && (isImmersive || phase === "connected")) {
                        if (!isImmersive) {
                          setIsImmersive(true);
                          setHideControlsInImmersive(true);
                          try { window.GChautariAndroid?.setImmersiveMode?.(true); } catch {}
                        } else if (hideControlsInImmersive) {
                          setHideControlsInImmersive(false);
                        } else {
                          setHideControlsInImmersive(true);
                        }
                      }
                    }}
                    onPointerDown={(e) => {
                      if (remoteRole !== "controller" || !remoteStream) return;
                      pointerDownRef.current = { x: e.clientX, y: e.clientY, ts: Date.now() };
                    }}
                    onPointerUp={(e) => {
                      if (remoteRole !== "controller" || !remoteStream || !pointerDownRef.current) return;
                      const start = pointerDownRef.current;
                      pointerDownRef.current = null;
                      const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
                      const endPt = getNormalizedVideoCoords(e.clientX, e.clientY);
                      if (!endPt) return;
                      if (dist < 14) {
                        sendRemoteGesture({ action: "tap", x: endPt.x, y: endPt.y });
                      } else {
                        const startPt = getNormalizedVideoCoords(start.x, start.y);
                        if (!startPt) return;
                        sendRemoteGesture({
                          action: "swipe",
                          x1: startPt.x,
                          y1: startPt.y,
                          x2: endPt.x,
                          y2: endPt.y,
                          durationMs: Math.max(120, Math.min(550, Date.now() - start.ts)),
                        });
                      }
                    }}
                  >
                    <video
                      ref={remoteVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={
                        "relative z-0 h-full w-full " +
                        (peerScreenSharing || remoteRole === "controller" ? "object-contain bg-black" : "object-cover") +
                        (peerCameraOff && !peerScreenSharing ? " opacity-0" : "")
                      }
                    />
                    {touchRipple && (
                      <span
                        key={touchRipple.key}
                        className="pointer-events-none absolute z-30 h-10 w-10 -translate-x-1/2 -translate-y-1/2 animate-ping rounded-full border-2 border-emerald-400 bg-emerald-400/30"
                        style={{ left: `${touchRipple.x * 100}%`, top: `${touchRipple.y * 100}%` }}
                      />
                    )}
                    {(!remoteStream || ((mode === "audio" || peerCameraOff) && !peerScreenSharing)) && (
                      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-gradient-to-b from-[#0F242B] via-[#0D1622] to-[#080C12] px-6 text-center text-white">
                        <div className="relative flex items-center justify-center">
                          {(phase === "incoming" || phase === "outgoing") && (
                            <span className="absolute h-36 w-36 animate-ping rounded-full bg-emerald-400/20" />
                          )}
                          <div
                            className="relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border-2 border-white/25 text-4xl font-bold shadow-2xl"
                            style={{ backgroundColor: peerForUi.avatarColor || "#059669" }}
                          >
                            {peerForUi.avatarUrl ? (
                              <img src={apiUrl(peerForUi.avatarUrl)} alt="" className="h-full w-full object-cover" />
                            ) : (
                              peerLabel.slice(0, 1).toUpperCase()
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-2xl font-bold">{peerLabel}</div>
                          <div className="mt-1 text-sm text-emerald-200/90">{phaseLabel}</div>
                        </div>
                      </div>
                    )}
                    {localStream && mode === "video" && !inPiP && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={
                          "pointer-events-auto absolute right-4 z-40 h-32 w-20 overflow-hidden rounded-2xl border border-white/35 bg-[#0E1621] shadow-2xl transition-[bottom] [transform:translate3d(0,0,1px)] " +
                          (isImmersive && hideControlsInImmersive
                            ? "bottom-6"
                            : phase === "connected"
                              ? "bottom-44"
                              : "bottom-32")
                        }
                      >
                        <video
                          key={isFrontCamera ? "cam-front" : "cam-back"}
                          ref={localVideoRef}
                          autoPlay
                          muted
                          playsInline
                          onLoadedMetadata={() => {
                            void localVideoRef.current?.play().catch(() => {});
                          }}
                          className={
                            "h-full w-full object-cover " +
                            (isFrontCamera && !isScreenSharing ? "-scale-x-100 " : "") +
                            (cameraOff ? "opacity-0" : "opacity-100")
                          }
                        />
                        {cameraOff && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#14202E] text-white/80">
                            <CameraOff className="h-5 w-5 text-slate-300" />
                            <span className="text-[10px] font-medium">Off</span>
                          </div>
                        )}
                      </div>
                    )}
                    {remoteStream && !inPiP && !(isImmersive && hideControlsInImmersive) && remoteRole === "none" && (
                      <div
                        className={
                          "absolute left-4 z-10 rounded-full bg-black/50 px-3 py-1 text-xs font-medium text-white backdrop-blur-md tabular-nums " +
                          (!isImmersive ? "top-[calc(3.25rem+var(--gchautari-video-safe-top,env(safe-area-inset-top,0px)))]" : "top-16")
                        }
                      >
                        {peerLabel} · {phaseLabel}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-6 bg-gradient-to-b from-[#133230] via-[#0E1A24] to-[#0B1018] px-6 text-white">
                    <div className="relative flex items-center justify-center">
                      {(phase === "incoming" || phase === "outgoing" || phase === "connecting") && (
                        <>
                          <span className="absolute h-40 w-40 animate-ping rounded-full bg-emerald-400/15" />
                          <span className="absolute h-32 w-32 animate-pulse rounded-full bg-emerald-400/20" />
                        </>
                      )}
                      <div
                        className="relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-full border-2 border-emerald-300/35 text-4xl font-bold text-white shadow-2xl"
                        style={{ backgroundColor: peerForUi.avatarColor || "#059669" }}
                      >
                        {peerForUi.avatarUrl ? (
                          <img src={apiUrl(peerForUi.avatarUrl)} alt="" className="h-full w-full object-cover" />
                        ) : (
                          peerLabel.slice(0, 1).toUpperCase()
                        )}
                      </div>
                    </div>
                    <div className="text-center">
                      <div className="text-2xl font-bold tracking-tight">{peerLabel}</div>
                      <div className="mt-1.5 text-sm font-medium text-emerald-200 tabular-nums">{phaseLabel}</div>
                    </div>
                  </div>
                )}

                <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
                {audioNeedsTap && remoteStream && !inPiP && (
                  <button
                    type="button"
                    onClick={() => {
                      const p1 = remoteAudioRef.current?.srcObject ? remoteAudioRef.current.play() : Promise.resolve();
                      const p2 = remoteVideoRef.current?.srcObject ? remoteVideoRef.current.play() : Promise.resolve();
                      void Promise.all([p1, p2])
                        .then(() => setAudioNeedsTap(false))
                        .catch(() => setNotice("आवाज सुन्न फोनको Media Volume खोल्नुहोस्।"));
                    }}
                    className="absolute bottom-28 left-1/2 z-30 -translate-x-1/2 rounded-full bg-amber-500 px-5 py-2.5 text-xs font-bold text-black shadow-xl"
                  >
                    आवाज सुन्न यहाँ थिच्नुहोस्
                  </button>
                )}

                {/* Controller Virtual Android Navigation Bar */}
                {!inPiP && remoteRole === "controller" && (
                  <div className="flex items-center justify-around border-t border-emerald-400/20 bg-[#0C1520] px-4 py-2 text-xs text-slate-200">
                    <button
                      type="button"
                      onClick={() => sendRemoteGesture({ action: "back" })}
                      className="flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-1.5 hover:bg-white/15 active:scale-95"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Back
                    </button>
                    <button
                      type="button"
                      onClick={() => sendRemoteGesture({ action: "home" })}
                      className="flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-1.5 hover:bg-white/15 active:scale-95"
                    >
                      <Circle className="h-3.5 w-3.5" /> Home
                    </button>
                    <button
                      type="button"
                      onClick={() => sendRemoteGesture({ action: "recents" })}
                      className="flex items-center gap-1.5 rounded-xl bg-white/5 px-3 py-1.5 hover:bg-white/15 active:scale-95"
                    >
                      <Square className="h-3.5 w-3.5" /> Recents
                    </button>
                  </div>
                )}

                {/* Bottom Controls */}
                {!inPiP && !(isImmersive && hideControlsInImmersive) && (
                  <div
                    className={
                      showVideoStage && remoteRole !== "controller"
                        ? "absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pt-10 " +
                          (isImmersive
                            ? "pb-6"
                            : "pb-[max(1.25rem,var(--gchautari-video-safe-bottom,env(safe-area-inset-bottom,0px)))]")
                        : "shrink-0 border-t border-white/10 bg-[#121B26]/95 px-3 pb-5 pt-3.5 backdrop-blur-xl"
                    }
                  >
                    {phase === "incoming" ? (
                      <div className="flex items-center justify-evenly gap-6 py-1">
                        <div className="flex flex-col items-center gap-1.5">
                          <button
                            type="button"
                            onClick={rejectCall}
                            className="flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg shadow-rose-950/50 active:scale-95"
                            aria-label="कल अस्वीकार गर्नुहोस्"
                          >
                            <PhoneOff className="h-6 w-6" />
                          </button>
                          <span className="text-xs font-medium text-rose-200">काट्नुहोस्</span>
                        </div>
                        <div className="flex flex-col items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void acceptCall()}
                            className="flex h-16 w-16 animate-bounce items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-950/50 active:scale-95"
                            aria-label={mode === "video" ? "भिडियो कल उठाउनुहोस्" : "आवाज कल उठाउनुहोस्"}
                          >
                            {mode === "video" ? <Video className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
                          </button>
                          <span className="text-xs font-medium text-emerald-200">उठाउनुहोस्</span>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {phase === "connected" && musicState.ready && (
                          <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-400/20 bg-white/[0.04] px-3 py-1.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
                              <Music2 className="h-3.5 w-3.5 text-emerald-300" />
                              <span>संगीत {musicState.playing ? "(बज्दैछ)" : "(रोकिएको)"}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => window.dispatchEvent(new CustomEvent("khelghar:music-command", { detail: { action: "prev" } }))}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white active:scale-95"
                                aria-label="अघिल्लो गीत"
                              >
                                <SkipBack className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => window.dispatchEvent(new CustomEvent("khelghar:music-command", { detail: { action: "toggle" } }))}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white active:scale-95"
                                aria-label={musicState.playing ? "संगीत रोक्नुहोस्" : "संगीत बजाउनुहोस्"}
                              >
                                {musicState.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => window.dispatchEvent(new CustomEvent("khelghar:music-command", { detail: { action: "next" } }))}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white active:scale-95"
                                aria-label="अर्को गीत"
                              >
                                <SkipForward className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                        {phase === "connected" && (appFeatures?.gamesEnabled !== false || screenShareEnabledByAdmin || (mode === "video" && remoteHelpEnabledByAdmin)) && (
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {appFeatures?.gamesEnabled !== false && (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic("light");
                                  setShowGamePicker(true);
                                }}
                                className="flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25 active:scale-95"
                              >
                                <Gamepad2 className="h-3.5 w-3.5 text-emerald-300" />
                                <span>खेल खेल्नुहोस्</span>
                              </button>
                            )}
                            {screenShareEnabledByAdmin && (
                              <button
                                type="button"
                                onClick={() => void toggleScreenShare()}
                                className={
                                  "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-95 " +
                                  (isScreenSharing
                                    ? "bg-amber-500 text-slate-950"
                                    : "border border-white/15 bg-white/5 text-slate-100 hover:bg-white/10")
                                }
                              >
                                {isScreenSharing ? <MonitorOff className="h-3.5 w-3.5" /> : <MonitorUp className="h-3.5 w-3.5" />}
                                <span>{isScreenSharing ? "Share रोक्नुहोस्" : "Screen Share"}</span>
                              </button>
                            )}
                            {(mode === "video" || peerScreenSharing || isScreenSharing) && remoteHelpEnabledByAdmin && (
                              <button
                                type="button"
                                onClick={() =>
                                  remoteRole === "controlled"
                                    ? void stopRemoteHelp()
                                    : void requestRemoteHelp()
                                }
                                className={
                                  "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition active:scale-95 " +
                                  (remoteRole === "controller" || remoteRole === "controlled"
                                    ? "bg-rose-600 text-white"
                                    : remoteRole === "requesting"
                                      ? "bg-sky-500 text-slate-950"
                                      : "border border-emerald-400/25 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25")
                                }
                              >
                                <Hand className="h-3.5 w-3.5" />
                                <span>
                                  {remoteRole === "controller" || remoteRole === "controlled"
                                    ? "Remote रोक्नुहोस्"
                                    : remoteRole === "requesting"
                                      ? "अनुरोध रद्द"
                                      : "Remote Help"}
                                </span>
                              </button>
                            )}
                          </div>
                        )}

                        {audioInterrupted && (
                          <div className="flex items-center justify-center gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200">
                            <Phone className="h-3.5 w-3.5 shrink-0" />
                            <span>मोबाइल कल/अडियोका कारण आवाज अस्थायी रूपमा म्युट गरिएको छ</span>
                          </div>
                        )}

                        {showAudioPicker && (audioRouteState.bluetoothAvailable || audioRouteState.wiredAvailable) && (
                          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.06] p-2">
                            {audioRouteState.bluetoothAvailable && (
                              <button
                                type="button"
                                onClick={() => selectAudioRoute("bluetooth")}
                                className={
                                  "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition " +
                                  (audioRouteState.activeRoute === "bluetooth"
                                    ? "bg-emerald-500 text-slate-950"
                                    : "bg-white/10 text-white hover:bg-white/20")
                                }
                              >
                                <Bluetooth className="h-3.5 w-3.5" />
                                <span className="max-w-[110px] truncate">{audioRouteState.bluetoothName || "Bluetooth"}</span>
                              </button>
                            )}
                            {audioRouteState.wiredAvailable && (
                              <button
                                type="button"
                                onClick={() => selectAudioRoute("wired")}
                                className={
                                  "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition " +
                                  (audioRouteState.activeRoute === "wired"
                                    ? "bg-emerald-500 text-slate-950"
                                    : "bg-white/10 text-white hover:bg-white/20")
                                }
                              >
                                <Headphones className="h-3.5 w-3.5" />
                                <span>Headset</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => selectAudioRoute("earpiece")}
                              className={
                                "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition " +
                                (audioRouteState.activeRoute === "earpiece"
                                  ? "bg-emerald-500 text-slate-950"
                                  : "bg-white/10 text-white hover:bg-white/20")
                              }
                            >
                              <Phone className="h-3.5 w-3.5" />
                              <span>Phone</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => selectAudioRoute("speaker")}
                              className={
                                "flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition " +
                                (audioRouteState.activeRoute === "speaker"
                                  ? "bg-emerald-500 text-slate-950"
                                  : "bg-white/10 text-white hover:bg-white/20")
                              }
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>Speaker</span>
                            </button>
                          </div>
                        )}

                        <div className="flex items-center justify-evenly gap-1.5">
                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void toggleSpeaker()}
                              className={
                                "flex h-11 w-11 items-center justify-center rounded-full transition active:scale-95 " +
                                (audioRouteState.activeRoute === "bluetooth"
                                  ? "bg-sky-400 text-slate-950"
                                  : audioRouteState.activeRoute === "wired"
                                    ? "bg-emerald-400 text-slate-950"
                                    : speakerOn
                                      ? "bg-white text-[#0E1621]"
                                      : "bg-white/10 text-white")
                              }
                              aria-label="Audio Output"
                            >
                              {audioRouteState.activeRoute === "bluetooth" ? (
                                <Bluetooth className="h-4 w-4" />
                              ) : audioRouteState.activeRoute === "wired" ? (
                                <Headphones className="h-4 w-4" />
                              ) : speakerOn ? (
                                <Volume2 className="h-4 w-4" />
                              ) : (
                                <VolumeX className="h-4 w-4" />
                              )}
                            </button>
                            <span className="max-w-[60px] truncate text-[10px] text-white/70">
                              {audioRouteState.activeRoute === "bluetooth"
                                ? audioRouteState.bluetoothName || "Bluetooth"
                                : audioRouteState.activeRoute === "wired"
                                  ? "Headset"
                                  : speakerOn
                                    ? "Speaker"
                                    : audioRouteState.bluetoothAvailable || audioRouteState.wiredAvailable
                                      ? "Audio"
                                      : "Speaker"}
                            </span>
                          </div>

                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={toggleMute}
                              className={
                                "flex h-11 w-11 items-center justify-center rounded-full text-white transition active:scale-95 " +
                                (muted ? "bg-white text-[#0E1621]" : "bg-white/10")
                              }
                              aria-label={muted ? "Unmute" : "Mute"}
                            >
                              {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                            </button>
                            <span className="text-[10px] text-white/70">{muted ? "Muted" : "Mute"}</span>
                          </div>

                          {mode === "video" &&
                          !isScreenSharing &&
                          Boolean(localStream?.getVideoTracks().length || localRef.current?.getVideoTracks().length) ? (
                            <div className="flex flex-col items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void switchCamera()}
                                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition active:scale-95"
                                aria-label="क्यामेरा बदल्नुहोस्"
                              >
                                <SwitchCamera className="h-4 w-4" />
                              </button>
                              <span className="text-[10px] text-white/70">Flip</span>
                            </div>
                          ) : null}

                          {(mode === "video" || phase === "connected") && (
                            <div className="flex flex-col items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void toggleCamera()}
                                className={
                                  "flex h-11 w-11 items-center justify-center rounded-full text-white transition active:scale-95 " +
                                  (cameraOff ? "bg-white text-[#0E1621]" : "bg-white/10")
                                }
                                aria-label={cameraOff ? "Camera On" : "Camera Off"}
                              >
                                {cameraOff ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                              </button>
                              <span className="text-[10px] text-white/70">{cameraOff ? "Cam Off" : "Video"}</span>
                            </div>
                          )}

                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={hangUp}
                              className="flex h-12 w-12 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg shadow-rose-950/50 transition active:scale-95"
                              aria-label="कल काट्नुहोस्"
                            >
                              <PhoneOff className="h-5 w-5" />
                            </button>
                            <span className="text-[10px] text-rose-200">End</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* In-Call 2-Player Game Picker Modal */}
                {showGamePicker && phase === "connected" && (
                  <div className="fixed inset-0 z-[14200] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4">
                    <div className="w-full max-w-md rounded-t-3xl border border-emerald-400/35 bg-[#121C29] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-white shadow-2xl sm:max-w-sm sm:rounded-3xl">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Gamepad2 className="h-5 w-5 text-emerald-300" />
                          <h3 className="text-base font-bold text-white">कलमै खेल सुरु गर्नुहोस्</h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowGamePicker(false)}
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-slate-300 hover:bg-white/20"
                          aria-label="बन्द गर्नुहोस्"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-1 text-xs text-slate-300">
                        {peerForUi.displayName} सँग कुरा गर्दै खेल्न चाहेको खेल छान्नुहोस् (कल माथि सानो Bar मा चलिरहन्छ):
                      </p>
                      <div className="mt-3.5 grid grid-cols-1 gap-2">
                        {twoPlayerGames.map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            disabled={startingGame}
                            onClick={() => void handleInviteGameInCall(g.id)}
                            className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-3 text-left transition hover:border-emerald-400/40 hover:bg-emerald-500/10 active:scale-[0.99] disabled:opacity-50"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <img
                                src={g.image}
                                alt=""
                                className="h-10 w-10 shrink-0 rounded-xl border border-white/10 object-cover"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-bold text-white">{g.titleNe}</div>
                                <div className="truncate text-[11px] text-slate-400">{g.subtitle}</div>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white">
                              {startingGame ? "पठाउँदै…" : "बोलाउनुहोस्"}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Remote Help Legal Consent + Android System Control Modal */}
                {pendingRemoteReq && (
                  <div className="fixed inset-0 z-[14200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
                    <div className="w-full max-w-md rounded-3xl border border-amber-400/35 bg-[#121C29] p-5 text-white shadow-2xl">
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300">
                          <ShieldCheck className="h-6 w-6" />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-white">Remote Help अनुमति अनुरोध</h3>
                          <p className="text-xs text-slate-300">{pendingRemoteReq.fromName} ले तपाईंको फोन चलाएर मद्दत गर्न चाहनुहुन्छ</p>
                        </div>
                      </div>

                      <div className="mt-4 space-y-2 rounded-2xl border border-white/10 bg-[#0D141F] p-3.5 text-xs leading-relaxed text-slate-300">
                        <p className="font-semibold text-amber-200">कानुनी र सुरक्षा सूचना:</p>
                        <ul className="list-disc space-y-1 pl-4">
                          <li>यो स्वीकार गरेपछि साथीले तपाईंको स्क्रिन देख्न र पूरा Android फोन (अन्य एपहरू समेत) मा ट्याप/स्वाइप गर्न सक्नुहुन्छ।</li>
                          <li>Remote Help चालु हुँदा बैंक एप, OTP वा गोप्य पासवर्ड नखोल्नुहोस्।</li>
                          <li>तपाईंले जुनसुकै बेला माथिको रातो <strong>रोक्नुहोस् (STOP)</strong> बटन थिचेर नियन्त्रण तुरुन्त बन्द गर्न सक्नुहुन्छ।</li>
                        </ul>
                      </div>

                      {isAndroidNative && (
                        <div className="mt-3 space-y-2">
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs">
                            <span className={overlayOk ? "font-semibold text-emerald-300" : "text-amber-200"}>
                              {overlayOk
                                ? "✓ Live Pointer गाइड र STOP बटन सक्रिय छ"
                                : "१. अन्य एपमाथि Pointer र STOP बटन (अनुमति)"}
                            </span>
                            {!overlayOk && (
                              <button
                                type="button"
                                onClick={() => window.GChautariAndroid?.openOverlaySettings?.()}
                                className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                              >
                                अन गर्नुहोस्
                              </button>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs">
                            <span className={accessibilityOk ? "font-semibold text-emerald-300" : "text-slate-300"}>
                              {accessibilityOk
                                ? "✓ पूरा टच कन्ट्रोल (Helper) सक्रिय छ"
                                : helperInstalled
                                  ? "२. वैकल्पिक: Helper Accessibility अन गर्नुहोस्"
                                  : "२. वैकल्पिक: पूरा टच कन्ट्रोल (Helper प्लगइन)"}
                            </span>
                            {!accessibilityOk && (
                              helperInstalled ? (
                                <button
                                  type="button"
                                  onClick={() => window.GChautariAndroid?.openHelperApp?.()}
                                  className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                                >
                                  खोल्नुहोस्
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const helperUrl = "https://github.com/koiralagopalpd/khelghar/releases/download/android-latest/g-chautari-helper-latest.apk";
                                    if (window.GChautariAndroid?.startApkUpdate) {
                                      window.GChautariAndroid.startApkUpdate(helperUrl);
                                      setNotice("G CHAUTARI Control Helper डाउनलोड हुँदैछ…");
                                    } else if (Capacitor.isNativePlatform()) {
                                      void Browser.open({ url: helperUrl }).catch(() => {});
                                    } else {
                                      const link = document.createElement("a");
                                      link.href = helperUrl;
                                      link.target = "_blank";
                                      link.rel = "noopener noreferrer";
                                      link.click();
                                    }
                                  }}
                                  className="shrink-0 rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-slate-950"
                                >
                                  डाउनलोड
                                </button>
                              )
                            )}
                          </div>

                          {helperInstalled && !accessibilityOk && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/20 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-100">
                              <span>Android 13+ मा 'Restricted' देखिए Helper App Settings ▸ माथि ⋮ ▸ Allow restricted settings थिच्नुहोस्</span>
                              <button
                                type="button"
                                onClick={() => window.GChautariAndroid?.openHelperAppSettings?.()}
                                className="shrink-0 rounded-lg bg-sky-500 px-2 py-1 text-[10px] font-bold text-slate-950"
                              >
                                App Info
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-slate-200">
                        <input
                          type="checkbox"
                          checked={legalAgreed}
                          onChange={(e) => setLegalAgreed(e.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-white/30 bg-white/10 text-emerald-500"
                        />
                        <span>मैले माथिका सर्त पढेँ र स्वेच्छाले Remote Help अनुमति दिन सहमत छु।</span>
                      </label>

                      <div className="mt-5 flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void declinePendingRemoteHelp()}
                          className="flex-1 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                        >
                          अस्वीकार गर्नुहोस्
                        </button>
                        <button
                          type="button"
                          disabled={!legalAgreed}
                          onClick={() => void acceptPendingRemoteHelp()}
                          className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                        >
                          स्वीकार र सुरु गर्नुहोस्
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <canvas
              ref={screenCanvasRef}
              width={360}
              height={640}
              aria-hidden="true"
              className="pointer-events-none fixed left-0 top-0 -z-10 h-[2px] w-[2px] opacity-[0.01] will-change-transform"
            />
          </div>,
          document.body
        )}
    </div>
  );
};
