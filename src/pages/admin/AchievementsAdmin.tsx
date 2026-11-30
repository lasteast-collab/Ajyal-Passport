import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useAsync, q } from '../../lib/hooks';
import { supabase } from '../../lib/supabase';
import type { Achievement } from '../../lib/types';
import { AchievementBadge } from '../../components/Achievement';
import { PageHeader } from '../../components/Shell';
import { Button, Card, ErrorBox, Field, Input, Modal, PageLoader, Select, Toggle, TrInput } from '../../components/ui';

type Row = Achievement & { event_id: string | null; rule_type: string; rule_value: number; rule_param: string | null; is_active: boolean; sort_order: number };
const RULES = ['stamps_count', 'perfect_score', 'continent_complete', 'all_countries', 'category_count', 'manual'];

export default function AchievementsAdmin() {
  const { t, tr } = useI18n();
  const list = useAsync(() => q<Row[]>(supabase.from('achievements').select('*').order('sort_order') as never));
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  if (list.loading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav_achievements')} actions={<Button variant="turq" onClick={() => setEdit('new')}>＋ {t('add_achievement')}</Button>} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {list.data?.map((a) => (
          <Card key={a.id} className={`space-y-2 p-4 text-center ${a.is_active ? '' : 'opacity-50'}`}>
            <AchievementBadge a={{ ...a, earned_at: 'x' }} />
            <p className="text-xs text-slate-500">{tr(a.description)}</p>
            <p className="font-mono text-[11px] text-slate-400">{a.rule_type} · {a.rule_value}{a.rule_param ? ` · ${a.rule_param}` : ''}</p>
            <Button size="sm" variant="outline" onClick={() => setEdit(a)}>{t('edit')}</Button>
          </Card>
        ))}
      </div>
      {edit && <AchModal row={edit === 'new' ? null : edit} onClose={() => { setEdit(null); void list.reload(); }} />}
    </div>
  );
}

function AchModal({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ code: row?.code ?? '', tier: row?.tier ?? 'bronze', icon: row?.icon ?? '🏅', name: (row?.name ?? {}) as Record<string, string>, description: (row?.description ?? {}) as Record<string, string>,
    rule_type: row?.rule_type ?? 'stamps_count', rule_value: row?.rule_value ?? 1, rule_param: row?.rule_param ?? '', points_bonus: row?.points_bonus ?? 0, is_active: row?.is_active ?? true, sort_order: row?.sort_order ?? 50 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <Modal open wide onClose={onClose} title={row ? t('edit') : t('add_achievement')} footer={<>
      {row && <Button variant="danger" onClick={async () => { if (confirm(t('delete') + '?')) { await supabase.from('achievements').delete().eq('id', row.id); onClose(); } }}>{t('delete')}</Button>}
      <Button loading={busy} disabled={!f.code} onClick={async () => {
        setBusy(true); setErr('');
        try {
          const body = { ...f, code: f.code.toUpperCase().replace(/\s+/g, '_'), rule_param: f.rule_param || null };
          if (row) await q(supabase.from('achievements').update(body).eq('id', row.id) as never); else await q(supabase.from('achievements').insert(body) as never);
          onClose();
        } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{t('save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label={t('code')}><Input dir="ltr" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label={t('icon')}><Input value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} maxLength={4} /></Field>
        <Field label={t('tier')}><Select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value as Row['tier'] })}>{['bronze', 'silver', 'gold', 'special'].map((x) => <option key={x} value={x}>{t(`tier_${x}` as never)}</option>)}</Select></Field>
        <Field label={t('bonus_points')}><Input type="number" min={0} value={f.points_bonus} onChange={(e) => setF({ ...f, points_bonus: Number(e.target.value) })} /></Field>
        <Field label={t('rule')}><Select value={f.rule_type} onChange={(e) => setF({ ...f, rule_type: e.target.value })}>{RULES.map((x) => <option key={x} value={x}>{t(`rule_${x}` as never)}</option>)}</Select></Field>
        <Field label={t('rule_value')}><Input type="number" min={1} value={f.rule_value} onChange={(e) => setF({ ...f, rule_value: Number(e.target.value) })} /></Field>
        <Field label={t('rule_param')} hint="culture / europe / …"><Input dir="ltr" value={f.rule_param} onChange={(e) => setF({ ...f, rule_param: e.target.value })} /></Field>
        <Field label={t('sort_order')}><Input type="number" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
      </div>
      <div className="mt-3 space-y-3">
        <TrInput label={t('name')} value={f.name} onChange={(v) => setF({ ...f, name: v })} />
        <TrInput label={t('description')} value={f.description} onChange={(v) => setF({ ...f, description: v })} />
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label={t('active')} />
      </div>
      <ErrorBox>{err}</ErrorBox>
    </Modal>
  );
}
