import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AtSign, Briefcase, Cake, Camera, ChevronDown, Gift, Globe, Heart, Home, Languages, Link as LinkIcon, Lock, MapPin, Palette, Pencil, Pin, Tag, User, Users } from 'lucide-react';
import { db } from '@/src/firebase';
import { AppShell } from '@/src/components/layout/AppShell';
import { ProfileHighlights } from '@/src/components/profile/ProfileHighlights';
import { LinksEditor, type CustomLink } from '@/src/components/profile/ProfileLinks';
import { sanitizeUsername, useAuth } from '@/src/contexts/AuthContext';
import { compressImageFile, uploadMediaWithProgress } from '@/src/lib/mediaUtils';
import { formatFirebaseErrorMessage } from '@/src/lib/firebaseErrors';
import { ABOUT_FIELDS, AboutKey, AboutValue, loadAbout, saveAbout } from '@/src/lib/profileAbout';

const box = 'w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-transparent px-3 py-2 text-sm';

function Row({ icon: Icon, label, value, privacy, open, onToggle, children }: any) {
  return (
    <div>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-3 px-4 py-3 text-left">
        <Icon className="w-5 h-5 shrink-0 text-neutral-500" />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold truncate">{value || `Add ${label.toLowerCase()}`}</span>
          <span className="flex items-center gap-1 text-xs text-neutral-500">{label}
            {privacy === 'public' ? <Globe className="w-3 h-3" aria-label="Public" /> : <Lock className="w-3 h-3" aria-label="Hidden" />}
          </span>
        </span>
        {open ? <ChevronDown className="w-4 h-4" /> : <Pencil className="w-4 h-4 text-neutral-400" />}
      </button>
      {open && <div className="px-4 pb-4 space-y-2">{children}</div>}
    </div>
  );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="bg-white dark:bg-neutral-900 divide-y divide-neutral-100 dark:divide-neutral-800">
    <h2 className="px-4 py-3 text-base font-bold">{title}</h2>
    {children}
  </section>
);

export function EditProfilePage() {
  const { firebaseUser, profile, refreshProfile, checkUsernameAvailable, reserveUsername } = useAuth();
  const [open, setOpen] = useState('');
  const [draft, setDraft] = useState<any>({});
  const [about, setAbout] = useState<Partial<Record<AboutKey, AboutValue>>>({});
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState<Record<string, string>>({});
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const uid = firebaseUser?.uid;

  useEffect(() => {
    if (uid) loadAbout(uid, true).then(setAbout).catch((e) => setNote({ ok: false, text: formatFirebaseErrorMessage(e) }));
  }, [uid]);

  if (!profile || !uid) return <AppShell><p className="p-6 text-sm">Loading…</p></AppShell>;

  const toggle = (key: string, initial: any) => {
    setNote(null);
    setDraft(initial);
    setOpen(open === key ? '' : key);
  };
  const run = async (label: string, job: () => Promise<unknown>) => {
    setBusy(label);
    setNote(null);
    try {
      await job();
      await refreshProfile();
      setNote({ ok: true, text: 'Saved.' });
      setOpen('');
    } catch (e) {
      setNote({ ok: false, text: formatFirebaseErrorMessage(e) });
    } finally {
      setBusy('');
    }
  };
  const update = (data: Record<string, unknown>) => updateDoc(doc(db, 'users', uid), { ...data, updatedAt: serverTimestamp() });
  const save = <button type="submit" disabled={!!busy} className="h-10 px-5 rounded-xl bg-brand-solid text-white text-sm font-semibold">{busy ? 'Saving…' : 'Save'}</button>;
  const form = (job: () => Promise<unknown>, fields: React.ReactNode) => (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); run('Saving', job); }}>{fields}{save}</form>
  );

  const upload = (kind: 'avatar' | 'cover', file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) return setNote({ ok: false, text: 'Choose an image up to 10 MB.' });
    setPreview((p) => ({ ...p, [kind]: URL.createObjectURL(file) }));
    run(`Uploading ${kind}`, async () => {
      try {
        const small = await compressImageFile(file, kind === 'avatar' ? 800 : 1600);
        const url = await uploadMediaWithProgress(`users/${uid}/${kind}_${Date.now()}.jpg`, small, (pct) => setBusy(`Uploading ${kind} ${pct}%`));
        await update(kind === 'avatar' ? { avatarUrl: url } : { coverUrl: url });
      } catch (e) {
        setPreview((p) => ({ ...p, [kind]: '' }));
        throw e;
      }
    });
  };
  const picker = (kind: 'avatar' | 'cover', className: string, text?: string) => (
    <label className={`absolute flex items-center gap-1 rounded-full bg-neutral-900/80 text-white p-2 text-xs font-semibold cursor-pointer ${className}`} aria-label={`Change ${kind}`}>
      <Camera className="w-4 h-4" />{text}
      <input type="file" accept="image/*" className="sr-only" disabled={!!busy} onChange={(e) => upload(kind, e.target.files?.[0])} />
    </label>
  );

  // A field stored on the public user document.
  const field = (key: string, label: string, icon: any, current: string, max: number, hidden = false, multiline = false) => (
    <Row icon={icon} label={label} value={current} privacy={hidden ? 'only_me' : 'public'} open={open === key} onToggle={() => toggle(key, { v: current })}>
      {form(() => update({ [key]: (draft.v || '').trim() }), multiline
        ? <textarea className={box} rows={3} maxLength={max} aria-label={label} value={draft.v || ''} onChange={(e) => setDraft({ v: e.target.value })} />
        : <input className={box} maxLength={max} aria-label={label} value={draft.v || ''} onChange={(e) => setDraft({ v: e.target.value })} />)}
    </Row>
  );
  // A field with its own privacy choice.
  const detail = (key: AboutKey, icon: any) => {
    const cur = about[key] || { value: '', visibility: 'only_me' as const };
    return (
      <Row icon={icon} label={ABOUT_FIELDS[key]} value={cur.value} privacy={cur.visibility} open={open === key} onToggle={() => toggle(key, cur)}>
        {form(async () => { await saveAbout(uid, key, draft); setAbout(await loadAbout(uid, true)); }, <>
          {key === 'birthday'
            ? <input type="date" className={box} aria-label="Birthday" value={draft.value || ''} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
            : <textarea className={box} rows={2} maxLength={500} aria-label={ABOUT_FIELDS[key]} value={draft.value || ''} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />}
          <select className={box} aria-label="Who can see this" value={draft.visibility || 'only_me'} onChange={(e) => setDraft({ ...draft, visibility: e.target.value })}>
            <option value="only_me">Only me</option><option value="public">Public</option>
          </select>
        </>)}
      </Row>
    );
  };

  const cover = preview.cover || profile.coverUrl;
  const avatar = preview.avatar || profile.avatarUrl;
  const socials = profile.socials || {};
  const links = profile.customLinks || [];

  return (
    <AppShell>
      <div className="max-w-2xl mx-auto pb-6 space-y-2">
        <header className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-neutral-900">
          <Link to={`/profile/${profile.username}`} aria-label="Back to profile" className="h-10 w-10 flex items-center justify-center text-2xl">‹</Link>
          <h1 className="text-lg font-extrabold">Edit profile</h1>
        </header>
        <div className="relative bg-white dark:bg-neutral-900 pb-14">
          <div className="relative h-36 sm:h-48 bg-neutral-200 dark:bg-neutral-800">
            {cover && <img src={cover} alt="Cover" className="w-full h-full object-cover" />}
            {picker('cover', 'right-3 bottom-3', 'Cover')}
          </div>
          <div className="absolute left-4 bottom-2 h-24 w-24">
            <div className="h-24 w-24 rounded-full ring-4 ring-white dark:ring-neutral-900 bg-neutral-300 overflow-hidden">
              {avatar && <img src={avatar} alt="Profile" className="w-full h-full object-cover" />}
            </div>
            {picker('avatar', 'right-0 bottom-0')}
          </div>
        </div>
        {(busy || note) && <p role="status" className={`sticky top-14 z-20 mx-3 rounded-xl px-3 py-2 text-xs font-semibold ${note && !note.ok ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-800'}`}>{busy || note?.text}</p>}

        <Section title="Name">
          <Row icon={AtSign} label="Name and username" value={`${profile.displayName} · @${profile.username}`} privacy="public" open={open === 'name'} onToggle={() => toggle('name', { n: profile.displayName, u: profile.username })}>
            {form(async () => {
              const name = (draft.n || '').trim().slice(0, 80);
              const next = sanitizeUsername(draft.u || '', uid);
              if (!name || next.length < 3 || next === 'edit') throw new Error('Enter a name and a username of at least 3 characters.');
              if (next !== profile.username) {
                if (!(await checkUsernameAvailable(next, uid))) throw new Error(`@${next} is already taken.`);
                await reserveUsername(next, uid, profile.username);
              }
              await update({ displayName: name, username: next });
            }, <>
              <input className={box} aria-label="Name" maxLength={80} value={draft.n || ''} onChange={(e) => setDraft({ ...draft, n: e.target.value })} />
              <input className={box} aria-label="Username" maxLength={30} value={draft.u || ''} onChange={(e) => setDraft({ ...draft, u: e.target.value })} />
            </>)}
          </Row>
        </Section>

        <Section title="Intro">
          {field('bio', 'Bio', User, profile.bio || '', 300, false, true)}
          <Row icon={Pin} label="Pinned details" value={(profile.highlights || []).join(', ')} privacy="public" open={open === 'pins'} onToggle={() => toggle('pins', { v: (profile.highlights || []).join(', ') })}>
            {form(() => update({ highlights: (draft.v || '').split(',').map((s: string) => s.trim()).filter(Boolean).slice(0, 6) }),
              <input className={box} aria-label="Pinned details, comma separated" placeholder="Up to 6, comma separated" value={draft.v || ''} onChange={(e) => setDraft({ v: e.target.value })} />)}
          </Row>
        </Section>
        <Section title="Category">{field('creatorCategory', 'Creator or account category', Tag, profile.creatorCategory || '', 50)}</Section>
        <Section title="Personal details">
          {field('location', 'Current city', MapPin, profile.location || '', 80, profile.showLocation === false)}
          {detail('hometown', Home)}{detail('birthday', Cake)}{detail('relationship', Heart)}{detail('family', Users)}{detail('gender', User)}{detail('languages', Languages)}
        </Section>
        <Section title="Highlights">
          <div className="p-4"><ProfileHighlights ownerId={uid} viewerUid={uid} isOwner /></div>
        </Section>
        <Section title="Links">
          <Row icon={LinkIcon} label="Websites and social links" value={[profile.website, ...links.map((l) => l.url)].filter(Boolean).join(', ')} privacy={profile.showPersonalInfo === false ? 'only_me' : 'public'} open={open === 'links'}
            onToggle={() => toggle('links', { w: profile.website || '', s: socials, c: links })}>
            {form(() => update({ website: (draft.w || '').trim(), socials: draft.s, customLinks: (draft.c as CustomLink[]).filter((c) => c.url.trim()) }), <>
              <input className={box} aria-label="Website" placeholder="Website" maxLength={140} value={draft.w || ''} onChange={(e) => setDraft({ ...draft, w: e.target.value })} />
              <LinksEditor socials={draft.s || {}} setSocials={(s) => setDraft({ ...draft, s })} custom={draft.c || []} setCustom={(c) => setDraft({ ...draft, c })} />
            </>)}
          </Row>
        </Section>
        <Section title="Communities">{detail('communities', Users)}</Section>
        <Section title="Offers">{detail('offers', Gift)}</Section>
        <Section title="Work">{field('workplace', 'Workplace and role', Briefcase, profile.workplace || '', 80)}</Section>
        <Section title="Appearance">
          <Row icon={Palette} label="Profile layout and accent" value={`${profile.profileLayout === 'list' ? 'List' : 'Grid'} · ${profile.profileAccent || 'blue'}`} privacy="public" open={open === 'look'} onToggle={() => toggle('look', { l: profile.profileLayout || 'grid', a: profile.profileAccent || 'blue' })}>
            {form(() => update({ profileLayout: draft.l, profileAccent: draft.a }), <>
              <select className={box} aria-label="Layout" value={draft.l} onChange={(e) => setDraft({ ...draft, l: e.target.value })}><option value="grid">Grid</option><option value="list">List</option></select>
              <select className={box} aria-label="Accent" value={draft.a} onChange={(e) => setDraft({ ...draft, a: e.target.value })}>{['blue', 'slate', 'emerald', 'amber', 'rose'].map((a) => <option key={a}>{a}</option>)}</select>
            </>)}
          </Row>
        </Section>
      </div>
    </AppShell>
  );
}
