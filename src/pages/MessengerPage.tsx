import { Palette, Sticker } from 'lucide-react';
import { ThemeSheet, StickerSheet } from '@/src/components/messenger/ChatSheets';
import { loadChatTheme } from '@/src/lib/chatThemes';
import React, { useEffect, useRef, useState } from 'react';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Search,
  Send,
  Image as ImageIcon,
  Paperclip,
  Mic,
  Smile,
  MoreVertical,
  Plus,
  Sun,
  Moon,
  BellOff,
  Archive,
  Reply,
  Edit3,
  Trash2,
  Check,
  CheckCheck,
  Flag,
  Ban,
  Users,
  X,
  FileText,
  ArrowLeft,
  Phone,
  Video,
  Copy,
  Settings,
  Film,
  ExternalLink,
  ShieldAlert,
  ChevronUp,
  Music,
  MessageCircle,
  SquarePen,
} from 'lucide-react';
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { db } from '@/src/firebase';
import {
  sortByCreatedAtDesc,
  subscribeWithIndexFallback,
  toMillis,
} from '@/src/lib/firestoreQuery';
import { useAuth } from '@/src/contexts/AuthContext';
import { useTheme } from '@/src/contexts/ThemeContext';
import { useToast } from '@/src/contexts/ToastContext';
import { useCall } from '@/src/contexts/CallContext';
import type { BanaConversation, BanaMessage, BanaUser, ChatBubbleStyle } from '@/src/types/bana';
import { checkPairBlockedAndPrivacy } from '@/src/lib/webrtcCalling';
import { createSocialNotification } from '@/src/lib/socialGraph';
import { realtimeSocket } from '@/src/lib/calling/realtimeClient';
import { AppShell } from '@/src/components/layout/AppShell';
import { Avatar } from '@/src/components/common/Avatar';
import { planLeaveChat, planOpenChat } from '@/src/lib/messengerNav';
import { BanaBrandLockup } from '@/src/components/common/BanaBrand';
import { StoryCarousel } from '@/src/components/feed/StoryCarousel';
import { CreateModal } from '@/src/components/create/CreateModal';
import { CommentSkeleton, ErrorNotice } from '@/src/components/common/Skeletons';
import { useVisualViewport } from '@/src/lib/useVisualViewport';
import { useOnReconnect } from '@/src/lib/connectivity';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { ReportDialog } from '@/src/components/common/ReportDialog';
import { VoicePlayer, VoiceRecorder } from '@/src/components/voice/VoiceRecorderAndPlayer';
import { GroupManageModal } from '@/src/components/messenger/GroupManageModal';
import { CallHistoryView } from '@/src/components/messenger/CallHistoryView';
import { CallHistoryCard, callCreatedMs, useConversationCalls } from '@/src/components/messenger/CallCards';
import {
  compressImageFile,
  formatRelativeTime,
  isSafeFileName,
  uploadMediaWithProgress,
} from '@/src/lib/mediaUtils';
import { logFirestoreError, OperationType } from '@/src/lib/firebaseErrors';
import { LinkifiedText } from '@/src/lib/linkify';

// Like, Love, Haha, Wow, Sad, Angry. Older messages that already carry other emoji (e.g. 🙏) still display their counts.
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '😡'];
const REACTION_LABELS: Record<string, string> = { '👍': 'Like', '❤️': 'Love', '😂': 'Haha', '😮': 'Wow', '😢': 'Sad', '😡': 'Angry' };

/** One reaction per person per message: choosing another emoji replaces the old one; choosing the same emoji removes it. */
function buildReactionUpdate(reactions: Record<string, string[]> | undefined, emoji: string, uid: string) {
  const current = reactions || {};
  const hadSame = (current[emoji] || []).includes(uid);
  const update: Record<string, string[]> = {};
  for (const [e, users] of Object.entries(current)) {
    if (e !== emoji && users.includes(uid)) update[`reactions.${e}`] = users.filter((u) => u !== uid);
  }
  update[`reactions.${emoji}`] = hadSame ? (current[emoji] || []).filter((u) => u !== uid) : [...(current[emoji] || []), uid];
  return update;
}

const ACCENT_BUBBLE: Record<string, string> = {
  brand: 'bg-brand-solid',
  graphite: 'bg-neutral-800',
  emerald: 'bg-emerald-600',
  violet: 'bg-violet-600',
  rose: 'bg-rose-600',
};
const EDIT_WINDOW_MS = 15 * 60 * 1000;

type SidebarTab = 'all' | 'active' | 'unread' | 'groups' | 'requests' | 'calls';

function getCreatedMs(val: any): number {
  if (!val) return Date.now();
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function MessengerPage() {
  const { conversationId } = useParams();
  const location = useLocation();

  // ── Back navigation (kept deliberately flat) ─────────────────────────────────────────────────────────
  // List → chat adds exactly ONE history entry, tagged fromList. Leaving the chat goes back to that same list
  // entry (no new entries), so Back from a chat = the list, and one more Back = the page before Messenger.
  // If a chat was opened from somewhere else (profile, notification), "back to list" replaces the chat entry
  // instead of pushing another one, so nothing piles up.
  const openConversation = (id: string) => {
    const plan = planOpenChat(Boolean(conversationId));
    navigate(`/messages/${id}`, { state: plan.state, replace: plan.replace });
  };
  const goToList = () => {
    if (planLeaveChat(location.state) === 'history-back') navigate(-1);
    else navigate('/messages', { replace: true });
  };
  const navigate = useNavigate();
  const { firebaseUser, profile, settings, platformSettings, updateLocalSettings, adminRole } = useAuth();
  const { resolvedMessengerTheme, messengerTheme } = useTheme();
  const { startCall, startGroupCall, joinGroupCall, activeGroupRoomsByConversation } = useCall();
  const toast = useToast();

  const [conversations, setConversations] = useState<BanaConversation[]>([]);
  const [convLimit, setConvLimit] = useState(25);
  const [messages, setMessages] = useState<BanaMessage[]>([]);
  const [msgLimit, setMsgLimit] = useState(50);
  const [peerProfiles, setPeerProfiles] = useState<Record<string, BanaUser>>({});

  const [convSearch, setConvSearch] = useState('');
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadSearchQuery, setThreadSearchQuery] = useState('');
  const [tab, setTab] = useState<SidebarTab>('all');
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [textInput, setTextInput] = useState('');
  const [replyTo, setReplyTo] = useState<BanaMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<BanaMessage | null>(null);
  const [showVoice, setShowVoice] = useState(false);
  const [sheet, setSheet] = useState<'' | 'theme' | 'stickers'>('');
  const [reactTargetId, setReactTargetId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<
    { type: 'conversation' | 'message'; id: string; evidence?: string; conversationId: string } | null
  >(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  type VoiceMeta = { duration: number; waveform: number[] };
  const [outgoing, setOutgoing] = useState<{ file: File; url: string; convId: string; kind: 'image' | 'file'; voice?: VoiceMeta; failed?: boolean } | null>(null);
  useEffect(() => () => { if (outgoing) URL.revokeObjectURL(outgoing.url); }, [outgoing?.url]);
  const [pendingMedia, setPendingMedia] = useState<{ file: File; url: string; convId: string } | null>(null);
  useEffect(() => () => { if (pendingMedia) URL.revokeObjectURL(pendingMedia.url); }, [pendingMedia]);
  const [failedUpload, setFailedUpload] = useState<{ file: File; kind: 'image' | 'file'; convId: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pairBlockStatus, setPairBlockStatus] = useState<'allowed' | 'blocked' | 'denied'>('allowed');
  const [pairBlockReason, setPairBlockReason] = useState<string | null>(null);

  // Confirmation dialogs
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => Promise<void>;
  } | null>(null);

  // New conversation / group modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [userResults, setUserResults] = useState<BanaUser[]>([]);
  const [selectedUids, setSelectedUids] = useState<BanaUser[]>([]);
  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const isInitialLoadRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const loadingOlderRef = useRef<{ height: number; top: number } | null>(null);
  const activeConvRef = useRef<BanaConversation | null>(null);
  const [convLoading, setConvLoading] = useState(true);
  const [convError, setConvError] = useState<string | null>(null);
  const [convReload, setConvReload] = useState(0);
  const peerFetchedAtRef = useRef<Record<string, number>>({});
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [messagesReload, setMessagesReload] = useState(0);
  const [actionMsg, setActionMsg] = useState<BanaMessage | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [failedPayload, setFailedPayload] = useState<Parameters<typeof sendMessage>[0] | null>(null);
  const vv = useVisualViewport(true);
  useOnReconnect(() => {
    setMessagesReload((n) => n + 1);
    setConvReload((n) => n + 1);
  });
  const hiddenKey = `bana.hiddenMessages.${firebaseUser?.uid || 'anon'}`;
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set());
  const longPressRef = useRef<{ timer: number | null; x: number; y: number }>({ timer: null, x: 0, y: 0 });

  const isDarkChat = resolvedMessengerTheme === 'dark';
  // Phone, conversation list: the bottom navigation stays visible under the list (hidden while typing / inside a thread).
  const navVisibleBelow = !conversationId && typeof window !== 'undefined' && vv.height > window.innerHeight * 0.8;
  const bubbleStyle: ChatBubbleStyle = settings?.chatBubbleStyle || 'classic';

  // Subscribe to conversations with pagination
  useEffect(() => {
    if (!firebaseUser) return;
    setConvLoading(true);
    setConvError(null);
    const convTimer = window.setTimeout(() => {
      setConvLoading(false);
      setConvError('Conversations are taking too long to load. Check your connection and retry.');
    }, 15000);
    const primaryQ = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', firebaseUser.uid),
      orderBy('updatedAt', 'desc'),
      limit(convLimit)
    );
    const fallbackQ = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', firebaseUser.uid),
      limit(Math.max(convLimit, 40))
    );
    const unsub = subscribeWithIndexFallback<BanaConversation>({
      primaryQuery: primaryQ,
      fallbackQuery: fallbackQ,
      comparator: (a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt),
      onData: (rawList) => {
        window.clearTimeout(convTimer);
        const list = rawList.slice(0, convLimit);
        setConversations(list);
        setConvLoading(false);
        setConvError(null);

        // Fetch peer presence & privacy profiles for 1-to-1 conversations
        const peerIds = Array.from(
          new Set(
            list
              .filter((c) => !c.isGroup)
              .map((c) => c.participantIds.find((id) => id !== firebaseUser.uid))
              .filter((id): id is string => Boolean(id))
          )
        ).slice(0, 30);

        peerIds.forEach((uid) => {
          // Re-read a peer profile at most once a minute (the list updates on every new message).
          const last = peerFetchedAtRef.current[uid] || 0;
          if (Date.now() - last < 60000) return;
          peerFetchedAtRef.current[uid] = Date.now();
          getDoc(doc(db, 'users', uid))
            .then((uSnap) => {
              if (uSnap.exists()) {
                setPeerProfiles((prev) => ({
                  ...prev,
                  [uid]: { uid: uSnap.id, ...(uSnap.data() as Omit<BanaUser, 'uid'>) },
                }));
              }
            })
            .catch(() => {});
        });
      },
      onError: (err) => {
        window.clearTimeout(convTimer);
        logFirestoreError(err, OperationType.LIST, 'conversations');
        setConvLoading(false);
        setConvError(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'You are offline. Conversations will load when your connection returns.'
            : 'Conversations could not be loaded right now.'
        );
      },
    });
    return () => {
      window.clearTimeout(convTimer);
      unsub();
    };
  }, [firebaseUser?.uid, convLimit, convReload]);

  const activeConv = conversations.find((c) => c.id === conversationId) || null;
  const chatTheme = loadChatTheme(activeConv?.id);

  // Call history shown inside the chat (1-to-1 conversations): one card per real call, placed by time.
  const threadCalls = useConversationCalls(activeConv && !activeConv.isGroup ? activeConv.id : null, firebaseUser?.uid);
  const { callSlots, callTail } = React.useMemo(() => {
    const slots = new Map<string, typeof threadCalls>();
    const tail: typeof threadCalls = [];
    threadCalls.forEach((call) => {
      const t = callCreatedMs(call);
      const next = messages.find((m) => getCreatedMs(m.createdAt) > t);
      if (next) slots.set(next.id, [...(slots.get(next.id) || []), call]);
      else tail.push(call);
    });
    return { callSlots: slots, callTail: tail };
  }, [threadCalls, messages]);
  const callCount = threadCalls.length;
  useEffect(() => {
    if (!callCount) return;
    const t = window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 120);
    return () => window.clearTimeout(t);
  }, [callCount]);
  const chatAccent = (activeConv?.id && settings?.chatAccentByConv?.[activeConv.id]) || settings?.chatAccent || 'brand';
  const setChatAccentForThisChat = (a: string | null) => {
    if (!activeConv?.id) return;
    const next: Record<string, any> = { ...(settings?.chatAccentByConv || {}) };
    if (a) next[activeConv.id] = a;
    else delete next[activeConv.id];
    const keys = Object.keys(next);
    if (keys.length > 100) delete next[keys[0]]; // keep the settings document small
    void updateLocalSettings({ chatAccentByConv: next });
  };
  activeConvRef.current = activeConv;

  // "Delete for me": hidden message ids are kept in this browser AND in the user's own settings
  // (userSettings.hiddenMessageIds), so the choice follows the account to other devices. The message itself is
  // not deleted for anyone else (the security rules do not allow per-user hiding on the message document).
  const cloudHiddenKey = (settings?.hiddenMessageIds || []).join('|');
  useEffect(() => {
    let local: string[] = [];
    try {
      const raw = window.localStorage.getItem(hiddenKey);
      local = raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      local = [];
    }
    setHiddenIds(new Set([...local, ...(settings?.hiddenMessageIds || [])]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hiddenKey, cloudHiddenKey]);

  const hideMessageForMe = (id: string) => {
    const next = new Set(hiddenIds);
    next.add(id);
    const list = Array.from(next).slice(-300);
    setHiddenIds(new Set(list));
    try {
      window.localStorage.setItem(hiddenKey, JSON.stringify(list));
    } catch {
      /* storage unavailable */
    }
    void updateLocalSettings({ hiddenMessageIds: list });
  };

  // Reset unread counter once per change (kept out of the message listener so that listener is not re-created).
  const myUnread = activeConv?.unreadCounts?.[firebaseUser?.uid || ''] || 0;
  useEffect(() => {
    if (!firebaseUser || !conversationId || myUnread <= 0) return;
    updateDoc(doc(db, 'conversations', conversationId), {
      [`unreadCounts.${firebaseUser.uid}`]: 0,
    }).catch(() => {});
  }, [conversationId, myUnread, firebaseUser]);

  useEffect(() => {
    setMsgLimit(50);
    isInitialLoadRef.current = true;
    setReplyTo(null);
    setEditingMsg(null);
    setTextInput('');
    setShowVoice(false);
    setMenuOpen(false);
    setThreadSearchOpen(false);
    setThreadSearchQuery('');
  }, [conversationId]);

  // Check block/privacy status for active 1-to-1 thread
  useEffect(() => {
    if (!firebaseUser || !activeConv || activeConv.isGroup) {
      setPairBlockStatus('allowed');
      setPairBlockReason(null);
      return;
    }
    const otherId = activeConv.participantIds.find((id) => id !== firebaseUser.uid);
    if (!otherId) return;

    checkPairBlockedAndPrivacy(firebaseUser.uid, otherId, 'message')
      .then((res) => {
        if (res.status === 'blocked' || res.status === 'denied') {
          setPairBlockStatus(res.status);
          setPairBlockReason(res.reason || 'Messaging is restricted for this conversation.');
        } else {
          setPairBlockStatus('allowed');
          setPairBlockReason(null);
        }
      })
      .catch(() => {});
  }, [firebaseUser, activeConv?.id, activeConv?.isGroup, activeConv?.participantIds]);

  // Subscribe to latest messages (descending + reversed chronologically) with pagination
  useEffect(() => {
    if (!firebaseUser || !conversationId) {
      setMessages([]);
      setMessagesLoading(false);
      return;
    }
    setMessagesLoading(true);
    setMessagesError(null);
    const loadTimer = window.setTimeout(() => {
      setMessagesLoading(false);
      setMessagesError('Messages are taking too long to load. Check your connection and retry.');
    }, 15000);

    const primaryQ = query(
      collection(db, 'messages'),
      where('conversationId', '==', conversationId),
      orderBy('createdAt', 'desc'),
      limit(msgLimit)
    );
    const fallbackQ = query(
      collection(db, 'messages'),
      where('conversationId', '==', conversationId),
      limit(Math.max(msgLimit, 80))
    );
    const unsub = subscribeWithIndexFallback<BanaMessage>({
      primaryQuery: primaryQ,
      fallbackQuery: fallbackQ,
      comparator: sortByCreatedAtDesc,
      onData: (rawList) => {
        window.clearTimeout(loadTimer);
        const list = rawList.slice(0, msgLimit).reverse();
        setMessages(list);
        setMessagesLoading(false);
        setMessagesError(null);

        const el = scrollRef.current;
        if (isInitialLoadRef.current) {
          isInitialLoadRef.current = false;
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }), 50);
        } else if (loadingOlderRef.current && el) {
          // Older messages were prepended: keep the reader at the same place.
          const prev = loadingOlderRef.current;
          loadingOlderRef.current = null;
          requestAnimationFrame(() => {
            el.scrollTop = el.scrollHeight - prev.height + prev.top;
          });
        } else {
          const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160;
          const lastMine = list[list.length - 1]?.senderId === firebaseUser.uid;
          if (nearBottom || lastMine) {
            setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          }
        }

        list.forEach((m) => {
          if (m.senderId !== firebaseUser.uid) {
            const updates: Record<string, any> = {};
            if (!(m.deliveredTo || []).includes(firebaseUser.uid)) {
              updates.deliveredTo = arrayUnion(firebaseUser.uid);
            }
            if (settings?.showReadReceipts !== false && !(m.readBy || []).includes(firebaseUser.uid)) {
              updates.readBy = arrayUnion(firebaseUser.uid);
            }
            if (Object.keys(updates).length > 0) {
              updateDoc(doc(db, 'messages', m.id), updates).catch(() => {});
            }
          }
        });
      },
      onError: (err) => {
        window.clearTimeout(loadTimer);
        logFirestoreError(err, OperationType.LIST, 'messages');
        setMessagesLoading(false);
        setMessagesError(
          typeof navigator !== 'undefined' && navigator.onLine === false
            ? 'You are offline. Messages will load when your connection returns.'
            : 'Messages could not be loaded right now.'
        );
      },
    });
    return () => {
      window.clearTimeout(loadTimer);
      unsub();
    };
  }, [conversationId, msgLimit, firebaseUser?.uid, settings?.showReadReceipts, messagesReload]);

  // Search BANA users for new DM or group
  useEffect(() => {
    if (!newChatOpen) return;
    getDocs(query(collection(db, 'users'), limit(35)))
      .then((snap) => {
        const list = snap.docs
          .map((d) => ({ uid: d.id, ...(d.data() as Omit<BanaUser, 'uid'>) }))
          .filter((u) => u.uid !== firebaseUser?.uid);
        setUserResults(list);
      })
      .catch(() => {});
  }, [newChatOpen, firebaseUser]);

  if (!firebaseUser || !profile) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-4">
          <h1 className="font-display font-bold text-xl">Sign in to BANA Messenger</h1>
          <p className="text-sm text-neutral-500">
            Access real-time chats, voice notes, group threads, and WebRTC audio & video calls.
          </p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="px-5 py-2.5 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-sm font-semibold"
          >
            Sign In
          </button>
        </div>
      </AppShell>
    );
  }

  if (platformSettings.enableMessaging === false) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-20 px-4 text-center space-y-3">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="font-display font-bold text-xl">Messenger Temporarily Paused</h1>
          <p className="text-sm text-neutral-500">
            BANA administrators have temporarily disabled Messenger for maintenance.
          </p>
        </div>
      </AppShell>
    );
  }

  const isUserOnline = (uid?: string) => {
    if (!uid) return false;
    const u = peerProfiles[uid];
    if (!u || u.showOnlineStatus === false) return false;
    return Boolean(u.lastActiveAt && Date.now() - Number(u.lastActiveAt) < 120000);
  };

  const getConvDisplay = (conv: BanaConversation) => {
    if (conv.isGroup) {
      return {
        name: conv.groupName || 'Group Chat',
        username: `${conv.participantIds.length} members`,
        avatar: conv.groupAvatar || '',
        online: false,
        otherId: undefined,
      };
    }
    const otherId = conv.participantIds.find((id) => id !== firebaseUser.uid) || firebaseUser.uid;
    const livePeer = peerProfiles[otherId];
    const meta = conv.participantMeta?.[otherId];
    return {
      name: livePeer?.displayName || meta?.displayName || 'BANA Member',
      username: livePeer?.username || meta?.username || '',
      avatar: livePeer?.avatarUrl || meta?.avatarUrl || '',
      online: isUserOnline(otherId),
      otherId,
    };
  };

  const handleStartCall = (callType: 'audio' | 'video') => {
    if (!activeConv) return;
    if (activeConv.isGroup) {
      startGroupCall({
        conversationId: activeConv.id,
        conversationName: activeConv.groupName || 'Group Call',
        callType,
        participantIds: activeConv.participantIds,
      });
      return;
    }
    const info = getConvDisplay(activeConv);
    if (!info.otherId) return;
    startCall({
      conversationId: activeConv.id,
      callType,
      callee: {
        uid: info.otherId,
        displayName: info.name,
        avatarUrl: info.avatar,
      },
    });
  };

  const toggleMessengerTheme = async (mode?: 'light' | 'dark' | 'match') => {
    const next = mode || (isDarkChat ? 'light' : 'dark');
    await updateLocalSettings({ messengerTheme: next }).catch(() => {});
  };

  const handleCreateConversation = async () => {
    if (selectedUids.length === 0) return;
    if (profile.messagingRestricted) {
      toast.error('Your account messaging access is restricted.');
      return;
    }

    const isGroup = selectedUids.length > 1 || Boolean(groupName.trim());
    const participantIds = [firebaseUser.uid, ...selectedUids.map((u) => u.uid)];

    if (!isGroup) {
      const target = selectedUids[0];
      const existing = conversations.find(
        (c) => !c.isGroup && c.participantIds.length === 2 && c.participantIds.includes(target.uid)
      );
      if (existing) {
        setNewChatOpen(false);
        setSelectedUids([]);
        openConversation(existing.id);
        return;
      }

      const privacy = await checkPairBlockedAndPrivacy(firebaseUser.uid, target.uid, 'message');
      if (privacy.status === 'blocked' || privacy.status === 'denied') {
        toast.error(privacy.reason || 'You cannot message this user.');
        return;
      }

      const convRef = await addDoc(collection(db, 'conversations'), {
        participantIds,
        participantMeta: {
          [firebaseUser.uid]: {
            displayName: profile.displayName,
            username: profile.username,
            avatarUrl: profile.avatarUrl || '',
          },
          [target.uid]: {
            displayName: target.displayName,
            username: target.username,
            avatarUrl: target.avatarUrl || '',
          },
        },
        isGroup: false,
        lastMessageText: '',
        lastMessageSenderId: '',
        isRequest: privacy.status === 'request',
        ...(privacy.status === 'request' ? { requestRecipientId: target.uid } : {}),
        mutedBy: [],
        archivedBy: [],
        unreadCounts: {},
        typingUsers: {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setNewChatOpen(false);
      setSelectedUids([]);
      setGroupName('');
      setGroupDescription('');
      openConversation(convRef.id);
      return;
    }

    // Group creation with adminIds initialized
    const participantMeta: Record<string, { displayName: string; username: string; avatarUrl?: string }> = {
      [firebaseUser.uid]: {
        displayName: profile.displayName,
        username: profile.username,
        avatarUrl: profile.avatarUrl || '',
      },
    };
    selectedUids.forEach((u) => {
      participantMeta[u.uid] = {
        displayName: u.displayName,
        username: u.username,
        avatarUrl: u.avatarUrl || '',
      };
    });

    const convRef = await addDoc(collection(db, 'conversations'), {
      participantIds,
      adminIds: [firebaseUser.uid],
      participantMeta,
      isGroup: true,
      groupName: groupName.trim() || selectedUids.map((u) => u.displayName.split(' ')[0]).join(', '),
      groupDescription: groupDescription.trim(),
      groupAvatar: '',
      lastMessageText: 'Created group chat',
      lastMessageSenderId: firebaseUser.uid,
      isRequest: false,
      mutedBy: [],
      archivedBy: [],
      unreadCounts: {},
      typingUsers: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    setNewChatOpen(false);
    setSelectedUids([]);
    setGroupName('');
    setGroupDescription('');
    openConversation(convRef.id);
  };

  const sendTypingPing = () => {
    if (!activeConv || pairBlockStatus !== 'allowed' || profile.messagingRestricted) return;
    updateDoc(doc(db, 'conversations', activeConv.id), {
      [`typingUsers.${firebaseUser.uid}`]: Date.now(),
    }).catch(() => {});
    realtimeSocket.send({
      type: 'chat:typing',
      conversationId: activeConv.id,
      targetUids: activeConv.participantIds,
      typing: true,
    });
  };

  const sendMessage = async (payload: {
    type: BanaMessage['type'];
    text?: string;
    mediaUrl?: string;
    fileName?: string;
    fileSize?: number;
    audioDuration?: number;
    audioWaveform?: number[];
  }) => {
    if (!activeConv) return;
    if (profile.messagingRestricted) {
      setErrorMsg('Your account messaging privileges are currently restricted by BANA Safety.');
      return;
    }
    if (pairBlockStatus !== 'allowed') {
      setErrorMsg(pairBlockReason || 'Messaging is blocked in this conversation.');
      return;
    }
    setErrorMsg(null);

    if (editingMsg && payload.type === 'text' && payload.text) {
      const createdMs = getCreatedMs(editingMsg.createdAt);
      if (Date.now() - createdMs > EDIT_WINDOW_MS) {
        setErrorMsg('Messages can only be edited within 15 minutes of sending.');
        setEditingMsg(null);
        setTextInput('');
        return;
      }
      await updateDoc(doc(db, 'messages', editingMsg.id), {
        text: payload.text,
        isEdited: true,
        updatedAt: serverTimestamp(),
      });
      setEditingMsg(null);
      setTextInput('');
      return;
    }

    const msgData: any = {
      conversationId: activeConv.id,
      senderId: firebaseUser.uid,
      type: payload.type,
      text: payload.text || '',
      mediaUrl: payload.mediaUrl || '',
      fileName: payload.fileName || '',
      fileSize: payload.fileSize || 0,
      audioDuration: payload.audioDuration || 0,
      ...(payload.audioWaveform ? { audioWaveform: payload.audioWaveform } : {}),
      replyToId: replyTo?.id || '',
      replyPreview: replyTo ? (replyTo.text || replyTo.type).slice(0, 100) : '',
      reactions: {},
      deliveredTo: [firebaseUser.uid],
      readBy: [firebaseUser.uid],
      isEdited: false,
      isDeleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const msgDocRef = await addDoc(collection(db, 'messages'), msgData);

    const nextUnread: Record<string, number> = { ...(activeConv.unreadCounts || {}) };
    activeConv.participantIds.forEach((pid) => {
      if (pid !== firebaseUser.uid) {
        nextUnread[pid] = (nextUnread[pid] || 0) + 1;
      }
    });

    const summary =
      payload.type === 'text'
        ? payload.text!.slice(0, 80)
        : payload.type === 'voice'
        ? 'Sent a voice message'
        : payload.type === 'audio'
        ? `Sent audio: ${payload.fileName || 'track'}`
        : payload.type === 'image'
        ? 'Sent a photo'
        : payload.type === 'video'
        ? 'Sent a video'
        : `Sent file: ${payload.fileName}`;

    await updateDoc(doc(db, 'conversations', activeConv.id), {
      lastMessageText: summary,
      lastMessageSenderId: firebaseUser.uid,
      unreadCounts: nextUnread,
      [`typingUsers.${firebaseUser.uid}`]: 0,
      updatedAt: serverTimestamp(),
    });

    // Notify unmuted recipients in real-time BANA Notifications
    const mutedSet = new Set(activeConv.mutedBy || []);
    const recipientIds = activeConv.participantIds.filter(
      (pid) => pid !== firebaseUser.uid && !mutedSet.has(pid)
    );
    recipientIds.slice(0, 10).forEach((pid) => {
      void createSocialNotification({
        recipientId: pid,
        actor: {
          uid: firebaseUser.uid,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
          username: profile.username,
        },
        type: 'message',
        title: activeConv.isGroup
          ? `${profile.displayName} in ${activeConv.groupName || 'Group'}`
          : `New message from ${profile.displayName}`,
        body: summary,
        linkUrl: `/messages/${activeConv.id}`,
        dedupeKey: `msg_${msgDocRef.id}_${pid}`,
      });
    });

    setTextInput('');
    setReplyTo(null);
  };

  const sendSafely = async (payload: Parameters<typeof sendMessage>[0]) => {
    setFailedPayload(null);
    try {
      await sendMessage(payload);
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, 'messages');
      setFailedPayload(payload);
      setErrorMsg(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'You are offline. Your message was not sent.'
          : 'Message could not be sent. Please try again.'
      );
    }
  };

  const jumpToMessage = (id?: string) => {
    if (!id) return;
    const el = document.getElementById(`msg-${id}`);
    if (!el) {
      toast.info('The original message is not loaded. Use "Load older messages".');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId(null), 1600);
  };

  const replyLabel = (preview?: string) => {
    switch (preview) {
      case 'image':
        return 'Photo';
      case 'video':
        return 'Video';
      case 'voice':
        return 'Voice message';
      case 'audio':
        return 'Audio';
      case 'file':
        return 'File';
      default:
        return preview || '';
    }
  };

  // Long press (touch) or right-click (desktop) opens the message action sheet.
  const bindMessagePress = (m: BanaMessage) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      const lp = longPressRef.current;
      if (lp.timer) window.clearTimeout(lp.timer);
      lp.x = e.clientX;
      lp.y = e.clientY;
      lp.timer = window.setTimeout(() => {
        lp.timer = null;
        setActionMsg(m);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      const lp = longPressRef.current;
      const dx = e.clientX - lp.x;
      if (e.pointerType !== 'mouse' && dx > 0 && dx < 90 && Math.abs(e.clientY - lp.y) < 30) (e.currentTarget as HTMLElement).style.transform = `translateX(${dx}px)`;
      if (lp.timer && (Math.abs(e.clientX - lp.x) > 10 || Math.abs(e.clientY - lp.y) > 10)) {
        window.clearTimeout(lp.timer);
        lp.timer = null;
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const lp = longPressRef.current;
      (e.currentTarget as HTMLElement).style.transform = '';
      if (e.pointerType !== 'mouse' && e.clientX - lp.x > 60 && Math.abs(e.clientY - lp.y) < 40) setReplyTo(m);
      if (lp.timer) {
        window.clearTimeout(lp.timer);
        lp.timer = null;
      }
    },
    onPointerCancel: (e: React.PointerEvent) => {
      (e.currentTarget as HTMLElement).style.transform = '';
      const lp = longPressRef.current;
      if (lp.timer) {
        window.clearTimeout(lp.timer);
        lp.timer = null;
      }
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      setActionMsg(m);
    },
  });

  const handleFileUpload = async (file: File, kind: 'image' | 'file', voice?: VoiceMeta) => {
    if (!activeConv || pairBlockStatus !== 'allowed' || profile.messagingRestricted) return;
    if (!isSafeFileName(file.name)) {
      setErrorMsg('Executable or script files are blocked in BANA Messenger.');
      return;
    }
    if (uploading) return;
    setUploading(true);
    setUploadPct(0);
    setFailedUpload(null);
    setErrorMsg(null);
    const convId = activeConv.id;
    setOutgoing({ file, url: URL.createObjectURL(file), convId, kind, voice });
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    try {
      const processed = kind === 'image' && file.type.startsWith('image/') ? await compressImageFile(file) : file;
      const msgType: BanaMessage['type'] = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
        ? 'audio'
        : 'file';
      const url = await uploadMediaWithProgress(
        `messages/${activeConv.id}/${firebaseUser.uid}/${Date.now()}_${processed.name}`,
        processed,
        setUploadPct
      );
      await sendMessage({
        type: voice ? 'voice' : msgType,
        ...(voice ? { audioDuration: voice.duration, audioWaveform: voice.waveform } : {}),
        mediaUrl: url,
        fileName: processed.name,
        fileSize: processed.size,
      });
      setOutgoing(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Upload failed.');
      setOutgoing((o) => (o ? { ...o, failed: true } : o));
    } finally {
      setUploading(false);
    }
  };

  const requestsCount = conversations.filter(
    (c) => Boolean(c.isRequest && c.requestRecipientId === firebaseUser.uid) && !(c.archivedBy || []).includes(firebaseUser.uid)
  ).length;

  const activeNowCount = conversations.filter(
    (c) =>
      !c.isGroup &&
      !(c.archivedBy || []).includes(firebaseUser.uid) &&
      !(c.isRequest && c.requestRecipientId === firebaseUser.uid) &&
      getConvDisplay(c).online
  ).length;

  // Chats tab badge: how many conversations have something unread (real counts from the conversations list).
  const unreadChats = firebaseUser
    ? conversations.filter((c) => (c.unreadCounts?.[firebaseUser.uid] || 0) > 0 && !(c.archivedBy || []).includes(firebaseUser.uid)).length
    : 0;

  const openStoryComposer = () => {
    if (profile && profile.accountStatus !== 'active') {
      toast.error(
        profile.accountRestrictionNote || `Your account is currently ${profile.accountStatus}. Publishing actions are disabled.`
      );
      return;
    }
    if (platformSettings.maintenanceMode && !adminRole) {
      toast.error(platformSettings.maintenanceMessage || 'BANA is currently in maintenance mode.');
      return;
    }
    setStoryComposerOpen(true);
  };

  const filteredConversations = conversations.filter((c) => {
    const isArchived = (c.archivedBy || []).includes(firebaseUser.uid);
    const isReq = Boolean(c.isRequest && c.requestRecipientId === firebaseUser.uid);
    const unread = c.unreadCounts?.[firebaseUser.uid] || 0;

    if (showArchived) {
      if (!isArchived) return false;
    } else {
      if (isArchived) return false;
      if (tab === 'requests') {
        if (!isReq) return false;
      } else {
        if (isReq) return false;
        if (tab === 'unread' && unread === 0) return false;
        if (tab === 'groups' && !c.isGroup) return false;
        if (tab === 'active' && (c.isGroup || !getConvDisplay(c).online)) return false;
      }
    }

    if (convSearch.trim()) {
      const info = getConvDisplay(c);
      const q = convSearch.toLowerCase();
      return (
        info.name.toLowerCase().includes(q) ||
        info.username.toLowerCase().includes(q) ||
        (c.lastMessageText || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const otherTyping =
    activeConv &&
    Object.entries(activeConv.typingUsers || {}).some(
      ([uid, ts]) => uid !== firebaseUser.uid && Date.now() - Number(ts) < 5000
    );

  const getBubbleClasses = (mine: boolean, isDeleted?: boolean) => {
    if (isDeleted) {
      return 'rounded-2xl border border-neutral-200 dark:border-neutral-800 italic text-neutral-400';
    }
    if (bubbleStyle === 'minimal') {
      return mine
        ? 'rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950'
        : isDarkChat
        ? 'rounded-xl bg-neutral-900 text-neutral-100 border border-neutral-800'
        : 'rounded-xl bg-neutral-100 text-neutral-950 border border-neutral-200';
    }
    if (bubbleStyle === 'soft') {
      return mine
        ? 'rounded-3xl bg-brand/12 text-[#0D47A1] dark:bg-brand/25 dark:text-blue-100 border border-brand/25'
        : isDarkChat
        ? 'rounded-3xl bg-neutral-900 text-neutral-100 border border-neutral-800'
        : 'rounded-3xl bg-neutral-100 text-neutral-950';
    }
    // classic
    return mine
      ? `rounded-2xl rounded-br-sm ${ACCENT_BUBBLE[chatAccent] || ACCENT_BUBBLE.brand} text-white`
      : isDarkChat
      ? 'rounded-2xl rounded-bl-sm bg-neutral-900 text-neutral-100 border border-neutral-800'
      : 'rounded-2xl rounded-bl-sm bg-neutral-100 text-neutral-950';
  };

  const activeInfo = activeConv ? getConvDisplay(activeConv) : null;

  // Latest of my messages that someone else has read -> small "seen by" avatars sit under it.
  let lastSeenMineId: string | null = null;
  if (settings?.showReadReceipts !== false) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const mm = messages[i];
      if (mm.senderId === firebaseUser.uid && !mm.isDeleted && (mm.readBy || []).some((x) => x !== firebaseUser.uid)) {
        lastSeenMineId = mm.id;
        break;
      }
    }
  }

  return (
    <AppShell fullBleed>
      <div
        style={{ ['--bana-vvh' as string]: `${vv.height}px`, ['--bana-vvt' as string]: `${vv.offsetTop}px` }}
        className={`fixed inset-x-0 top-[var(--bana-vvt)] z-[45] ${
          navVisibleBelow ? 'h-[calc(var(--bana-vvh)-4rem)]' : 'h-[var(--bana-vvh)]'
        } lg:static lg:z-auto lg:top-auto lg:h-[calc(100vh-3.5rem)] flex overflow-hidden transition-colors ${
          isDarkChat ? 'dark bg-neutral-950 text-neutral-100' : 'bg-white text-neutral-950'
        }`}
      >
        {/* Conversation Sidebar */}
        <aside
          className={`${
            conversationId ? 'hidden md:flex' : 'flex'
          } w-full md:w-84 lg:w-96 flex-col border-r ${
            isDarkChat ? 'border-neutral-800 bg-neutral-950' : 'border-neutral-200 bg-white'
          }`}
        >
          <div className={`px-4 pt-3 pb-3 border-b space-y-3 ${isDarkChat ? 'border-neutral-800' : 'border-neutral-200'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/discover'))}
                  aria-label="Back"
                  className="lg:hidden -ml-1.5 h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900 shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/discover')}
                  aria-label="BANA home"
                  title="BANA"
                  className="flex items-center gap-2.5 min-w-0"
                >
                  <h1 className="m-0">
                    <BanaBrandLockup />
                  </h1>
                </button>
              </div>

              <div className="flex items-center gap-2 relative shrink-0">
                <button
                  type="button"
                  onClick={() => toggleMessengerTheme()}
                  title={`Messenger theme: ${messengerTheme}`}
                  aria-label="Toggle Messenger light or dark theme"
                  className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors ${isDarkChat ? 'bg-neutral-900 text-neutral-100 hover:bg-neutral-800' : 'bg-neutral-100 text-neutral-900 hover:bg-neutral-200'}`}
                >
                  {isDarkChat ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
                </button>

                <button
                  type="button"
                  onClick={() => setAppearanceOpen((v) => !v)}
                  title="Messenger appearance & privacy"
                  aria-label="Messenger customization settings"
                  className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors ${isDarkChat ? 'bg-neutral-900 text-neutral-100 hover:bg-neutral-800' : 'bg-neutral-100 text-neutral-900 hover:bg-neutral-200'}`}
                >
                  <Settings className="w-[18px] h-[18px]" />
                </button>

                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  aria-label="New conversation or group"
                  title="New chat or group"
                  className={`h-9 w-9 rounded-full flex items-center justify-center transition-colors active:scale-95 ${
                    isDarkChat ? 'bg-white text-neutral-950 hover:bg-neutral-200' : 'bg-neutral-950 text-white hover:bg-neutral-800'
                  }`}
                >
                  <Plus className="w-[18px] h-[18px]" strokeWidth={2.6} />
                </button>

                {appearanceOpen && (
                  <div
                    className={`absolute right-0 top-11 w-64 rounded-2xl border shadow-xl p-3.5 z-30 space-y-3 text-xs ${
                      isDarkChat
                        ? 'border-neutral-800 bg-neutral-900 text-neutral-100'
                        : 'border-neutral-200 bg-white text-neutral-950'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-sm">Chat Customization</span>
                      <button type="button" onClick={() => setAppearanceOpen(false)}>
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] text-neutral-500 font-medium">Messenger Theme</p>
                      <div className="grid grid-cols-3 gap-1">
                        {(['match', 'light', 'dark'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => toggleMessengerTheme(m)}
                            className={`py-1.5 rounded-lg capitalize font-semibold border ${
                              messengerTheme === m
                                ? 'border-brand bg-brand/10 text-brand'
                                : 'border-neutral-200 dark:border-neutral-800'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] text-neutral-500 font-medium">Bubble Style</p>
                      <div className="grid grid-cols-3 gap-1">
                        {(['classic', 'minimal', 'soft'] as ChatBubbleStyle[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => updateLocalSettings({ chatBubbleStyle: st })}
                            className={`py-1.5 rounded-lg capitalize font-semibold border ${
                              bubbleStyle === st
                                ? 'border-brand bg-brand/10 text-brand'
                                : 'border-neutral-200 dark:border-neutral-800'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="text-[11px] text-neutral-500 font-medium">Chat Colour for this chat (classic bubbles)</p>
                      <div className="flex items-center gap-2">
                        {(['brand', 'graphite', 'emerald', 'violet', 'rose'] as const).map((a) => (
                          <button
                            key={a}
                            type="button"
                            aria-label={`Chat colour ${a}`}
                            onClick={() => setChatAccentForThisChat(a)}
                            className={`h-7 w-7 rounded-full ${ACCENT_BUBBLE[a]} ${
                              chatAccent === a ? 'ring-2 ring-offset-2 ring-neutral-900 dark:ring-white dark:ring-offset-neutral-950' : ''
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-3 pt-1 text-[11px]">
                        <button type="button" className="underline text-neutral-600 dark:text-neutral-400" onClick={() => updateLocalSettings({ chatAccent: chatAccent as any })}>
                          Use for all chats
                        </button>
                        <button type="button" className="underline text-neutral-600 dark:text-neutral-400" onClick={() => setChatAccentForThisChat(null)}>
                          Reset this chat
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center justify-between pt-1">
                      <span>Read Receipts</span>
                      <input
                        type="checkbox"
                        checked={settings?.showReadReceipts !== false}
                        onChange={(e) => updateLocalSettings({ showReadReceipts: e.target.checked })}
                        className="accent-brand"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>Call & Sound Alerts</span>
                      <input
                        type="checkbox"
                        checked={settings?.messengerSoundEnabled !== false}
                        onChange={(e) => updateLocalSettings({ messengerSoundEnabled: e.target.checked })}
                        className="accent-brand"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setAppearanceOpen(false);
                        navigate('/settings');
                      }}
                      className="w-full py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 font-semibold hover:opacity-90"
                    >
                      All Calling & Privacy Settings
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="search"
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Search people, groups, chats..."
                aria-label="Search conversations"
                className={`w-full h-10 pl-10 pr-4 rounded-2xl border-0 text-sm outline-none transition-colors placeholder:text-neutral-400 focus:ring-2 focus:ring-neutral-400/40 ${
                  isDarkChat ? 'bg-neutral-900 text-white' : 'bg-[#F0F2F5] text-neutral-950'
                }`}
              />
            </div>

            {/* Stories: real stories from BANA (same data and full-screen viewer as the Home feed) */}
            {!convSearch.trim() && tab !== 'calls' && !showArchived && (
              <StoryCarousel variant="circles" dark={isDarkChat} onAddStory={openStoryComposer} />
            )}

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 pt-1 pb-0.5" role="tablist" aria-label="Conversation filters">
              {(
                [
                  { id: 'all', label: 'Chats', icon: MessageCircle, badge: unreadChats, dot: false },
                  { id: 'active', label: activeNowCount > 0 ? `Active (${activeNowCount})` : 'Active', icon: null, badge: 0, dot: true },
                  { id: 'groups', label: 'Groups', icon: Users, badge: 0, dot: false },
                  { id: 'calls', label: 'Calls', icon: Phone, badge: 0, dot: false },
                ] as { id: SidebarTab; label: string; icon: React.ComponentType<{ className?: string }> | null; badge: number; dot: boolean }[]
              ).map((t) => {
                const selected = !showArchived && tab === t.id;
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setShowArchived(false);
                      setTab(t.id);
                    }}
                    className={`relative shrink-0 h-9 px-3 max-[380px]:px-2.5 rounded-full text-[13px] max-[380px]:text-[12px] font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                      selected
                        ? isDarkChat
                          ? 'bg-white text-neutral-950'
                          : 'bg-neutral-950 text-white'
                        : isDarkChat
                        ? 'bg-neutral-900 text-neutral-200 hover:bg-neutral-800'
                        : 'bg-neutral-100 text-neutral-800 hover:bg-neutral-200'
                    }`}
                  >
                    {t.dot ? <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" /> : Icon ? <Icon className="w-4 h-4" /> : null}
                    {t.label}
                    {t.badge > 0 && (
                      <span
                        className={`absolute -top-1 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ${
                          isDarkChat ? 'ring-neutral-950' : 'ring-white'
                        }`}
                      >
                        {t.badge > 99 ? '99+' : t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'unread', label: 'Unread' },
                    { id: 'requests', label: requestsCount > 0 ? `Requests (${requestsCount})` : 'Requests' },
                  ] as { id: SidebarTab; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setShowArchived(false);
                      setTab(t.id);
                    }}
                    className={`h-7 px-3 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                      !showArchived && tab === t.id
                        ? 'border-brand text-brand bg-brand/10'
                        : isDarkChat
                        ? 'border-neutral-800 text-neutral-400'
                        : 'border-neutral-200 text-neutral-500'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline shrink-0 ${
                  showArchived ? 'text-brand' : 'text-neutral-500'
                }`}
              >
                <Archive className="w-3 h-3" />
                {showArchived ? 'Back to Chats' : 'Archived'}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-900">
            {tab === 'calls' && !showArchived ? (
              <CallHistoryView onSelectConversation={(cid) => openConversation(cid)} />
            ) : convError && conversations.length === 0 ? (
              <div className="p-4">
                <ErrorNotice message={convError} onRetry={() => setConvReload((n) => n + 1)} />
              </div>
            ) : convLoading && conversations.length === 0 ? (
              <div className="p-4">
                <CommentSkeleton rows={6} />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-xs text-neutral-500">
                  {showArchived ? 'No archived conversations.' : `No conversations in ${tab}.`}
                </p>
                {!showArchived && (
                  <button
                    type="button"
                    onClick={() => setNewChatOpen(true)}
                    className="text-xs font-semibold text-brand hover:underline"
                  >
                    Start a new chat
                  </button>
                )}
              </div>
            ) : (
              <>
                {filteredConversations.map((c) => {
                  const info = getConvDisplay(c);
                  const unread = c.unreadCounts?.[firebaseUser.uid] || 0;
                  const muted = (c.mutedBy || []).includes(firebaseUser.uid);
                  const active = c.id === conversationId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => openConversation(c.id)}
                      className={`w-full px-4 py-3 flex items-center gap-3.5 text-left transition-colors ${
                        active
                          ? isDarkChat
                            ? 'bg-neutral-900'
                            : 'bg-[#EAF1FF]'
                          : isDarkChat
                          ? 'hover:bg-neutral-900/60'
                          : 'hover:bg-neutral-100'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <Avatar src={info.avatar} name={info.name} size="lg" />
                        {info.online && (
                          <span
                            title="Online now"
                            className="absolute bottom-0.5 right-0.5 h-4 w-4 rounded-full bg-emerald-500 ring-[2.5px] ring-white dark:ring-neutral-950"
                          />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex items-center gap-1.5">
                            <p className={`text-[15px] truncate ${unread > 0 ? 'font-bold' : 'font-semibold'}`}>{info.name}</p>
                            {!c.isGroup && info.otherId && <LiveVerifiedBadge uid={info.otherId} size={13} />}
                            {muted && <BellOff className="w-3 h-3 text-neutral-400 shrink-0" />}
                          </div>
                          <span className={`text-xs shrink-0 ${unread > 0 ? 'text-brand font-semibold' : 'text-neutral-400'}`}>
                            {formatRelativeTime(c.updatedAt)}
                          </span>
                        </div>
                        {info.username && c.isGroup && (
                          <p className="text-[11px] text-neutral-400 truncate">{info.username}</p>
                        )}
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p
                            className={`text-[13px] truncate ${
                              unread > 0
                                ? isDarkChat
                                  ? 'font-semibold text-white'
                                  : 'font-semibold text-neutral-900'
                                : 'text-neutral-500'
                            }`}
                          >
                            {/voice message/i.test(c.lastMessageText || '') && <Mic className="inline w-3 h-3 mr-1 -mt-0.5 text-brand" aria-hidden="true" />}
                            {/(photo|video)/i.test(c.lastMessageText || '') && /^sent a/i.test(c.lastMessageText || '') && (
                              <ImageIcon className="inline w-3 h-3 mr-1 -mt-0.5 text-brand" aria-hidden="true" />
                            )}
                            {c.lastMessageText || 'No messages yet'}
                          </p>
                          {unread > 0 && (
                            <span className="h-[22px] min-w-[22px] px-1.5 rounded-full bg-brand-solid text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                              {unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {conversations.length >= convLimit && (
                  <div className="p-3 text-center">
                    <button
                      type="button"
                      onClick={() => setConvLimit((n) => n + 25)}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      Load more conversations
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        {/* Active Chat Thread */}
        <section className={`${conversationId ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
          {activeConv && activeInfo ? (
            <>
              {/* Chat Header */}
              <div
                className={`h-16 px-4 border-b flex items-center justify-between gap-3 ${
                  isDarkChat ? 'border-neutral-800 bg-neutral-950' : 'border-neutral-200 bg-white'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={goToList}
                    aria-label="Back to conversations"
                    className="md:hidden h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div
                    onClick={() => {
                      if (activeConv.isGroup) setGroupModalOpen(true);
                      else if (activeInfo.username) navigate(`/profile/${activeInfo.username}`, { replace: true });
                    }}
                    className="relative cursor-pointer shrink-0"
                  >
                    <Avatar src={activeInfo.avatar} name={activeInfo.name} size="md" />
                    {activeInfo.online && (
                      <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-neutral-950" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display font-bold text-sm truncate flex items-center gap-1.5">
                      <span>{activeInfo.name}</span>
                      {!activeConv.isGroup && activeInfo.otherId && <LiveVerifiedBadge uid={activeInfo.otherId} size={13} />}
                      {!activeConv.isGroup && activeInfo.username && (
                        <span className="text-[11px] font-normal text-neutral-400 hidden sm:inline">
                          @{activeInfo.username}
                        </span>
                      )}
                    </h2>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {otherTyping
                        ? 'Typing...'
                        : activeConv.isGroup
                        ? `${activeConv.participantIds.length} members · Tap info to manage`
                        : activeInfo.online
                        ? 'Active now'
                        : settings?.showOnlineStatus === false
                        ? 'Online status hidden'
                        : peerProfiles[activeInfo.otherId || '']?.lastActiveAt
                        ? `Active ${formatRelativeTime(new Date(Number(peerProfiles[activeInfo.otherId || '']?.lastActiveAt)))}`
                        : 'Offline'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 relative">
                  <button
                    type="button"
                    onClick={() => {
                      setThreadSearchOpen((v) => !v);
                      if (threadSearchOpen) setThreadSearchQuery('');
                    }}
                    title="Search messages in conversation"
                    aria-label="Search in conversation"
                    className={`h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900 ${
                      threadSearchOpen ? 'text-brand' : ''
                    }`}
                  >
                    <Search className="w-4 h-4" />
                  </button>

                  {platformSettings.enableCalling !== false && (
                    <>
                      <button
                        type="button"
                        disabled={!activeConv.isGroup && pairBlockStatus !== 'allowed'}
                        onClick={() => handleStartCall('audio')}
                        title={activeConv.isGroup ? 'Start Group Voice Call' : 'Start WebRTC voice call'}
                        aria-label={activeConv.isGroup ? 'Start group voice call' : 'Start voice call'}
                        className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900 text-brand disabled:opacity-40"
                      >
                        <Phone className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!activeConv.isGroup && pairBlockStatus !== 'allowed'}
                        onClick={() => handleStartCall('video')}
                        title={activeConv.isGroup ? 'Start Group Video Call' : 'Start WebRTC video call'}
                        aria-label={activeConv.isGroup ? 'Start group video call' : 'Start video call'}
                        className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900 text-brand disabled:opacity-40"
                      >
                        <Video className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {activeConv.isGroup && (
                    <button
                      type="button"
                      onClick={() => setGroupModalOpen(true)}
                      title="Manage group members & settings"
                      aria-label="Group info and members"
                      className="h-9 px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-900"
                    >
                      <Users className="w-4 h-4 text-brand" />
                      <span className="hidden sm:inline">Group Info</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setMenuOpen((o) => !o)}
                    aria-label="Conversation options"
                    className="h-9 w-9 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-900"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {menuOpen && (
                    <div
                      className={`absolute right-0 top-11 w-52 rounded-xl border shadow-xl py-1.5 z-20 text-xs ${
                        isDarkChat
                          ? 'border-neutral-800 bg-neutral-900 text-neutral-100'
                          : 'border-neutral-200 bg-white text-neutral-950'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={async () => {
                          const muted = (activeConv.mutedBy || []).includes(firebaseUser.uid);
                          await updateDoc(doc(db, 'conversations', activeConv.id), {
                            mutedBy: muted ? arrayRemove(firebaseUser.uid) : arrayUnion(firebaseUser.uid),
                          });
                          setMenuOpen(false);
                          toast.info(muted ? 'Notifications unmuted.' : 'Conversation muted.');
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <BellOff className="w-3.5 h-3.5" />
                        {(activeConv.mutedBy || []).includes(firebaseUser.uid) ? 'Unmute Chat' : 'Mute Chat'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const archived = (activeConv.archivedBy || []).includes(firebaseUser.uid);
                          await updateDoc(doc(db, 'conversations', activeConv.id), {
                            archivedBy: archived ? arrayRemove(firebaseUser.uid) : arrayUnion(firebaseUser.uid),
                          });
                          setMenuOpen(false);
                          goToList();
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        {(activeConv.archivedBy || []).includes(firebaseUser.uid) ? 'Unarchive Chat' : 'Archive Chat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setReportTarget({ type: 'conversation', id: activeConv.id, conversationId: activeConv.id });
                        }}
                        className="w-full px-3.5 py-2 text-left flex items-center gap-2 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        <Flag className="w-3.5 h-3.5" /> Report Abuse
                      </button>
                      {!activeConv.isGroup && activeInfo.otherId && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            const targetUid = activeInfo.otherId!;
                            setConfirmState({
                              title: `Block ${activeInfo.name}?`,
                              description:
                                'They will no longer be able to send you messages or start voice/video calls with you.',
                              confirmLabel: 'Block User',
                              action: async () => {
                                await setDoc(doc(db, 'userBlocks', `${firebaseUser.uid}_${targetUid}`), {
                                  blockerId: firebaseUser.uid,
                                  blockedUid: targetUid,
                                  createdAt: serverTimestamp(),
                                });
                                setPairBlockStatus('blocked');
                                setPairBlockReason('You blocked this user. Unblock them in Settings to interact.');
                                toast.info(`${activeInfo.name} has been blocked.`);
                              },
                            });
                          }}
                          className="w-full px-3.5 py-2 text-left flex items-center gap-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Ban className="w-3.5 h-3.5" /> Block User
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Message Request Banner */}
              {activeConv.isRequest && activeConv.requestRecipientId === firebaseUser.uid && (
                <div className="px-4 py-3 bg-brand/8 dark:bg-brand/15 border-b border-brand/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">
                    Message request from {activeInfo.name}. Accept to move into your Inbox, or decline/block.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateDoc(doc(db, 'conversations', activeConv.id), {
                          isRequest: false,
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-brand-solid text-white font-semibold"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmState({
                          title: 'Decline Message Request',
                          description: 'This will archive the request out of your Requests tab.',
                          confirmLabel: 'Decline',
                          action: async () => {
                            await updateDoc(doc(db, 'conversations', activeConv.id), {
                              archivedBy: arrayUnion(firebaseUser.uid),
                            });
                            goToList();
                          },
                        })
                      }
                      className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 font-semibold"
                    >
                      Decline
                    </button>
                    {activeInfo.otherId && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: `Block ${activeInfo.name}`,
                            description: 'Block this user and prevent future message requests or calls.',
                            confirmLabel: 'Block',
                            action: async () => {
                              await setDoc(doc(db, 'userBlocks', `${firebaseUser.uid}_${activeInfo.otherId}`), {
                                blockerId: firebaseUser.uid,
                                blockedUid: activeInfo.otherId,
                                createdAt: serverTimestamp(),
                              });
                              await updateDoc(doc(db, 'conversations', activeConv.id), {
                                archivedBy: arrayUnion(firebaseUser.uid),
                              });
                              goToList();
                            },
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold"
                      >
                        Block
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Block / Restriction Banner */}
              {(pairBlockStatus !== 'allowed' || profile.messagingRestricted) && (
                <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/30 border-b border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
                  <span>
                    {profile.messagingRestricted
                      ? 'Your messaging privileges are currently restricted by BANA Safety.'
                      : pairBlockReason}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate('/settings')}
                    className="underline font-semibold shrink-0"
                  >
                    Privacy Settings
                  </button>
                </div>
              )}

              {/* In-Chat Message Search Bar */}
              {threadSearchOpen && (
                <div className="px-4 py-2 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                  <input
                    type="search"
                    value={threadSearchQuery}
                    onChange={(e) => setThreadSearchQuery(e.target.value)}
                    placeholder="Search inside this conversation..."
                    className="flex-1 bg-transparent text-xs focus:outline-none"
                  />
                  {threadSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setThreadSearchQuery('')}
                      className="text-[11px] text-neutral-500 hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}

              {/* Active Group Call Banner inside Thread */}
              {activeConv.isGroup && activeGroupRoomsByConversation[activeConv.id] && (
                <div className="px-4 py-2.5 bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/50 flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    Group {activeGroupRoomsByConversation[activeConv.id].callType} call active (
                    {activeGroupRoomsByConversation[activeConv.id].activeParticipantIds.length}/
                    {activeGroupRoomsByConversation[activeConv.id].maxParticipants} joined)
                  </span>
                  <button
                    type="button"
                    onClick={() => joinGroupCall(activeGroupRoomsByConversation[activeConv.id])}
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  >
                    Join Call
                  </button>
                </div>
              )}

              {/* Messages Stream */}
              <div ref={scrollRef} style={chatTheme ? ({ background: chatTheme.background, '--chat-bubble': chatTheme.bubble } as React.CSSProperties) : undefined} className={`${chatTheme ? 'bana-chat-themed ' : ''}flex-1 overflow-y-auto overscroll-contain p-4 space-y-3 ${isDarkChat ? 'bana-chat-wallpaper-dark' : 'bana-chat-wallpaper'}`}>
                {messagesLoading && messages.length === 0 && <CommentSkeleton rows={4} />}
                {messagesError && (
                  <ErrorNotice message={messagesError} onRetry={() => setMessagesReload((n) => n + 1)} />
                )}
                {!messagesLoading && !messagesError && messages.length === 0 && callCount === 0 && (
                  <div className="py-16 text-center space-y-1.5">
                    <p className="text-sm font-semibold">No messages yet</p>
                    <p className="text-xs text-neutral-500">Say hello to start the conversation.</p>
                  </div>
                )}
                {messages.length >= msgLimit && (
                  <div className="text-center pb-2">
                    <button
                      type="button"
                      onClick={() => {
                        const el = scrollRef.current;
                        if (el) loadingOlderRef.current = { height: el.scrollHeight, top: el.scrollTop };
                        setMsgLimit((n) => n + 50);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-neutral-200 dark:border-neutral-800 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-900"
                    >
                      <ChevronUp className="w-3.5 h-3.5" /> Load older messages
                    </button>
                  </div>
                )}

                {messages
                  .filter((m) => {
                    if (hiddenIds.has(m.id)) return false;
                    if (!threadSearchQuery.trim()) return true;
                    const q = threadSearchQuery.toLowerCase();
                    return (
                      String(m.text || '').toLowerCase().includes(q) ||
                      String(m.fileName || '').toLowerCase().includes(q)
                    );
                  })
                  .map((m) => {
                  const mine = m.senderId === firebaseUser.uid;
                  const readCount = (m.readBy || []).length;
                  const deliveredCount = (m.deliveredTo || []).length;
                  const senderMeta = activeConv.participantMeta?.[m.senderId];
                  const canEdit =
                    mine &&
                    m.type === 'text' &&
                    !m.isDeleted &&
                    Date.now() - getCreatedMs(m.createdAt) <= EDIT_WINDOW_MS;

                  return (
                    <React.Fragment key={m.id}>
                    {!threadSearchQuery.trim() &&
                      (callSlots.get(m.id) || []).map((call) => (
                        <CallHistoryCard key={`call-${call.id}`} call={call} uid={firebaseUser.uid} />
                      ))}
                    <div
                      id={`msg-${m.id}`}
                      className={`flex flex-col ${mine ? 'items-end' : 'items-start'} group rounded-xl transition-colors duration-500 ${
                        highlightId === m.id ? 'bg-neutral-100 dark:bg-neutral-900' : ''
                      }`}
                    >
                      {activeConv.isGroup && !mine && senderMeta?.displayName && (
                        <span className="text-[11px] text-neutral-500 mb-0.5 px-1 inline-flex items-center gap-1">
                          {senderMeta.displayName}
                          <LiveVerifiedBadge uid={m.senderId} size={11} />
                        </span>
                      )}

                      {m.replyPreview && (
                        <button
                          type="button"
                          onClick={() => jumpToMessage(m.replyToId)}
                          className="max-w-[85%] sm:max-w-[70%] text-left text-[11px] text-neutral-500 mb-1 px-2 py-0.5 border-l-2 border-brand truncate hover:text-neutral-800 dark:hover:text-neutral-200"
                          title="Go to original message"
                        >
                          Replying to: {replyLabel(m.replyPreview)}
                        </button>
                      )}

                      <div className="flex items-end gap-1.5 max-w-[85%] sm:max-w-[70%]">
                        <div
                          {...(m.isDeleted ? {} : bindMessagePress(m))}
                          data-mine={mine && !m.isDeleted && (m.type === 'text' || m.type === 'voice')}
                          data-sticker={!m.isDeleted && m.fileName === 'sticker'}
                          style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none', touchAction: 'pan-y' } as React.CSSProperties}
                          className={`text-sm space-y-1.5 min-w-0 ${!m.isDeleted && (m.type === 'image' || m.type === 'video') ? 'p-0 overflow-hidden rounded-2xl' : `px-3.5 py-2.5 ${getBubbleClasses(mine, m.isDeleted)}`}`}
                        >
                          {m.isDeleted ? (
                            <p className="text-xs">Message deleted</p>
                          ) : (
                            <>
                              {m.type === 'image' && m.mediaUrl && (
                                <img loading="lazy"
                                  src={m.mediaUrl}
                                  alt={m.fileName || 'Attachment'}
                                  referrerPolicy="no-referrer"
                                  className="block max-w-full h-auto max-h-80 rounded-2xl"
                                />
                              )}
                              {m.type === 'video' && m.mediaUrl && (
                                <video src={m.mediaUrl} controls playsInline preload="metadata" className="block max-w-full max-h-80 rounded-2xl bg-black" />
                              )}
                              {m.type === 'voice' && m.mediaUrl && (
                                <VoicePlayer
                                  audioUrl={m.mediaUrl}
                                  durationSeconds={m.audioDuration || 10}
                                  waveform={m.audioWaveform}
                                  inBubble={mine ? 'mine' : 'theirs'}
                                />
                              )}
                              {m.type === 'audio' && m.mediaUrl && (
                                <div className="space-y-1">
                                  <div className="flex items-center gap-1.5 text-xs font-medium">
                                    <Music className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">{m.fileName || 'Audio Track'}</span>
                                  </div>
                                  <audio src={m.mediaUrl} controls className="h-9 max-w-[240px]" />
                                </div>
                              )}
                              {m.type === 'file' && m.mediaUrl && (
                                <a
                                  href={m.mediaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-2 underline text-xs"
                                >
                                  <FileText className="w-4 h-4 shrink-0" />
                                  {m.fileName || 'Download File'}
                                </a>
                              )}

                              {(m.type === 'shared_post' || m.type === 'shared_reel') && m.sharedSnapshot && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if ((m.sharedSnapshot?.targetType as string) === 'story') {
                                      navigate(`/discover?story=${encodeURIComponent(m.sharedTargetId || '')}`);
                                    } else if (m.type === 'shared_reel' && m.sharedTargetId) {
                                      navigate(`/reels?reel=${encodeURIComponent(m.sharedTargetId)}`);
                                    } else {
                                      navigate(`/profile/${m.sharedSnapshot!.authorUsername}`);
                                    }
                                  }}
                                  className={`w-full text-left rounded-xl p-2.5 border space-y-1.5 transition-opacity hover:opacity-95 ${
                                    mine
                                      ? 'bg-black/15 border-white/20 text-white'
                                      : 'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                                    <span className="inline-flex items-center gap-1">
                                      {m.type === 'shared_reel' && <Film className="w-3.5 h-3.5" />}
                                      {m.sharedSnapshot.authorName} (@{m.sharedSnapshot.authorUsername})
                                    </span>
                                    <ExternalLink className="w-3 h-3 opacity-75 shrink-0" />
                                  </div>
                                  {m.sharedSnapshot.mediaUrl && (
                                    <img loading="lazy"
                                      src={m.sharedSnapshot.mediaUrl}
                                      alt="Shared preview"
                                      referrerPolicy="no-referrer"
                                      className="rounded-lg max-h-40 w-full object-cover"
                                    />
                                  )}
                                  {m.sharedSnapshot.content && (
                                    <p className="text-xs opacity-90 line-clamp-2">{m.sharedSnapshot.content}</p>
                                  )}
                                </button>
                              )}

                              {m.text && <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"><LinkifiedText text={m.text} /></p>}
                            </>
                          )}

                          <div
                            className={`flex items-center justify-end gap-1 text-[10px] ${
                              mine && bubbleStyle !== 'soft' ? 'text-white/75' : 'text-neutral-400'
                            }`}
                          >
                            {m.isEdited && <span>Edited ·</span>}
                            <span>{formatRelativeTime(m.createdAt)}</span>
                            {mine && (
                              readCount > 1 && settings?.showReadReceipts !== false ? (
                                <span title="Seen">
                                  <CheckCheck className={`w-3.5 h-3.5 ${bubbleStyle === 'classic' ? 'text-blue-200' : 'text-brand'}`} />
                                </span>
                              ) : deliveredCount > 1 ? (
                                <span title="Delivered">
                                  <CheckCheck className="w-3.5 h-3.5 opacity-80" />
                                </span>
                              ) : (
                                <span title="Sent">
                                  <Check className="w-3 h-3 opacity-80" />
                                </span>
                              )
                            )}
                          </div>
                        </div>

                        {!m.isDeleted && (
                          <div className="hidden md:flex opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setReactTargetId(reactTargetId === m.id ? null : m.id)}
                              className="p-1 text-neutral-400 hover:text-brand"
                              title="React"
                            >
                              <Smile className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              className="p-1 text-neutral-400 hover:text-brand"
                              title="Reply"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            {m.text && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!navigator.clipboard?.writeText) {
                                    toast.error('Copying is not supported in this browser.');
                                    return;
                                  }
                                  navigator.clipboard
                                    .writeText(m.text || '')
                                    .then(() => toast.info('Message copied.'))
                                    .catch(() => toast.error('Could not copy the message.'));
                                }}
                                className="p-1 text-neutral-400 hover:text-brand"
                                title="Copy text"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!mine && (
                              <button
                                type="button"
                                onClick={() =>
                                  setReportTarget({
                                    type: 'message',
                                    id: m.id,
                                    evidence: m.text || undefined,
                                    conversationId: activeConv.id,
                                  })
                                }
                                className="p-1 text-neutral-400 hover:text-amber-500"
                                title="Report message"
                                aria-label="Report message"
                              >
                                <Flag className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMsg(m);
                                  setTextInput(m.text || '');
                                }}
                                className="p-1 text-neutral-400 hover:text-brand"
                                title="Edit (within 15m)"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {mine && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Delete Message',
                                    description: 'Delete this message for everyone in the conversation?',
                                    confirmLabel: 'Delete',
                                    action: async () => {
                                      await updateDoc(doc(db, 'messages', m.id), {
                                        isDeleted: true,
                                        text: '',
                                        mediaUrl: '',
                                        updatedAt: serverTimestamp(),
                                      });
                                    },
                                  })
                                }
                                className="p-1 text-neutral-400 hover:text-red-500"
                                title="Delete message"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {reactTargetId === m.id && (
                        <div className="mt-1 flex items-center gap-1 rounded-full border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 py-1 shadow">
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              title={REACTION_LABELS[emoji]}
                              onClick={async () => {
                                await updateDoc(doc(db, 'messages', m.id), buildReactionUpdate(m.reactions, emoji, firebaseUser.uid));
                                setReactTargetId(null);
                              }}
                              className="text-sm hover:scale-125 transition-transform px-0.5"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}

                      {mine && m.id === lastSeenMineId && (
                        <div className="flex items-center gap-1 mt-0.5 pr-1" aria-label="Seen">
                          <div className="flex -space-x-1.5">
                            {(m.readBy || [])
                              .filter((x) => x !== firebaseUser.uid)
                              .slice(0, 3)
                              .map((uid) => (
                                <Avatar
                                  key={uid}
                                  src={activeConv.participantMeta?.[uid]?.avatarUrl || peerProfiles[uid]?.avatarUrl}
                                  name={activeConv.participantMeta?.[uid]?.displayName || peerProfiles[uid]?.displayName || 'User'}
                                  size="xs"
                                />
                              ))}
                          </div>
                          <span className="text-[10px] text-neutral-500">Seen</span>
                        </div>
                      )}

                      {m.reactions && Object.values(m.reactions).some((arr) => arr.length > 0) && (
                        <div className="flex items-center gap-1 mt-1 text-xs">
                          {Object.entries(m.reactions)
                            .filter(([, users]) => users.length > 0)
                            .map(([emoji, users]) => (
                              <span
                                key={emoji}
                                title={users
                                  .map((u) => (u === firebaseUser.uid ? 'You' : activeConv.participantMeta?.[u]?.displayName || peerProfiles[u]?.displayName || 'User'))
                                  .join(', ')}
                                className="px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-[11px]"
                              >
                                {emoji} {users.length}
                              </span>
                            ))}
                        </div>
                      )}
                    </div>
                    </React.Fragment>
                  );
                })}
                {!threadSearchQuery.trim() &&
                  callTail.map((call) => <CallHistoryCard key={`call-${call.id}`} call={call} uid={firebaseUser.uid} />)}
                {outgoing && outgoing.convId === activeConv.id && (
                  <div className="flex flex-col items-end gap-1" role="status">
                    <div className="relative max-w-[75%] overflow-hidden rounded-2xl">
                      {outgoing.voice ? (
                        <div className="px-5 py-3 bg-brand-solid text-white text-sm">Voice message · {outgoing.voice.duration}s</div>
                      ) : outgoing.file.type.startsWith('video/') ? (
                        <video src={outgoing.url} muted playsInline className="block max-h-80 max-w-full" />
                      ) : outgoing.file.type.startsWith('image/') ? (
                        <img src={outgoing.url} alt="Sending" className="block max-h-80 max-w-full" />
                      ) : (
                        <div className="px-5 py-3 bg-brand-solid text-white text-sm truncate">{outgoing.file.name}</div>
                      )}
                      {!outgoing.failed && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                          <span className="h-8 w-8 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                        </div>
                      )}
                    </div>
                    {outgoing.failed ? (
                      <button type="button" onClick={() => void handleFileUpload(outgoing.file, outgoing.kind, outgoing.voice)} className="text-[11px] font-semibold text-rose-500 underline">Not sent. Tap to retry</button>
                    ) : (
                      <span className="text-[11px] text-neutral-500 tabular-nums">Sending {Math.round(uploadPct)}%</span>
                    )}
                  </div>
                )}
                <div ref={bottomRef} />
              </div>

              {/* Input Footer */}
              <div
                className={`p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t space-y-2 shrink-0 ${
                  isDarkChat ? 'border-neutral-800 bg-neutral-950' : 'border-neutral-200 bg-white'
                }`}
              >
                {errorMsg && (
                  <div className="flex items-center justify-between gap-2 text-xs text-red-500">
                    <span>{errorMsg}</span>
                    {failedPayload && (
                      <button
                        type="button"
                        onClick={() => void sendSafely(failedPayload)}
                        className="shrink-0 px-2.5 py-1 rounded-lg border border-red-300 font-semibold hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
                {(replyTo || editingMsg) && (
                  <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900">
                    <span className="truncate">
                      {editingMsg ? 'Editing message (15m window)' : `Replying to: ${replyLabel(replyTo?.text || replyTo?.type)}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReplyTo(null);
                        setEditingMsg(null);
                        setTextInput('');
                      }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {showVoice && pairBlockStatus === 'allowed' && !profile.messagingRestricted && (
                  <VoiceRecorder
 autoStart
                    uid={firebaseUser.uid}
                    storagePrefix={`messages/${activeConv.id}`}
                    submitLabel="Send Voice"
                    onCancel={() => setShowVoice(false)}
                    onSend={
                      uploading
                        ? undefined
                        : (blob, duration, waveform) => {
                            setShowVoice(false);
                            const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
                            void handleFileUpload(new File([blob], `voice_${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' }), 'file', { duration, waveform });
                          }
                    }
                    onUploaded={async (payload) => {
                      await sendMessage({
                        type: 'voice',
                        mediaUrl: payload.audioUrl,
                        audioDuration: payload.durationSeconds,
                        audioWaveform: payload.waveform,
                      });
                      setShowVoice(false);
                    }}
                  />
                )}

                {pendingMedia && pendingMedia.convId === activeConv.id && (
                  <div className="px-3 pt-2">
                    <div className="relative inline-block">
                      {pendingMedia.file.type.startsWith('video/') ? (
                        <video src={pendingMedia.url} muted playsInline className="h-28 w-24 rounded-2xl object-cover bg-black" />
                      ) : (
                        <img src={pendingMedia.url} alt="Selected photo" className="h-28 w-24 rounded-2xl object-cover" />
                      )}
                      <button type="button" onClick={() => setPendingMedia(null)} aria-label="Remove selected media" className="absolute top-1 right-1 h-7 w-7 rounded-full bg-black/70 text-white flex items-center justify-center">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = textInput.trim();
                    if (pendingMedia && pendingMedia.convId === activeConv.id) {
                      if (uploading) return;
                      const { file } = pendingMedia;
                      setPendingMedia(null);
                      void handleFileUpload(file, 'image').then(() => {
                        if (text) void sendSafely({ type: 'text', text });
                      });
                      return;
                    }
                    if (!text) return;
                    void sendSafely({ type: 'text', text });
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f && activeConv) setPendingMedia({ file: f, url: URL.createObjectURL(f), convId: activeConv.id });
                    }}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.txt,.zip,.doc,.docx,.mp3,.m4a,.wav,.ogg,audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleFileUpload(f, 'file');
                    }}
                  />

                  <button
                    type="button"
                    disabled={uploading || pairBlockStatus !== 'allowed' || profile.messagingRestricted}
                    onClick={() => imageInputRef.current?.click()}
                    className="h-10 w-10 rounded-full text-brand hover:bg-brand/10 flex items-center justify-center shrink-0 disabled:opacity-40"
                    title="Share photo or video"
                  >
                    <ImageIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={uploading || pairBlockStatus !== 'allowed' || profile.messagingRestricted}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-10 w-10 rounded-full text-brand hover:bg-brand/10 flex items-center justify-center shrink-0 disabled:opacity-40"
                    title="Share safe file"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label="Stickers" title="Stickers" disabled={pairBlockStatus !== 'allowed' || profile.messagingRestricted} onClick={() => setSheet('stickers')}
                    className="h-10 w-9 rounded-full text-brand flex items-center justify-center shrink-0 disabled:opacity-40"><Sticker className="w-5 h-5" /></button>
                  <button type="button" aria-label="Chat theme" title="Chat theme" onClick={() => setSheet('theme')}
                    className="h-10 w-9 rounded-full text-brand flex items-center justify-center shrink-0"><Palette className="w-5 h-5" /></button>
                  <button
                    type="button"
                    disabled={pairBlockStatus !== 'allowed' || profile.messagingRestricted}
                    onClick={() => setShowVoice((v) => !v)}
                    className="h-10 w-10 rounded-full text-brand hover:bg-brand/10 flex items-center justify-center shrink-0 disabled:opacity-40"
                    title="Send voice message"
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    disabled={pairBlockStatus !== 'allowed' || profile.messagingRestricted}
                    value={textInput}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      sendTypingPing();
                    }}
                    placeholder={
                      pairBlockStatus !== 'allowed'
                        ? 'Messaging unavailable'
                        : uploading
                        ? 'Uploading attachment...'
                        : 'Write a message...'
                    }
                    enterKeyHint="send"
                    autoComplete="off"
                    autoCorrect="on"
                    onFocus={() => window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 250)}
                    className={`flex-1 min-w-0 h-11 rounded-full border px-4 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand/40 disabled:opacity-50 ${
                      isDarkChat
                        ? 'border-neutral-800 bg-neutral-900 text-white'
                        : 'border-[#E3E9F2] bg-neutral-100 text-neutral-950'
                    }`}
                  />

                  <button
                    type="submit"
                    disabled={(!textInput.trim() && !(pendingMedia && pendingMedia.convId === activeConv.id)) || uploading || pairBlockStatus !== 'allowed' || profile.messagingRestricted}
                    className="h-11 w-11 rounded-full bg-brand-solid text-white text-xs font-semibold hover:bg-brand-solid-hover disabled:opacity-50 inline-flex items-center justify-center shrink-0 shadow-sm"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="h-14 w-14 rounded-2xl bg-brand/10 text-brand flex items-center justify-center">
                <Users className="w-7 h-7" />
              </div>
              <h2 className="font-display font-bold text-lg">BANA Messenger</h2>
              <p className="text-xs text-neutral-500 max-w-xs">
                Real-time 1-to-1 and group chats, voice notes with speed controls, and peer-to-peer WebRTC audio & video calls.
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="px-4 py-2 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-xs font-semibold"
              >
                New Conversation
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Message action sheet (long-press on touch, right-click on desktop) */}
      {actionMsg && activeConv && (() => {
        const m = actionMsg;
        const mine = m.senderId === firebaseUser.uid;
        const canEditNow =
          mine && m.type === 'text' && !m.isDeleted && Date.now() - getCreatedMs(m.createdAt) <= EDIT_WINDOW_MS;
        const close = () => setActionMsg(null);
        const item =
          'w-full flex items-center gap-3 min-h-[48px] px-4 text-sm font-medium text-left hover:bg-neutral-100 dark:hover:bg-neutral-900';
        return (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/50" onClick={close}>
            <div
              role="dialog"
              aria-label="Message actions"
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]"
            >
              <div className="flex items-center justify-around gap-1 px-3 py-3 border-b border-neutral-200 dark:border-neutral-800">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`React ${REACTION_LABELS[emoji] || emoji}`}
                    title={REACTION_LABELS[emoji]}
                    onClick={async () => {
                      close();
                      await updateDoc(doc(db, 'messages', m.id), buildReactionUpdate(m.reactions, emoji, firebaseUser.uid)).catch(() =>
                        toast.error('Could not add your reaction.')
                      );
                    }}
                    className="h-11 w-11 rounded-full text-xl hover:bg-neutral-100 dark:hover:bg-neutral-900 active:scale-95"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              <div className="py-1">
                <button type="button" className={item} onClick={() => { setReplyTo(m); setEditingMsg(null); close(); }}>
                  <Reply className="w-4 h-4" /> Reply
                </button>
                {m.text && (
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      close();
                      if (!navigator.clipboard?.writeText) return toast.error('Copying is not supported in this browser.');
                      navigator.clipboard
                        .writeText(m.text || '')
                        .then(() => toast.info('Message copied.'))
                        .catch(() => toast.error('Could not copy the message.'));
                    }}
                  >
                    <Copy className="w-4 h-4" /> Copy text
                  </button>
                )}
                {canEditNow && (
                  <button type="button" className={item} onClick={() => { setEditingMsg(m); setTextInput(m.text || ''); setReplyTo(null); close(); }}>
                    <Edit3 className="w-4 h-4" /> Edit (within 15 min)
                  </button>
                )}
                <button
                  type="button"
                  className={item}
                  onClick={() => {
                    close();
                    setConfirmState({
                      title: 'Delete for me',
                      description: 'Remove this message from this device only. The other person will still see it.',
                      confirmLabel: 'Delete for me',
                      action: async () => hideMessageForMe(m.id),
                    });
                  }}
                >
                  <Trash2 className="w-4 h-4" /> Delete for me
                </button>
                {mine && (
                  <button
                    type="button"
                    className={`${item} text-red-600`}
                    onClick={() => {
                      close();
                      setConfirmState({
                        title: 'Delete for everyone',
                        description: 'Delete this message for everyone in the conversation?',
                        confirmLabel: 'Delete for everyone',
                        action: async () => {
                          await updateDoc(doc(db, 'messages', m.id), {
                            isDeleted: true,
                            text: '',
                            mediaUrl: '',
                            updatedAt: serverTimestamp(),
                          });
                        },
                      });
                    }}
                  >
                    <Trash2 className="w-4 h-4" /> Delete for everyone
                  </button>
                )}
                {!mine && (
                  <button
                    type="button"
                    className={item}
                    onClick={() => {
                      close();
                      setReportTarget({ type: 'message', id: m.id, evidence: m.text || undefined, conversationId: activeConv.id });
                    }}
                  >
                    <Flag className="w-4 h-4" /> Report message
                  </button>
                )}
              </div>
              <p className="px-4 py-2.5 text-[11px] text-neutral-500 border-t border-neutral-200 dark:border-neutral-800">
                Sent {new Date(getCreatedMs(m.createdAt)).toLocaleString()}
              </p>
            </div>
          </div>
        );
      })()}

      {/* Group Management Modal */}
      <GroupManageModal
        isOpen={groupModalOpen}
        conversation={activeConv}
        onClose={() => setGroupModalOpen(false)}
        onLeftGroup={() => goToList()}
      />

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div className="bana-pop-wrap fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bana-pop w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Start Chat or Group</h3>
              <button type="button" onClick={() => setNewChatOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name or @username..."
              className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 text-sm"
            />

            {selectedUids.length > 1 && (
              <div className="space-y-2">
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name (required or auto-named)"
                  className="w-full h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 text-sm"
                />
                <input
                  type="text"
                  value={groupDescription}
                  onChange={(e) => setGroupDescription(e.target.value)}
                  placeholder="Group description (optional)"
                  className="w-full h-9 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 px-3 text-xs"
                />
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {userResults
                .filter((u) =>
                  `${u.displayName} ${u.username}`.toLowerCase().includes(userSearch.toLowerCase())
                )
                .map((u) => {
                  const chosen = selectedUids.some((s) => s.uid === u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() =>
                        setSelectedUids((prev) =>
                          chosen ? prev.filter((p) => p.uid !== u.uid) : [...prev, u]
                        )
                      }
                      className={`w-full p-2.5 rounded-xl flex items-center justify-between text-left border ${
                        chosen
                          ? 'border-brand bg-blue-50 dark:bg-blue-950/30'
                          : 'border-neutral-200 dark:border-neutral-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                        <div>
                          <p className="text-xs font-semibold flex items-center gap-1">{u.displayName}<LiveVerifiedBadge uid={u.uid} size={12} /></p>
                          <p className="text-[11px] text-neutral-500">@{u.username}</p>
                        </div>
                      </div>
                      {chosen && <Check className="w-4 h-4 text-brand" />}
                    </button>
                  );
                })}
            </div>

            <button
              type="button"
              disabled={selectedUids.length === 0}
              onClick={handleCreateConversation}
              className="w-full h-10 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white text-xs font-semibold disabled:opacity-50"
            >
              {selectedUids.length > 1 ? 'Create Group Chat' : 'Open Conversation'}
            </button>
          </div>
        </div>
      )}

      <ReportDialog
        open={Boolean(reportTarget)}
        targetType={reportTarget?.type || 'conversation'}
        targetId={reportTarget?.id || ''}
        evidence={reportTarget?.evidence}
        context={{ conversationId: reportTarget?.conversationId }}
        title={reportTarget?.type === 'message' ? 'Report message' : 'Report conversation'}
        onClose={() => setReportTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Confirm'}
        onConfirm={async () => {
          if (confirmState) {
            await confirmState.action();
            setConfirmState(null);
          }
        }}
        onCancel={() => setConfirmState(null)}
      />
      <CreateModal
        isOpen={storyComposerOpen}
        initialMode="story"
        onClose={() => setStoryComposerOpen(false)}
        onCreated={() => setStoryComposerOpen(false)}
      />
      {sheet === 'theme' && activeConv && <ThemeSheet chatId={activeConv.id} onClose={() => setSheet('')} />}
      {sheet === 'stickers' && activeConv && (
        <StickerSheet uid={firebaseUser.uid} chatId={activeConv.id} onClose={() => setSheet('')}
          onSend={(url) => void sendMessage({ type: 'image', mediaUrl: url, fileName: 'sticker' })} />
      )}
    </AppShell>
  );
}
