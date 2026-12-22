import './album.css';
import { SEMESTER_ID, TOTAL_WEEKS } from '../constants';
import { backend } from '../backend';
import { buildAlbumModel, paginateAlbumWeeks, type AlbumModel, type AlbumWeek } from '../utils/album';
import { safeText } from '../utils/text';
import { state } from './state';

/**
 * "나의 15주 기록장": a full-screen, print-ready A4 album of the signed-in
 * student's own 15 weeks. Saving as PDF is done by the browser's own print
 * dialog (window.print → "PDF로 저장"), never by building a PDF or ZIP in
 * page memory: decoding 15 photos into a client-side PDF is exactly the kind
 * of work that crashed low-memory phones before. It also needs no Storage
 * CORS change, because photos are plain <img> tags.
 *
 * Read-only: it only reads data the student can already see in the app.
 */

const ROOT_ID = 'album-root';
const IMAGE_WAIT_MS = 25000;

const charSrc = (type: string, stage: number) => `/characters/${safeText(type)}/album-stage-${Math.max(1, Math.min(5, stage))}.webp`;
// Notebook lines are real bordered elements, not a CSS gradient: iOS writes the
// transparent part of a gradient into PDFs as solid black.
const RULES = `<div class="al-rules" aria-hidden="true">${'<i></i>'.repeat(40)}</div>`;
const two = (n: number) => String(n).padStart(2, '0');

function semesterLabel(): string {
  const [year, season] = SEMESTER_ID.split('-');
  const map: Record<string, string> = { spring: 'SPRING', summer: 'SUMMER', fall: 'FALL', winter: 'WINTER' };
  return `${year} ${map[season] ?? (season || '').toUpperCase()}`.trim();
}

function photoMarkup(w: AlbumWeek): string {
  return `<div class="al-ph"><img data-album-photo src="${safeText(w.photoSrc)}" alt="${w.week}주차 인증 사진" loading="eager" decoding="async"></div>`;
}

function coverPage(m: AlbumModel): string {
  return `<section class="al-page al-cover">
  <div class="al-frame"></div>
  <div class="al-eyebrow">${safeText(semesterLabel())} · LEARNING CHALLENGE</div>
  <h1>나의 15주<br>학습 챌린지</h1>
  <p class="al-sub">매주 한 번, 스스로 정한 시간에 지켜 온 기록</p>
  <img class="al-hero al-char" src="${charSrc(m.characterType, m.growth.stage)}" alt="">
  <div class="al-name">${safeText(m.name)}</div>
  <div class="al-meta">${safeText(m.characterName)} · Lv.${m.growth.stage} ${safeText(m.growth.name)} · ${safeText(m.periodLabel)}</div>
  <div class="al-stats">
    <div><b>${m.completed}<small>/${TOTAL_WEEKS}</small></b><span>완료한 주차</span></div>
    <div><b>${m.punctualCount}</b><span>정시 실천 배지</span></div>
    <div><b>${m.goalVersionCount}</b><span>목표 버전</span></div>
  </div>
  <div class="al-course">15주 학습 챌린지</div>
</section>`;
}

function goalsMarkup(m: AlbumModel): string {
  const compact = m.goals.length > 2 ? ' compact' : '';
  const items = m.goals
    .map((g, i) => {
      const when = i === 0 ? '처음 세운 목표' : `${g.week}주차에 수정`;
      const date = g.dateLabel ? ` · ${safeText(g.dateLabel)}` : '';
      return `<div class="al-goal${g.current ? '' : ' old'}"><div class="v">v${g.version} · ${when}${date}</div><div class="t">${safeText(g.goalText)}</div><div class="s">${safeText(g.scheduleLabel)}</div></div>`;
    })
    .join('');
  return `<div class="al-title"><div class="al-eyebrow">MY GOAL</div><h2>내가 세운 목표</h2><p>${
    m.goals.length > 1 ? '15주 동안 목표는 이렇게 다듬어졌습니다.' : '15주 동안 이 목표를 지켜 왔습니다.'
  }</p></div><div class="al-goals${compact}">${items}</div>`;
}

function growthMarkup(m: AlbumModel): string {
  const stages = m.stages
    .map((s) => {
      const reached = s.reachedWeek !== null;
      const now = s.stage === m.growth.stage;
      const label = s.reachedWeek === 0 ? '처음 만난 날' : reached ? `${s.reachedWeek}주차에 도착` : `${s.minCompleted}주 완료 시`;
      return `<div class="al-stage${reached ? '' : ' locked'}${now ? ' now' : ''}">${now ? '<span class="al-now-tag">지금 여기</span>' : ''}<img class="al-char" src="${charSrc(m.characterType, s.stage)}" alt=""><div class="dot"></div><b>${safeText(s.name)}</b><span>${label}</span></div>`;
    })
    .join('');
  return `<div class="al-title" style="margin-bottom:8mm"><div class="al-eyebrow">GROWTH</div><h2>함께 자란 ${safeText(m.characterName)}</h2></div><div class="al-stages">${stages}</div>`;
}

function ribbonMarkup(m: AlbumModel): string {
  const dots = m.weeks
    .map((w) => {
      const cls = w.status === 'upcoming' ? 'u' : w.status === 'missed' ? 'm' : w.punctual ? 'p' : '';
      return `<div class="al-rb ${cls}"><i>${w.week}</i>${w.week}주</div>`;
    })
    .join('');
  return `<div class="al-title" style="margin:14mm 0 6mm"><div class="al-eyebrow">MY 15 WEEKS</div><h2>한 주씩 쌓은 발자국</h2></div><div class="al-ribbon">${dots}</div><div class="al-legend"><span><i></i>정시 실천</span><span><i class="f"></i>완료</span><span><i class="m"></i>쉬어 간 주</span></div>`;
}

function weekMarkup(w: AlbumWeek, index: number, solo: boolean): string {
  const num = `<div class="al-wk-num"><small>WEEK</small>${two(w.week)}</div>`;
  const alt = index % 2 === 1 ? ' alt' : '';
  if (w.status !== 'done') {
    return `<div class="al-week missed${alt}"><div><div class="al-ph-empty">이번 주는<br>쉬어 간 주</div></div><div class="al-week-r">${num}<div class="al-wk-meta"><span>${safeText(w.rangeLabel)}</span></div><div class="al-note"><span class="lab">메모</span><div class="body">인증하지 못한 주예요. 쉬어 간 주도 기록의 일부입니다.${RULES}</div></div></div></div>`;
  }
  const stamp = w.punctual ? '<div class="al-wk-stamp"><div class="al-stamp">정시<br>실천</div></div>' : '';
  const note = `<div class="al-note"><span class="lab">이번 주 성찰</span><div class="body">${safeText(w.reflection)}${RULES}</div></div>`;
  return `<div class="al-week${alt}${solo ? ' solo' : ''}" data-week="${w.week}">
  <div><div class="al-polaroid"><span class="al-tape"></span>${photoMarkup(w)}<div class="al-cap"><span>Week ${w.week}</span><span>${safeText(w.shortDateLabel)}</span></div></div></div>
  <div class="al-week-r">${stamp}${num}
    <div class="al-wk-meta"><span><i>제출</i> ${safeText(w.submittedLabel)}</span><span><i>목표</i> v${w.goalVersion}</span></div>
    <div class="al-wk-goal">${safeText(w.goalText)} · <span class="al-nw">${safeText(w.scheduleLabel)}</span></div>
    ${solo ? '' : note}
  </div>
  ${solo ? note : ''}
</div>`;
}

function overviewPage(m: AlbumModel, folio: number): string {
  const cells = m.weeks
    .map((w) =>
      w.status === 'done'
        ? `<div class="al-cell">${photoMarkup(w)}<span>W${w.week}</span>${w.punctual ? '<em></em>' : ''}</div>`
        : `<div class="al-cell off"><div class="blank">${w.week}주차</div></div>`,
    )
    .join('');
  return `<section class="al-page">
  <div class="al-title" style="margin-bottom:7mm"><div class="al-eyebrow">15 WEEKS AT A GLANCE</div><h2>한눈에 보는 15주</h2></div>
  <div class="al-grid">${cells}</div>
  <div class="al-legend"><span><i></i>정시 실천 배지</span><span style="color:var(--ink-3)">점선 칸: 인증하지 못한 주</span></div>
  <div class="al-letter"><h3>15주를 마친 나에게</h3><p>인쇄해서 직접 적어 보세요.</p><div class="lines">${RULES}</div></div>
  <div class="al-end"><img class="al-char" src="${charSrc(m.characterType, m.growth.stage)}" alt=""><p>한 주 한 주 쌓아 온 시간이<br>이 기록장 안에 남아 있어요.</p></div>
  <div class="al-folio">${folio}</div>
</section>`;
}

export function renderAlbumPages(m: AlbumModel): string {
  const pages: string[] = [coverPage(m)];
  let folio = 2;
  if (m.goals.length > 3) {
    // Many goal edits: goals get their own page so nothing is pushed off the bottom.
    pages.push(`<section class="al-page">${goalsMarkup(m)}<div class="al-folio">${folio++}</div></section>`);
    pages.push(`<section class="al-page">${growthMarkup(m)}${ribbonMarkup(m)}<div class="al-folio">${folio++}</div></section>`);
  } else {
    pages.push(`<section class="al-page">${goalsMarkup(m)}${growthMarkup(m)}${ribbonMarkup(m)}<div class="al-folio">${folio++}</div></section>`);
  }
  let weekIndex = 0;
  for (const group of paginateAlbumWeeks(m.weeks)) {
    const solo = group.length === 1 && group[0].long;
    const body = group.map((w) => weekMarkup(w, weekIndex++, solo)).join('');
    pages.push(`<section class="al-page">${body}<div class="al-folio">${folio++}</div></section>`);
  }
  pages.push(overviewPage(m, folio));
  return pages.join('');
}

// ---------------------------------------------------------------------------
// Overlay lifecycle
// ---------------------------------------------------------------------------

function isIOS(): boolean {
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Safari on any device, and every iOS browser (all WebKit): these force paper margins onto printed pages. */
function printsWithForcedMargins(): boolean {
  return isIOS() || (/Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|Android/.test(navigator.userAgent));
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function helpText(): string {
  if (isIOS() && isStandalone()) {
    return '홈 화면에 추가한 앱에서는 PDF 저장이 열리지 않을 수 있어요. 그럴 땐 <b>Safari</b>로 이 사이트에 접속해 로그인한 뒤 다시 시도해 주세요.';
  }
  if (isIOS()) {
    return '<b>PDF로 저장</b>을 누른 뒤 공유(↑) 메뉴에서 <b>파일에 저장</b>을 고르면 PDF로 보관돼요.';
  }
  return '<b>PDF로 저장</b>을 누른 뒤 인쇄 화면의 프린터를 <b>PDF로 저장</b>으로 바꿔 저장하세요. 컴퓨터에서는 \'배경 그래픽\'을 켜 주세요.';
}

function fitToScreen(root: HTMLElement) {
  const pages = root.querySelector<HTMLElement>('.al-pages');
  if (!pages) return;
  const a4 = 794; // 210mm at 96dpi
  const zoom = Math.min(1, (root.clientWidth - 16) / a4);
  pages.style.setProperty('zoom', String(zoom));
}

function waitForImages(root: HTMLElement, onProgress: (done: number, total: number) => void): Promise<void> {
  const imgs = [...root.querySelectorAll<HTMLImageElement>('.al-pages img')];
  const total = imgs.length;
  let done = 0;
  onProgress(done, total);
  const each = imgs.map(
    (img) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          done++;
          onProgress(done, total);
          resolve();
        };
        if (img.complete) return finish();
        img.addEventListener('load', finish, { once: true });
        img.addEventListener('error', finish, { once: true });
      }),
  );
  return Promise.race([Promise.all(each).then(() => undefined), new Promise<void>((r) => setTimeout(r, IMAGE_WAIT_MS))]);
}

/** Week numbers whose content spills out of its half-page slot (e.g. a long goal plus a mid-length reflection). */
function overflowingPairedWeeks(root: HTMLElement): number[] {
  const out: number[] = [];
  root.querySelectorAll<HTMLElement>('.al-week[data-week]:not(.solo)').forEach((week) => {
    const box = week.getBoundingClientRect();
    const right = week.querySelector<HTMLElement>('.al-week-r');
    if (right && right.getBoundingClientRect().bottom > box.bottom + 1) out.push(Number(week.dataset.week));
  });
  return out;
}

/** A solo week whose very long reflection still doesn't fit gets progressively smaller note text. */
function shrinkOverflowingSoloNotes(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.al-week.solo').forEach((week) => {
    const page = week.closest<HTMLElement>('.al-page');
    const note = week.querySelector<HTMLElement>('.al-note');
    if (!page || !note) return;
    const limit = () => page.getBoundingClientRect().bottom - page.getBoundingClientRect().height * 0.06;
    for (const cls of ['dense', 'denser']) {
      if (note.getBoundingClientRect().bottom <= limit()) return;
      note.classList.remove('dense');
      note.classList.add(cls);
    }
  });
}

async function layoutPages(root: HTMLElement, body: HTMLElement, model: AlbumModel) {
  body.innerHTML = `<div class="al-pages">${renderAlbumPages(model)}</div>`;
  fitToScreen(root);
  await document.fonts?.ready;
  const spill = overflowingPairedWeeks(root);
  if (spill.length) {
    const relaid = { ...model, weeks: model.weeks.map((w) => (spill.includes(w.week) ? { ...w, long: true } : w)) };
    body.innerHTML = `<div class="al-pages">${renderAlbumPages(relaid)}</div>`;
    fitToScreen(root);
    await document.fonts?.ready;
  }
  shrinkOverflowingSoloNotes(root);
  attachPhotoFallbacks(root);
}

function attachPhotoFallbacks(root: HTMLElement) {
  root.querySelectorAll<HTMLImageElement>('img[data-album-photo]').forEach((img) => {
    const fail = () => {
      const box = document.createElement('div');
      box.className = 'al-ph-fail';
      box.textContent = '사진을 불러오지 못했어요';
      img.replaceWith(box);
    };
    if (!img.getAttribute('src') || (img.complete && img.naturalWidth === 0)) return fail();
    img.addEventListener('error', fail, { once: true });
  });
}

let onResize: (() => void) | null = null;
let networkPaused = false;

function manualSaveHelp(): string {
  if (isIOS() && isStandalone()) {
    return '홈 화면에 추가한 앱에서는 저장 화면이 열리지 않아요. <b>Safari</b>에서 이 사이트에 접속해 로그인한 뒤, 기록장을 열고 다시 시도해 주세요.';
  }
  if (isIOS()) {
    return '저장 화면이 열리지 않으면: Safari 아래쪽 <b>공유 버튼</b>(네모에 화살표) → <b>프린트</b> → 오른쪽 위 <b>공유 버튼</b> → <b>파일에 저장</b>을 눌러 주세요.';
  }
  return '저장 화면이 열리지 않으면 브라우저 메뉴의 <b>인쇄</b>(Ctrl+P 또는 ⌘+P)를 눌러 <b>PDF로 저장</b>을 골라 주세요.';
}

/**
 * Opens the browser's print sheet. If it doesn't appear (no beforeprint
 * within a moment: Safari can postpone print() indefinitely, and iOS home
 * screen apps don't support it at all), shows how to save through the
 * browser's own menu instead, which renders the same print layout.
 */
function printAlbum(root: HTMLElement) {
  let opened = false;
  const mark = () => {
    opened = true;
  };
  window.addEventListener('beforeprint', mark, { once: true });
  window.print();
  setTimeout(() => {
    window.removeEventListener('beforeprint', mark);
    if (opened || !document.body.contains(root)) return;
    const help = root.querySelector<HTMLElement>('.al-help');
    if (help) {
      help.innerHTML = manualSaveHelp();
      help.classList.add('al-help-alert');
    }
  }, 1500);
}

// The album is pushed as a history entry so a phone's back button closes it
// instead of leaving the app.
function onPopState() {
  closeAlbum(false);
}

export function closeAlbum(viaButton = true) {
  const root = document.getElementById(ROOT_ID);
  if (!root) return;
  root.remove();
  document.documentElement.classList.remove('album-open');
  if (onResize) window.removeEventListener('resize', onResize);
  onResize = null;
  window.removeEventListener('popstate', onPopState);
  if (networkPaused) {
    networkPaused = false;
    void backend.resumeNetwork?.().catch((err) => console.error(err));
  }
  if (viaButton && (history.state as { album?: boolean } | null)?.album) history.back();
}

export async function openAlbum() {
  const uid = state.currentUser?.uid;
  const profile = state.profile;
  if (!uid || !profile || profile.role !== 'student') return;
  closeAlbum();

  const root = document.createElement('div');
  root.id = ROOT_ID;
  root.className = printsWithForcedMargins() ? 'album-root al-short' : 'album-root';
  root.innerHTML = `<div class="al-toolbar">
    <div class="al-toolbar-row"><div class="al-toolbar-title">나의 15주 기록장</div>
      <button type="button" class="al-btn al-btn-primary" data-album-print disabled>준비 중…</button>
      <button type="button" class="al-btn al-btn-ghost" data-album-close>닫기</button></div>
    <div class="al-help">${helpText()}</div>
  </div>
  <div class="al-body"><div class="al-status">기록을 모으는 중이에요…</div></div>`;
  document.body.appendChild(root);
  document.documentElement.classList.add('album-open');
  history.pushState({ album: true }, '');
  window.addEventListener('popstate', onPopState);

  const printBtn = root.querySelector<HTMLButtonElement>('[data-album-print]')!;
  root.querySelector<HTMLButtonElement>('[data-album-close]')!.onclick = () => closeAlbum();
  printBtn.onclick = () => printAlbum(root);

  const body = root.querySelector<HTMLElement>('.al-body')!;
  try {
    const [submissions, goalHistory] = await Promise.all([backend.getMySubmissions(uid), backend.getGoalHistory(uid)]);
    const feedPhotoURLs = await backend.getFeedPhotoURLs(submissions.map((s) => s.id)).catch(() => ({}) as Record<string, string>);
    if (!document.body.contains(root)) return; // closed while loading
    const model = buildAlbumModel({ profile, submissions, goalHistory, feedPhotoURLs });
    await layoutPages(root, body, model);
    if (!document.body.contains(root)) return;
    onResize = () => fitToScreen(root);
    window.addEventListener('resize', onResize);

    await waitForImages(root, (done, total) => {
      printBtn.textContent = total && done < total ? `사진 불러오는 중 ${done}/${total}` : '준비 중…';
    });
    if (!document.body.contains(root)) return;
    // Everything is on screen now; close the database connection so Safari
    // doesn't hold back print() (see FirebaseBackend.pauseNetwork). It is
    // reopened in closeAlbum().
    try {
      await backend.pauseNetwork?.();
      networkPaused = !!backend.pauseNetwork;
    } catch (err) {
      console.error(err);
    }
    if (!document.body.contains(root)) {
      if (networkPaused) {
        networkPaused = false;
        void backend.resumeNetwork?.().catch((e) => console.error(e));
      }
      return;
    }
    printBtn.disabled = false;
    printBtn.textContent = 'PDF로 저장';
  } catch (err) {
    console.error(err);
    body.innerHTML = '<div class="al-status">기록을 불러오지 못했어요.<br>네트워크 연결을 확인한 뒤 다시 열어 주세요.</div>';
    printBtn.textContent = 'PDF로 저장';
  }
}
