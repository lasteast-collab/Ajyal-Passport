import { describe, expect, it } from 'vitest';
import { gradeDraft, normalizeAnswer, type QDraft } from './grading';
import { toCsv } from './export';
import { codeFromScan } from './scan';

const base: QDraft = { activity_id: 'a', type: 'multiple_choice', prompt: { en: 'Q' }, media_url: null, points: 10, is_mandatory: false, is_bonus: false,
  hint: {}, explanation: {}, correct_feedback: {}, incorrect_feedback: {}, config: {}, answer_key: {}, time_limit_seconds: null, sort_order: 1, options: [] };

describe('preview grading mirrors server rules', () => {
  it('single choice', () => {
    const d = { ...base, options: [{ id: 'x', label: {}, is_correct: false }, { id: 'y', label: {}, is_correct: true }] };
    expect(gradeDraft(d, { option_id: 'y' })).toBe(true);
    expect(gradeDraft(d, { option_id: 'x' })).toBe(false);
  });
  it('tap-all requires the exact set', () => {
    const d = { ...base, type: 'mini_game' as const, options: [{ id: 'a', label: {}, is_correct: true }, { id: 'b', label: {}, is_correct: true }, { id: 'c', label: {}, is_correct: false }] };
    expect(gradeDraft(d, { option_ids: ['b', 'a'] })).toBe(true);
    expect(gradeDraft(d, { option_ids: ['a'] })).toBe(false);
    expect(gradeDraft(d, { option_ids: ['a', 'b', 'c'] })).toBe(false);
  });
  it('free text tolerates case, accents and Arabic/Hebrew variants', () => {
    const d = { ...base, type: 'short_text' as const, answer_key: { accepted: ['arigato', 'البحر الأبيض المتوسط', 'הים התיכון'] } };
    expect(gradeDraft(d, { text: '  ARIGATŌ! ' })).toBe(true);
    expect(gradeDraft(d, { text: 'البحر الابيض المتوسط' })).toBe(true);
    expect(gradeDraft(d, { text: 'הַיָּם הַתִּיכוֹן' })).toBe(true);
    expect(gradeDraft(d, { text: '' })).toBe(false);
    expect(normalizeAnswer('مدرسة')).toBe(normalizeAnswer('مدرسه'));
  });
  it('pairs, placement and order', () => {
    expect(gradeDraft({ ...base, answer_key: { pairs: { l1: 'r1', l2: 'r2' } } }, { pairs: { l2: 'r2', l1: 'r1' } })).toBe(true);
    expect(gradeDraft({ ...base, answer_key: { pairs: { l1: 'r1', l2: 'r2' } } }, { pairs: { l1: 'r2', l2: 'r1' } })).toBe(false);
    expect(gradeDraft({ ...base, answer_key: { placement: { d1: 'it' } } }, { placement: { d1: 'it' } })).toBe(true);
    expect(gradeDraft({ ...base, answer_key: { order: ['i1', 'i2', 'i3'] } }, { order: ['i1', 'i3', 'i2'] })).toBe(false);
    expect(gradeDraft({ ...base, answer_key: { accepted_ids: ['392'] } }, { id: '392' })).toBe(true);
  });
});

describe('QR scanning', () => {
  it('extracts the station token from full URLs, bare tokens and short codes', () => {
    expect(codeFromScan('https://passport.ajyal.school/scan/abc123def?utm=1')).toBe('abc123def');
    expect(codeFromScan('  K7PQ2M ')).toBe('K7PQ2M');
  });
});

describe('CSV export', () => {
  it('escapes commas, quotes and keeps Arabic text', () => {
    expect(toCsv([{ name: 'ليان, حداد', note: 'say "hi"' }])).toBe('name,note\n"ليان, حداد","say ""hi"""');
  });
});
