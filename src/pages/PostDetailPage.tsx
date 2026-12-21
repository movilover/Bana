import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { useAuth } from '@/src/contexts/AuthContext';
import type { BanaPost } from '@/src/types/bana';
import { PostCard } from '@/src/components/feed/PostCard';
import { ErrorNotice } from '@/src/components/common/Skeletons';
import { getSocialRelationship } from '@/src/lib/socialGraph';
import { decidePostView, POST_UNAVAILABLE_MESSAGE } from '@/src/lib/postVisibility';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unavailable'; signIn: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; post: BanaPost };

/**
 * /post/:postId — a shareable permalink for a single post.
 * Visibility is checked with `decidePostView` (fail closed) and the read itself is also subject to Firestore rules.
 * The unavailable message never reveals whether a post exists or why it is hidden.
 */
export function PostDetailPage() {
  const { postId = '' } = useParams();
  const navigate = useNavigate();
  const { firebaseUser, adminRole, openAuthModal } = useAuth();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    if (!postId) { setState({ kind: 'unavailable', signIn: false }); return; }
    try {
      const snap = await getDoc(doc(db, 'posts', postId));
      if (!snap.exists()) { setState({ kind: 'unavailable', signIn: false }); return; }
      const post = { id: snap.id, ...(snap.data() as any) } as BanaPost;
      const viewerUid = firebaseUser?.uid || null;
      const rel = viewerUid && viewerUid !== post.authorId ? await getSocialRelationship(viewerUid, post.authorId) : null;
      const decision = decidePostView(
        post,
        viewerUid,
        rel ? { isFollowing: rel.isFollowing, isFriend: rel.friendStatus === 'friends', blockedEitherWay: rel.isBlockedByMe || rel.amIBlocked } : null,
        { isAdmin: !!adminRole },
      );
      if (decision.allowed) setState({ kind: 'ready', post });
      else setState({ kind: 'unavailable', signIn: decision.reason === 'sign_in_required' });
    } catch (e: any) {
      // A rules denial or network error: show the neutral message for permission errors, a retry for everything else.
      const code = String(e?.code || '');
      if (code.includes('permission-denied')) setState({ kind: 'unavailable', signIn: !firebaseUser });
      else setState({ kind: 'error', message: 'Could not load this post. Check your connection and try again.' });
    }
  }, [postId, firebaseUser, adminRole]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="max-w-2xl mx-auto px-3 sm:px-4 py-4 space-y-3">
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/discover'))}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:text-brand"
      >
        <ArrowLeft className="w-4 h-4" /> Back
      </button>

      {state.kind === 'loading' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 text-sm text-neutral-500" role="status">Loading post…</div>
      )}
      {state.kind === 'error' && <ErrorNotice message={state.message} onRetry={() => void load()} />}
      {state.kind === 'unavailable' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 text-center space-y-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{POST_UNAVAILABLE_MESSAGE}</p>
          {state.signIn ? (
            <button type="button" onClick={() => openAuthModal('Sign in to view this post')} className="px-4 py-2 rounded-xl bg-brand-solid text-white text-sm font-semibold">Sign in</button>
          ) : (
            <Link to="/discover" className="inline-block px-4 py-2 rounded-xl border border-neutral-200 dark:border-neutral-800 text-sm font-semibold">Go to Discover</Link>
          )}
        </div>
      )}
      {state.kind === 'ready' && <PostCard post={state.post} onDeleted={() => navigate('/discover', { replace: true })} />}
    </div>
  );
}
