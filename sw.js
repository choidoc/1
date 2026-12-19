/* 서원가스 현장체크 — 오프라인 캐시
   앱을 고쳐서 올릴 때는 아래 VERSION 을 올리면 폰이 새 파일을 받습니다.

   v1.4.27 — 기록 탭에 전체/체크/수금/안전점검 필터 추가, 작성된 안전점검표 기록 목록·상세 확인 시트(시설현황·점검결과·개선/교체·비고·공급자/소비자 서명 이미지) 추가, 거래처 상세에 그 거래처 안전점검표 기록 목록 추가.
   v1.4.26 — 거래처 상세 사진 칸이 '사진을 불러오지 못했습니다 (Cannot set properties of undefined)'로 나오던 오류 수정(photosErr 초기화).
   v1.4.25 — 시트 전송 확인(reqId·reqStatus로 응답을 못 읽은 기록도 중복 없이 재시도), 계량기 교체·초기화(새 기준 저장·사용량/월말정산 미계산), kg 환산(저압 0.4810 · 준저압 0.3978), 미수보다 많이 받으면 초과 수금 확인창, 전체 백업(시트 3탭 JSON).
   v1.4.24 — 거래처 상세에 📷 사진 칸: 그 거래처 사진 썬네일·큰 사진 보기와 '+ 사진 추가'(긴 변 1280px·JPEG 0.78로 줄여 드라이브 '서원가스_거래처_사진' 폴더에 올리고 시트 '거래처사진' 탭에 기록). 사진 지우기는 휴지통으로.
   v1.4.23 — 미수금만 모아보기·미수 큰 순 정렬과 합계 요약, 거래처별 사업자번호·세금계산서 발행 대상(🧾 배지·상세 수정), 안전점검 완료일(📋 배지), 방문 탭의 ‘오늘 들를 만한 곳’(잔량 25% 이하·작년 이맘때) 추천.
   v1.4.22 — 거래처 상세의 '미수금' 칸을 누르면 작년(2025)까지 날짜별 거래·수금 내역이 잔액과 함께 열립니다(기간·구분 칩, 기간 합계).
   v1.4.21 — 공유·문자 본문을 거래 내역 요약 대신 고정 안내 4줄([거래명세서]/안녕하세요. 고객님./요청하신 거래명세서 입니다./감사합니다.)로 바꿨습니다.
   v1.4.20 — 거래명세표 아래 왼쪽 '문자' 버튼을 뺐습니다('저장'·'공유·문자' 두 개).
   v1.4.19 — 방문 탭(날짜별 방문 기록) 줄 오른쪽의 전화 버튼을 뺐습니다(거래처 카드·상세의 전화 버튼은 그대로).
   v1.4.18 — 저장된 수금 기록에도 '수정' 버튼: 수금일·금액·수금방법·비고를 고치고 시트 updateCollection 으로 반영합니다.
   v1.4.17 — 거래처 목록에 공급처 filter(동원·횡성·성우) 줄과 카드·상세 공급처 배지를 넣습니다.
   v1.4.16 — 체크 카드·기록 메모의 '선입금 58,000원'을 눈에 띄게 표시합니다.
   v1.4.5 — 화면 코드는 항상 네트워크 우선(Network-First)으로 받습니다.
   폰(APK/WebView)의 HTTP 캐시까지 건너뛰려고 no-store 로 요청하므로,
   웹 코드를 고쳐 올리면 앱을 다시 깔지 않아도 다음에 열 때 바로 새 화면이 뜹니다.
   인터넷이 끊기면 마지막으로 받아 둔 화면으로 동작합니다. */
const VERSION = 'swgas-v1.4.27';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './invoice.js',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

/* 항상 네트워크에서 새로 받아야 하는 화면 코드 (실패할 때만 캐시) */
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
      await self.skipWaiting();   // 새 서비스워커를 바로 대기 없이 활성화
    })()
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
      await self.clients.claim(); // 열려 있는 화면도 바로 새 워커가 맡도록
    })()
  );
});

function isNetworkFirst(url) {
  const p = url.pathname;
  return NETWORK_FIRST.some((re) => re.test(p));
}

/* 폰의 HTTP 캐시에 남은 옛 파일을 쓰지 않고 네트워크에서 새로 받는다.
   no-store 를 못 쓰는 환경이면 일반 요청으로 한 번 더 시도하고,
   그것도 안 되면(진짜 오프라인) 호출한 쪽이 캐시로 넘어간다. */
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

  /* 1) 화면 이동 / HTML·JS·CSS·안전점검표 → 네트워크 우선, 실패하면 캐시 */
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

  /* 2) 아이콘·이미지 등 나머지 파일 → 캐시 우선 + 뒤에서 갱신 */
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = freshFetch(req).then(putCache).catch(() => hit);
      return hit || net;
    })
  );
});
