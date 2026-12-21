import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Image as ImageIcon, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useToast } from '@/src/contexts/ToastContext';
import { getSocialRelationship } from '@/src/lib/socialGraph';
import {
  addStory, canViewHighlight, isFail, coverUrl, createHighlight, deleteHighlight, moveItem, removeStory, renameHighlight, reorderHighlights,
  setCover, sortHighlights, MAX_HIGHLIGHTS, MAX_TITLE_LENGTH, type Highlight, type Result, type StoryLike,
} from '@/src/lib/storyHighlights';
import {
  fetchHighlightsForOwner, fetchOwnStoriesForHighlights, type HighlightAudienceScope, newHighlightId, removeHighlight, saveHighlight, saveHighlightOrder,
} from '@/src/lib/storyHighlightsStore';

interface Props {
  ownerId: string;
  viewerUid: string | null;
  isOwner: boolean;
  isAdmin?: boolean;
}

const ring = 'w-16 h-16 rounded-full p-[2px] bg-gradient-to-tr from-brand to-indigo-500';
const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50';

function Cover({ h, size = 'w-full h-full' }: { h: Highlight; size?: string }) {
  const url = coverUrl(h);
  return url ? (
    <img src={url} alt="" className={`${size} rounded-full object-cover bg-neutral-200 dark:bg-neutral-800`} loading="lazy" />
  ) : (
    <div className={`${size} rounded-full bg-neutral-200 dark:bg-neutral-800 flex items-center justify-center text-neutral-500`}><ImageIcon className="w-5 h-5" /></div>
  );
}

export function ProfileHighlights({ ownerId, viewerUid, isOwner, isAdmin = false }: Props) {
  const toast = useToast();
  const [list, setList] = useState<Highlight[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<{ h: Highlight; i: number } | null>(null);
  const [managing, setManaging] = useState<Highlight | 'new' | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      if (isOwner) { setList(await fetchHighlightsForOwner(ownerId, 'owner')); return; }
      const rel = viewerUid ? await getSocialRelationship(viewerUid, ownerId) : null;
      const blocked = !!rel && (rel.isBlockedByMe || rel.amIBlocked);
      if (blocked && !isAdmin) { setList([]); return; }
      const isFriend = rel?.friendStatus === 'friends';
      const scopes: HighlightAudienceScope[] = ['public'];
      if (rel && (rel.isFollowing || isFriend)) scopes.push('followers');
      if (rel && isFriend) scopes.push('friends');
      const all = await fetchHighlightsForOwner(ownerId, scopes);
      const viewer = rel ? { isFollowing: rel.isFollowing, isFriend, blockedEitherWay: blocked } : null;
      setList(isAdmin ? all : all.filter((h) => canViewHighlight(h, viewerUid, viewer)));
    } catch {
      setList([]);
      setError('Highlights could not be loaded.');
    }
  }, [ownerId, viewerUid, isOwner, isAdmin]);

  useEffect(() => { void load(); }, [load]);

  const persist = async (next: Highlight, okMsg?: string) => {
    try { await saveHighlight(next); if (okMsg) toast.success(okMsg); await load(); return true; }
    catch (e: any) { toast.error(String(e?.message || 'Could not save the highlight.')); return false; }
  };

  if (list === null) return <div className="h-20" aria-busy="true" />;
  if (!isOwner && list.length === 0 && !error) return null;

  return (
    <section aria-label="Story highlights" className="mt-4">
      <div className="flex items-start gap-4 overflow-x-auto no-scrollbar pb-1">
        {isOwner && list.length < MAX_HIGHLIGHTS && (
          <button type="button" onClick={() => setManaging('new')} className="flex flex-col items-center gap-1 shrink-0 w-16" aria-label="New highlight">
            <span className="w-16 h-16 rounded-full border-2 border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-center text-neutral-500"><Plus className="w-6 h-6" /></span>
            <span className="text-[11px] text-neutral-500">New</span>
          </button>
        )}
        {sortHighlights(list).map((h) => (
          <div key={h.id} className="flex flex-col items-center gap-1 shrink-0 w-16">
            <button type="button" onClick={() => h.items.length && setViewing({ h, i: 0 })} className={ring} aria-label={`Open highlight ${h.title}`}>
              <span className="block w-full h-full rounded-full bg-white dark:bg-neutral-950 p-[2px]"><Cover h={h} /></span>
            </button>
            <span className="text-[11px] max-w-full truncate" title={h.title}>{h.title}</span>
            {isOwner && (
              <button type="button" onClick={() => setManaging(h)} className="text-[11px] text-brand inline-flex items-center gap-0.5" aria-label={`Edit highlight ${h.title}`}>
                <Pencil className="w-3 h-3" /> Edit
              </button>
            )}
          </div>
        ))}
      </div>
      {error && <p className="text-xs text-danger-fg mt-2" role="alert">{error} <button type="button" className="underline" onClick={() => void load()}>Retry</button></p>}
      {isOwner && list.length === 0 && !error && <p className="text-xs text-neutral-500 mt-2">Keep your best stories on your profile. Tap New to create a highlight.</p>}

      {viewing && (
        <div className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center" role="dialog" aria-modal="true" aria-label={viewing.h.title}>
          <button type="button" className="absolute top-4 right-4 text-white p-2" aria-label="Close" onClick={() => setViewing(null)}><X className="w-6 h-6" /></button>
          <button type="button" className="absolute left-2 text-white p-3 disabled:opacity-30" aria-label="Previous" disabled={viewing.i === 0} onClick={() => setViewing({ ...viewing, i: viewing.i - 1 })}><ChevronLeft className="w-7 h-7" /></button>
          <div className="max-w-md w-full px-12 text-center text-white">
            <p className="text-sm font-semibold mb-2">{viewing.h.title} · {viewing.i + 1}/{viewing.h.items.length}</p>
            {(() => {
              const it = viewing.h.items[viewing.i];
              const src = it.mediaUrl || it.backupMediaUrl;
              if (it.mediaType === 'video' && src) return <video key={it.storyId} src={src} controls playsInline className="max-h-[70vh] w-full rounded-xl bg-black" />;
              if (it.mediaType === 'image' && src) return <img key={it.storyId} src={src} alt={it.caption || ''} className="max-h-[70vh] w-full object-contain rounded-xl" />;
              return <div className={`rounded-xl p-8 min-h-[40vh] flex items-center justify-center text-lg ${it.bgGradient || 'bg-neutral-800'}`}>{it.caption || ''}</div>;
            })()}
            {viewing.h.items[viewing.i].caption && viewing.h.items[viewing.i].mediaType !== 'text' && <p className="mt-3 text-sm">{viewing.h.items[viewing.i].caption}</p>}
          </div>
          <button type="button" className="absolute right-2 text-white p-3 disabled:opacity-30" aria-label="Next" disabled={viewing.i >= viewing.h.items.length - 1} onClick={() => setViewing({ ...viewing, i: viewing.i + 1 })}><ChevronRight className="w-7 h-7" /></button>
        </div>
      )}

      {managing && isOwner && (
        <ManageHighlight
          ownerId={ownerId}
          target={managing}
          all={list}
          onClose={() => setManaging(null)}
          onSaved={async () => { await load(); }}
          persist={persist}
          onReorder={async (from, to) => {
            const r = reorderHighlights(list, from, to);
            if (isFail(r)) { toast.error(r.error); return; }
            try { await saveHighlightOrder(r.value); await load(); } catch { toast.error('Could not save the new order.'); }
          }}
          onDelete={async (id) => {
            try { await removeHighlight(id); const rest = deleteHighlight(list, id); if (rest.length) await saveHighlightOrder(rest); toast.success('Highlight deleted.'); setManaging(null); await load(); }
            catch { toast.error('Could not delete the highlight.'); }
          }}
        />
      )}
    </section>
  );
}

interface ManageProps {
  ownerId: string;
  target: Highlight | 'new';
  all: Highlight[];
  onClose: () => void;
  onSaved: () => Promise<void>;
  persist: (h: Highlight, okMsg?: string) => Promise<boolean>;
  onReorder: (from: number, to: number) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

function ManageHighlight({ ownerId, target, all, onClose, onSaved, persist, onReorder, onDelete }: ManageProps) {
  const toast = useToast();
  const [stories, setStories] = useState<Array<StoryLike & { createdMs: number }> | null>(null);
  const [current, setCurrent] = useState<Highlight | null>(target === 'new' ? null : target);
  const [title, setTitle] = useState(target === 'new' ? '' : target.title);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => { fetchOwnStoriesForHighlights(ownerId).then(setStories).catch(() => setStories([])); }, [ownerId]);
  const inHighlight = useMemo(() => new Set(current?.items.map((i) => i.storyId) ?? []), [current]);
  const apply = async (r: Result<Highlight>, msg?: string) => {
    if (isFail(r)) { toast.error(r.error); return; }
    setBusy(true);
    const ok = await persist(r.value, msg);
    setBusy(false);
    if (ok) { setCurrent(r.value); await onSaved(); }
  };

  const toggleStory = async (s: StoryLike) => {
    if (!current) {
      await apply(createHighlight({ id: newHighlightId(), ownerId, title, first: s, existingCount: all.length, nowMs: Date.now() }), 'Highlight created.');
      return;
    }
    await apply(inHighlight.has(s.id) ? removeStory(current, s.id) : addStory(current, s, Date.now()));
  };
  const idx = current ? sortHighlights(all).findIndex((h) => h.id === current.id) : -1;

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Manage highlight">
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold text-base">{current ? 'Edit highlight' : 'New highlight'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex gap-2">
          <input className="flex-1 h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-transparent px-3 text-sm" maxLength={MAX_TITLE_LENGTH + 5} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Highlight name" aria-label="Highlight name" />
          {current && <button type="button" className={btn} disabled={busy || title === current.title} onClick={() => void apply(renameHighlight(current, title), 'Renamed.')}>Rename</button>}
        </div>

        {current && current.items.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold">In this highlight ({current.items.length})</p>
            <ul className="space-y-1.5">
              {current.items.map((it, n) => (
                <li key={it.storyId} className="flex items-center gap-2 text-xs">
                  {it.mediaUrl || it.backupMediaUrl ? <img src={it.mediaUrl || it.backupMediaUrl} alt="" className="w-10 h-10 rounded-lg object-cover" /> : <span className="w-10 h-10 rounded-lg bg-neutral-200 dark:bg-neutral-800" />}
                  <span className="flex-1 truncate">{it.caption || `Story ${n + 1}`}{current.coverStoryId === it.storyId ? ' · cover' : ''}</span>
                  <button type="button" className={btn} disabled={busy || current.coverStoryId === it.storyId} onClick={() => void apply(setCover(current, it.storyId), 'Cover updated.')}>Cover</button>
                  <button type="button" aria-label="Move up" className={btn} disabled={busy || n === 0} onClick={() => void apply(moveItem(current, n, n - 1))}><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button type="button" aria-label="Move down" className={btn} disabled={busy || n === current.items.length - 1} onClick={() => void apply(moveItem(current, n, n + 1))}><ArrowDown className="w-3.5 h-3.5" /></button>
                  <button type="button" aria-label="Remove story" className={btn} disabled={busy} onClick={() => void apply(removeStory(current, it.storyId))}><Trash2 className="w-3.5 h-3.5" /></button>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-neutral-500">Who can see this highlight: {current.visibility === 'public' ? 'everyone' : current.visibility === 'followers' ? 'followers and friends' : current.visibility === 'friends' ? 'friends only' : 'only you'} (the strictest audience of its stories).</p>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-xs font-semibold">{current ? 'Add or remove stories' : 'Pick the first story'}</p>
          {stories === null && <p className="text-xs text-neutral-500" role="status">Loading your stories…</p>}
          {stories && stories.length === 0 && <p className="text-xs text-neutral-500">You have no stories to add yet. Post a story first.</p>}
          <div className="grid grid-cols-4 gap-2">
            {(stories ?? []).map((s) => {
              const src = s.mediaUrl || s.backupMediaUrl;
              const on = inHighlight.has(s.id);
              return (
                <button key={s.id} type="button" disabled={busy || (!current && !title.trim())} onClick={() => void toggleStory(s)} aria-pressed={on}
                  title={!current && !title.trim() ? 'Enter a name first' : undefined}
                  className={`relative aspect-[3/4] rounded-lg overflow-hidden border-2 ${on ? 'border-brand' : 'border-transparent'} bg-neutral-200 dark:bg-neutral-800 disabled:opacity-50`}>
                  {src ? <img src={src} alt={s.caption || 'Story'} className="w-full h-full object-cover" loading="lazy" /> : <span className="text-[10px] p-1">{s.caption || 'Text story'}</span>}
                  {on && <span className="absolute top-1 right-1 text-[10px] bg-brand-solid text-white rounded px-1">Added</span>}
                </button>
              );
            })}
          </div>
        </div>

        {current && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <button type="button" className={btn} disabled={busy || idx <= 0} onClick={() => void onReorder(idx, idx - 1)}><ArrowUp className="w-3.5 h-3.5" /> Move earlier</button>
            <button type="button" className={btn} disabled={busy || idx < 0 || idx >= all.length - 1} onClick={() => void onReorder(idx, idx + 1)}><ArrowDown className="w-3.5 h-3.5" /> Move later</button>
            {!confirmDelete ? (
              <button type="button" className={`${btn} ml-auto text-danger-fg`} onClick={() => setConfirmDelete(true)}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
            ) : (
              <span className="ml-auto flex items-center gap-2 text-xs">
                Delete this highlight?
                <button type="button" className={`${btn} text-danger-fg`} disabled={busy} onClick={() => void onDelete(current.id)}>Yes, delete</button>
                <button type="button" className={btn} onClick={() => setConfirmDelete(false)}>Cancel</button>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
