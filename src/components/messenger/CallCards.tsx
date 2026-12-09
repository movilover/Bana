import React, { useEffect, useState } from 'react';
import { Phone, PhoneMissed, PhoneOff, PhoneOutgoing, Video } from 'lucide-react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useCall } from '@/src/contexts/CallContext';
import type { CallRecord } from '@/src/types/calling';

/**
 * Call history inside a chat.
 *
 * Every call already has ONE document in `calls` (written by the existing calling system, with real status, real
 * timestamps and the real measured duration). Both people in the call can read it, so showing that document in the
 * conversation gives both users the same entry, never a duplicate, and it survives refresh / re-login / other
 * devices because it is simply stored data. No extra message documents are created and no schema changes are needed.
 */

export function callCreatedMs(c: Pick<CallRecord, 'createdAt' | 'expiresAtMs'>): number {
  const v: any = c.createdAt;
  if (v?.toMillis) return v.toMillis();
  if (typeof v?.seconds === 'number') return v.seconds * 1000;
  return Date.now();
}

/** Live calls of one 1-to-1 conversation that involve `uid`, oldest first. */
export function useConversationCalls(conversationId: string | null, uid: string | null | undefined): CallRecord[] {
  const [calls, setCalls] = useState<CallRecord[]>([]);

  useEffect(() => {
    setCalls([]);
    if (!conversationId || !uid) return;
    const byId = new Map<string, CallRecord>();
    const publish = () => {
      const list = Array.from(byId.values())
        .filter((c) => !(Array.isArray(c.hiddenBy) && c.hiddenBy.includes(uid)))
        .sort((a, b) => callCreatedMs(a) - callCreatedMs(b));
      setCalls(list);
    };
    const listen = (field: 'callerId' | 'calleeId') =>
      onSnapshot(
        query(collection(db, 'calls'), where(field, '==', uid), where('conversationId', '==', conversationId), limit(100)),
        (snap) => {
          snap.docChanges().forEach((ch) => {
            if (ch.type === 'removed') byId.delete(ch.doc.id);
            else byId.set(ch.doc.id, { id: ch.doc.id, ...(ch.doc.data() as Omit<CallRecord, 'id'>) });
          });
          publish();
        },
        () => {
          /* not readable: the chat simply shows no call cards */
        }
      );
    const u1 = listen('callerId');
    const u2 = listen('calleeId');
    return () => {
      u1();
      u2();
    };
  }, [conversationId, uid]);

  return calls;
}

export function formatCallDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s} sec`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h} hr ${m} min`;
  return r ? `${m} min ${r} sec` : `${m} min`;
}

interface CardView {
  title: string;
  detail?: string;
  tone: 'ok' | 'missed' | 'neutral';
  icon: 'phone' | 'video' | 'missed' | 'outgoing' | 'off';
  action: 'Call back' | 'Call again';
}

/** Turns the stored call state into what the chat should say, from the point of view of `uid`. */
export function describeCall(call: CallRecord, uid: string): CardView | null {
  const outgoing = call.callerId === uid;
  const kind = call.callType === 'video' ? 'video' : 'audio';
  const Kind = kind === 'video' ? 'Video' : 'Audio';
  const reason = call.endReason || '';

  switch (call.status) {
    case 'ended': {
      const dur = Number(call.durationSeconds || 0);
      return {
        title: `${Kind} call`,
        detail: dur > 0 ? formatCallDuration(dur) : 'Call ended',
        tone: 'ok',
        icon: kind === 'video' ? 'video' : 'phone',
        action: 'Call again',
      };
    }
    case 'missed':
      if (outgoing) {
        return reason === 'cancelled_by_caller'
          ? { title: `Cancelled ${kind} call`, tone: 'neutral', icon: 'outgoing', action: 'Call again' }
          : { title: `${Kind} call · No answer`, tone: 'neutral', icon: 'outgoing', action: 'Call again' };
      }
      return { title: `Missed ${kind} call`, tone: 'missed', icon: kind === 'video' ? 'video' : 'missed', action: 'Call back' };
    case 'rejected':
      if (outgoing) {
        return reason === 'busy'
          ? { title: `${Kind} call · Line busy`, tone: 'neutral', icon: 'off', action: 'Call again' }
          : { title: `${Kind} call declined`, tone: 'neutral', icon: 'off', action: 'Call again' };
      }
      return { title: `You declined the ${kind} call`, tone: 'neutral', icon: 'off', action: 'Call back' };
    case 'failed':
      return { title: `${Kind} call failed`, detail: 'Could not connect', tone: 'neutral', icon: 'off', action: 'Call again' };
    default:
      return null; // still ringing / connecting / in progress: it appears here once it finishes
  }
}

export function CallHistoryCard({ call, uid }: { call: CallRecord; uid: string }) {
  const { startCall } = useCall();
  const view = describeCall(call, uid);
  if (!view) return null;

  const outgoing = call.callerId === uid;
  const peer = outgoing
    ? { uid: call.calleeId, displayName: call.calleeName, avatarUrl: call.calleeAvatar }
    : { uid: call.callerId, displayName: call.callerName, avatarUrl: call.callerAvatar };
  const time = new Date(callCreatedMs(call)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const missed = view.tone === 'missed';

  const Icon =
    view.icon === 'video' ? Video : view.icon === 'missed' ? PhoneMissed : view.icon === 'outgoing' ? PhoneOutgoing : view.icon === 'off' ? PhoneOff : Phone;

  return (
    <div className={`flex ${outgoing ? 'justify-end' : 'justify-start'}`} data-testid="call-history-card" data-call-id={call.id}>
      <div className="w-[min(82%,300px)] rounded-2xl bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 px-3.5 py-3">
        <div className="flex items-center gap-3">
          <span
            className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center ${
              missed ? 'bg-[#F02849]/15 text-[#F02849]' : 'bg-neutral-200 dark:bg-neutral-700 text-neutral-700 dark:text-neutral-200'
            }`}
          >
            <Icon className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className={`text-[15px] font-semibold leading-tight ${missed ? 'text-[#F02849]' : ''}`}>{view.title}</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
              {view.detail ? `${view.detail} · ` : ''}
              {time}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            void startCall({
              conversationId: call.conversationId,
              callType: call.callType,
              callee: peer,
            })
          }
          className="mt-3 w-full h-9 rounded-full bg-white dark:bg-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-600 text-sm font-semibold text-brand dark:text-white transition-colors"
        >
          {view.action}
        </button>
      </div>
    </div>
  );
}
