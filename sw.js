/* 서원가스 현장체크 — 오프라인 캐시
   앱을 고쳐서 올릴 때는 아래 VERSION 을 올리면 폰이 새 파일을 받습니다.

   v1.4.38 — 📞 방문 탭의 '오늘 전화 온 곳' 카드 제목을 **📞 통화 기록**으로 바꿨습니다. 오늘 전화 목록·전화 걸기·체크 기록·처리 표시(○→✓)·삭제(✕)·전체 보기 동작과 숫자 기준은 그대로입니다.
   v1.4.37 — 📞 오늘 요약 바의 '안 받은 전화 N건' 표시 이름을 **📞 통화 기록**으로 바꿨습니다. 숫자(아직 처리하지 않은 오늘의 수신·부재중 전화)와 누르면 방문 탭으로 이동하는 동작은 그대로입니다.
   v1.4.36 — 🗓️ 방문 탭 '방문 추천': '오늘 들를 만한 곳' 이름을 **방문 추천**으로 바꾸고, 추천 목록 각 행을 좌우로 밀면 빨간 배경('이번 달 숨기기')이 드러나 이번 달 동안 숨겨집니다. 거래처 탭 '방문 추천'과 같은 dueHidden 을 공유해 한쪽에서 숨기면 양쪽에서 함께 빠지고, 토스트의 '되살리기'로 되돌리며 요약 숫자·더 보기 숫자도 즉시 다시 셉니다. 모두 숨기면 '모두 되살리기' 안내가 뜹니다.
   v1.4.35 — 🔒 보안 정리: 설정에 비밀 토큰(선택) 입력칸(`#apiToken`)을 넣고 모든 시트 요청(GET `&token=`, POST body `token`)에 자동으로 붙입니다. Code.gs 1.4.0 에 토큰을 설정하면 맞지 않을 때 `unauthorized` 로 거절하고 앱은 '접근 토큰이 맞지 않습니다' 안내를 띄웁니다. 안전점검표 앱도 같은 토큰을 함께 쓰고, 장부 시트 링크를 화면·README 에서 뺐습니다.
   v1.4.34 — 🚚 '방문 추천' 두 그룹: 위쪽은 공급처가 없어 직접 용기를 교체하는 곳 + 145(처가집수타불짬뽕, 공급처가 있어도 용기를 놓고 있음) — 잔량 적은 순 → 같은 잔량은 오래된 순(잔량 없는 곳은 그 뒤 경과일 순)과 `잔량 N%`·`D+` 배지. 아래쪽은 공급처(동원·횡성·성우)가 표시된 탱크 거래처 — 잔량 배지 없이 방문 경과일 오래된 순으로 정렬하고 `D+` 배지만 표시하며 날짜 줄 끝에 공급처 이름을 작게 붙입니다.
   v1.4.33 — 🏷️ 이름 정리: '들를 곳' → '오늘 일정', '들를 때 된 곳' → '방문 추천' (필터 칩·거래처 카드·상세 버튼·토스트·빈 화면·오늘 요약 바). 🔁 방문 추천은 매달 거래처만 대상으로, 용기 잔량 적은 순(같으면 오래된 순) → 잔량 없는 곳은 방문 주기 오래된 순 → 이름 순으로 정렬하고 카드 윗줄에 잔량 배지(잔량 N%)를 표시합니다(오늘 체크한 곳·이번 달 숨긴 곳·거래중지 제외). 코드 식별자와 저장 데이터(plan·dueHidden)는 그대로라 기존 기록이 유지됩니다.
   v1.4.32 — 🚚 '방문 추천' 카드 스와이프 삭제: 카드를 좌우로 밀면 빨간 배경('이번 달 숨기기')이 드러나고, 임계값을 넘겨 놓으면 이번 달 동안 '방문 추천' 목록과 필터 칩 숫자에서 빠집니다. 토스트의 '되살리기'로 되돌릴 수 있고, 숨김은 달(KST YYYY-MM)마다 저장돼 매달 1일이 되면 지난달에 숨긴 곳이 자동으로 다시 보입니다. '이 폰의 데이터 비우기' 때 dueHidden 도 함께 지웁니다.
   v1.4.31 — 🕒 전화 기록 시간이 9시간 밀려 보이던 문제 수정: 시트(UTC)가 한국시간을 UTC로 읽어 Code.gs 1.3.8 의 String(Date)가 'Sun Dec 20 2026 02:44:29 GMT+0900 (Korean Standard Time)'처럼 +9시간 밀어 내려오면, parseCallTime 이 9시간을 빼 원래 시트에 적힌 한국시간으로 되돌립니다. 이미 받아 둔 전화 기록 캐시도 다음 화면부터 제시간으로 표시됩니다.
   v1.4.30 — 💰 '미수금' 필터에서도 거래처 카드를 컴팩트하게: 거래처명·미수금 금액 배지·마지막 날짜·주소 3줄만 남기고 배지·계량기/용기·누적매출·전화/지도/체크 기록 버튼은 생략합니다(카드를 누르면 그대로 상세 화면). 다른 필터는 기존 카드 그대로.
   v1.4.29 — 🚚 '방문 추천' 필터에서 거래처 카드를 컴팩트하게: 거래처명·D+배지·마지막 날짜·주소 3줄만 남기고 매달/공급처 배지·계량기/용기·미수금/누적매출·전화/지도/체크 기록 버튼은 생략합니다(카드를 누르면 그대로 상세 화면). 다른 필터는 기존 카드 그대로.
   v1.4.28 — 📞 전화 기록 삭제 기능: 방문 탭 '오늘 전화 온 곳' 카드와 '전화 기록 전체 보기' 시트의 각 행에 ✕ 삭제 버튼을 넣었습니다. 지운 전화는 이 폰에서 숨겨져 카드·전체 목록·방문 탭 배지·오늘 요약(안 받은 전화)·거래처 카드 전화 배지·기록 탭 오늘 전화 숫자에서 바로 빠지고, 토스트의 '되살리기'로 되돌릴 수 있습니다. '이 폰의 데이터 비우기' 때 callHidden 도 함께 지웁니다.
   v1.4.27 — 기록 탭에 전체/체크/수금/안전점검 필터·작성된 안전점검표 목록·상세 확인 시트(시설현황·점검결과·개선/교체·비고·공급자/소비자 서명 이미지)·거래처 상세 점검표 기록, 📞 전화 기록 화면(방문 탭 오늘 전화·카드 배지·전체 보기 시트·처리 표시·미처리 배지·기록 탭 오늘 전화), 🚚 오늘 일정(배달 계획·순서·완료 표시)·📊 오늘 요약 바, 체크 중복/계량기 오타 확인·코드 검색·Enter 열기·번호별 전화 버튼·상대 시간·계량기 자동 포커스·체크 시트 수금 버튼·데이터 비우기 범위 보강.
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
const VERSION = 'swgas-v1.4.38';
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
