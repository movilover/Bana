import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, Hash, Loader2, RefreshCw, Search } from 'lucide-react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { toMillis } from '@/src/lib/firestoreQuery';
import { aggregateHashtags, normalizeHashtag, type HashtagSourceItem, type HashtagStat } from '@/src/lib/hashtags';
import { AdminCard, AdminKpiTile, AdminPagination, exportRowsToCsv } from '@/src/components/admin/AdminShared';

const PAGE_SIZE = 20;
const SCAN_OPTIONS = [500, 1000, 2000, 5000];
/** Posts/reels in these states are not "in use" (drafts, removed or rejected content). */
const EXCLUDED_STATUS = new Set(['draft', 'deleted', 'removed', 'rejected']);

const box =
  'rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-[#1877F2]';

async function readCollection(name: string, max: number): Promise<any[]> {
  try {
    const s = await getDocs(query(collection(db, name), orderBy('createdAt', 'desc'), limit(max)));
    return s.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    // no index / field missing: fall back to an unordered read
    const s = await getDocs(query(collection(db, name), limit(max)));
    return s.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
}

interface UserRow {
  uid: string;
  username: string;
  name: string;
  uses: number;
  distinct: number;
  top: Array<{ tag: string; count: number }>;
}

const fmtDate = (ms: number) => (ms > 0 ? new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—');

export function AdminHashtagsSection() {
  const [scan, setScan] = useState(1000);
  const [stats, setStats] = useState<HashtagStat[]>([]);
  const [scanned, setScanned] = useState({ posts: 0, reels: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<'tags' | 'users'>('tags');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [openTag, setOpenTag] = useState<string | null>(null);
  const [openUser, setOpenUser] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [posts, reels] = await Promise.all([readCollection('posts', scan), readCollection('reels', scan)]);
      const items: HashtagSourceItem[] = [];
      let p = 0;
      let r = 0;
      for (const x of posts) {
        if (EXCLUDED_STATUS.has(String(x.status || '').toLowerCase())) continue;
        p += 1;
        items.push({
          source: 'post',
          hashtags: x.hashtags,
          text: x.content,
          authorId: x.authorId,
          authorUsername: x.authorUsername,
          authorName: x.authorName,
          createdAtMs: toMillis(x.createdAt),
        });
      }
      for (const x of reels) {
        if (EXCLUDED_STATUS.has(String(x.status || '').toLowerCase())) continue;
        r += 1;
        items.push({
          source: 'reel',
          hashtags: x.hashtags,
          text: `${x.caption || ''} ${x.description || ''}`,
          authorId: x.authorId,
          authorUsername: x.authorUsername,
          authorName: x.authorName,
          createdAtMs: toMillis(x.createdAt),
        });
      }
      setStats(aggregateHashtags(items));
      setScanned({ posts: p, reels: r });
    } catch (e: any) {
      setError(e?.message || 'Could not load posts and reels.');
    } finally {
      setLoading(false);
    }
  }, [scan]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => setPage(1), [search, view, scan]);

  const users = useMemo<UserRow[]>(() => {
    const map = new Map<string, UserRow & { tags: Map<string, number> }>();
    for (const s of stats) {
      for (const u of s.users) {
        const row = map.get(u.uid) || { uid: u.uid, username: u.username, name: u.name, uses: 0, distinct: 0, top: [], tags: new Map() };
        row.uses += u.count;
        if (!row.username && u.username) row.username = u.username;
        if (!row.name && u.name) row.name = u.name;
        row.tags.set(s.tag, (row.tags.get(s.tag) || 0) + u.count);
        map.set(u.uid, row);
      }
    }
    return Array.from(map.values())
      .map(({ tags, ...row }) => {
        const sorted = Array.from(tags.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        return { ...row, distinct: sorted.length, top: sorted.map(([tag, count]) => ({ tag, count })) };
      })
      .sort((a, b) => b.uses - a.uses || a.username.localeCompare(b.username));
  }, [stats]);

  const q = normalizeHashtag(search);
  const rawQ = search.trim().toLowerCase().replace(/^@/, '');
  const filteredTags = useMemo(() => (q ? stats.filter((s) => s.tag.includes(q)) : stats), [stats, q]);
  const filteredUsers = useMemo(
    () => (rawQ ? users.filter((u) => u.username.toLowerCase().includes(rawQ) || u.name.toLowerCase().includes(rawQ)) : users),
    [users, rawQ]
  );

  const totalUses = stats.reduce((n, s) => n + s.total, 0);
  const rows = view === 'tags' ? filteredTags : filteredUsers;
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const exportCsv = () => {
    if (view === 'tags') {
      exportRowsToCsv(
        'bana-hashtags.csv',
        ['hashtag', 'total_uses', 'posts', 'reels', 'users', 'first_used', 'last_used', 'top_users'],
        filteredTags.map((s) => [
          `#${s.tag}`,
          s.total,
          s.posts,
          s.reels,
          s.users.length,
          fmtDate(s.firstUsedMs),
          fmtDate(s.lastUsedMs),
          s.users.slice(0, 5).map((u) => `@${u.username || u.uid}(${u.count})`).join(' '),
        ])
      );
    } else {
      exportRowsToCsv(
        'bana-hashtag-users.csv',
        ['username', 'name', 'total_hashtag_uses', 'distinct_hashtags', 'top_hashtags'],
        filteredUsers.map((u) => [
          `@${u.username || u.uid}`,
          u.name,
          u.uses,
          u.distinct,
          u.top.slice(0, 8).map((t) => `#${t.tag}(${t.count})`).join(' '),
        ])
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-lg text-neutral-950 dark:text-white flex items-center gap-2">
            <Hash className="w-5 h-5 text-[#1877F2]" /> Hashtags
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5">
            Every hashtag people use in posts and reels: how often, and who uses it. Drafts and removed content are not counted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-neutral-500 flex items-center gap-1.5">
            Scan newest
            <select value={scan} onChange={(e) => setScan(Number(e.target.value))} className={box} aria-label="How many recent posts and reels to scan">
              {SCAN_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString()} each
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 text-sm font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={loading || rows.length === 0}
            className="h-9 px-3 rounded-lg bg-[#1877F2] text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <AdminKpiTile label="Different hashtags" value={stats.length.toLocaleString()} tone="primary" />
        <AdminKpiTile label="Total hashtag uses" value={totalUses.toLocaleString()} sublabel={`${scanned.posts.toLocaleString()} posts · ${scanned.reels.toLocaleString()} reels scanned`} />
        <AdminKpiTile label="People using hashtags" value={users.length.toLocaleString()} tone="emerald" />
        <AdminKpiTile label="Most used" value={stats[0] ? `#${stats[0].tag}` : '—'} sublabel={stats[0] ? `${stats[0].total} uses` : undefined} tone="amber" />
      </div>

      <AdminCard className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-700 p-0.5 text-sm">
            {(['tags', 'users'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={`px-3 py-1.5 rounded-md font-medium ${view === v ? 'bg-[#1877F2] text-white' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                {v === 'tags' ? 'By hashtag' : 'By user'}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={view === 'tags' ? 'Search hashtags...' : 'Search username or name...'}
              className={`${box} pl-9 w-full`}
            />
          </div>
        </div>

        {error && <p className="text-sm text-rose-600">{error}</p>}
        {loading ? (
          <p className="py-10 text-center text-sm text-neutral-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Reading posts and reels...
          </p>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-neutral-500">
            {stats.length === 0 ? 'No hashtags have been used yet.' : 'Nothing matches your search.'}
          </p>
        ) : view === 'tags' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-neutral-500 border-b border-neutral-200 dark:border-neutral-800">
                  <th className="py-2 pr-3 w-10">#</th>
                  <th className="py-2 pr-3">Hashtag</th>
                  <th className="py-2 pr-3 text-right">Uses</th>
                  <th className="py-2 pr-3 text-right">Posts</th>
                  <th className="py-2 pr-3 text-right">Reels</th>
                  <th className="py-2 pr-3 text-right">People</th>
                  <th className="py-2 pr-3">Last used</th>
                  <th className="py-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {(pageRows as HashtagStat[]).map((s, i) => {
                  const open = openTag === s.tag;
                  return (
                    <React.Fragment key={s.tag}>
                      <tr
                        className="border-b border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer"
                        onClick={() => setOpenTag(open ? null : s.tag)}
                      >
                        <td className="py-2 pr-3 font-mono text-neutral-400">{(page - 1) * PAGE_SIZE + i + 1}</td>
                        <td className="py-2 pr-3 font-semibold text-[#1877F2]">#{s.tag}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums font-bold">{s.total}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{s.posts}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{s.reels}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{s.users.length}</td>
                        <td className="py-2 pr-3 text-neutral-500 whitespace-nowrap">{fmtDate(s.lastUsedMs)}</td>
                        <td className="py-2 text-neutral-400">{open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</td>
                      </tr>
                      {open && (
                        <tr className="bg-neutral-50 dark:bg-neutral-900/60">
                          <td />
                          <td colSpan={7} className="py-3 pr-3">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 mb-2">
                              Who used #{s.tag} (first used {fmtDate(s.firstUsedMs)})
                            </p>
                            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1">
                              {s.users.slice(0, 40).map((u) => (
                                <div key={u.uid} className="flex items-center justify-between text-sm">
                                  <span className="truncate">
                                    <span className="font-medium">@{u.username || u.uid.slice(0, 8)}</span>
                                    {u.name && <span className="text-neutral-500"> · {u.name}</span>}
                                  </span>
                                  <span className="font-mono tabular-nums font-semibold ml-3">{u.count}×</span>
                                </div>
                              ))}
                            </div>
                            {s.users.length > 40 && <p className="text-xs text-neutral-500 mt-2">+ {s.users.length - 40} more people (see the CSV export)</p>}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-neutral-500 border-b border-neutral-200 dark:border-neutral-800">
                  <th className="py-2 pr-3 w-10">#</th>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3 text-right">Hashtag uses</th>
                  <th className="py-2 pr-3 text-right">Different tags</th>
                  <th className="py-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {(pageRows as UserRow[]).map((u, i) => {
                  const open = openUser === u.uid;
                  return (
                    <React.Fragment key={u.uid}>
                      <tr
                        className="border-b border-neutral-100 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 cursor-pointer"
                        onClick={() => setOpenUser(open ? null : u.uid)}
                      >
                        <td className="py-2 pr-3 font-mono text-neutral-400">{(page - 1) * PAGE_SIZE + i + 1}</td>
                        <td className="py-2 pr-3">
                          <span className="font-semibold">@{u.username || u.uid.slice(0, 8)}</span>
                          {u.name && <span className="text-neutral-500"> · {u.name}</span>}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums font-bold">{u.uses}</td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{u.distinct}</td>
                        <td className="py-2 text-neutral-400">{open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</td>
                      </tr>
                      {open && (
                        <tr className="bg-neutral-50 dark:bg-neutral-900/60">
                          <td />
                          <td colSpan={4} className="py-3 pr-3">
                            <div className="flex flex-wrap gap-2">
                              {u.top.slice(0, 40).map((t) => (
                                <span key={t.tag} className="inline-flex items-center gap-1 rounded-full border border-neutral-200 dark:border-neutral-700 px-2.5 py-1 text-xs">
                                  <span className="font-semibold text-[#1877F2]">#{t.tag}</span>
                                  <span className="font-mono tabular-nums text-neutral-500">{t.count}×</span>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <AdminPagination page={page} totalItems={rows.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </AdminCard>

      <p className="text-[11px] text-neutral-500">
        Counts are read live from the newest {scan.toLocaleString()} posts and {scan.toLocaleString()} reels. If you have more than that, raise “Scan newest”.
        A post that uses the same hashtag twice counts once.
      </p>
    </div>
  );
}
