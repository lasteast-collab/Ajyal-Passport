// Local preservation of answers and safe submission retries for unreliable school Wi-Fi.
// Nothing here ever claims success: a stamp is only shown after the server confirms.
import { useEffect, useState } from 'react';
import type { AnswerResponse } from './types';

const ANSWERS = (attemptId: string) => `ajyal.answers.${attemptId}`;
const PENDING = 'ajyal.pending';

export function saveLocalAnswers(attemptId: string, answers: Record<string, AnswerResponse>) {
  try { localStorage.setItem(ANSWERS(attemptId), JSON.stringify({ answers, savedAt: Date.now() })); } catch { /* storage full or blocked */ }
}
export function loadLocalAnswers(attemptId: string): Record<string, AnswerResponse> {
  try { return JSON.parse(localStorage.getItem(ANSWERS(attemptId)) ?? '{}').answers ?? {}; } catch { return {}; }
}
export function clearLocalAnswers(attemptId: string) {
  localStorage.removeItem(ANSWERS(attemptId));
}

export interface PendingSubmission {
  attemptId: string; stationCode: string; clientSubmissionId: string; answers: Record<string, AnswerResponse>; queuedAt: number;
}
export function getPending(): PendingSubmission[] {
  try { return JSON.parse(localStorage.getItem(PENDING) ?? '[]'); } catch { return []; }
}
export function upsertPending(p: PendingSubmission) {
  const all = getPending().filter((x) => x.attemptId !== p.attemptId);
  localStorage.setItem(PENDING, JSON.stringify([...all, p]));
  window.dispatchEvent(new Event('ajyal-pending'));
}
export function removePending(attemptId: string) {
  localStorage.setItem(PENDING, JSON.stringify(getPending().filter((x) => x.attemptId !== attemptId)));
  window.dispatchEvent(new Event('ajyal-pending'));
}
/** Stable id per attempt so retries of the same submission are de-duplicated by the server. */
export function submissionIdFor(attemptId: string) {
  const k = `ajyal.subid.${attemptId}`;
  let id = localStorage.getItem(k);
  if (!id) { id = crypto.randomUUID(); localStorage.setItem(k, id); }
  return id;
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}
export function usePendingCount() {
  const [n, setN] = useState(getPending().length);
  useEffect(() => {
    const f = () => setN(getPending().length);
    window.addEventListener('ajyal-pending', f); window.addEventListener('storage', f);
    return () => { window.removeEventListener('ajyal-pending', f); window.removeEventListener('storage', f); };
  }, []);
  return n;
}
