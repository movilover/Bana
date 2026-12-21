/**
 * Pure client-side visibility decision for a single post (used by the /post/:id permalink page).
 *
 * IMPORTANT: this is a UX gate, NOT a security boundary. Real enforcement must live in Firestore rules
 * (not present in this package). The page also relies on rules to refuse the read itself.
 * Unknown / missing data fails CLOSED (the post is treated as not viewable).
 */
export type PostViewReason = 'ok' | 'not_found' | 'not_published' | 'blocked' | 'private' | 'sign_in_required';

export interface PostForVisibility {
  authorId?: string;
  status?: string;
  visibility?: string;
}

export interface ViewerRelationship {
  isFollowing: boolean;
  isFriend: boolean;
  /** Viewer blocked the author OR the author blocked the viewer. */
  blockedEitherWay: boolean;
}

export interface PostViewDecision { allowed: boolean; reason: PostViewReason }

export function decidePostView(
  post: PostForVisibility | null | undefined,
  viewerUid: string | null | undefined,
  rel: ViewerRelationship | null | undefined,
  opts: { isAdmin?: boolean } = {},
): PostViewDecision {
  if (!post || !post.authorId) return { allowed: false, reason: 'not_found' };
  const isAuthor = !!viewerUid && viewerUid === post.authorId;
  if (isAuthor || opts.isAdmin === true) return { allowed: true, reason: 'ok' };
  if (post.status !== 'published') return { allowed: false, reason: 'not_published' };
  if (post.visibility === 'public') {
    if (rel?.blockedEitherWay) return { allowed: false, reason: 'blocked' };
    return { allowed: true, reason: 'ok' };
  }
  // Anything that is not public needs a signed-in viewer with a known relationship.
  if (!viewerUid) return { allowed: false, reason: 'sign_in_required' };
  if (!rel) return { allowed: false, reason: 'private' };
  if (rel.blockedEitherWay) return { allowed: false, reason: 'blocked' };
  if (post.visibility === 'followers') return rel.isFollowing || rel.isFriend ? { allowed: true, reason: 'ok' } : { allowed: false, reason: 'private' };
  if (post.visibility === 'friends') return rel.isFriend ? { allowed: true, reason: 'ok' } : { allowed: false, reason: 'private' };
  return { allowed: false, reason: 'private' }; // only_me or unknown value
}

/** Neutral copy that never reveals whether a hidden post exists. */
export const POST_UNAVAILABLE_MESSAGE = 'This post isn’t available. It may have been removed, or you may not have permission to view it.';
