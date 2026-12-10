import React, { useEffect, useRef, useState } from 'react';
import {
  Crown,
  Mic,
  MicOff,
  MonitorUp,
  Phone,
  PhoneForwarded,
  BellOff,
  PhoneMissed,
  PhoneOff,
  SwitchCamera,
  UserMinus,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useCall } from '@/src/contexts/CallContext';
import { Avatar } from '@/src/components/common/Avatar';
import { formatDurationClock } from '@/src/lib/videoUtils';

function RemotePeerTile({
  name,
  avatarUrl,
  stream,
  isSpeaker,
  micMuted,
  camOff,
  screenSharing,
  isHost,
  canModerate,
  onMute,
  onKick,
}: {
  name: string;
  avatarUrl?: string;
  stream?: MediaStream | null;
  isSpeaker: boolean;
  micMuted: boolean;
  camOff: boolean;
  screenSharing: boolean;
  isHost: boolean;
  canModerate: boolean;
  onMute: () => void;
  onKick: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream || null;
    if (audioRef.current) audioRef.current.srcObject = stream || null;
  }, [stream]);

  const hasVideoTrack = Boolean(stream && stream.getVideoTracks().length > 0 && (!camOff || screenSharing));

  return (
    <div
      className={`relative aspect-video rounded-xl overflow-hidden bg-neutral-900 border transition-colors ${
        isSpeaker ? 'border-emerald-400 ring-2 ring-emerald-400/30' : 'border-neutral-800'
      }`}
    >
      {hasVideoTrack ? (
        <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2">
          <Avatar src={avatarUrl} name={name} size="lg" />
          <audio ref={audioRef} autoPlay />
        </div>
      )}

      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-[11px] text-white truncate">
          {isHost && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
          <span className="truncate">{name}</span>
          {screenSharing && <span className="text-emerald-400 font-semibold">· Screen</span>}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {micMuted && (
            <span className="p-1 rounded-full bg-amber-600/90 text-white" title="Muted">
              <MicOff className="w-3 h-3" />
            </span>
          )}
          {canModerate && (
            <>
              <button
                type="button"
                onClick={onMute}
                title="Host Mute Participant"
                className="p-1 rounded-full bg-black/70 hover:bg-amber-600 text-white"
              >
                <MicOff className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onKick}
                title="Host Remove Participant"
                className="p-1 rounded-full bg-black/70 hover:bg-red-600 text-white"
              >
                <UserMinus className="w-3 h-3" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Round call control: small, calm, with a label underneath. */
function CallButton({
  label,
  onClick,
  children,
  active = false,
  tone = 'glass',
  size = 'md',
  ariaLabel,
  title,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  tone?: 'glass' | 'danger' | 'success';
  size?: 'md' | 'lg';
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
}) {
  const dim = size === 'lg' ? 'h-[68px] w-[68px]' : 'h-14 w-14';
  const color =
    tone === 'danger'
      ? 'bg-[#F02849] hover:bg-[#d91f40] text-white shadow-[0_8px_24px_rgba(240,40,73,0.45)]'
      : tone === 'success'
      ? 'bg-[#31A24C] hover:bg-[#2a8c41] text-white shadow-[0_8px_24px_rgba(49,162,76,0.45)]'
      : active
      ? 'bg-white text-neutral-900'
      : 'bg-white/15 hover:bg-white/25 text-white backdrop-blur';
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel || label}
        title={title || label}
        className={`${dim} rounded-full flex items-center justify-center transition-colors active:scale-95 disabled:opacity-40 ${color}`}
      >
        {children}
      </button>
      <span className="text-xs font-medium text-white/80">{label}</span>
    </div>
  );
}

/** Messenger-style dark gradient with a blurred copy of the profile picture. */
function CallBackdrop({ avatar }: { avatar?: string }) {
  return (
    <>
      <div
        className="absolute inset-0"
        style={{ background: 'radial-gradient(90% 55% at 50% 28%, #0b3fae 0%, #062468 45%, #02103a 100%)' }}
        aria-hidden="true"
      />
    </>
  );
}

/** Large round profile picture; soft ripples while the call is still ringing. */
function CallAvatar({ src, name, ringing, size = 'lg' }: { src?: string; name: string; ringing: boolean; size?: 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'h-40 w-40' : 'h-28 w-28';
  return (
    <div className={`relative ${dim} flex items-center justify-center`}>
      {ringing &&
        [0, 0.8, 1.6].map((delay) => (
          <span
            key={delay}
            aria-hidden="true"
            className="bana-call-ring absolute inset-0 rounded-full border-2 border-sky-300/40"
            style={{ animation: `bana-call-ripple 2.4s ease-out ${delay}s infinite` }}
          />
        ))}
      <div
        className="bana-call-avatar relative h-full w-full rounded-full ring-[5px] ring-sky-400/90 shadow-[0_0_48px_rgba(56,152,255,0.5)] overflow-hidden"
        style={ringing ? { animation: 'bana-call-breathe 2.4s ease-in-out infinite' } : undefined}
      >
        <Avatar src={src} name={name} size="xl" className="h-full! w-full!" />
      </div>
    </div>
  );
}

const canShareScreen = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof (navigator.mediaDevices as any).getDisplayMedia === 'function';

export function GlobalCallOverlay() {
  const { firebaseUser, profile } = useAuth();
  const {
    activeProviderId,
    activeCall,
    incomingCall,
    waitingCall,
    activeGroupCall,
    incomingGroupInvite,
    groupParticipants,
    activeSpeakerUid,
    callError,
    callDurationSeconds,
    micMuted,
    camOff,
    isScreenSharing,
    audioOutputs,
    selectedOutputId,
    localStream,
    remoteStream,
    remoteStreams,
    turnConfigured,
    networkQuality,
    acceptIncomingCall,
    rejectIncomingCall,
    acceptWaitingCall,
    rejectWaitingCall,
    endActiveCall,
    joinGroupCall,
    declineGroupInvite,
    leaveGroupCall,
    endGroupCallForAll,
    muteGroupParticipant,
    kickGroupParticipant,
    toggleMic,
    toggleCam,
    flipCamera,
    toggleScreenShare,
    selectAudioOutput,
    clearCallError,
    silenceRingtone,
  } = useCall();

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [showParticipantsDrawer, setShowParticipantsDrawer] = useState(false);

  // Incoming ring that vanished without the user accepting or declining = the caller cancelled (or it timed out).
  const [cancelledNotice, setCancelledNotice] = useState<{ name: string; type: 'audio' | 'video' } | null>(null);
  const lastIncomingRef = useRef<typeof incomingCall>(null);
  const userRespondedRef = useRef(false);
  const [ringSilenced, setRingSilenced] = useState(false);
  useEffect(() => {
    if (!incomingCall) setRingSilenced(false);
  }, [incomingCall]);
  const activeCallSeenRef = useRef(false);
  activeCallSeenRef.current = Boolean(activeCall);
  useEffect(() => {
    const prev = lastIncomingRef.current;
    lastIncomingRef.current = incomingCall;
    if (incomingCall) {
      userRespondedRef.current = false;
      return;
    }
    if (!prev) return;
    const t = window.setTimeout(() => {
      if (userRespondedRef.current || activeCallSeenRef.current) return;
      setCancelledNotice({ name: prev.callerName, type: prev.callType });
    }, 450);
    return () => window.clearTimeout(t);
  }, [incomingCall]);
  useEffect(() => {
    if (!cancelledNotice) return;
    const t = window.setTimeout(() => setCancelledNotice(null), 4500);
    return () => window.clearTimeout(t);
  }, [cancelledNotice]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, activeCall?.id, activeGroupCall?.id]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, activeCall?.id]);

  useEffect(() => {
    if (!selectedOutputId) return;
    const targets: any[] = [remoteAudioRef.current, remoteVideoRef.current].filter(Boolean);
    targets.forEach((el) => {
      if (typeof el.setSinkId === 'function') {
        el.setSinkId(selectedOutputId).catch(() => {});
      }
    });
  }, [selectedOutputId]);

  if (!firebaseUser) return null;

  const peerName = activeCall
    ? activeCall.callerId === firebaseUser.uid
      ? activeCall.calleeName
      : activeCall.callerName
    : 'Call Diagnostics';

  const peerAvatar = activeCall
    ? activeCall.callerId === firebaseUser.uid
      ? activeCall.calleeAvatar
      : activeCall.callerAvatar
    : '';

  const isGroupHost = Boolean(activeGroupCall && activeGroupCall.hostId === firebaseUser.uid);

  const networkBadge = (() => {
    if (!networkQuality || networkQuality.level === 'unknown') {
      return {
        text: turnConfigured ? 'STUN + TURN' : 'WebRTC STUN',
        cls: 'text-neutral-300',
      };
    }
    const rttText = networkQuality.rttMs !== null ? ` · ${networkQuality.rttMs}ms` : '';
    if (networkQuality.level === 'poor') {
      return { text: `Poor${rttText}`, cls: 'text-rose-400' };
    }
    if (networkQuality.level === 'good') {
      return { text: `Good${rttText}`, cls: 'text-amber-300' };
    }
    return { text: `Excellent${rttText}`, cls: 'text-emerald-400' };
  })();

  const isVideoCall = activeCall?.callType === 'video' || isScreenSharing;
  const outgoing = Boolean(activeCall && activeCall.callerId === firebaseUser.uid);
  const connected = activeCall?.status === 'connected';
  const statusText = activeCall
    ? connected
      ? 'Connected'
      : activeCall.status === 'reconnecting'
      ? 'Reconnecting...'
      : activeCall.status === 'calling' && outgoing
      ? 'Calling...'
      : 'Connecting...'
    : 'Call ended';

  // Speaker: cycles through the real audio outputs the browser exposes (only offered when there is a choice).
  const cycleSpeaker = () => {
    const ids = ['', ...audioOutputs.map((d) => d.deviceId)];
    const at = Math.max(0, ids.indexOf(selectedOutputId));
    selectAudioOutput(ids[(at + 1) % ids.length]);
  };
  const speakerLabel = selectedOutputId
    ? audioOutputs.find((d) => d.deviceId === selectedOutputId)?.label || 'Speaker'
    : 'Default speaker';

  const controls = (activeCall || activeGroupCall) && (
    <div className="grid grid-cols-4 justify-items-center items-start gap-y-3 w-full max-w-sm mx-auto py-4">
      {activeCall?.callType === 'audio' && !activeGroupCall && (
        <CallButton label="Video" disabled onClick={() => {}} title="Switching to video during a call is not supported yet">
          <VideoOff className="w-5 h-5" />
        </CallButton>
      )}

      {(activeCall?.callType === 'video' || activeGroupCall?.callType === 'video') && (
        
          <CallButton label="Video" active={camOff} onClick={toggleCam} ariaLabel={camOff ? 'Turn camera on' : 'Turn camera off'}>
            {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </CallButton>
      )}

      <CallButton label={micMuted ? 'Unmute' : 'Mute'} active={micMuted} onClick={toggleMic} ariaLabel={micMuted ? 'Unmute microphone' : 'Mute microphone'}>
        {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
      </CallButton>

      {(
        <CallButton label="Speaker" disabled={audioOutputs.length < 2} onClick={cycleSpeaker} ariaLabel="Change audio output speaker" title={speakerLabel}>
          <Volume2 className="w-5 h-5" />
        </CallButton>
      )}

      {activeCall && !activeGroupCall && (
        <CallButton label="End Call" tone="danger" onClick={endActiveCall} ariaLabel="End call">
          <PhoneOff className="w-5 h-5" />
        </CallButton>
      )}

      {(activeCall?.callType === 'video' || activeGroupCall?.callType === 'video') && (
          <CallButton label="Flip" onClick={flipCamera} ariaLabel="Switch front or rear camera">
            <SwitchCamera className="w-5 h-5" />
          </CallButton>
      )}

      {canShareScreen() && (
        <CallButton
          label={isScreenSharing ? 'Stop' : 'Share'}
          active={isScreenSharing}
          onClick={toggleScreenShare}
          ariaLabel={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          title="Share browser tab, window, or screen"
        >
          <MonitorUp className="w-5 h-5" />
        </CallButton>
      )}
    </div>
  );

  return (
    <>
      {/* 0. The caller cancelled before we answered */}
      {cancelledNotice && !incomingCall && !activeCall && (
        <div role="status" className="fixed top-[max(1rem,env(safe-area-inset-top))] inset-x-4 z-[85] flex justify-center pointer-events-none">
          <div className="pointer-events-auto inline-flex items-center gap-2.5 rounded-2xl bg-neutral-900/95 text-white shadow-2xl border border-white/10 px-4 py-3 text-sm">
            <span className="h-8 w-8 rounded-full bg-[#F02849]/20 text-[#ff6b84] flex items-center justify-center">
              <PhoneMissed className="w-4 h-4" />
            </span>
            <span>
              <strong className="font-semibold">{cancelledNotice.name}</strong> cancelled the {cancelledNotice.type} call
            </span>
            <button type="button" onClick={() => setCancelledNotice(null)} className="ml-1 text-white/60 hover:text-white text-xs underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 1. Incoming 1-to-1 call: avatar, name, who is calling, Decline / Accept */}
      {incomingCall && !activeCall && !activeGroupCall && (
        <div role="dialog" aria-label="Incoming BANA Call" className="fixed inset-0 z-[80] overflow-hidden text-white">
          <CallBackdrop avatar={incomingCall.callerAvatar} />
          <div className="relative h-full flex flex-col items-center justify-between px-6 pt-[max(4rem,env(safe-area-inset-top))] pb-[max(3.5rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-col items-center gap-4 text-center">
              <p className="text-base font-medium text-white/80 truncate max-w-[80vw]">{incomingCall.callerName}</p>
              <CallAvatar src={incomingCall.callerAvatar} name={incomingCall.callerName} ringing />
              <p className="text-3xl font-bold truncate max-w-[85vw] mt-3">{incomingCall.callerName}</p>
              <p className="text-base text-white/75 animate-pulse">
                Incoming {incomingCall.callType === 'video' ? 'video' : 'voice'} call...
              </p>
            </div>

            <div className="flex items-start justify-center gap-7 sm:gap-10">
              <CallButton
                label="Decline"
                tone="danger"
                size="lg"
                onClick={() => {
                  userRespondedRef.current = true;
                  void rejectIncomingCall();
                }}
                ariaLabel="Decline call"
              >
                <PhoneOff className="w-7 h-7" />
              </CallButton>
              <CallButton
                label={ringSilenced ? 'Silenced' : 'Mute'}
                active={ringSilenced}
                size="lg"
                onClick={() => {
                  silenceRingtone();
                  setRingSilenced(true);
                }}
                ariaLabel="Silence the ringtone"
                title="Silence the ringtone (the call keeps ringing)"
              >
                <BellOff className="w-6 h-6" />
              </CallButton>
              <CallButton
                label="Accept"
                tone="success"
                size="lg"
                onClick={() => {
                  userRespondedRef.current = true;
                  void acceptIncomingCall();
                }}
                ariaLabel="Accept call"
              >
                {incomingCall.callType === 'video' ? <Video className="w-7 h-7" /> : <Phone className="w-7 h-7" />}
              </CallButton>
            </div>
          </div>
        </div>
      )}

      {/* 2. Incoming group call invite (compact card) */}
      {incomingGroupInvite && !activeCall && !activeGroupCall && (
        <div
          role="dialog"
          aria-label="Incoming Group Call"
          className="fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto z-[70] sm:w-92 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 shadow-2xl p-4 space-y-3"
        >
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-neutral-100 dark:bg-neutral-900 text-neutral-900 dark:text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-neutral-950 dark:text-white truncate">{incomingGroupInvite.conversationName}</p>
              <p className="text-xs text-neutral-500">
                {incomingGroupInvite.hostName} started a group {incomingGroupInvite.callType} call ({incomingGroupInvite.activeParticipantIds.length}/{incomingGroupInvite.maxParticipants})
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button type="button" onClick={declineGroupInvite} className="h-10 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-semibold">
              Ignore
            </button>
            <button
              type="button"
              onClick={() => joinGroupCall(incomingGroupInvite)}
              className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <Phone className="w-4 h-4" /> Join Call
            </button>
          </div>
        </div>
      )}

      {/* 3. Outgoing / connected call, group call, or a call notice */}
      {(activeCall || activeGroupCall || callError) && (
        <div role="dialog" aria-label="Active BANA WebRTC Call" className="fixed inset-0 z-[75] overflow-hidden text-white">
          {!activeGroupCall && !(isVideoCall && connected) && <CallBackdrop avatar={peerAvatar} />}
          {(activeGroupCall || (isVideoCall && connected)) && <div className="absolute inset-0 bg-[#080b13]" aria-hidden="true" />}

          <div className="relative h-full flex flex-col pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.75rem,env(safe-area-inset-bottom))] px-4">
            {/* Call waiting */}
            {waitingCall && (
              <div className="mb-2 rounded-xl border border-white/15 bg-white/10 backdrop-blur px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <PhoneForwarded className="w-4 h-4 text-white/80 shrink-0" />
                  <span className="truncate font-semibold">
                    Call waiting from {waitingCall.callerName} ({waitingCall.callType})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={rejectWaitingCall} className="px-2.5 py-1 rounded-lg bg-red-500 hover:bg-red-600 text-white font-semibold">
                    Decline (Busy)
                  </button>
                  <button type="button" onClick={acceptWaitingCall} className="px-2.5 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-semibold">
                    End & Accept
                  </button>
                </div>
              </div>
            )}

            {activeGroupCall ? (
              /* ── Group call: small header, participant grid, calm controls ── */
              <>
                <div className="flex items-center justify-between gap-2 pb-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-base truncate flex items-center gap-2">
                      <Users className="w-4 h-4 text-white/70 shrink-0" />
                      {activeGroupCall.conversationName}
                    </p>
                    <p className="text-xs text-white/60 capitalize">
                      Group {activeGroupCall.callType} · {groupParticipants.length}/{activeGroupCall.maxParticipants} active ·{' '}
                      <span className="font-mono tabular-nums text-emerald-400">{formatDurationClock(callDurationSeconds)}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowParticipantsDrawer((v) => !v)}
                      className="px-2.5 h-8 rounded-full bg-white/12 hover:bg-white/20 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Users className="w-3 h-3" />
                      {groupParticipants.length}
                    </button>
                    <span title={`Provider: ${activeProviderId}`} className={`hidden sm:inline-flex items-center gap-1 text-[10px] font-mono px-2.5 h-8 rounded-full bg-white/10 ${networkBadge.cls}`}>
                      <Wifi className="w-3 h-3" />
                      {networkBadge.text}
                    </span>
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto space-y-3">
                  <div className={`grid gap-2.5 ${groupParticipants.length <= 2 ? 'grid-cols-1 sm:grid-cols-2' : groupParticipants.length <= 4 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
                    <div
                      className={`relative aspect-video rounded-xl overflow-hidden bg-neutral-900 border ${
                        activeSpeakerUid === firebaseUser.uid ? 'border-emerald-400 ring-2 ring-emerald-400/30' : 'border-white/10'
                      }`}
                    >
                      {activeGroupCall.callType === 'video' || isScreenSharing ? (
                        <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2">
                          <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'You'} size="lg" />
                        </div>
                      )}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/70 text-[11px] text-white">
                          {isGroupHost && <Crown className="w-3 h-3 text-amber-400" />}
                          You {isScreenSharing ? '· Screen' : ''}
                        </span>
                        {micMuted && (
                          <span className="p-1 rounded-full bg-amber-600 text-white">
                            <MicOff className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </div>

                    {groupParticipants
                      .filter((p) => p.uid !== firebaseUser.uid)
                      .map((p) => (
                        <RemotePeerTile
                          key={p.uid}
                          name={p.displayName}
                          avatarUrl={p.avatarUrl}
                          stream={remoteStreams[p.uid]}
                          isSpeaker={activeSpeakerUid === p.uid}
                          micMuted={p.micMuted}
                          camOff={p.camOff}
                          screenSharing={p.screenSharing}
                          isHost={activeGroupCall.hostId === p.uid}
                          canModerate={isGroupHost}
                          onMute={() => muteGroupParticipant(p.uid)}
                          onKick={() => kickGroupParticipant(p.uid)}
                        />
                      ))}
                  </div>

                  {showParticipantsDrawer && (
                    <div className="rounded-xl border border-white/10 bg-white/8 p-3 space-y-2 text-xs max-h-40 overflow-y-auto">
                      <p className="font-semibold text-white/80">Participants & host controls</p>
                      {groupParticipants.map((p) => (
                        <div key={p.uid} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {p.displayName} {p.uid === activeGroupCall.hostId ? '(Host)' : ''}
                            {p.uid === firebaseUser.uid ? ' (You)' : ''}
                          </span>
                          {isGroupHost && p.uid !== firebaseUser.uid && (
                            <div className="flex items-center gap-1.5">
                              <button type="button" onClick={() => muteGroupParticipant(p.uid)} className="px-2 py-0.5 rounded bg-amber-600 text-white text-[11px]">
                                Mute
                              </button>
                              <button type="button" onClick={() => kickGroupParticipant(p.uid)} className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px]">
                                Remove
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : isVideoCall ? (
              /* ── 1-to-1 video: full-bleed remote video, small self-view, name + status on top ── */
              <>
                <div className="absolute inset-0 bg-black">
                  <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
                  {!remoteStream && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0a0e18]">
                      <CallAvatar src={peerAvatar} name={peerName} ringing={!connected} size="md" />
                      <p className="text-sm text-white/70">{connected ? 'Waiting for video...' : statusText}</p>
                    </div>
                  )}
                  <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />
                  <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />
                </div>
                <div className="relative text-center pt-1">
                  <p className="text-lg font-semibold truncate max-w-[70vw] mx-auto drop-shadow">{peerName}</p>
                  <p className="text-xs text-white/75 drop-shadow">
                    {connected ? <span className="font-mono tabular-nums">{formatDurationClock(callDurationSeconds)}</span> : statusText}
                  </p>
                </div>
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="absolute top-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] right-4 w-24 h-32 object-cover rounded-xl border border-white/25 bg-black shadow-lg"
                />
                <div className="flex-1" />
              </>
            ) : (
              /* ── 1-to-1 audio: big pulsing profile picture, name, status / timer ── */
              <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
                <CallAvatar src={peerAvatar} name={peerName} ringing={!connected} />
                <p className="text-3xl font-semibold truncate max-w-[85vw] mt-2">{peerName}</p>
                {connected ? (
                  <div className="space-y-0.5">
                    <p className="font-mono tabular-nums text-xl text-white/90">{formatDurationClock(callDurationSeconds)}</p>
                    <p className="text-xs text-emerald-400">Connected</p>
                  </div>
                ) : (
                  <p className="text-base text-white/70 animate-pulse">{statusText}</p>
                )}
                <audio ref={remoteAudioRef} autoPlay />
              </div>
            )}

            {callError && (
              <div className="relative mb-3 rounded-xl border border-amber-700/70 bg-amber-950/70 p-3 text-xs text-amber-200 flex items-start justify-between gap-2">
                <span>{callError}</span>
                {!activeCall && !activeGroupCall && (
                  <button type="button" onClick={clearCallError} className="text-amber-300 underline shrink-0">
                    Dismiss
                  </button>
                )}
              </div>
            )}

            {/* Controls: small round buttons, End Call in red */}
            <div className="relative flex flex-col items-center gap-6 pt-3">
              {controls}
              {activeGroupCall ? (
                <div className="flex items-start gap-5">
                  <CallButton label="Leave" tone="danger" size="lg" onClick={leaveGroupCall} ariaLabel="Leave group call">
                    <PhoneOff className="w-6 h-6" />
                  </CallButton>
                  {isGroupHost && (
                    <CallButton label="End room" onClick={endGroupCallForAll} ariaLabel="End the room for everyone">
                      <PhoneOff className="w-5 h-5" />
                    </CallButton>
                  )}
                </div>
              ) : !activeCall && (
                <CallButton
                  label={activeCall ? 'End Call' : 'Close'}
                  tone="danger"
                  size="lg"
                  onClick={activeCall ? endActiveCall : clearCallError}
                  ariaLabel={activeCall ? 'End call' : 'Close'}
                >
                  <PhoneOff className="w-6 h-6" />
                </CallButton>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
