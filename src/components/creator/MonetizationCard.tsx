import React, { useEffect, useState } from 'react';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { CheckCircle2, CircleDollarSign, Circle, Clapperboard, Eye, FileText, Users } from 'lucide-react';
import { db } from '@/src/firebase';

export const MONETIZATION_GOALS = { followers: 1000, posts: 100, reels: 100 };

export function MonetizationCard({ uid, followers, views, posts, reels, onApply }: {
  uid: string; followers: number; views: number; posts: number; reels: number; onApply: () => void;
}) {
  const [counts, setCounts] = useState({ posts, reels });
  useEffect(() => {
    setCounts({ posts, reels });
    // Server counts, because the studio only loads the newest items.
    const count = (name: string, fallback: number) =>
      getCountFromServer(query(collection(db, name), where('authorId', '==', uid))).then((s) => s.data().count).catch(() => fallback);
    Promise.all([count('posts', posts), count('reels', reels)]).then(([p, r]) => setCounts({ posts: p, reels: r }));
  }, [uid, posts, reels]);

  const stats = [
    ['Followers', followers, Users, 'text-blue-600 bg-blue-500/10'], ['Total Views', views, Eye, 'text-violet-600 bg-violet-500/10'],
    ['Posts', counts.posts, FileText, 'text-teal-600 bg-teal-500/10'], ['Reels', counts.reels, Clapperboard, 'text-rose-600 bg-rose-500/10'],
  ] as const;
  const goals = [
    ['Followers', followers, MONETIZATION_GOALS.followers, Users], ['Posts', counts.posts, MONETIZATION_GOALS.posts, FileText],
    ['Reels', counts.reels, MONETIZATION_GOALS.reels, Clapperboard],
  ] as const;
  const met = goals.every(([, have, need]) => have >= need);
  const card = 'rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900';

  return (
    <div className="space-y-4">
      <h2 className="text-base font-bold">Performance Overview</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {stats.map(([label, value, Icon, tone]) => (
          <div key={label} className={`${card} p-3 flex items-center gap-3`}>
            <span className={`h-11 w-11 shrink-0 rounded-xl flex items-center justify-center ${tone}`}><Icon className="w-5 h-5" /></span>
            <span className="min-w-0"><span className="block text-lg font-extrabold leading-tight">{value.toLocaleString()}</span><span className="block text-xs text-neutral-500">{label}</span></span>
          </div>
        ))}
      </div>
      <h2 className="text-base font-bold">Monetization</h2>
      <div className={`${card} p-4 space-y-3`}>
        <p className="flex items-center gap-2 font-bold text-sm"><CircleDollarSign className="w-6 h-6 text-amber-500" /> Monetization Requirements</p>
        <p className="text-xs text-neutral-500">Reach all three goals to apply. An administrator reviews every application.</p>
        {goals.map(([label, have, need, Icon]) => (
          <div key={label} className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-xl bg-brand/10 text-brand flex items-center justify-center"><Icon className="w-5 h-5" /></span>
            <span className="flex-1">
              <span className="block text-sm font-semibold">{label}</span>
              <span className="block text-xs text-neutral-500">{have.toLocaleString()} / {need.toLocaleString()}</span>
              <span className="mt-1 block h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800"><span className="block h-full rounded-full bg-brand-solid" style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></span>
            </span>
            {have >= need ? <CheckCircle2 className="w-6 h-6 text-emerald-600" aria-label="Met" /> : <Circle className="w-6 h-6 text-neutral-400" aria-label="Not met" />}
          </div>
        ))}
        <button type="button" disabled={!met} onClick={onApply} className="w-full h-12 rounded-xl text-sm font-bold bg-brand-solid text-white disabled:bg-neutral-200 disabled:text-neutral-500 dark:disabled:bg-neutral-800">
          {met ? 'Apply for Monetization' : 'Requirements not met yet'}
        </button>
      </div>
    </div>
  );
}
