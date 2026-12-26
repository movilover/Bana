import React from 'react';
import { Check } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { Avatar } from '@/src/components/common/Avatar';
import { VerifiedSeal } from '@/src/components/common/VerifiedSeal';

// Shown only while the admin has no active plan: looks, never prices or promises.
const PREVIEWS = [
  { id: 'essential', name: 'Essential', icon: 'check', color: '#0866FF' },
  { id: 'pro', name: 'Pro', icon: 'crown', color: '#7C3AED' },
  { id: 'vip', name: 'Creator / VIP', icon: 'gold', color: '#D97706' },
];

export function TierShowcase({ plans, selectedId, onSelect, price }: {
  plans: any[]; selectedId?: string; onSelect: (id: string) => void; price: (p: any) => string;
}) {
  const { profile } = useAuth();
  const list = plans.length ? plans : PREVIEWS;
  const tier = list.find((p) => p.id === selectedId) || list[0];
  return (
    <section className="rounded-3xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-4 text-center">
      <div role="tablist" aria-label="Verification tiers" className="flex gap-1 overflow-x-auto no-scrollbar rounded-full bg-neutral-100 dark:bg-neutral-800 p-1">
        {list.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={p.id === tier.id} onClick={() => onSelect(p.id)}
            className={`flex-1 whitespace-nowrap rounded-full px-3 py-2 text-xs font-semibold ${p.id === tier.id ? 'bg-white dark:bg-neutral-950 shadow-sm' : 'text-neutral-500'}`}>
            {p.name}
          </button>
        ))}
      </div>
      <div className="relative mx-auto w-fit">
        <div className="rounded-full p-1" style={{ boxShadow: `0 0 0 2px ${tier.color}` }}>
          <Avatar src={profile?.avatarUrl} name={profile?.displayName || 'BANA'} size="xl" />
        </div>
        <span className="absolute -bottom-1 -right-1 rounded-full bg-white dark:bg-neutral-900 p-0.5"><VerifiedSeal size={34} icon={tier.icon} color={tier.color} /></span>
      </div>
      <h2 className="text-lg font-extrabold">{tier.name}</h2>
      {plans.length ? (<>
        <p className="text-sm"><b>{price(tier)}</b> for {tier.months} month(s)</p>
        <ul className="text-left text-sm space-y-1.5">
          {String(tier.benefits || '').split(/\n|;/).filter((b) => b.trim()).map((b, i) => (
            <li key={i} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: tier.color }} />{b.trim()}</li>
          ))}
        </ul>
      </>) : <p className="text-sm text-neutral-500">Badge style preview. No paid plans are available yet.</p>}
    </section>
  );
}
