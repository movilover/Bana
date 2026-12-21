import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  X,
  MessageCircle,
  Share2,
  Bookmark,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import type { BanaPost, ReactionType } from '@/src/types/bana';
import { Avatar } from '@/src/components/common/Avatar';
import { LiveVerifiedBadge } from '@/src/components/common/LiveVerifiedBadge';
import { ReactionPickerButton } from '@/src/components/feed/ReactionBar';
import { ReelCommentsPanel } from '@/src/components/reels/ReelCommentsPanel';

export function FullscreenVideoModal({
  isOpen,
  post,
  videoUrl,
  currentReaction,
  likesCount,
  commentsCount,
  saved,
  onReact,
  onToggleSave,
  onOpenShare,
  onBoost,
  onClose,
}: {
  isOpen: boolean;
  post: BanaPost;
  videoUrl: string;
  currentReaction: ReactionType | null;
  likesCount: number;
  commentsCount: number;
  saved: boolean;
  onReact: (reaction: ReactionType) => void;
  onToggleSave: () => void;
  onOpenShare: () => void;
  onBoost?: () => void;
  onClose: () => void;
}) {
  const { firebaseUser, profile, openAuthModal } = useAuth();
  const [muted, setMuted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Hooks must run on every render (before the early return below).
  const [activeSrc, setActiveSrc] = useState(videoUrl);

  useEffect(() => {
    setActiveSrc(videoUrl);
  }, [videoUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isOwner = firebaseUser?.uid === post.authorId;

  return (
    <div className="fixed inset-0 z-50 bg-black flex items-center justify-center">
      <div className="relative h-screen w-full max-w-[460px] bg-black flex items-center justify-center overflow-hidden">
        <video
          src={activeSrc}
          poster={post.thumbnailUrl || undefined}
          autoPlay
          loop
          muted={muted}
          playsInline
          controls={false}
          onError={() => {
            if (post.backupUrl && activeSrc !== post.backupUrl) {
              setActiveSrc(post.backupUrl);
            }
          }}
          onClick={(e) => {
            const v = e.currentTarget;
            if (v.paused) v.play().catch(() => {});
            else v.pause();
          }}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Top Bar */}
        <div className="absolute top-4 inset-x-4 z-20 flex items-center justify-between text-white">
          <span className="text-xs font-semibold tracking-wide bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
            BANA Full-Screen Video
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="h-9 w-9 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Exit full screen"
              className="h-9 w-9 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Right Overlay Controls */}
        <div className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-4 text-white">
          <ReactionPickerButton
            variant="overlay"
            currentReaction={currentReaction}
            totalCount={likesCount}
            onSelect={onReact}
          />

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex flex-col items-center gap-1"
          >
            <span className="h-11 w-11 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center">
              <MessageCircle className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-mono font-semibold tabular-nums">{commentsCount}</span>
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            className="flex flex-col items-center gap-1"
          >
            <span className="h-11 w-11 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center">
              <Share2 className="w-5 h-5" />
            </span>
            <span className="text-[11px] font-medium">Share</span>
          </button>

          <button
            type="button"
            onClick={onToggleSave}
            className="flex flex-col items-center gap-1"
          >
            <span
              className={`h-11 w-11 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center ${
                saved ? 'text-brand' : 'text-white'
              }`}
            >
              <Bookmark className={`w-5 h-5 ${saved ? 'fill-current' : ''}`} />
            </span>
            <span className="text-[11px] font-medium">Save</span>
          </button>

          {isOwner && onBoost && (
            <button
              type="button"
              onClick={onBoost}
              className="flex flex-col items-center gap-1"
            >
              <span className="h-11 w-11 rounded-full bg-brand-solid text-white flex items-center justify-center shadow-lg">
                <Zap className="w-5 h-5" />
              </span>
              <span className="text-[11px] font-medium">Boost</span>
            </button>
          )}
        </div>

        {/* Bottom Author & Caption Scrim */}
        <div className="absolute inset-x-0 bottom-0 z-10 p-4 pr-16 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-white space-y-1.5">
          <Link
            to={`/profile/${post.authorUsername}`}
            onClick={onClose}
            className="inline-flex items-center gap-2 font-semibold text-sm"
          >
            <Avatar src={post.authorAvatar} name={post.authorName} size="sm" />
            <span>{post.authorName}</span>
            <LiveVerifiedBadge uid={post.authorId} size={14} />
          </Link>
          {post.content && <p className="text-xs leading-relaxed line-clamp-3">{post.content}</p>}
        </div>

        {/* Comments: the same bottom sheet used by Reels (shared component) */}
        {drawerOpen && (
          <ReelCommentsPanel reel={{ id: post.id }} targetType="post" overlay onClose={() => setDrawerOpen(false)} />
        )}
      </div>
    </div>
  );
}
