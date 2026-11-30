// Client-side grading used ONLY by the administrator's live preview.
// It mirrors public.grade_response() in the database; real students are
// always graded on the server.
import type { AnswerResponse, QuestionPayload, QuestionType } from './types';

type Tr = Record<string, string>;
export type Opt = { id?: string; label: Tr; image_url?: string | null; is_correct: boolean };
export type QDraft = {
  id?: string; activity_id: string | null; is_template?: boolean; type: QuestionType; prompt: Tr; media_url: string | null; points: number; is_mandatory: boolean; is_bonus: boolean;
  hint: Tr; explanation: Tr; correct_feedback: Tr; incorrect_feedback: Tr; config: Record<string, unknown>; answer_key: Record<string, unknown>;
  time_limit_seconds: number | null; sort_order: number; options: Opt[];
};
export const normalizeAnswer = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0591-\u05C7]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\p{P}\sـ]+/gu, '');
export function gradeDraft(d: QDraft, v: AnswerResponse): boolean {
  const correct = d.options.map((o, i) => (o.is_correct ? o.id ?? `o${i}` : null)).filter(Boolean) as string[];
  if ('option_id' in v) return correct.includes(v.option_id);
  if ('option_ids' in v) return correct.length > 0 && [...v.option_ids].sort().join() === [...correct].sort().join();
  if ('text' in v) return !!normalizeAnswer(v.text) && ((d.answer_key.accepted as string[]) ?? []).some((a) => normalizeAnswer(a) === normalizeAnswer(v.text));
  if ('pairs' in v) return JSON.stringify(Object.entries(v.pairs).sort()) === JSON.stringify(Object.entries((d.answer_key.pairs as Tr) ?? {}).sort());
  if ('placement' in v) return JSON.stringify(Object.entries(v.placement).sort()) === JSON.stringify(Object.entries((d.answer_key.placement as Tr) ?? {}).sort());
  if ('order' in v) return JSON.stringify(v.order) === JSON.stringify(d.answer_key.order);
  if ('id' in v) return ((d.answer_key.accepted_ids as string[]) ?? []).includes(v.id);
  return false;
}
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);
export function draftToPayload(d: QDraft, i: number): QuestionPayload {
  const cfg = d.config as QuestionPayload['config'];
  return {
    id: d.id ?? `draft-${i}`, type: d.type, prompt: d.prompt, media_url: d.media_url, points: d.points, is_mandatory: d.is_mandatory, is_bonus: d.is_bonus,
    time_limit_seconds: d.time_limit_seconds, hint: d.hint,
    config: { ...cfg, items: cfg.items ? shuffle(cfg.items) : undefined, right: cfg.right ? shuffle(cfg.right) : undefined },
    options: d.options.map((o, j) => ({ id: o.id ?? `o${j}`, label: o.label, image_url: o.image_url ?? null })),
  };
}

