import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/src/firebase';
import {
  fetchRuleSet,
  fetchRuleSetHistory,
  saveRuleSet,
  evaluateCreatorAgainstRuleSet,
  type LoadedRuleSet,
  type MetricEvidence,
  type RuleSetHistoryEntry,
} from '@/src/lib/monetizationProgram';
import {
  METRIC_CATALOG,
  describeLogic,
  validateRuleSet,
  type EligibilityEvaluation,
  type LogicOperator,
  type MonetizationRuleSet,
} from '@/src/lib/monetizationRules';

interface Props {
  currentUid: string;
  /** Same permission that gates other financial policy edits. */
  canEdit: boolean;
  /** When set (e.g. from an application row) the preview checks this creator immediately. */
  initialUid?: string;
  onWriteAudit: (action: string, targetType: string, targetId: string, summary: string) => Promise<void>;
  onNotifyAction: (msg: string) => void;
  onErrorAction: (msg: string) => void;
}

const cardCls = 'rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900';
const inputCls = 'h-9 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 px-3 text-xs';

export function AdminMonetizationRulesPanel({ currentUid, canEdit, initialUid, onWriteAudit, onNotifyAction, onErrorAction }: Props) {
  const [loaded, setLoaded] = useState<LoadedRuleSet | null>(null);
  const [draft, setDraft] = useState<MonetizationRuleSet | null>(null);
  const [thresholdText, setThresholdText] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<RuleSetHistoryEntry[]>([]);

  const [previewUid, setPreviewUid] = useState(initialUid || '');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [preview, setPreview] = useState<{ evaluation: EligibilityEvaluation; evidence: MetricEvidence } | null>(null);

  const reload = async () => {
    const l = await fetchRuleSet();
    setLoaded(l);
    setDraft(JSON.parse(JSON.stringify(l.ruleSet)));
    const t: Record<string, string> = {};
    l.ruleSet.criteria.forEach((c) => { t[c.id] = String(c.threshold); });
    setThresholdText(t);
    try { setHistory(await fetchRuleSetHistory(20)); } catch { setHistory([]); }
  };

  useEffect(() => { void reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useEffect(() => {
    if (initialUid) { setPreviewUid(initialUid); }
  }, [initialUid]);

  // Build the publishable rule set: thresholds are parsed from what the admin typed, with NO clamping or defaulting.
  const candidate = useMemo<MonetizationRuleSet | null>(() => {
    if (!draft) return null;
    return {
      ...draft,
      criteria: draft.criteria.map((c) => {
        const raw = (thresholdText[c.id] ?? String(c.threshold)).trim();
        return { ...c, threshold: raw === '' ? NaN : Number(raw) };
      }),
    };
  }, [draft, thresholdText]);

  const issues = useMemo(() => (candidate ? validateRuleSet(candidate) : []), [candidate]);

  if (!loaded || !draft || !candidate) {
    return <div className={`${cardCls} p-5 text-xs text-neutral-500`}>Loading eligibility program…</div>;
  }

  const setCriterion = (id: string, patch: Partial<MonetizationRuleSet['criteria'][number]>) =>
    setDraft({ ...draft, criteria: draft.criteria.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const addGroup = () =>
    setDraft({ ...draft, groups: [...draft.groups, { id: `group_${draft.groups.length + 1}_${draft.version}`, label: `Group ${draft.groups.length + 1}`, operator: 'OR', criterionIds: [] }] });

  const setGroup = (id: string, patch: Partial<MonetizationRuleSet['groups'][number]>) =>
    setDraft({ ...draft, groups: draft.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) });

  const toggleInGroup = (gid: string, cid: string) => {
    const g = draft.groups.find((x) => x.id === gid);
    if (!g) return;
    const has = g.criterionIds.includes(cid);
    // A criterion can belong to at most one group, so the logic stays unambiguous.
    const cleaned = draft.groups.map((x) => ({ ...x, criterionIds: x.criterionIds.filter((i) => i !== cid) }));
    setDraft({ ...draft, groups: cleaned.map((x) => (x.id === gid ? { ...x, criterionIds: has ? x.criterionIds : [...x.criterionIds, cid] } : x)) });
  };

  const handleSave = async () => {
    if (!canEdit) return;
    if (issues.length) { onErrorAction(`Fix ${issues.length} problem(s) before publishing.`); return; }
    setSaving(true);
    try {
      const v = await saveRuleSet({ next: candidate, adminUid: currentUid, reason });
      await onWriteAudit('monetization_rules_published', 'monetizationRuleSet', 'current', `Published eligibility rule set v${v}: ${reason.trim()}`);
      onNotifyAction(`Eligibility rules published as v${v}.`);
      setReason('');
      await reload();
    } catch (e: any) {
      onErrorAction(String(e?.message || e || 'Could not publish the rule set.'));
    } finally {
      setSaving(false);
    }
  };

  const runPreview = async () => {
    const uid = previewUid.trim();
    if (!uid) { onErrorAction('Enter a member UID to check.'); return; }
    setPreviewBusy(true);
    setPreview(null);
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      const profile = snap.exists() ? (snap.data() as any) : null;
      if (!profile) { onErrorAction('No member found with that UID.'); return; }
      // Preview uses the DRAFT (with typed thresholds) when it is valid, so admins can test before publishing.
      const rs = issues.length ? loaded.ruleSet : candidate;
      const r = await evaluateCreatorAgainstRuleSet(rs, uid, profile);
      setPreview({ evaluation: r.evaluation, evidence: r.evidence });
    } catch (e: any) {
      onErrorAction(String(e?.message || e || 'Could not read the member records.'));
    } finally {
      setPreviewBusy(false);
    }
  };

  const sourceNote =
    loaded.source === 'published' ? `Published rule set v${loaded.ruleSet.version}.`
    : loaded.source === 'migrated_legacy' ? 'No rule set has been published yet. Showing your existing policy converted to rules (nothing is saved until you publish).'
    : `The rule set could not be loaded (${loaded.error || 'unknown error'}). Monetization is treated as unavailable; do not publish until this is resolved.`;

  return (
    <div className="space-y-4 text-xs">
      <div className={`${cardCls} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-lg">Eligibility Rules</h2>
            <p className="text-neutral-500 max-w-2xl">
              You decide every requirement. A requirement only applies when it is switched on, and a value of 0 is allowed.
              Nothing here is a default, and the numbers you enter are never changed by the system.
            </p>
            <p className="mt-1 text-neutral-500">{sourceNote}</p>
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={draft.enabled} disabled={!canEdit} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
            Monetization program ON
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">Combine the requirements below with</span>
          <select className={inputCls} disabled={!canEdit} value={draft.groupsOperator} onChange={(e) => setDraft({ ...draft, groupsOperator: e.target.value as LogicOperator })}>
            <option value="AND">AND — every requirement/group must pass</option>
            <option value="OR">OR — any one requirement/group is enough</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="text-neutral-500 border-b border-neutral-100 dark:border-neutral-800">
                <th className="py-2 pr-3">On</th><th className="pr-3">Requirement</th><th className="pr-3">Minimum</th><th>How it is counted</th>
              </tr>
            </thead>
            <tbody>
              {draft.criteria.map((c) => {
                const meta = METRIC_CATALOG[c.metric];
                const isBool = meta.kind === 'boolean';
                return (
                  <tr key={c.id} className="border-b border-neutral-50 dark:border-neutral-800/60 align-top">
                    <td className="py-2 pr-3">
                      <input type="checkbox" aria-label={`Enable ${meta.label}`} checked={c.enabled} disabled={!canEdit} onChange={(e) => setCriterion(c.id, { enabled: e.target.checked })} />
                    </td>
                    <td className="pr-3 font-semibold">{meta.label}</td>
                    <td className="pr-3">
                      {isBool ? (
                        <span className="text-neutral-500">must be true</span>
                      ) : (
                        <input
                          className={`${inputCls} w-28`}
                          inputMode="decimal"
                          aria-label={`${meta.label} minimum`}
                          value={thresholdText[c.id] ?? String(c.threshold)}
                          disabled={!canEdit || !c.enabled}
                          onChange={(e) => setThresholdText({ ...thresholdText, [c.id]: e.target.value })}
                        />
                      )}
                      {!isBool && <span className="ml-1 text-neutral-500">{meta.unit}</span>}
                    </td>
                    <td className="text-neutral-500">{meta.description}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold">Groups (optional)</h3>
            {canEdit && <button type="button" onClick={addGroup} className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 font-semibold">Add group</button>}
          </div>
          <p className="text-neutral-500">Use a group when some requirements are alternatives, e.g. “Posts OR Videos OR Reels”, combined with the others using the option above. A requirement can be in one group only.</p>
          {draft.groups.map((g) => (
            <div key={g.id} className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <input className={`${inputCls} w-40`} aria-label="Group name" value={g.label || ''} disabled={!canEdit} onChange={(e) => setGroup(g.id, { label: e.target.value })} />
                <select className={inputCls} aria-label="Group logic" value={g.operator} disabled={!canEdit} onChange={(e) => setGroup(g.id, { operator: e.target.value as LogicOperator })}>
                  <option value="OR">any one of these (OR)</option>
                  <option value="AND">all of these (AND)</option>
                </select>
                {canEdit && (
                  <button type="button" className="ml-auto text-rose-600 font-semibold" onClick={() => setDraft({ ...draft, groups: draft.groups.filter((x) => x.id !== g.id) })}>
                    Remove group
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                {draft.criteria.map((c) => (
                  <label key={c.id} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={g.criterionIds.includes(c.id)} disabled={!canEdit} onChange={() => toggleInGroup(g.id, c.id)} />
                    {METRIC_CATALOG[c.metric].label}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-xl bg-neutral-50 dark:bg-neutral-950 p-3">
          <span className="font-semibold">Resulting rule: </span>
          <span className="font-mono">{describeLogic(candidate)}</span>
        </div>

        {issues.length > 0 && (
          <ul className="list-disc pl-5 text-rose-600" role="alert">
            {issues.map((i, n) => <li key={n}>{i.path}: {i.message}</li>)}
          </ul>
        )}

        {canEdit ? (
          <div className="flex flex-col sm:flex-row gap-2">
            <input className={`${inputCls} flex-1`} placeholder="Reason for this change (required, saved in history)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <button
              type="button"
              disabled={saving || issues.length > 0 || reason.trim().length < 3 || loaded.source === 'unavailable'}
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-brand-solid text-white font-semibold disabled:opacity-50"
            >
              {saving ? 'Publishing…' : 'Publish rules'}
            </button>
          </div>
        ) : (
          <p className="text-neutral-500">You can view these rules but do not have permission to change them.</p>
        )}
      </div>

      <div className={`${cardCls} p-5 space-y-3`}>
        <h3 className="font-display font-bold text-base">Check a member against these rules</h3>
        <p className="text-neutral-500">
          Counts are read from the member’s actual records (published, public, not removed or hidden; duplicates ignored).
          Metrics that need a server event stream (qualified views, watch time, engagements) show “unknown” until one exists.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input className={`${inputCls} flex-1 font-mono`} placeholder="Member UID" value={previewUid} onChange={(e) => setPreviewUid(e.target.value)} />
          <button type="button" onClick={runPreview} disabled={previewBusy} className="px-4 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 font-semibold disabled:opacity-50">
            {previewBusy ? 'Checking…' : 'Check from records'}
          </button>
        </div>
        {preview && (
          <div className="space-y-2" data-testid="rules-preview">
            <p className="font-semibold">
              Result: {preview.evaluation.status.replace('_', ' ')} — <span className="font-normal text-neutral-500">{preview.evaluation.summary}</span>
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead><tr className="text-neutral-500"><th className="py-1 pr-3">Requirement</th><th className="pr-3">Current</th><th className="pr-3">Required</th><th className="pr-3">Result</th><th>Reason</th></tr></thead>
                <tbody>
                  {preview.evaluation.criteria.filter((c) => c.enabled).map((c) => (
                    <tr key={c.id} className="border-t border-neutral-100 dark:border-neutral-800">
                      <td className="py-1 pr-3 font-semibold">{c.label}</td>
                      <td className="pr-3">{c.current === null ? '—' : String(c.current)}</td>
                      <td className="pr-3">{String(c.required)}</td>
                      <td className="pr-3">{c.result}</td>
                      <td className="text-neutral-500">{c.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-neutral-500">
              <p>Evidence collected {new Date(preview.evidence.collectedAt).toLocaleString()} from database records.</p>
              {Object.entries(preview.evidence.countedKinds).map(([k, v]) => (
                <p key={k}>
                  {k}: counted {v.count} of {v.scanned} scanned{v.truncated ? ' (scan limit reached → unknown)' : ''}; excluded{' '}
                  {Object.entries(v.excluded).filter(([, n]) => n > 0).map(([why, n]) => `${why} ${n}`).join(', ') || 'none'}.
                </p>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className={`${cardCls} p-5 space-y-2`}>
        <h3 className="font-display font-bold text-base">Rule change history</h3>
        {history.length === 0 && <p className="text-neutral-500">No published versions yet.</p>}
        {history.map((h) => (
          <div key={h.version} className="border-t border-neutral-100 dark:border-neutral-800 py-2">
            <p className="font-semibold">v{h.version} · {h.changedByName || h.changedBy}</p>
            <p className="text-neutral-500">{h.changedFields.join(', ') || 'no field changes'} — “{h.reason}”</p>
          </div>
        ))}
      </div>
    </div>
  );
}
