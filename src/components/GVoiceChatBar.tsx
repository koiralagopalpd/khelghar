import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, PhoneOff, Square, Volume2, VolumeX } from 'lucide-react';

export function cleanTextForSpeech(text: string): string {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[\s*(?:GAME|MEMORY|TRANSCRIPT):[^\]]*\]\]/gi, '')
    .replace(/[•*#_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stopGSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {}
}

export function speakGText(rawText: string, onEnd?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onEnd?.();
    return false;
  }
  const text = cleanTextForSpeech(rawText);
  if (!text) {
    onEnd?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const hasDevanagari = /[\u0900-\u097F]/.test(text);
    const voices = window.speechSynthesis.getVoices() || [];
    let pickedVoice: SpeechSynthesisVoice | undefined;
    if (hasDevanagari) {
      pickedVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('ne')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi-in')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
      utterance.lang = pickedVoice?.lang || 'ne-NP';
    } else {
      pickedVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      utterance.lang = pickedVoice?.lang || 'en-US';
    }
    if (pickedVoice) utterance.voice = pickedVoice;
    utterance.rate = 0.98;
    utterance.pitch = 1.02;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      onEnd?.();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

interface GVoiceChatBarProps {
  active: boolean;
  busy: boolean;
  isSpeaking: boolean;
  speakerOn: boolean;
  voiceLang: 'ne-NP' | 'en-US';
  autoListenSignal: number;
  onChangeVoiceLang: (lang: 'ne-NP' | 'en-US') => void;
  onToggleSpeaker: () => void;
  onStopSpeaking: () => void;
  onSendTranscript: (text: string) => Promise<void>;
  onSendAudioBlob: (blob: Blob) => Promise<void>;
  onClose: () => void;
}

export const GVoiceChatBar: React.FC<GVoiceChatBarProps> = ({
  active,
  busy,
  isSpeaking,
  speakerOn,
  voiceLang,
  autoListenSignal,
  onChangeVoiceLang,
  onToggleSpeaker,
  onStopSpeaking,
  onSendTranscript,
  onSendAudioBlob,
  onClose,
}) => {
  const [listening, setListening] = useState(false);
  const [recordingBlob, setRecordingBlob] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [forceRecorder, setForceRecorder] = useState(false);

  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const lastAutoSignalRef = useRef(0);

  const stopAllCapture = useCallback(() => {
    try {
      recognitionRef.current?.stop?.();
    } catch {}
    recognitionRef.current = null;
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {}
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setListening(false);
    setRecordingBlob(false);
  }, []);

  useEffect(() => {
    if (!active) {
      stopAllCapture();
      setLiveTranscript('');
      setVoiceError('');
    }
    return () => stopAllCapture();
  }, [active, stopAllCapture]);

  const startMediaRecorder = useCallback(async () => {
    setVoiceError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('यो ब्राउजरमा माइक रेकर्डिङ उपलब्ध छैन।');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
        MediaRecorder.isTypeSupported(type)
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      streamRef.current = stream;
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecordingBlob(false);
        setListening(false);
        if (blob.size > 0) {
          void onSendAudioBlob(blob);
        }
      };
      recorder.start();
      setRecordingBlob(true);
      setListening(true);
    } catch (err) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setListening(false);
      setRecordingBlob(false);
      setVoiceError(err instanceof Error ? err.message : 'माइक्रोफोन अनुमति दिनुहोस्।');
    }
  }, [onSendAudioBlob]);

  const startListening = useCallback(() => {
    if (!active || busy || isSpeaking) return;
    setVoiceError('');
    setLiveTranscript('');
    transcriptRef.current = '';

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec || forceRecorder) {
      void startMediaRecorder();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = voiceLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      rec.onresult = (event: any) => {
        let interim = '';
        let finalText = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalText += piece + ' ';
          else interim += piece;
        }
        const combined = (finalText + interim).trim();
        transcriptRef.current = combined;
        setLiveTranscript(combined);
      };

      rec.onerror = (event: any) => {
        const code = String(event?.error || '');
        recognitionRef.current = null;
        setListening(false);
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError('माइक्रोफोन अनुमति दिनुहोस्।');
        } else if (code === 'network' || code === 'language-not-supported') {
          setForceRecorder(true);
          void startMediaRecorder();
        } else if (code !== 'aborted' && code !== 'no-speech') {
          setVoiceError('आवाज बुझ्न सकिएन। फेरि प्रयास गर्नुहोस्।');
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setListening(false);
        const textToSend = transcriptRef.current.trim();
        transcriptRef.current = '';
        setLiveTranscript('');
        if (textToSend) {
          void onSendTranscript(textToSend);
        }
      };

      rec.start();
      setListening(true);
    } catch {
      setForceRecorder(true);
      void startMediaRecorder();
    }
  }, [active, busy, isSpeaking, forceRecorder, voiceLang, startMediaRecorder, onSendTranscript]);

  useEffect(() => {
    if (!active) return;
    if (autoListenSignal !== lastAutoSignalRef.current) {
      lastAutoSignalRef.current = autoListenSignal;
      const timer = setTimeout(() => {
        startListening();
      }, 320);
      return () => clearTimeout(timer);
    }
  }, [active, autoListenSignal, startListening]);

  if (!active) return null;

  const handleMicPress = () => {
    if (isSpeaking) {
      onStopSpeaking();
      return;
    }
    if (busy) return;
    if (recordingBlob && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    startListening();
  };

  const statusText = isSpeaking
    ? 'G बोल्दैछ…'
    : busy
      ? 'G सोच्दैछ…'
      : recordingBlob
        ? 'रेकर्ड हुँदैछ… पठाउन थिच्नुहोस्'
        : listening
          ? 'सुन्दैछु… बोल्नुहोस्'
          : 'बोल्न माइक थिच्नुहोस्';

  return (
    <div className="mb-2 rounded-2xl border border-violet-300/30 bg-gradient-to-r from-[#231D42] via-[#1B253B] to-[#162C3D] p-3 shadow-lg space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            disabled={busy}
            onClick={handleMicPress}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition-all cursor-pointer disabled:opacity-50 ${
              listening || recordingBlob
                ? 'bg-rose-600 shadow-[0_0_16px_rgba(225,29,72,0.65)] animate-pulse'
                : isSpeaking
                  ? 'bg-amber-600 shadow-[0_0_14px_rgba(217,119,6,0.55)]'
                  : 'bg-gradient-to-br from-violet-600 to-blue-600 hover:brightness-110'
            }`}
            aria-label={listening || recordingBlob ? 'आवाज रोक्नुहोस्' : isSpeaking ? 'बोल्न रोक्नुहोस्' : 'बोल्नुहोस्'}
          >
            {listening || recordingBlob || isSpeaking ? (
              <Square className="h-4 w-4 fill-current" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">{statusText}</div>
            <div className="text-[11px] text-violet-200/80 truncate">
              {liveTranscript || (voiceLang === 'ne-NP' ? 'नेपाली आवाज' : 'English Voice')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={listening || busy}
            onClick={() => onChangeVoiceLang(voiceLang === 'ne-NP' ? 'en-US' : 'ne-NP')}
            className="rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[10px] font-bold text-cyan-100 hover:bg-white/10 disabled:opacity-40"
            title="आवाजको भाषा बदल्नुहोस्"
          >
            {voiceLang === 'ne-NP' ? 'नेपाली' : 'EN'}
          </button>
          <button
            type="button"
            onClick={onToggleSpeaker}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
              speakerOn
                ? 'border-emerald-300/30 bg-emerald-500/20 text-emerald-200'
                : 'border-white/10 bg-white/5 text-slate-400'
            }`}
            aria-label={speakerOn ? 'स्पिकर बन्द गर्नुहोस्' : 'स्पिकर खोल्नुहोस्'}
            title={speakerOn ? 'स्पिकर चालु' : 'स्पिकर बन्द'}
          >
            {speakerOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              stopAllCapture();
              onStopSpeaking();
              onClose();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-300/30 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
            aria-label="Voice Chat बन्द गर्नुहोस्"
            title="Voice Chat बन्द गर्नुहोस्"
          >
            <PhoneOff className="h-4 w-4" />
          </button>
        </div>
      </div>

      {voiceError && <p className="text-[11px] text-rose-300">{voiceError}</p>}
    </div>
  );
};
