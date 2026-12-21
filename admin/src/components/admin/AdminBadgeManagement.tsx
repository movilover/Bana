import React, { useEffect, useState } from 'react';
import { BadgeCheck, BadgeDollarSign, Search, ShieldCheck } from 'lucide-react';
import { collection, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '@/src/firebase';
import { AdminCard } from '@/src/components/admin/AdminShared';
import { grantVerificationManually, revokeProfileOnly } from '@/src/lib/paidVerification';
import { DEFAULT_BADGE_CONFIG, getBadgeConfig, type BadgeConfig } from '@/src/lib/badgeConfig';

interface Props {
  currentUid: string;
  actorEmail?: string;
  actorRole?: string;
  canManageBadges: boolean;
  /** Super Admin only (Firestore Rules enforce this for manual grants / removals of the official badge). */
  canGrantOfficial: boolean;
  onWriteAudit: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
  onNotifyAction: (msg: string) => void;
  onAskConfirm: (cfg: {
    title: string;
    description: string;
    confirmLabel: string;
    variant?: 'danger' | 'primary';
    action: () => Promise<void>;
  }) => void;
}

interface FoundUser {
  uid: string;
  username: string;
  displayName: string;
  isVerified: boolean;
  verificationType?: string;
  isCreator: boolean;
}

const TYPE_ROWS: { key: keyof BadgeConfig; label: string; hint: string; Icon: typeof BadgeCheck }[] = [
  { key: 'paid', label: 'Paid Profile Verification', hint: 'Blue seal. Approved in the Paid Verification module.', Icon: BadgeCheck },
  { key: 'official', label: 'Official / Professional', hint: 'Black shield. Granted by a Super Admin.', Icon: ShieldCheck },
  { key: 'monetization', label: 'Creator Monetization', hint: 'Amber coin seal. Set when monetization is approved.', Icon: BadgeDollarSign },
];

export function AdminBadgeManagement({
  currentUid,
  actorEmail,
  actorRole,
  canManageBadges,
  canGrantOfficial,
  onWriteAudit,
  onNotifyAction,
  onAskConfirm,
}: Props) {
  const [cfg, setCfg] = useState<BadgeConfig>(DEFAULT_BADGE_CONFIG);
  const [saving, setSaving] = useState(false);
  const [term, setTerm] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<FoundUser[] | null>(null);
  const [officialType, setOfficialType] = useState<'identity' | 'organization'>('identity');
  const [reason, setReason] = useState('');

  useEffect(() => {
    let cancelled = false;
    void getBadgeConfig().then((c) => {
      if (!cancelled) setCfg(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const saveConfig = async () => {
    setSaving(true);
    try {
      await setDoc(doc(db, 'adminSettings', 'badges'), { ...cfg, updatedAt: serverTimestamp() });
      await onWriteAudit('update_badge_settings', 'adminSettings', 'badges', `Badge types enabled: paid=${cfg.paid}, official=${cfg.official}, monetization=${cfg.monetization}`);
      onNotifyAction('Badge settings saved. Users see the change after they reload.');
    } catch (err: any) {
      onNotifyAction(err?.code === 'permission-denied' ? 'Permission denied: only full admins can change badge settings.' : 'Could not save badge settings.');
    } finally {
      setSaving(false);
    }
  };

  const search = async () => {
    const q = term.trim().toLowerCase().replace(/^@/, '');
    if (q.length < 2) {
      onNotifyAction('Type at least 2 letters of the username.');
      return;
    }
    setSearching(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'users'), where('username', '>=', q), where('username', '<=', `${q}\uf8ff`), orderBy('username'), limit(8))
      );
      setResults(
        snap.docs.map((d) => {
          const x = d.data() as any;
          return {
            uid: d.id,
            username: x.username || '',
            displayName: x.displayName || '',
            isVerified: x.isVerified === true,
            verificationType: x.verificationType,
            isCreator: x.isCreator === true,
          };
        })
      );
    } catch {
      onNotifyAction('User search failed.');
    } finally {
      setSearching(false);
    }
  };

  const refreshOne = async (u: FoundUser, patch: Partial<FoundUser>) => {
    setResults((prev) => (prev ? prev.map((r) => (r.uid === u.uid ? { ...r, ...patch } : r)) : prev));
  };

  const assignOfficial = (u: FoundUser) => {
    if (reason.trim().length < 3) {
      onNotifyAction('Enter a reason (at least 3 characters) first.');
      return;
    }
    onAskConfirm({
      title: 'Assign Official Badge',
      description: `Grant the Official / Professional badge (${officialType}) to @${u.username}?`,
      confirmLabel: 'Assign Badge',
      variant: 'primary',
      action: async () => {
        await grantVerificationManually(u.uid, u.username, officialType, currentUid, reason, { actorEmail, actorRole });
        await onWriteAudit('badge_official_assigned', 'user', u.uid, `Official badge (${officialType}) assigned to @${u.username}`);
        await refreshOne(u, { isVerified: true, verificationType: officialType });
        onNotifyAction(`Official badge assigned to @${u.username}.`);
      },
    });
  };

  const removeOfficial = (u: FoundUser) => {
    if (reason.trim().length < 3) {
      onNotifyAction('Enter a reason (at least 3 characters) first.');
      return;
    }
    onAskConfirm({
      title: 'Remove Official Badge',
      description: `Remove the Official / Professional badge from @${u.username}?`,
      confirmLabel: 'Remove Badge',
      variant: 'danger',
      action: async () => {
        await revokeProfileOnly(u.uid, u.username, currentUid, reason, { actorEmail, actorRole });
        await onWriteAudit('badge_official_removed', 'user', u.uid, `Official badge removed from @${u.username}`);
        await refreshOne(u, { isVerified: false });
        onNotifyAction(`Official badge removed from @${u.username}.`);
      },
    });
  };

  const chip = (on: boolean, label: string) => (
    <span
      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
        on ? 'border-neutral-950 dark:border-white text-neutral-950 dark:text-white' : 'border-neutral-200 dark:border-neutral-800 text-neutral-400'
      }`}
    >
      {label}: {on ? 'Yes' : 'No'}
    </span>
  );

  return (
    <AdminCard className="p-5 space-y-4 text-xs">
      <div>
        <h2 className="font-display font-bold text-lg">Badge Management</h2>
        <p className="text-neutral-500">
          Three separate badges: Paid Verification, Official / Professional, and Creator Monetization. Only an admin can assign them.
          Paid verification is approved or rejected in the Paid Verification module; monetization in the Monetization module.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {TYPE_ROWS.map(({ key, label, hint, Icon }) => (
          <label
            key={key}
            className="flex items-start justify-between gap-2 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950"
          >
            <span className="space-y-0.5">
              <span className="flex items-center gap-1.5 font-semibold">
                <Icon className="w-4 h-4" /> {label}
              </span>
              <span className="block text-neutral-500">{hint}</span>
            </span>
            <input
              type="checkbox"
              disabled={!canManageBadges}
              checked={cfg[key]}
              onChange={(e) => setCfg((prev) => ({ ...prev, [key]: e.target.checked }))}
              className="accent-brand-solid mt-1"
              aria-label={`${label} enabled`}
            />
          </label>
        ))}
      </div>
      {canManageBadges && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveConfig()}
            className="px-4 py-2 rounded-xl bg-brand-solid hover:bg-brand-solid-hover text-white font-semibold disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Badge Settings'}
          </button>
        </div>
      )}

      <div className="space-y-2 pt-1 border-t border-neutral-200 dark:border-neutral-800">
        <p className="font-semibold pt-3">Find a user</p>
        <div className="flex gap-2">
          <input
            type="text"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search();
            }}
            placeholder="Username (starts with...)"
            className="flex-1 h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3"
          />
          <button
            type="button"
            onClick={() => void search()}
            disabled={searching}
            className="h-10 px-4 rounded-xl border border-neutral-200 dark:border-neutral-800 font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <Search className="w-3.5 h-3.5" /> {searching ? 'Searching...' : 'Search'}
          </button>
        </div>

        {canGrantOfficial && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={officialType}
              onChange={(e) => setOfficialType(e.target.value as 'identity' | 'organization')}
              className="h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3"
            >
              <option value="identity">Official: person / professional</option>
              <option value="organization">Official: organization</option>
            </select>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (recorded in the audit log)"
              className="sm:col-span-2 h-10 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3"
            />
          </div>
        )}

        {results && results.length === 0 && <p className="text-neutral-500">No users found.</p>}
        {results?.map((u) => {
          const paid = u.isVerified && u.verificationType === 'paid';
          const official = u.isVerified && u.verificationType !== 'paid';
          return (
            <div
              key={u.uid}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-neutral-200 dark:border-neutral-800"
            >
              <div className="min-w-0">
                <p className="font-semibold truncate">
                  {u.displayName} <span className="font-normal text-neutral-500">@{u.username}</span>
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {chip(paid, 'Paid')}
                  {chip(official, 'Official')}
                  {chip(u.isCreator, 'Monetization')}
                </div>
              </div>
              {canGrantOfficial && (
                <div className="flex gap-1.5 shrink-0">
                  {!u.isVerified && (
                    <button type="button" onClick={() => assignOfficial(u)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                      Assign Official
                    </button>
                  )}
                  {official && (
                    <button type="button" onClick={() => removeOfficial(u)} className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold">
                      Remove Official
                    </button>
                  )}
                  {paid && <span className="text-neutral-500 self-center">Manage in Paid Verification</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </AdminCard>
  );
}
