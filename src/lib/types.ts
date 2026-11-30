import type { Translatable } from './i18n';

export type Role = 'admin' | 'teacher' | 'student';
export interface Profile {
  id: string; role: Role; username: string; first_name: string; last_name: string; nickname: string | null;
  avatar_emoji: string | null; avatar_url: string | null; passport_number: string; preferred_language: 'en' | 'ar' | 'he'; is_active: boolean; created_at: string;
}
export interface CountryTr { name: string; capital: string; intro: string; facts: string[] }
export interface Country {
  id: string; iso2: string; iso_numeric: string; continent: string; flag_emoji: string;
  stamp_color: string; stamp_shape: 'circle' | 'rect' | 'oval' | 'hexagon' | 'triangle'; stamp_motif: string;
  lat: number | null; lng: number | null; tr: Partial<Record<'en' | 'ar' | 'he', CountryTr>>;
}
export interface Stamp {
  id: string; station_id: string; country_id: string; event_id: string; stamp_type: 'official' | 'bonus' | 'special';
  verification_code: string; score_pct: number; points: number; awarded_at: string; country: Country;
}
export interface Achievement {
  id: string; code: string; tier: 'bronze' | 'silver' | 'gold' | 'special'; name: Translatable; description: Translatable;
  icon: string; points_bonus: number; earned_at?: string | null;
}
export type StationStatus = 'not_visited' | 'in_progress' | 'completed';
export interface PassportStation {
  station_id: string; sort_order: number; is_bonus: boolean; location_hint: Translatable; status: StationStatus;
  best_score_pct: number | null; attempts: number; country: Country; category: string; stamp: Stamp | null;
}
export interface PassportData {
  student: { id: string; first_name: string; last_name: string; nickname?: string | null; username?: string; passport_number: string;
    avatar_emoji: string | null; avatar_url: string | null; classes: { id: string; name: string }[]; created_at: string };
  event: null | { id: string; name: Translatable; description: Translatable; start_at: string; end_at: string; status: string; is_open: boolean;
    leaderboard_enabled: boolean; team_mode_enabled: boolean; enforce_order: boolean; certificate_min_stamps: number };
  stations: PassportStation[]; stamps: Stamp[]; achievements: Achievement[];
  team: null | { id: string; name: string; color: string; emoji: string };
  totals: { stamps: number; required: number; required_done: number; points: number; completion_pct: number; certificate_eligible: boolean };
}
export type QuestionType =
  | 'multiple_choice' | 'true_false' | 'short_text' | 'image_recognition' | 'match_pairs' | 'drag_drop' | 'ordering'
  | 'audio_comprehension' | 'video_comprehension' | 'word_puzzle' | 'geography' | 'mini_game';
export const QUESTION_TYPES: QuestionType[] = ['multiple_choice', 'true_false', 'short_text', 'image_recognition', 'match_pairs', 'drag_drop',
  'ordering', 'audio_comprehension', 'video_comprehension', 'word_puzzle', 'geography', 'mini_game'];
export interface LabeledItem { id: string; label: Translatable }
export interface QuestionPayload {
  id: string; type: QuestionType; prompt: Translatable; media_url: string | null; points: number; is_mandatory: boolean; is_bonus: boolean;
  time_limit_seconds: number | null; hint: Translatable;
  config: { items?: LabeledItem[]; left?: LabeledItem[]; right?: LabeledItem[]; zones?: LabeledItem[]; scrambled?: string; map_region?: string; game?: string; placeholder?: Translatable };
  options: { id: string; label: Translatable; image_url: string | null }[];
}
export type AnswerResponse =
  | { option_id: string } | { option_ids: string[] } | { text: string } | { pairs: Record<string, string> }
  | { placement: Record<string, string> } | { order: string[] } | { id: string };
export interface CheckedAnswer { response?: AnswerResponse; is_correct: boolean; points: number; feedback: Translatable; explanation: Translatable }
export interface AttemptPayload {
  attempt_id: string; attempt_number: number; status: string; started_at: string; deadline_at: string | null; server_now: string;
  feedback_mode: 'immediate' | 'end'; hints_enabled: boolean; passing_score: number; questions: QuestionPayload[]; answered: Record<string, CheckedAnswer>;
}
export interface AttemptResult {
  attempt_id: string; status: string; passed: boolean; fail_reason: null | 'time_expired' | 'mandatory_missing' | 'below_passing_score';
  score_points: number; max_points: number; bonus_points: number; score_pct: number; passing_score: number;
  details: { question_id: string; answered: boolean; is_correct: boolean; points: number; is_bonus: boolean; feedback: Translatable; explanation: Translatable }[];
  stamp: Stamp | null; new_stamp: boolean; new_achievements: Achievement[]; progress: { stamps: number; required: number }; attempts_left: number | null;
}
export interface StationInfo {
  state: 'ready' | 'completed' | 'in_progress' | 'no_attempts_left' | 'locked_order';
  event: { id: string; name: Translatable };
  station: { id: string; welcome: Translatable; location_hint: Translatable; is_bonus: boolean; sort_order: number };
  country: Country;
  activity: { id: string; title: Translatable; intro: Translatable; instructions: Translatable; category: string; image_urls: string[];
    audio_url: string | null; video_url: string | null; passing_score: number; time_limit_seconds: number | null; max_attempts: number | null;
    attempts_used: number; question_count: number };
  stamp: Stamp | null; open_attempt_id: string | null;
}
