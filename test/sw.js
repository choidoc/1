/* 서원가스 현장체크 시험판 — 오프라인 캐시 (scope: /test/)
   운영 앱 서비스워커(/sw.js)과 캐시 이름을 따로 씁니다.

   v1.5.0-test — 운영 v1.4.26 바탕으로 시험판: 연습 모드(기본), 오늘 들를 곳,
   📞 전화 기록, 🔒 PIN 잠금, 안전점검 재점검 배지, 체크 중복·계량기 오타 확인 등. */
const VERSION = 'swgas-test-v1.5.0';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './invoice.js',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './inspection/',
  './inspection/index.html',
  './inspection/inspection.css',
  './inspection/inspection.js'
];

const NETWORK_FIRST = [
  /\/$/,                        // 앱 첫 화면
  /\/index\.html$/,
  /\/app\.js$/,
  /\/styles\.css$/,
  /\/manifest\.webmanifest$/,
  /\/invoice\.js$/,            // 거래명세표
  /\/inspection\//              // 안전점검표
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      try { await cache.addAll(SHELL); } catch (err) { /* 일부 실패해도 설치는 진행 */ }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function isNetworkFirst(url) {
  const p = url.pathname;
  return NETWORK_FIRST.some((re) => re.test(p));
}

async function freshFetch(req) {
  try {
    return await fetch(req, { cache: 'no-store' });
  } catch (err) {
    return fetch(req);
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;   // 시트(Apps Script)·폰트는 그대로 네트워크로

  const putCache = (res) => {
    if (res && (res.ok || res.type === 'opaque')) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(url.href, copy)).catch(() => {});
    }
    return res;
  };

  if (req.mode === 'navigate' || isNetworkFirst(url)) {
    e.respondWith(
      freshFetch(req)
        .then(putCache)
        .catch(async () => {
          const hit = await caches.match(req, { ignoreSearch: true });
          if (hit) return hit;
          if (req.mode === 'navigate') {
            return (await caches.match('./index.html')) || (await caches.match('./'));
          }
          return new Response('', { status: 504, statusText: 'offline' });
        })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      const net = freshFetch(req).then(putCache).catch(() => hit);
      return hit || net;
    })
  );
});
