import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, X, Flag, Loader2 } from 'lucide-react';
import { uploadMediaWithProgress } from '@/src/lib/mediaUtils';

interface VoiceRecorderProps {
  uid: string;
  storagePrefix: string;
  onUploaded: (payload: { audioUrl: string; durationSeconds: number; waveform: number[] }) => Promise<void> | void;
  onCancel?: () => void;
  submitLabel?: string;
}

export function VoiceRecorder({
  uid,
  storagePrefix,
  onUploaded,
  onCancel,
  submitLabel = 'Post Voice',
}: VoiceRecorderProps) {
  const [status, setStatus] = useState<'idle' | 'recording' | 'preview' | 'uploading'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [liveLevels, setLiveLevels] = useState<number[]>(() => Array.from({ length: 32 }, () => 12));
  const liveTimerRef = useRef<number | null>(null);
  const discardAfterStopRef = useRef(false);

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
        if (liveTimerRef.current) {
          window.clearInterval(liveTimerRef.current);
          liveTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        audioCtx.close().catch(() => {});
        if (discardAfterStopRef.current) {
          // User cancelled while recording: drop the audio and return to idle (same exit as the existing Cancel).
          discardAfterStopRef.current = false;
          chunksRef.current = [];
          setSeconds(0);
          setStatus('idle');
          onCancel?.();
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
      setSeconds(0);
      setStatus('recording');

      // Visual only: sample the same analyser ~8x/second to animate the live waveform.
      const liveData = new Uint8Array(analyser.frequencyBinCount);
      liveTimerRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(liveData);
        const level = Math.round((liveData.reduce((a, v) => a + v, 0) / Math.max(1, liveData.length) / 255) * 100);
        setLiveLevels((prev) => [...prev.slice(1), Math.max(10, Math.min(100, level * 1.6 + 10))]);
      }, 120);

      timerRef.current = window.setInterval(() => {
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
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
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

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="relative rounded-3xl border border-[#E4E9F1] dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-[0_6px_24px_rgba(23,32,51,0.08)] p-4 space-y-3">
      {error && (
        <p className="text-xs text-red-600 dark:text-red-400 rounded-xl bg-red-50 dark:bg-red-950/30 px-3 py-2">{error}</p>
      )}

      {status === 'idle' && (
        <div className="flex flex-col items-center gap-3 py-1">
          <button
            type="button"
            onClick={startRecording}
            aria-label="Start voice recording"
            className="relative h-16 w-16 rounded-full bg-gradient-to-br from-[#2F86FF] to-[#0866FF] text-white flex items-center justify-center shadow-[0_8px_22px_rgba(8,102,255,0.4)] hover:brightness-110"
          >
            <Mic className="w-7 h-7" />
          </button>
          <span className="text-sm font-semibold text-[#172033] dark:text-white">Tap to Record</span>
          <span className="text-[11px] text-[#778195] text-center">
            Mic permission is requested only when you tap Record
          </span>
          {onCancel && (
            <button type="button" onClick={onCancel} aria-label="Close voice recorder" className="absolute right-3 top-3 p-1.5 rounded-full text-[#778195] hover:bg-[#F3F6FA] dark:hover:bg-neutral-800">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {status === 'recording' && (
        <div className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-red-600">
            <span className="bana-rec-dot inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
            Recording
          </div>
          <div className="relative h-20 w-20 flex items-center justify-center">
            <span className="bana-pulse-ring absolute inset-0 rounded-full bg-brand/30" />
            <span className="bana-pulse-ring absolute inset-0 rounded-full bg-brand/20" style={{ animationDelay: '0.6s' }} />
            <span className="relative h-16 w-16 rounded-full bg-gradient-to-br from-[#2F86FF] to-[#0866FF] text-white flex items-center justify-center shadow-[0_8px_22px_rgba(8,102,255,0.4)]">
              <Mic className="w-7 h-7" />
            </span>
          </div>
          <span className="text-lg font-mono font-semibold tabular-nums text-[#172033] dark:text-white">
            {fmt(seconds)} <span className="text-xs text-[#778195] font-normal">/ 3:00</span>
          </span>
          <div className="flex items-center justify-center gap-[3px] h-10 w-full" aria-hidden="true">
            {liveLevels.map((lv, i) => (
              <span
                key={i}
                className="w-[3px] rounded-full bg-brand/85 dark:bg-blue-400/90 transition-[height] duration-100"
                style={{ height: `${lv}%` }}
              />
            ))}
          </div>
          <div className="flex items-center justify-between w-full pt-1">
            <button
              type="button"
              onClick={() => {
                // Cancel while recording: stop capture, then discard through the existing reset flow.
                discardAfterStopRef.current = true;
                stopRecording();
              }}
              aria-label="Cancel recording"
              className="h-11 w-11 rounded-full bg-[#F3F6FA] dark:bg-neutral-800 text-[#172033] dark:text-white flex items-center justify-center hover:bg-red-50 hover:text-red-600"
            >
              <X className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={stopRecording}
              aria-label="Stop recording"
              className="h-11 px-5 rounded-full bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-700 shadow-[0_6px_16px_rgba(220,38,38,0.35)]"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          </div>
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
          <div className="flex items-center gap-3 rounded-2xl bg-[#F3F6FA] dark:bg-neutral-800/70 px-3 py-2.5">
            <button
              type="button"
              onClick={togglePreviewPlay}
              disabled={status === 'uploading'}
              aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
              className="h-10 w-10 rounded-full bg-brand text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(8,102,255,0.35)]"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <div className="flex-1 flex items-center gap-[3px] h-9">
              {(waveform.length ? waveform : [30, 55, 45, 70, 50, 80, 40, 60, 35, 75, 50, 40]).map((bar, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-full bg-brand/85 dark:bg-blue-400/85"
                  style={{ height: `${Math.max(18, bar)}%` }}
                />
              ))}
            </div>

            <span className="text-xs font-mono tabular-nums text-[#778195] shrink-0">
              {fmt(seconds)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={resetRecording}
              disabled={status === 'uploading'}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-[#F3F6FA] dark:bg-neutral-800 text-xs font-semibold text-[#172033] dark:text-neutral-200 hover:text-red-600"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={handleUpload}
              disabled={status === 'uploading'}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full bg-gradient-to-br from-[#2F86FF] to-[#0866FF] text-white text-xs font-semibold shadow-[0_6px_16px_rgba(8,102,255,0.35)] hover:brightness-110 disabled:opacity-60"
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
  /** Visual tone only: 'mine' = sent bubble (white-on-blue), 'theirs' = received. Default keeps the neutral look. */
  tone?: 'mine' | 'theirs' | 'neutral';
}

export function VoicePlayer({
  audioUrl,
  durationSeconds,
  waveform = [35, 65, 45, 80, 55, 70, 40, 85, 60, 50, 75, 45, 65, 35, 55, 70],
  canDelete,
  onDelete,
  onReport,
  tone = 'neutral',
}: VoicePlayerProps) {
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

  const mine = tone === 'mine';
  const bars = waveform.slice(0, 24);
  const progressRatio = durationSeconds > 0 ? Math.min(1, currentTime / durationSeconds) : 0;
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  return (
    <div
      className={`flex items-center gap-2.5 rounded-2xl px-2.5 py-2 min-w-[210px] ${
        mine
          ? 'text-white'
          : 'border border-[#E4E9F1] dark:border-neutral-800 bg-[#F3F6FA] dark:bg-neutral-900/70 text-[#172033] dark:text-neutral-100'
      }`}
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
        className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          mine ? 'bg-white text-brand hover:bg-white/90' : 'bg-brand text-white hover:bg-brand-hover shadow-[0_4px_12px_rgba(8,102,255,0.3)]'
        }`}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex-1 flex items-center gap-0.5 h-7 min-w-[90px]" role="slider" aria-label="Voice playback progress" aria-valuenow={Math.round(progressRatio * 100)} aria-valuemin={0} aria-valuemax={100}>
        {bars.map((val, idx) => {
          const active = idx / Math.max(1, bars.length) <= progressRatio;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => seekToBar(idx, bars.length)}
              aria-label={`Seek to ${Math.round(((idx + 1) / Math.max(1, bars.length)) * 100)}%`}
              className={`flex-1 min-w-[2px] rounded-full transition-colors cursor-pointer ${
                mine
                  ? active
                    ? 'bg-white'
                    : 'bg-white/45'
                  : active
                  ? 'bg-brand dark:bg-blue-400'
                  : 'bg-[#BFD0EA] dark:bg-neutral-700'
              }`}
              style={{ height: `${Math.max(20, Math.min(100, val))}%` }}
            />
          );
        })}
      </div>

      <span className={`text-[11px] font-mono tabular-nums shrink-0 ${mine ? 'text-white/90' : 'text-[#778195]'}`}>
        {playing ? fmt(currentTime) : fmt(durationSeconds)}
      </span>

      <button
        type="button"
        onClick={cycleSpeed}
        title="Change voice playback speed"
        aria-label={`Playback speed ${playbackRate}x`}
        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold shrink-0 ${
          mine ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-white dark:bg-neutral-800 text-[#778195] border border-[#E4E9F1] dark:border-neutral-700 hover:text-brand'
        }`}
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
