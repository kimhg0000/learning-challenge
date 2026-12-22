import './styles.css';
import { stripPrototypeOnlyUiInProduction } from './ui/productionGuard';
import { populateSelectors } from './ui/selectors';
import { initAuthEvents } from './ui/auth';
import { initModalEvents } from './ui/modals';
import { initAdminEvents } from './ui/screens/admin';
import { initInstructorFeedEvents } from './ui/screens/feed';
import { initProfileEvents } from './ui/screens/profile';
import { initPrivacyConsentEvents } from './ui/privacyConsent';
import { registerTabChangeHandler, toast } from './ui/dom';
import { onTabActivated } from './ui/refresh';

// Must run before any other UI module renders into or reveals prototype-only
// elements (see productionGuard.ts for why cosmetic hiding isn't enough).
stripPrototypeOnlyUiInProduction();

populateSelectors();
registerTabChangeHandler((tab) => void onTabActivated(tab));
initAuthEvents();
initModalEvents();
initAdminEvents();
initInstructorFeedEvents();
initProfileEvents();
initPrivacyConsentEvents();

// "나의 15주 기록장" is loaded on demand so its CSS and fonts never weigh on
// the everyday app (or the PWA precache) until a student actually opens it.
document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element) || !e.target.closest('[data-open-album]')) return;
  import('./ui/album')
    .then(({ openAlbum }) => openAlbum())
    .catch((err) => {
      console.error(err);
      toast('기록장을 열지 못했습니다. 앱을 새로고침한 뒤 다시 시도해주세요.', 'error');
    });
});

if ('serviceWorker' in navigator) {
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      const updateSW = registerSW({
        onNeedRefresh() {
          toast('새 버전이 있습니다. 앱을 새로고침해주세요.', 'info');
          const banner = document.createElement('button');
          banner.textContent = '지금 새로고침';
          banner.className = 'btn btn-primary';
          banner.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:200;';
          banner.onclick = () => void updateSW(true);
          document.body.appendChild(banner);
        },
        onOfflineReady() {
          toast('오프라인에서도 앱을 열 수 있도록 준비되었습니다.', 'success');
        },
      });
    })
    .catch(() => {
      // Dev server / unsupported browser: PWA registration is best-effort only.
    });
}
