import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, X, Flag, Loader2, Check } from 'lucide-react';
import { uploadMediaWithProgress } from '@/src/lib/mediaUtils';

interface VoiceRecorderProps {
  /** Start recording as soon as the bar opens (the tap that opened it is the user gesture). */
  autoStart?: boolean;
  uid: string;
  storagePrefix: string;
  /** When given, the recording is handed over at once and the caller uploads it. */
  onSend?: (blob: Blob, durationSeconds: number, waveform: number[]) => void;
  onUploaded: (payload: { audioUrl: string; durationSeconds: number; waveform: number[] }) => Promise<void> | void;
  onCancel?: () => void;
  submitLabel?: string;
}

export function VoiceRecorder({
  uid,
  storagePrefix,
  onUploaded,
  onSend,
  onCancel,
  submitLabel = 'Post Voice',
  autoStart = false,
}: VoiceRecorderProps) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'preview' | 'uploading'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [liveBars, setLiveBars] = useState<number[]>(() => Array.from({ length: 36 }, () => 8));
  const liveTimerRef = useRef<number | null>(null);
  const discardRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const isPaused = () => mediaRecorderRef.current?.state === 'paused';
  const togglePause = () => {
    const r = mediaRecorderRef.current;
    if (!r || r.state === 'inactive') return;
    if (r.state === 'paused') r.resume();
    else r.pause();
    setPaused(r.state === 'paused');
  };

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (liveTimerRef.current) window.clearInterval(liveTimerRef.current);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported in this browser. Please use text instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!aliveRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      const bars: number[] = [];
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      const dataArray = new Uint8Array(analyser.frequencyBinCount);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => {});
        if (discardRef.current) {
          // The user cancelled while recording: drop the audio and go back to the start.
          discardRef.current = false;
          chunksRef.current = [];
          setSeconds(0);
          setStatus('idle');
          return;
        }
        const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
        const url = URL.createObjectURL(blob);
        setAudioBlob(blob);
        setPreviewUrl(url);
        setWaveform(bars.length > 0 ? bars.slice(0, 28) : Array.from({ length: 24 }, () => 35));
        setStatus('preview');
      };

      recorder.start(250);
      setPaused(false);
      setSeconds(0);
      setStatus('recording');

      // Live level meter for the recording screen (display only; the saved waveform logic below is unchanged).
      liveTimerRef.current = window.setInterval(() => {
        if (isPaused()) return;
        analyser.getByteFrequencyData(dataArray);
        const level = Math.round((Array.from(dataArray).reduce((a, v) => a + v, 0) / Math.max(1, dataArray.length) / 255) * 100);
        setLiveBars((prev) => [...prev.slice(1), Math.max(8, Math.min(100, level + 12))]);
      }, 120);

      timerRef.current = window.setInterval(() => {
        if (isPaused()) return;
        analyser.getByteFrequencyData(dataArray);
        const avg = Math.round(
          (Array.from(dataArray).reduce((acc, v) => acc + v, 0) / Math.max(1, dataArray.length) / 255) * 100
        );
        if (bars.length < 28) bars.push(Math.max(18, Math.min(100, avg + 20)));
        setSeconds((s) => {
          if (s >= 179) {
            stopRecording();
            return 180;
          }
          return s + 1;
        });
      }, 1000);
    } catch (err: any) {
      setError(
        err?.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Enable microphone access to record voice.'
          : 'Could not access microphone.'
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (liveTimerRef.current) {
      window.clearInterval(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelWhileRecording = () => {
    discardRef.current = true;
    stopRecording();
    setLiveBars(Array.from({ length: 36 }, () => 8));
    onCancel?.();
  };

  const resetRecording = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setAudioBlob(null);
    setPreviewUrl(null);
    setIsPlaying(false);
    setSeconds(0);
    setWaveform([]);
    setStatus('idle');
    onCancel?.();
  };

  const togglePreviewPlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleUpload = async () => {
    if (!audioBlob || seconds < 1) return;
    if (audioBlob.size > 15 * 1024 * 1024) {
      setError('Voice recording exceeds the 15 MB limit.');
      return;
    }
    if (onSend) {
      onSend(audioBlob, Math.max(1, seconds), waveform.length ? waveform : Array.from({ length: 20 }, () => 40));
      resetRecording();
      return;
    }
    setStatus('uploading');
    setError(null);
    try {
      const ext = audioBlob.type.includes('mp4') ? 'm4a' : audioBlob.type.includes('ogg') ? 'ogg' : 'webm';
      const path = `${storagePrefix}/${uid}/voice_${Date.now()}.${ext}`;
      const audioUrl = await uploadMediaWithProgress(path, audioBlob, setProgress, audioBlob.type || 'audio/webm');
      await onUploaded({
        audioUrl,
        durationSeconds: Math.max(1, seconds),
        waveform: waveform.length ? waveform : Array.from({ length: 20 }, () => 40),
      });
      resetRecording();
    } catch (err: any) {
      setError(err?.message || 'Failed to upload voice recording.');
      setStatus('preview');
    }
  };

  const aliveRef = useRef(true);
  const sendNowRef = useRef(false);
  useEffect(() => {
    aliveRef.current = true;
    const t = autoStart ? window.setTimeout(startRecording, 0) : 0;
    return () => {
      aliveRef.current = false;
      window.clearTimeout(t);
    };
  }, []);
  useEffect(() => {
    if (status !== 'preview' || !audioBlob || !sendNowRef.current) return;
    sendNowRef.current = false;
    void handleUpload();
  }, [status, audioBlob]);

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const ringBtn = 'relative h-16 w-16 rounded-full bg-brand-solid text-white flex items-center justify-center shadow-lg shadow-brand/30 hover:bg-brand-solid-hover active:scale-95 transition';

  return (
    <div className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-sm">
      {error && (
        <p className="text-xs text-red-600 dark:text-red-400 text-center">{error}</p>
      )}

      {status === 'idle' && autoStart && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} aria-label="Close voice recorder" className="h-10 w-10 shrink-0 rounded-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center">
            <X className="w-4 h-4" />
          </button>
          <span className="flex-1 text-xs text-neutral-500" role="status">{error ? 'Microphone unavailable. Allow it in your browser settings, then retry.' : 'Starting microphone…'}</span>
          <button type="button" onClick={startRecording} aria-label="Start recording" className="h-10 w-10 shrink-0 rounded-full bg-brand-solid text-white flex items-center justify-center">
            <Mic className="w-4 h-4" />
          </button>
        </div>
      )}

      {status === 'idle' && !autoStart && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel voice message"
            disabled={!onCancel}
            className="h-10 w-10 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center disabled:opacity-0"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex flex-col items-center gap-1.5">
            <span className="relative inline-flex">
              <span className="absolute -inset-2 rounded-full bg-brand/10" aria-hidden="true" />
              <button type="button" onClick={startRecording} aria-label="Tap to record" className={ringBtn}>
                <Mic className="w-7 h-7" />
              </button>
            </span>
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">Tap to Record</span>
            <span className="text-[10px] text-neutral-400">Microphone permission is requested only when you tap</span>
          </div>
          <span className="h-10 w-10" aria-hidden="true" />
        </div>
      )}

      {status === 'recording' && (
        <div className="bana-voice-bar flex items-center gap-2 min-w-0 rounded-full p-1.5 text-white">
          <button type="button" onClick={cancelWhileRecording} aria-label="Discard recording" className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-neutral-100 dark:bg-neutral-800">
            <Trash2 className="w-4 h-4" />
          </button>
          <span className={`h-2 w-2 shrink-0 rounded-full bg-red-600 ${paused ? '' : 'animate-pulse'}`} aria-hidden="true" />
          <span className="text-xs font-mono tabular-nums font-semibold">{fmt(seconds)}</span>
          <div className="flex-1 min-w-0 flex items-center justify-end gap-[2px] h-9 overflow-hidden" aria-hidden="true">
            {liveBars.map((v, i) => (
              <span key={i} className="w-[3px] shrink-0 rounded-full bg-brand-solid" style={{ height: `${v}%` }} />
            ))}
          </div>
          <button type="button" onClick={togglePause} aria-label={paused ? 'Resume recording' : 'Pause recording'} className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-neutral-100 dark:bg-neutral-800">
            {paused ? <Mic className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
          </button>
          <button type="button" onClick={stopRecording} aria-label="Finish and review" className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center bg-brand-solid text-white">
            <Check className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => { sendNowRef.current = true; stopRecording(); }} aria-label="Send voice message" className="h-10 w-10 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center">
            <Send className="w-4 h-4" />
          </button>
        </div>
      )}

      {(status === 'preview' || status === 'uploading') && previewUrl && (
        <div className="space-y-3">
          <audio
            ref={audioRef}
            src={previewUrl}
            onEnded={() => setIsPlaying(false)}
            className="hidden"
          />
          <div className="flex items-center gap-3 rounded-2xl bg-[#EEF2F8] dark:bg-neutral-800 px-3 py-2">
            <button
              type="button"
              onClick={togglePreviewPlay}
              disabled={status === 'uploading'}
              aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              className="h-10 w-10 rounded-full bg-brand-solid text-white flex items-center justify-center shrink-0"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <div className="flex-1 flex items-center gap-[3px] h-9">
              {(waveform.length ? waveform : [30, 55, 45, 70, 50, 80, 40, 60, 35, 75, 50, 40]).map((bar, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-full bg-brand/80 dark:bg-blue-400/80"
                  style={{ height: `${Math.max(18, bar)}%` }}
                />
              ))}
            </div>

            <span className="text-xs font-mono tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
              {fmt(seconds)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={resetRecording}
              disabled={status === 'uploading'}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:text-red-600"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={status === 'uploading'}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-brand-solid text-white text-xs font-semibold hover:bg-brand-solid-hover disabled:opacity-60"
            >
              {status === 'uploading' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Uploading {progress}%
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  {submitLabel}
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface VoicePlayerProps {
  audioUrl: string;
  durationSeconds: number;
  waveform?: number[];
  canDelete?: boolean;
  onDelete?: () => void;
  onReport?: () => void;
  /** Inside a chat bubble: 'mine' = sent (BANA Blue bubble, white controls), 'theirs' = received (soft gray bubble). Omit for a standalone player. */
  inBubble?: 'mine' | 'theirs';
}

export function VoicePlayer({
  audioUrl,
  durationSeconds,
  waveform = [35, 65, 45, 80, 55, 70, 40, 85, 60, 50, 75, 45, 65, 35, 55, 70],
  canDelete,
  onDelete,
  onReport,
  inBubble,
}: VoicePlayerProps) {
  const mine = inBubble === 'mine';
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const toggle = () => {
    if (!audioRef.current) return;
    if (playing) {
      audioRef.current.pause();
      setPlaying(false);
    } else {
      audioRef.current.playbackRate = playbackRate;
      audioRef.current.play().catch(() => {});
      setPlaying(true);
    }
  };

  const cycleSpeed = () => {
    const nextRate: 1 | 1.5 | 2 = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const seekToBar = (barIndex: number, totalBars: number) => {
    if (!audioRef.current || totalBars <= 0) return;
    const total = audioRef.current.duration && Number.isFinite(audioRef.current.duration)
      ? audioRef.current.duration
      : durationSeconds;
    if (total <= 0) return;
    const target = ((barIndex + 0.5) / totalBars) * total;
    audioRef.current.currentTime = target;
    setCurrentTime(target);
  };

  const bars = waveform.slice(0, 24);
  const progressRatio = durationSeconds > 0 ? Math.min(1, currentTime / durationSeconds) : 0;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div
      className={`flex items-center gap-2.5 ${
        inBubble ? 'w-56 max-w-full min-w-0' : 'rounded-2xl px-2.5 py-2 bg-[#EEF2F8] dark:bg-neutral-900/70'
      } ${mine ? 'text-white' : 'text-neutral-900 dark:text-neutral-100'}`}
    >
      <audio
        ref={audioRef}
        src={audioUrl}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        className="hidden"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause voice audio' : 'Play voice audio'}
        className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          mine ? 'bg-white text-brand hover:bg-blue-50' : 'bg-brand-solid text-white hover:bg-brand-solid-hover'
        }`}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex-1 flex items-center gap-0.5 h-7 min-w-0 relative" role="group" aria-label="Voice playback progress" aria-valuenow={Math.round(progressRatio * 100)} aria-valuemin={0} aria-valuemax={100}>
        <input type="range" min={0} max={durationSeconds || 1} step={0.1} value={currentTime} aria-label="Seek voice message"
          className="absolute inset-0 z-10 w-full opacity-0 cursor-pointer"
          onChange={(e) => {
            const t = Number(e.target.value);
            if (audioRef.current) audioRef.current.currentTime = t;
            setCurrentTime(t);
          }} />
        {bars.map((val, idx) => {
          const active = idx / Math.max(1, bars.length) <= progressRatio;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => seekToBar(idx, bars.length)}
              aria-label={`Seek to ${Math.round(((idx + 1) / Math.max(1, bars.length)) * 100)}%`}
              className={`flex-1 rounded-full transition-colors cursor-pointer ${
                mine
                  ? active
                    ? 'bg-white'
                    : 'bg-white/40'
                  : active
                  ? 'bg-brand-solid dark:bg-blue-400'
                  : 'bg-neutral-300 dark:bg-neutral-700'
              }`}
              style={{ height: `${Math.max(20, Math.min(100, val))}%` }}
            />
          );
        })}
      </div>

      <Mic className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
      <span className={`text-[11px] font-mono tabular-nums shrink-0 ${mine ? 'text-white/90' : 'text-neutral-600 dark:text-neutral-400'}`}>
        {playing ? fmt(currentTime) : fmt(durationSeconds)}
      </span>

      <button
        type="button"
        onClick={cycleSpeed}
        title="Change voice playback speed"
        aria-label={`Playback speed ${playbackRate}x`}
        className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${mine ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300 dark:hover:bg-neutral-700'} shrink-0`}
      >
        {playbackRate}x
      </button>

      {canDelete && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          title="Delete voice recording"
          className="p-1.5 text-neutral-400 hover:text-red-600 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
      {!canDelete && onReport && (
        <button
          type="button"
          onClick={onReport}
          title="Report inappropriate audio"
          className="p-1.5 text-neutral-400 hover:text-amber-600 transition-colors"
        >
          <Flag className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
