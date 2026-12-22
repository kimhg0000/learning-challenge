import { CHARACTER_TYPES, GROWTH_STAGES, PROGRAM_START, TOTAL_WEEKS, WEEKDAY_NAMES } from '../constants';
import { getWeekBounds, now, pad } from './date';
import { getGrowthState, type GrowthState } from './growth';
import { authoritativeSubmissionDate, isPunctualSubmission } from './punctual';
import type { CharacterType, GoalVersion, Submission, UserProfile } from '../types';

/**
 * Pure data for the student's end-of-semester "15주 기록장" (print-to-PDF
 * album, see ui/album.ts). Everything here is derived only from data the
 * student can already read about themselves: their profile, their own
 * submissions, their own goal history and the anonymous feed thumbnails of
 * their own posts. Nothing is written anywhere.
 */

/** Reflections longer than this (or with many line breaks) get a page of their own instead of sharing it. */
export const LONG_REFLECTION_CHARS = 150;
const LONG_REFLECTION_LINES = 5;

export type AlbumWeekStatus = 'done' | 'missed' | 'upcoming';

export interface AlbumWeek {
  week: number;
  status: AlbumWeekStatus;
  rangeLabel: string; // "9월 7일 ~ 9월 13일"
  submittedLabel: string; // "9. 8. (화) 21:42"; '' when not submitted
  shortDateLabel: string; // "9. 8."
  punctual: boolean;
  goalVersion: number;
  goalText: string;
  scheduleLabel: string; // "화 21:00~22:00"
  reflection: string;
  photoSrc: string;
  /** true when no feed thumbnail exists and the private original (2-3MB) is used instead. */
  photoIsOriginal: boolean;
  long: boolean;
}

export interface AlbumGoal {
  version: number;
  goalText: string;
  scheduleLabel: string; // "매주 화요일 21:00부터 60분"
  week: number; // program week the goal was set in
  dateLabel: string; // "9월 7일"
  current: boolean;
}

export interface AlbumStage {
  stage: number;
  name: string;
  minCompleted: number;
  /** Week in which this stage was reached (0 = from the start), null if never reached. */
  reachedWeek: number | null;
}

export interface AlbumModel {
  name: string;
  characterType: CharacterType;
  characterName: string;
  growth: GrowthState;
  completed: number;
  punctualCount: number;
  goalVersionCount: number;
  periodLabel: string;
  goals: AlbumGoal[];
  stages: AlbumStage[];
  weeks: AlbumWeek[];
}

export interface AlbumInput {
  profile: UserProfile;
  submissions: Submission[];
  goalHistory: GoalVersion[];
  feedPhotoURLs: Record<string, string>;
  referenceNow?: Date;
}

const monthDay = (d: Date) => `${d.getMonth() + 1}월 ${d.getDate()}일`;
const dotDate = (d: Date) => `${d.getMonth() + 1}. ${d.getDate()}.`;

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  const total = ((h || 0) * 60 + (m || 0) + (Number(minutes) || 0)) % (24 * 60);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

function shortSchedule(g: { weekday: number; startTime: string; duration: number }): string {
  return `${WEEKDAY_NAMES[Number(g.weekday)] ?? '-'} ${g.startTime}~${addMinutes(g.startTime, g.duration)}`;
}

function longSchedule(g: { weekday: number; startTime: string; duration: number }): string {
  return `매주 ${WEEKDAY_NAMES[Number(g.weekday)] ?? '-'}요일 ${g.startTime}부터 ${Number(g.duration) || 0}분`;
}

function weekOf(d: Date): number {
  const days = Math.floor((d.getTime() - PROGRAM_START.getTime()) / 86400000);
  return Math.max(1, Math.min(TOTAL_WEEKS, Math.floor(days / 7) + 1));
}

function isLongReflection(text: string): boolean {
  return text.length > LONG_REFLECTION_CHARS || text.split('\n').length > LONG_REFLECTION_LINES;
}

export function buildAlbumModel({ profile, submissions, goalHistory, feedPhotoURLs, referenceNow = now() }: AlbumInput): AlbumModel {
  const ownSubs = submissions.filter((s) => Number(s.week) >= 1 && Number(s.week) <= TOTAL_WEEKS);
  const byWeek = new Map(ownSubs.map((s) => [Number(s.week), s]));
  const characterType: CharacterType = profile.characterType in CHARACTER_TYPES ? profile.characterType : 'rabbit';

  const history: GoalVersion[] = goalHistory.length
    ? [...goalHistory].sort((a, b) => a.version - b.version)
    : [{
        version: profile.currentGoalVersion || 1,
        goalText: profile.goalText,
        weekday: profile.weekday,
        startTime: profile.startTime,
        duration: profile.duration,
        changedAt: profile.goalCreatedAt || profile.createdAt,
        changeType: 'initial',
      }];
  const latestVersion = history[history.length - 1].version;
  const goals: AlbumGoal[] = history.map((g) => {
    const d = new Date(g.changedAt);
    const valid = !Number.isNaN(d.getTime());
    return {
      version: g.version,
      goalText: g.goalText,
      scheduleLabel: longSchedule(g),
      week: valid ? weekOf(d) : 1,
      dateLabel: valid ? monthDay(d) : '',
      current: g.version === latestVersion,
    };
  });

  const weeks: AlbumWeek[] = [];
  let doneSoFar = 0;
  const reachedAt = new Map<number, number>([[0, 0]]); // completion count -> week
  for (let week = 1; week <= TOTAL_WEEKS; week++) {
    const { start, end } = getWeekBounds(week);
    const rangeLabel = `${monthDay(start)} ~ ${monthDay(end)}`;
    const sub = byWeek.get(week);
    if (!sub) {
      weeks.push({
        week, status: referenceNow < start ? 'upcoming' : 'missed', rangeLabel,
        submittedLabel: '', shortDateLabel: '', punctual: false, goalVersion: 0, goalText: '', scheduleLabel: '',
        reflection: '', photoSrc: '', photoIsOriginal: false, long: false,
      });
      continue;
    }
    doneSoFar++;
    reachedAt.set(doneSoFar, week);
    const at = authoritativeSubmissionDate(sub);
    const snap = sub.goalSnapshot;
    const feed = feedPhotoURLs[sub.id] || '';
    const reflection = String(sub.reflection || '').trim();
    weeks.push({
      week,
      status: 'done',
      rangeLabel,
      submittedLabel: at ? `${dotDate(at)} (${WEEKDAY_NAMES[at.getDay()]}) ${pad(at.getHours())}:${pad(at.getMinutes())}` : '',
      shortDateLabel: at ? dotDate(at) : '',
      punctual: isPunctualSubmission(sub),
      goalVersion: Number(sub.goalVersion || snap?.version || 1),
      goalText: snap?.goalText || profile.goalText,
      scheduleLabel: snap ? shortSchedule(snap) : shortSchedule(profile),
      reflection,
      photoSrc: feed || sub.photoURL || '',
      photoIsOriginal: !feed && !!sub.photoURL,
      long: isLongReflection(reflection),
    });
  }

  const stages: AlbumStage[] = GROWTH_STAGES.map((st) => ({
    stage: st.stage,
    name: st.name,
    minCompleted: st.minCompleted,
    reachedWeek: reachedAt.get(st.minCompleted) ?? null,
  }));

  const completed = ownSubs.length;
  const firstWeek = getWeekBounds(1).start;
  const lastWeek = getWeekBounds(TOTAL_WEEKS).end;
  const fmt = (d: Date) => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;

  return {
    name: profile.name,
    characterType,
    characterName: CHARACTER_TYPES[characterType].name,
    growth: getGrowthState(completed),
    completed,
    punctualCount: weeks.filter((w) => w.punctual).length,
    goalVersionCount: goals.length,
    periodLabel: `${fmt(firstWeek)} ~ ${fmt(lastWeek)}`,
    goals,
    stages,
    weeks,
  };
}

/**
 * Splits the weeks into printed pages: two weeks per A4 page, except a week
 * with a long reflection, which gets a page of its own so its text is never
 * clipped. Weeks that have not started yet are left out. Order never changes.
 */
export function paginateAlbumWeeks(weeks: AlbumWeek[]): AlbumWeek[][] {
  const pages: AlbumWeek[][] = [];
  let current: AlbumWeek[] = [];
  for (const w of weeks) {
    if (w.status === 'upcoming') continue;
    if (w.long) {
      if (current.length) pages.push(current);
      pages.push([w]);
      current = [];
      continue;
    }
    current.push(w);
    if (current.length === 2) {
      pages.push(current);
      current = [];
    }
  }
  if (current.length) pages.push(current);
  return pages;
}
