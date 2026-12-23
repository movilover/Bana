import React, { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, Timestamp, updateDoc, where } from 'firebase/firestore';
import { db } from '@/src/firebase';

const EMPTY = { name: '', icon: 'check', color: '#0866FF', price: 100, months: 1, benefits: '', active: true };
const box = 'h-9 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent px-2 text-sm';
const btn = 'h-9 rounded-lg border px-3 text-xs font-semibold';

export function VerificationPlans({ canEdit }: { canEdit: boolean }) {
  const [plans, setPlans] = useState<any[]>([]);
  const [paid, setPaid] = useState<any[]>([]);
  const [form, setForm] = useState<any>(EMPTY);
  const [note, setNote] = useState('');
  const fail = (e: any) => setNote(e?.message || 'Action failed.');
  const loadPaid = () =>
    getDocs(query(collection(db, 'users'), where('verifiedUntil', '>', Timestamp.fromMillis(0)), orderBy('verifiedUntil'), limit(50)))
      .then((s) => setPaid(s.docs.map((d) => ({ ...d.data(), id: d.id }))))
      .catch(fail);

  useEffect(() => {
    loadPaid();
    return onSnapshot(collection(db, 'verificationPlans'), (s) => setPlans(s.docs.map((d) => ({ ...d.data(), id: d.id }))), fail);
  }, []);

  const save = async () => {
    const { id, updatedAt, ...data } = form;
    const clean = { ...data, price: Number(data.price), months: Number(data.months), updatedAt: serverTimestamp() };
    try {
      if (id) await setDoc(doc(db, 'verificationPlans', id), clean);
      else await addDoc(collection(db, 'verificationPlans'), clean);
      setForm(EMPTY);
      setNote('Plan saved.');
    } catch (e) { fail(e); }
  };

  const renew = async (u: any) => {
    const next = new Date(Math.max(Date.now(), u.verifiedUntil.toMillis()));
    next.setMonth(next.getMonth() + 1);
    if (!window.confirm(`Extend @${u.username} to ${next.toLocaleDateString()}?`)) return;
    try {
      await updateDoc(doc(db, 'users', u.id), { verifiedUntil: Timestamp.fromDate(next), updatedAt: serverTimestamp() });
      loadPaid();
    } catch (e) { fail(e); }
  };

  const field = (key: string, label: string, type = 'text') => (
    <label className="flex flex-col text-xs gap-1">{label}
      <input className={box} type={type} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  );

  return (
    <div className="mb-5 space-y-3 rounded-xl border border-neutral-200 dark:border-neutral-800 p-4">
      <h3 className="font-semibold text-sm">Verification plans</h3>
      {plans.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span style={{ color: p.color }}>●</span> {p.name} · {p.price} / {p.months} mo {p.active ? '' : '(off)'}
          {canEdit && (<>
            <button type="button" className={btn} onClick={() => setForm(p)}>Edit</button>
            <button type="button" className={btn} onClick={() => window.confirm(`Delete ${p.name}?`) && deleteDoc(doc(db, 'verificationPlans', p.id)).catch(fail)}>Delete</button>
          </>)}
        </div>
      ))}
      {canEdit && (
        <div className="grid grid-cols-2 gap-2">
          {field('name', 'Name')}
          <label className="flex flex-col text-xs gap-1">Badge
            <select className={box} value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })}>
              <option value="check">Classic check</option><option value="star">Creator star</option>
              <option value="gold">Monetization coin</option><option value="crown">Crown</option>
            </select>
          </label>
          {field('price', 'Price', 'number')}
          {field('months', 'Months (1–24)', 'number')}
          {field('color', 'Color', 'color')}
          {field('benefits', 'Benefits')}
          <label className="text-xs flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Active</label>
          <button type="button" className={btn} onClick={save}>{form.id ? 'Update plan' : 'Add plan'}</button>
        </div>
      )}
      {paid.length > 0 && <h4 className="text-xs font-semibold pt-2">Paid badges (revoke from the applications list below)</h4>}
      {paid.map((u) => (
        <div key={u.id} className="flex items-center justify-between text-sm">
          <span>@{u.username} · until {u.verifiedUntil.toDate().toLocaleDateString()}</span>
          {canEdit && <button type="button" className={btn} onClick={() => renew(u)}>Renew +1 month</button>}
        </div>
      ))}
      {note && <p role="status" className="text-xs">{note}</p>}
    </div>
  );
}
