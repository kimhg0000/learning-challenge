import { describe, expect, it } from 'vitest';
import { buildAlbumModel, paginateAlbumWeeks, LONG_REFLECTION_CHARS } from '../../src/utils/album';
import { getScheduledWindow, getWeekBounds } from '../../src/utils/date';
import { PROGRAM_END, TOTAL_WEEKS } from '../../src/constants';
import type { GoalVersion, Submission, UserProfile } from '../../src/types';

const profile: UserProfile = {
  uid: 'u1',
  name: '김학생',
  studentId: '2026001',
  email: 'a@example.com',
  characterType: 'otter',
  anonName: '도전자 101',
  role: 'student',
  semesterId: '2026-fall',
  currentGoalVersion: 2,
  goalText: '핵심 개념 3개를 내 말로 정리하기',
  weekday: 2,
  startTime: '21:00',
  duration: 60,
  goalCreatedAt: '2026-09-07T00:00:00+09:00',
  updatedAt: '2026-10-12T00:00:00+09:00',
  createdAt: '2026-09-07T00:00:00+09:00',
};

const goals: GoalVersion[] = [
  { version: 1, goalText: '수업 노트를 다시 읽으며 복습하기', weekday: 2, startTime: '21:00', duration: 60, changedAt: '2026-09-07T10:00:00+09:00', changeType: 'initial' },
  { version: 2, goalText: '핵심 개념 3개를 내 말로 정리하기', weekday: 2, startTime: '21:00', duration: 60, changedAt: '2026-10-12T10:00:00+09:00', changeType: 'edit' },
];

function sub(week: number, opts: { punctual?: boolean; reflection?: string; version?: number } = {}): Submission {
  const version = opts.version ?? (week >= 6 ? 2 : 1);
  const g = goals[version - 1];
  const win = getScheduledWindow(week, g.weekday, g.startTime, g.duration);
  const at = opts.punctual ? new Date(win.start.getTime() + 10 * 60000) : new Date(getWeekBounds(week).end.getTime() - 3600000);
  return {
    id: `u1_2026-fall_w${week}`,
    userId: 'u1',
    semesterId: '2026-fall',
    week,
    goalVersion: version,
    goalSnapshot: { version, goalText: g.goalText, weekday: g.weekday, startTime: g.startTime, duration: g.duration },
    reflection: opts.reflection ?? `${week}주차 성찰입니다. 잘 실천했다.`,
    photoURL: `https://firebasestorage.googleapis.com/v0/b/x/o/submissions%2Fu1%2F2026-fall%2Fweek${week}.jpg?alt=media`,
    photoStoragePath: `submissions/u1/2026-fall/week${week}.jpg`,
    submittedAt: at.toISOString(),
    serverCreatedAt: at,
    clientPunctualClaim: !!opts.punctual,
    status: 'submitted',
  };
}

const afterEnd = new Date(PROGRAM_END.getTime() + 86400000);

describe('buildAlbumModel', () => {
  const submissions = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11].map((w) => sub(w, { punctual: w % 2 === 1 }));
  const feed = { 'u1_2026-fall_w1': 'https://example.com/feed1.jpg' };
  const model = buildAlbumModel({ profile, submissions, goalHistory: goals, feedPhotoURLs: feed, referenceNow: afterEnd });

  it('summarises the semester from the real submissions', () => {
    expect(model.completed).toBe(10);
    expect(model.punctualCount).toBe(6); // weeks 1,3,5,7,9,11
    expect(model.goalVersionCount).toBe(2);
    expect(model.growth.stage).toBe(4); // 10 completions → Lv.4
    expect(model.characterName).toBe('도담 수달');
  });

  it('has one entry per week with done/missed status after the semester ends', () => {
    expect(model.weeks).toHaveLength(TOTAL_WEEKS);
    expect(model.weeks.filter((w) => w.status === 'done').map((w) => w.week)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 10, 11]);
    expect(model.weeks.find((w) => w.week === 8)!.status).toBe('missed');
    expect(model.weeks.find((w) => w.week === 15)!.status).toBe('missed');
  });

  it('prefers the small feed photo and falls back to the private original', () => {
    const w1 = model.weeks.find((w) => w.week === 1)!;
    const w2 = model.weeks.find((w) => w.week === 2)!;
    expect(w1.photoSrc).toBe('https://example.com/feed1.jpg');
    expect(w1.photoIsOriginal).toBe(false);
    expect(w2.photoSrc).toContain('week2.jpg');
    expect(w2.photoIsOriginal).toBe(true);
  });

  it('uses the goal snapshot stored with each submission, not the current goal', () => {
    expect(model.weeks.find((w) => w.week === 2)!.goalText).toBe(goals[0].goalText);
    expect(model.weeks.find((w) => w.week === 7)!.goalText).toBe(goals[1].goalText);
    expect(model.weeks.find((w) => w.week === 7)!.scheduleLabel).toBe('화 21:00~22:00');
  });

  it('records the week each growth stage was reached', () => {
    expect(model.stages.map((s) => s.reachedWeek)).toEqual([0, 3, 6, 11, null]);
  });

  it('labels when each goal version was set', () => {
    expect(model.goals.map((g) => g.week)).toEqual([1, 6]);
  });

  it('falls back to the profile goal when no goal history exists', () => {
    const m = buildAlbumModel({ profile, submissions: [], goalHistory: [], feedPhotoURLs: {}, referenceNow: afterEnd });
    expect(m.goals).toHaveLength(1);
    expect(m.goals[0].goalText).toBe(profile.goalText);
    expect(m.completed).toBe(0);
  });

  it('marks weeks that have not started yet as upcoming when opened mid-semester', () => {
    const mid = new Date(getWeekBounds(5).start.getTime() + 3600000);
    const m = buildAlbumModel({ profile, submissions: [sub(1)], goalHistory: goals, feedPhotoURLs: {}, referenceNow: mid });
    expect(m.weeks.find((w) => w.week === 2)!.status).toBe('missed');
    expect(m.weeks.find((w) => w.week === 6)!.status).toBe('upcoming');
  });
});

describe('paginateAlbumWeeks', () => {
  it('puts two short weeks on each page', () => {
    const m = buildAlbumModel({ profile, submissions: [], goalHistory: goals, feedPhotoURLs: {}, referenceNow: afterEnd });
    const pages = paginateAlbumWeeks(m.weeks);
    expect(pages.map((p) => p.map((w) => w.week))).toEqual([[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15]]);
  });

  it('gives a long reflection a page of its own without reordering weeks', () => {
    const long = 'ㄱ'.repeat(LONG_REFLECTION_CHARS + 1);
    const m = buildAlbumModel({ profile, submissions: [sub(1), sub(2, { reflection: long }), sub(3)], goalHistory: goals, feedPhotoURLs: {}, referenceNow: afterEnd });
    const pages = paginateAlbumWeeks(m.weeks);
    expect(pages.slice(0, 3).map((p) => p.map((w) => w.week))).toEqual([[1], [2], [3, 4]]);
    expect(pages.flat().map((w) => w.week)).toEqual(Array.from({ length: TOTAL_WEEKS }, (_, i) => i + 1));
  });

  it('leaves upcoming weeks out of the album pages', () => {
    const mid = new Date(getWeekBounds(3).start.getTime() + 3600000);
    const m = buildAlbumModel({ profile, submissions: [sub(1)], goalHistory: goals, feedPhotoURLs: {}, referenceNow: mid });
    expect(paginateAlbumWeeks(m.weeks).flat().map((w) => w.week)).toEqual([1, 2, 3]);
  });
});

describe('renderAlbumPages', () => {
  it("uses the student's own character and escapes everything the student typed", async () => {
    const { renderAlbumPages } = await import('../../src/ui/album');
    const evil = '<img src=x onerror=alert(1)>성찰입니다';
    const m = buildAlbumModel({
      profile: { ...profile, name: '<b>이름</b>', characterType: 'panda' },
      submissions: [sub(1, { reflection: evil })],
      goalHistory: goals,
      feedPhotoURLs: {},
      referenceNow: afterEnd,
    });
    const html = renderAlbumPages(m);
    expect(html).toContain('/characters/panda/album-stage-1.webp');
    expect(html).not.toMatch(/\/characters\/(rabbit|fox|otter)\//);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;이름&lt;/b&gt;');
  });

  it('renders cover, goals, week pages and the overview page', async () => {
    const { renderAlbumPages } = await import('../../src/ui/album');
    const m = buildAlbumModel({ profile, submissions: [sub(1), sub(2)], goalHistory: goals, feedPhotoURLs: {}, referenceNow: afterEnd });
    const doc = new DOMParser().parseFromString(`<div>${renderAlbumPages(m)}</div>`, 'text/html');
    // cover + goals/growth + 8 week pages (15 weeks, two per page) + overview
    expect(doc.querySelectorAll('.al-page')).toHaveLength(11);
    expect(doc.querySelectorAll('.al-week.missed')).toHaveLength(13);
    expect(doc.body.textContent).not.toContain('—');
  });
});
