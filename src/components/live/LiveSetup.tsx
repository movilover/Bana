import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Mic, MicOff, Radio, SwitchCamera } from 'lucide-react';

/** Camera preview only: BANA has no broadcast server yet, so Start Live stays disabled. */
export function LiveSetup({ onClose }: { onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing }, audio: true })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        streamRef.current = s;
        s.getAudioTracks().forEach((t) => (t.enabled = !muted));
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => setError('Camera or microphone is unavailable. Allow access in your browser settings and try again.'));
    if (!navigator.mediaDevices) setError('This browser cannot open the camera.');
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted(!muted);
  };
  const round = 'h-11 w-11 rounded-full bg-black/50 flex items-center justify-center';

  return (
    <div role="dialog" aria-label="Go Live" className="fixed inset-0 z-[90] bg-[#02103a] text-white">
      <video ref={videoRef} autoPlay playsInline muted className={`absolute inset-0 h-full w-full object-cover ${facing === 'user' ? '-scale-x-100' : ''}`} />
      <div className="relative h-full flex flex-col justify-between p-4 pb-8">
        <div className="flex justify-between">
          <button type="button" onClick={onClose} aria-label="Close" className={round}><ArrowLeft className="w-5 h-5" /></button>
          <div className="flex gap-2">
            <button type="button" onClick={toggleMic} aria-label={muted ? 'Unmute' : 'Mute'} className={round}>
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
            <button type="button" onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')} aria-label="Switch camera" className={round}>
              <SwitchCamera className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="text-center space-y-3">
          <h2 className="text-xl font-bold">Go Live</h2>
          <p className="text-sm bg-black/50 rounded-xl p-3">{error || 'Live broadcasting is not available yet. You can check your camera and microphone here.'}</p>
          <button type="button" disabled className="w-full h-12 rounded-full bg-brand-solid opacity-50 inline-flex items-center justify-center gap-2 font-semibold">
            <Radio className="w-5 h-5" /> Start Live
          </button>
        </div>
      </div>
    </div>
  );
}
