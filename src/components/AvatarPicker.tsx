import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { rpc, errorText } from '../lib/api';
import { AVATAR_GROUPS, avatarUrl } from '../lib/avatars';
import { Button, ErrorBox, Modal, Tabs, cx } from './ui';

/** Round avatar image (falls back to the compass emoji). */
export function Avatar({ url, emoji, className = 'h-12 w-12' }: { url?: string | null; emoji?: string | null; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-b from-turq-100 to-navy-100 ring-2 ring-white', className)}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <span className="text-[1.4em]" aria-hidden>{emoji ?? '🧭'}</span>}
    </span>
  );
}

const idFromUrl = (u?: string | null) => u?.match(/\/avatars\/([a-z]+-\d{2})\.jpg$/)?.[1] ?? null;

/** Lets a student choose their passport avatar from the school's approved set. */
export function AvatarPicker({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved?: (url: string | null) => void }) {
  const { t } = useI18n();
  const { profile, refreshProfile } = useAuth();
  const current = idFromUrl(profile?.avatar_url);
  const [group, setGroup] = useState<(typeof AVATAR_GROUPS)[number]['id']>(() => (current?.split('-')[0] as never) ?? 'classic');
  const [sel, setSel] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    setBusy(true); setErr('');
    try {
      const url = await rpc<string | null>('set_my_avatar', { p_avatar: sel ?? '' });
      await refreshProfile();
      onSaved?.(url);
      onClose();
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }

  const list = AVATAR_GROUPS.find((g) => g.id === group)!.avatars;
  return (
    <Modal open={open} wide onClose={onClose} title={`🪪 ${t('choose_avatar')}`}
      footer={<>
        <div className="me-auto flex items-center gap-2 text-sm text-slate-500">
          <Avatar url={sel ? avatarUrl(sel) : null} className="h-10 w-10" />{sel ? t('avatar_selected') : t('avatar_none')}
        </div>
        <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
        <Button variant="gold" loading={busy} onClick={save} disabled={sel === current}>{t('save')}</Button>
      </>}>
      <div className="space-y-3">
        <Tabs value={group} onChange={setGroup} tabs={AVATAR_GROUPS.map((g) => ({ id: g.id, label: t(`avatar_group_${g.id}` as never) }))} />
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="radiogroup" aria-label={t('choose_avatar')}>
          {list.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={sel === id} onClick={() => setSel(id)}
              className={cx('relative aspect-square overflow-hidden rounded-2xl ring-2 transition active:scale-95', sel === id ? 'ring-gold-400 ring-offset-2' : 'ring-transparent hover:ring-turq-300')}>
              <img src={avatarUrl(id)} alt="" loading="lazy" className="h-full w-full object-cover" />
              {sel === id && <span className="absolute end-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-gold-400 text-xs font-bold text-navy-950" aria-hidden>✓</span>}
            </button>
          ))}
        </div>
        <ErrorBox>{err}</ErrorBox>
      </div>
    </Modal>
  );
}
