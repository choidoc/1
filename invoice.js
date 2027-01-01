/* =====================================================================
   서원가스 청구서·입금표 — Canvas로 그리고, 미리보기·수정·공유·저장까지
   맡는 공용 모듈 (v1.4.55 · 2026-12-27 개편 · 2026-12-28 요금청구서 수신자 이름만 · 입금계좌 강조·이전 교체일·입금영수증 정산금액 주황 강조·완납 간소화).
   v1.4.61(2027-01-01): 정산(매출) 뒤에 결산과 같은 계량기 지침으로 찍은 체크는 청구 기준(useChk)으로 쓰지 않고 직전 결산 매출 기준으로 그립니다. 결산 직후·익월 초에 "○○ 정산"하며 결산과 같은 검침값을 체크로 남기면(추가 사용량 0) 종전에는 그 체크를 새 달 검침으로 보아 '2027년 1월분 · 이번 달 사용량 0㎥'로 나왔습니다(예: 168 김재훈 12/31 매출 1047~1103 뒤 1/1 체크 1103). 이제 체크 계량기가 마지막 매출의 끝 검침(메모 '전~후') 또는 최근 검침(c.lastReading)과 같을 때만 그 체크를 건너뛰어 '2026년 12월분 · 56㎥ · 282,800원' 결산 기준으로 나옵니다. 지침이 더 커진 임시 체크(+26㎥ 등)는 종전처럼 체크 기준 그대로입니다.
   v1.4.60(2026-12-29): 요금청구서 전월 사용량 띠(2줄·1줄 모두)의 검침 숫자 옆에 검침 날짜를 작은 회색 괄호로 붙입니다(시안 A — '검침 2,404 (10/31) → 2,440 (11/30)'). 날짜는 체크 기록에서 같은 지침을 찍은 날을 먼저 찾고, 없으면 장부 매출일(시작 검침은 그 시작값으로 끝난 이전 매출의 날짜)을 씁니다. 날짜가 없으면 종전처럼 숫자만 그립니다.
   v1.4.59(2026-12-28): 성우가스 명의 8곳(SEONGWOO_INVOICE_CODES) 공급자 정보를 사업자등록증에 맞게 바꿨습니다 — 상호 '성우가스' → '횡성성우가스', 등록번호 '' → '579-09-03388', 주소 '강원도 횡성군 둔내면 검두재길 71' → '강원특별자치도 횡성군 둔내면 검두재길 71' (대표 최봉현 · 전화 033-342-5889 · 팩스 없음 그대로). 요금청구서(drawBill) 상단 우측 상호·하단 푸터와 일반 명세표·입금영수증(drawDoc) 공급자 박스에 새 값이 들어가고, 길어진 상호·주소도 기본 글씨 크기 그대로 칸 안에 줄바꿈·겹침·넘침 없이 들어갑니다(공급자 박스 값은 field()의 fitFont로 칸 폭에 맞춤). 문자 초안 끝줄 '-성우가스-'는 그대로입니다.
   v1.4.58(2026-12-28): 요금청구서 수신자 이름을 시안 A 연한 남색 칩(#EEF2FB 바탕 · #0A3D91 1.5pt 테두리(경로 0.75pt 안쪽) · 모서리 8pt · 높이 40pt, y 101.2~141.2pt · 폭 글씨 폭 + 좌우 14pt, x 36.5pt)으로 감싸고, 이름 글씨는 시안 A 남색보다 진한 남색(#061A44) 24pt · 굵기 900(긴 이름은 24→14pt 축소 뒤 … 님 말줄임, 칩 폭도 줄어든 글씨 폭 + 28pt, 칩 최대폭 522.5pt). 입금영수증(drawDoc receipt=true) 오른쪽 위 고객명도 같은 문법의 연한 초록 칩(#E7F5EE 바탕 · #0B7A53 1.5pt 테두리 · 모서리 8pt · 높이 34pt = 21pt+13pt · 폭 글씨 폭 + 좌우 12pt, 오른쪽 끝 559pt) + 진한 초록 글씨(#053D2A) 21pt · 굵기 900(긴 이름은 21→12pt 축소 뒤 … 님 말줄임, 칩 폭도 글씨 폭 + 24pt). 일반 명세표(receipt=false) 오른쪽 위 고객명은 accent(남색) 대신 잉크색(C.ink #0F172A) 21pt · 굵기 900 — 칩 없이 검은 글씨.
   v1.4.57(2026-12-28): 고객 이름 크기·색 강조 — 요금청구서 수신자 이름(김승기 님)은 21→24pt · 굵기 900 · 남색(#0A3D91), 일반 명세표·입금영수증 오른쪽 위 고객명(유재만 님 · 소잡는날 님)은 최대 18.5→21pt · 굵기 900 · accent 색(일반 명세표 남색 #0A3D91 · 입금영수증 초록 #0B7A53). 자리·최소 12pt 여백·12pt 말줄임 규칙은 그대로.
   v1.4.56(2026-12-28): 성우가스 명의 청구서 8곳 — 코드 56 최용섭,방희선 · 127 현진성 · 135 이상춘 · 144 윤광헌 · 164 김주하 · 166 김승기 · 167 우상홍 · 217 이선우(SEONGWOO_INVOICE_CODES)는 공급자를 성우가스(최봉현 · 033-342-5889 · 강원도 횡성군 둔내면 검두재길 71)로 바꿔 그리고, 계좌는 window.SWGAS_SUPPLIER.accountSw(성우가스 입금계좌 문구)를 씁니다. 성우 대납 3곳(128·168·224) · 김삼영(49) · 횡성·동원은 서원가스 명의 그대로입니다.
   v1.4.55(2026-12-28): 일반 명세표·입금영수증 오른쪽 위 고객명에서 괄호 별칭(동 이름·설명)을 떼고 이름만 표시 — cleanBillName 결과 + ' 님'(예: '유재만(옥계리) 님' → '유재만 님', '최승순(압곡리) 님' → '최승순 님'). 괄호가 없으면 그대로, 공급받는자 칸 상호와 요금청구서는 그대로.
   v1.4.54(2026-12-28): 일반 명세표·입금영수증 오른쪽 위 상호 '서원가스'·전화 '033) 342-2290' 두 줄을 빼고 고객명 + ' 님'(예: '소잡는날 님')을 굵게 한 줄로 표시(제목·부제와 12pt 이상 여백, 길면 글씨 축소·말줄임). 고객명이 비면 아무것도 그리지 않고 공급자 박스는 그대로.

   웹앱(seowon-gas-app)과 피클 미니앱(seowon-gas-miniapp)이 같은 파일을 씁니다.

   세 가지 모드 (위쪽 탭 [요금청구서] [일반 명세표] [입금영수증]) — 2026-12-27 사용자 최종 확정:
     · bill      = 요금청구서 — templates/서원가스_가스요금_청구서/ 양식
                   (문서 제목 '가스사용료 청구서' · 남색 #0A3D91 · 수신자는 cleanBillName 결과 + ' 님' 만
                    (주소 줄·(저압) 표시 없음, 2026-12-28 사용자 요청) · 검침 3칸 · 전월 띠 2줄 ·
                    LPG 가스요금 내역 3줄: {월}월 사용금액 · 전월 미수금 · 정산금액 ·
                    기본료·연체료 없음 · 납부 마감일 띠)
     · statement = 일반 명세표 — templates/서원가스_거래명세표/ 청구서 디자인(남색 #0A3D91)
                   (문서 제목 '거래명세표' · 공급받는자/공급자 · 품목 내역 표(동별로 품목 줄을
                    나눠 추가·수정·삭제) · 2×3 집계 · 정산금액 · 인수자 (인) ·
                    하단 입금계좌 강조 박스(연한 하늘색 바탕 + 네이비 테두리 · 계좌번호 큰 글씨) ·
                    비고 줄 오른쪽 '이전 교체일 YYYY-MM-DD' 칩(직전 교체일이 있을 때만))
     · receipt   = 입금영수증 — templates/서원가스_거래명세표/ 완납(초록 #0B7A53) 양식
                   (문서 제목 '입금영수증' · '입금 완료'/'일부 입금' 배지 · 결제금액 ·
                    집계칸 결제금액은 일반 잉크색, 정산금액(0원·잔액) 칸은 연한 주황 바탕 + 주황 글씨(v1.4.51) ·
                    하단 계좌번호 줄 절대 없음 — 그 자리에 남은 정산금액이 없으면 슬림한 주황 박스에 '완납'만,
                    남아 있으면 '남은 정산금액 OOO원' 연초록 강조 박스)

   기본 탭: 매달(체적) 거래처 → 요금청구서 · 일반(용기 교체) 미수 거래처 → 일반 명세표 ·
            일반 거래처 완납(미수 0, 결제금액 > 0) → 입금영수증

   보안 규칙(v1.4.43 유지): 입금계좌 문구는 공개 저장소에 두지 않는다.
   앱(app.js)이 열기 전에 window.SWGAS_SUPPLIER = { account: state.meta.accountText } 로
   채워 주고, 비어 있으면 요금청구서의 입금 계좌 박스와 일반 명세표 아래 계좌 줄을 그리지 않는다.
   입금영수증은 accountText 가 있어도 계좌번호를 절대 그리지 않는다.
   ===================================================================== */
(function (window, document) {
  'use strict';

  /* ── 공급자 고정 정보 ─────────────────────────────────────────── */
  var SUPPLIER = {
    reg: '224-17-58616',
    name: '서원가스',
    owner: '최병석',
    addr: '강원 횡성군 서원면 서원서로 10',
    tel: '033-342-2290',
    fax: '050-4328-2220'
  };

  /* 🏷️ 성우가스 명의로 청구서를 끊는 8곳 (v1.4.56 · 2026-12-28 사용자 지시)
     "공급처 성우는 대납 아니면 성우가스계좌와 상호로 다바꿔야해 서원가스가청구하는게 아니야"
     → 김삼영(49) 빼고 8곳만 성우가스 명의. 고객 객체의 supplier 필드와 무관하게 코드로 판정한다.
     제외: 성우 대납 3곳(128 에이이티피 · 168 김재훈 · 224 물안두부) · 김삼영(49) · 횡성·동원 전부 → 서원가스 명의. */
  var SEONGWOO_INVOICE_CODES = [56, 127, 135, 144, 164, 166, 167, 217];

  /* 성우가스 공급자 정보 (공개 가능한 값만 — 계좌번호는 넣지 않는다. 계좌는 window.SWGAS_SUPPLIER.accountSw) */
  var SW_SUPPLIER = {
    /* v1.4.59(2026-12-28): 사업자등록증 기준 — 등록번호 579-09-03388 · 상호 횡성성우가스 · 강원특별자치도 횡성군 둔내면 검두재길 71 (대표 최봉현 외 공동사업자 박철훈, 표시는 최봉현 그대로) */
    reg: '579-09-03388',
    name: '횡성성우가스',
    owner: '최봉현',
    addr: '강원특별자치도 횡성군 둔내면 검두재길 71',
    tel: '033-342-5889',
    fax: ''
  };

  function isSeongwooInvoice(customer) {
    var code = customer && customer.code != null ? String(customer.code).trim() : '';
    if (!code) return false;
    return SEONGWOO_INVOICE_CODES.indexOf(Number(code)) >= 0;
  }

  function supplierFor(customer) {
    return isSeongwooInvoice(customer) ? SW_SUPPLIER : SUPPLIER;
  }

  /* 입금계좌 문구는 공개 저장소에 두지 않는다 (v1.4.43 · v1.4.56 성우가스 명의 고객은 accountSw).
     앱(app.js)이 명세표를 열기 전에 window.SWGAS_SUPPLIER = { account, accountSw } 로 채워 준다.
     값이 비어 있으면 계좌 줄·입금 계좌 박스를 그리지 않는다. */
  function accountText(customer) {
    var s = window.SWGAS_SUPPLIER;
    if (!s) return '';
    if (isSeongwooInvoice(customer)) {
      return typeof s.accountSw === 'string' ? s.accountSw.trim() : '';
    }
    return typeof s.account === 'string' ? s.account.trim() : '';
  }

  /* 입금계좌 문구 → { bank, num, holder, text } (v1.4.50)
     예: '입금계좌 : 농협 000-00-000000 서원가스 최병석' → 은행 '농협' · 계좌번호 '000-00-000000' · 예금주 '서원가스 최병석'.
     숫자 6자리 이상인 토큰(숫자·하이픈)을 계좌번호로 보고 앞은 은행, 뒤는 예금주로 나눈다.
     그런 토큰이 없으면 num 은 비고, 전체 문구(text)를 한 덩어리로 크게 그린다. */
  function splitAccount(acct) {
    var t = String(acct == null ? '' : acct).trim().replace(/^입금\s*계좌\s*[:：]?\s*/, '');
    var toks = t.split(/\s+/).filter(function (x) { return !!x; });
    var idx = -1;
    for (var i = 0; i < toks.length; i++) {
      var d = toks[i].replace(/[^0-9]/g, '');
      if (d.length >= 6 && /^[0-9][0-9-]*$/.test(toks[i])) { idx = i; break; }
    }
    if (idx < 0) return { bank: '', num: '', holder: '', text: t };
    return {
      bank: toks.slice(0, idx).join(' '),
      num: toks[idx],
      holder: toks.slice(idx + 1).join(' '),
      text: t
    };
  }

  /* 용기 규격별 기본 단가 (2026-12 기준) */
  var PRICE = { '20kg': 58000, '10kg': 33000, '50kg': 140000 };

  var FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';

  /* 새 디자인 언어 색 (2026-12-27 통일) */
  var C = {
    navy: '#0A3D91', navyTint: '#EEF2FB',      /* 요금 청구서 · 청구서 */
    navyDeep: '#061A44',                       /* v1.4.58 요금청구서 수신자 이름 글씨 — 시안 A 남색보다 진한 남색 */
    green: '#0B7A53', greenTint: '#E7F5EE',    /* 입금표 (입금 완료) */
    greenDeep: '#053D2A',                      /* v1.4.58 입금영수증 오른쪽 위 이름 글씨 — 초록 테두리보다 진한 초록 */
    orange: '#EA580C', orangeTint: '#FFF4EB',  /* 입금영수증 정산금액·완납 포인트 (v1.4.51) */
    ink: '#0F172A', gray: '#4A515A',
    line: '#D1D5DB', lineSoft: '#E5E7EB',
    pale: '#F9FAFC', paleBorder: '#D3D4D9', prevSep: '#DFE2E8',
    dash: '#9AA1AB', red: '#B42318', pink: '#FDECE9'
  };

  var KINDS = [
    { key: 'bill', label: '요금청구서', title: '가스사용료 청구서' },
    { key: 'statement', label: '일반 명세표', title: '거래명세표' },
    { key: 'receipt', label: '입금영수증', title: '입금영수증' }
  ];
  function kindLabel(k) {
    for (var i = 0; i < KINDS.length; i++) if (KINDS[i].key === k) return KINDS[i].label;
    return '요금청구서';
  }

  /* pt → CSS px (A4 595.5pt × 842.25pt = 794 × 1123 px) */
  var K = 4 / 3;
  function p(v) { return v * K; }
  var PAGE_W = Math.round(p(595.5));   /* 794 */
  var PAGE_H = Math.round(p(842.25));  /* 1123 */

  /* ── 작은 도우미 ─────────────────────────────────────────────── */

  function pad2(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v == null ? '' : v).replace(/[^0-9.\-]/g, '');
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  /* 빈칸은 null, 숫자가 있으면 숫자 */
  function nz(v) {
    if (v === '' || v == null) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).replace(/[^0-9.\-]/g, '');
    if (s === '' || s === '-' || s === '.') return null;
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }

  function money(n) {
    n = Math.round(num(n));
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }

  /* 사용량처럼 소수(6.5)가 있을 수 있는 숫자 — 천 단위 콤마 */
  function qtyNum(v) {
    var n = nz(v);
    if (n == null) return '';
    if (Math.abs(n - Math.round(n)) < 1e-9) return money(Math.round(n));
    var s = (Math.round(n * 1000) / 1000).toString();
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }
  function wonText(v) { var n = nz(v); return n == null ? '' : money(n) + '원'; }
  function round3(n) { return Math.round(n * 1000) / 1000; }

  function cleanDate(v) {
    var s = String(v == null ? '' : v);
    var m = s.match(/(\d{4})[.\-\/]?\s*(\d{1,2})[.\-\/]?\s*(\d{1,2})/);
    if (!m) return '';
    return m[1] + '-' + pad2(m[2]) + '-' + pad2(m[3]);
  }

  function latestDate(list) {
    var best = '';
    (list || []).forEach(function (x) {
      var d = cleanDate(x && x.date);
      if (d && d > best) best = d;
    });
    return best;
  }

  /* "20kg 1개, 10kg 2개" → 품목 줄 */
  function itemsFromText(s) {
    var out = [];
    var text = String(s || '');
    var re = /(\d{1,3})\s*(?:kg|KG|Kg|키로)\s*[×xX*]?\s*(\d{1,2})\s*(?:개|통|병)?/g;
    var m;
    while ((m = re.exec(text))) {
      var spec = m[1] + 'kg';
      var qty = Number(m[2]);
      if (!qty) continue;
      var price = PRICE[spec] || 0;
      out.push({ name: 'LPG', spec: spec, qty: qty, price: price, amount: price * qty });
    }
    return out;
  }

  /* 매출 한 줄 → 청구서 품목 */
  function saleToItem(t) {
    var name = String((t && t.item) || '').trim();
    var spec = String((t && t.spec) || '').trim();
    var memo = String((t && t.memo) || '').trim();
    if (name === '저압' && memo.indexOf('~') >= 0) name = '저압 ' + memo;
    if (!name) name = 'LPG';
    var qty = num(t && t.qty);
    var price = num(t && t.price);
    var amount = num(t && t.amount);
    if (!amount && qty && price) amount = qty * price;
    return { name: name, spec: spec, qty: qty, price: price, amount: amount };
  }

  function blankItem() { return { name: '', spec: '', qty: '', price: '', amount: 0 }; }

  /* 매달(체적) 거래처 — 장부에 저장된 체적단가를 빈 청구서의 기본 단가로.
     예: unitPrice 5,180 · priceBasis "2026-11-30 저압" → 저압 / m³ / 5,180 */
  function volumeBlankItem(c) {
    var price = num(c && c.unitPrice);
    if (!price) return blankItem();
    var m = String((c && c.priceBasis) || '').match(/^\d{4}-\d{2}-\d{2}\s*(저압|준저압)/);
    return { name: m ? m[1] : '저압', spec: 'm³', qty: '', price: price, amount: 0 };
  }

  function serialFor(date) {
    var d = cleanDate(date) || todayISO();
    return 'S0' + d.slice(2, 4) + d.slice(5, 7) + '-0001';
  }

  function sumAmount(items) {
    var s = 0;
    (items || []).forEach(function (it) { s += num(it.amount); });
    return s;
  }

  function nameOf(v) { return String(v == null ? '' : v).trim(); }

  /* 요금청구서 수신자 이름만 뽑는다 — 2026-12-28 사용자 요청
     ("청구서엔 사용자 이름만 넣어줘. 밑에 주소하고 느티나무집 이런거 빼고").
     거래처 장부 이름에서 첫 '(' 부터 끝까지(동 이름·설명)를 잘라낸다.
     예: "김삼영(석화2리)느티나무집" → "김삼영", "최용섭,방희선(압곡리)" → "최용섭,방희선",
         "제이스틸(주)" → "제이스틸", "나무아래(팔리치)" → "나무아래".
     괄호가 없는 이름("원명옥", "물안두부", "서원초등학교", "대가집")은 그대로,
     '(' 로 시작하는 이름("(주)지오 동원썬밸리cc")은 자를 앞부분이 없으니 그대로 둔다. */
  function cleanBillName(v) {
    var s = nameOf(v);
    var at = s.indexOf('(');
    if (at < 0) at = s.indexOf('（');
    if (at > 0) {
      var cut = s.slice(0, at).trim();
      if (cut) return cut;
    }
    return s;
  }

  /* 체적(매달) 매출 줄인지 — 규격 m³ 또는 품명 저압/준저압 */
  function isVolumeTx(t) {
    var sp = String((t && t.spec) || '').replace(/\s/g, '').toLowerCase();
    if (sp === 'm³' || sp === 'm3' || sp === '㎥') return true;
    return /저압/.test(String((t && t.item) || ''));
  }

  /* 체적 매출 한 줄의 사용량 — 수량 칸이 비면 메모의 '전~후' 지침 차이로 계산 */
  function txQty(t) {
    var q = nz(t && t.qty);
    if (q != null) return q;
    var r = parseRange(t && t.memo);
    if (r) return round3(r.b - r.a);
    return null;
  }

  /* 메모 "6411~6469" → { a: 6411, b: 6469 } */
  function parseRange(memo) {
    var m = String(memo || '').match(/(-?\d+(?:\.\d+)?)\s*~\s*(-?\d+(?:\.\d+)?)/);
    if (!m) return null;
    return { a: parseFloat(m[1]), b: parseFloat(m[2]) };
  }

  function ymdParts(iso) {
    var m = cleanDate(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  }

  /* '2026-12-27' → '12월 27일', 빈 값 → '__월 __일' */
  function fmtMeterDate(iso) {
    var q = ymdParts(iso);
    if (!q) return '__월 __일';
    return q.m + '월 ' + q.d + '일';
  }

  /* '2026-11-30' → '11/30' (전월 사용량 띠 검침일 표기) */
  function fmtShortDate(iso) {
    var q = ymdParts(iso);
    if (!q) return '';
    return q.m + '/' + q.d;
  }

  /* '2027-01-31' → '2027년 1월 31일(일)' */
  var WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
  function fmtBillDate(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    if (s.indexOf('년') >= 0) return s;
    var q = ymdParts(s);
    if (!q) return s;
    var d = new Date(q.y, q.m - 1, q.d);
    return q.y + '년 ' + q.m + '월 ' + q.d + '일(' + WEEKDAY_KO[d.getDay()] + ')';
  }

  /* 다음 달 말일 ISO — 2026-12-27 → 2027-01-31 */
  function nextMonthEnd(iso) {
    var q = ymdParts(iso) || ymdParts(todayISO());
    if (!q) return '';
    var y = q.y, m = q.m + 1;
    if (m > 12) { m = 1; y += 1; }
    var last = new Date(y, m, 0).getDate();
    return y + '-' + pad2(m) + '-' + pad2(last);
  }

  /* ── 청구서/입금표 모델 만들기 ────────────────────────────────────
     기본값은 가장 최근 매출일의 매출 줄. 그 뒤에 체크(용기 교체)가 있으면
     그 체크의 용기 기록으로 줄을 만들고 날짜를 체크일로 잡는다.       */
  function buildModel(customer, transactions, checks, today) {
    var c = customer || {};
    var tx = transactions || [];
    var cks = checks || [];
    today = today || todayISO();

    var sales = tx.filter(function (t) {
      return t && cleanDate(t.date) && String(t.type || '').indexOf('매출') >= 0;
    });
    var pays = tx.filter(function (t) {
      return t && cleanDate(t.date) && String(t.type || '').indexOf('수금') >= 0;
    });
    var latestSale = latestDate(sales);
    var latestCheck = latestDate(cks);
    var checkAt = function (d) {
      var found = null;
      cks.forEach(function (x) { if (cleanDate(x.date) === d) found = x; });
      return found;
    };
    var salesAt = function (d) {
      return sales.filter(function (t) { return cleanDate(t.date) === d; }).map(saleToItem);
    };

    var date, items, fromCheck = false;
    if (latestSale && (!latestCheck || latestSale >= latestCheck)) {
      date = latestSale;
      items = salesAt(latestSale);
    } else if (latestCheck) {
      var ck = checkAt(latestCheck);
      var checkItems = itemsFromText(ck && (ck.vessel || ck.memo));
      if (checkItems.length) {
        date = latestCheck;
        items = checkItems;
        fromCheck = true;
      } else if (latestSale) {
        date = latestSale;
        items = salesAt(latestSale);
      } else {
        date = latestCheck;
        items = [volumeBlankItem(c)];
      }
    } else {
      date = today;
      items = [volumeBlankItem(c)];
    }
    if (!items.length) items = [volumeBlankItem(c)];

    var paid = 0;
    pays.forEach(function (t) { if (cleanDate(t.date) === date) paid += num(t.amount); });
    var total = sumAmount(items);
    var unpaidNow = num(c.unpaid);

    /* 같은 날짜 수금이 없어도, 미수가 0으로 정리됐고 그 날(또는 그 뒤) 수금 기록이 있으면
       최근 수금으로 이번 금액을 받은 것으로 본다 (일반 거래처 완납 → 입금영수증 기본 탭). */
    var recentlyPaid = false;
    if (!paid && unpaidNow <= 0 && total > 0) {
      var later = 0;
      pays.forEach(function (t) {
        var d = cleanDate(t.date);
        if (d && d >= date) later += num(t.amount);
      });
      if (later > 0) { paid = total; recentlyPaid = true; }
    }

    /* 매출 장부에 아직 안 올라간 용기 교체(체크)에서 만든 청구서는
       이번 금액이 미수금에 들어 있지 않으므로 그대로 더한다. */
    var prev, unpaid;
    if (fromCheck) {
      prev = unpaidNow;
      unpaid = unpaidNow + total - paid;
    } else {
      prev = unpaidNow - total + paid;
      unpaid = unpaidNow;
    }

    /* 직전 교체일 (v1.4.50) — 현재 거래일보다 이전인 가장 최근 매출(교체) 날짜.
       매출 기록이 없으면 '교체'가 적힌 방문·체크 기록 날짜를 본다. 없으면 빈 값 → 일반 명세표에 표시하지 않는다. */
    var prevReplaceDate = '';
    sales.forEach(function (t) {
      var d = cleanDate(t.date);
      if (d && d < date && (!prevReplaceDate || d > prevReplaceDate)) prevReplaceDate = d;
    });
    if (!prevReplaceDate) {
      cks.forEach(function (x) {
        var d = cleanDate(x && x.date);
        if (!d || d >= date) return;
        var s = String((x.memo || '') + ' ' + (x.vessel || ''));
        if (s.indexOf('교체') >= 0 && (!prevReplaceDate || d > prevReplaceDate)) prevReplaceDate = d;
      });
    }

    var m = {
      date: date,
      serial: serialFor(date),
      prevReplaceDate: prevReplaceDate,
      customer: {
        code: nameOf(c.code),
        name: nameOf(c.name),
        addr: nameOf(c.address),
        tel: nameOf(String(c.phone || '').split('/')[0]),
        fax: ''
      },
      items: items.map(function (it) {
        return {
          name: nameOf(it.name),
          spec: nameOf(it.spec),
          qty: it.qty === '' || it.qty == null ? '' : num(it.qty),
          price: it.price === '' || it.price == null ? '' : num(it.price),
          amount: num(it.amount)
        };
      }),
      tax: 0,
      total: total,
      prev: prev,        /* 전미수금 */
      paid: paid,        /* 결제금액 */
      unpaid: unpaid,    /* 정산금액 */
      kind: nameOf(c.kind),
      recentlyPaid: recentlyPaid,
      mode: 'bill'
    };

    /* 요금 청구서(매달·체적 검침) 값 */
    m.bill = buildBill(c, sales, cks, tx, unpaidNow, today, fromCheck);
    m.isVolume = String(c.kind || '') === '매달' || !!num(c.unitPrice) || !!m.bill.hasVolume;
    return m;
  }

  /* ── 요금 청구서 데이터 (검침·사용량·전월 띠·마감일) ───────────── */
  function buildBill(c, sales, cks, tx, unpaidNow, today, fromCheck) {
    var volSales = sales.filter(isVolumeTx).slice().sort(function (a, b) {
      var da = cleanDate(a.date), db = cleanDate(b.date);
      if (da !== db) return da < db ? 1 : -1;
      return num(b.row) - num(a.row);
    });
    var meterChecks = (cks || []).filter(function (x) {
      return x && cleanDate(x.date) && nz(x.meter) != null;
    }).slice().sort(function (a, b) {
      var da = cleanDate(a.date), db = cleanDate(b.date);
      return da < db ? 1 : da > db ? -1 : 0;
    });

    var latestVol = volSales[0] || null;
    var latestChk = meterChecks[0] || null;
    /* v1.4.61 — 정산(매출) 뒤에 같은 계량기 지침으로 찍은 체크는 청구 기준으로 쓰지 않는다.
       결산 직후·익월 초에 "○○ 정산"하며 결산과 같은 지침을 체크로 남기면(추가 사용량 0)
       그 체크는 새 달의 검침이 아니라 방금 결산한 달의 검침이다. 예: 168 김재훈
       12/31 매출 1047~1103 뒤 1/1 체크 1103 → 체크 기준이면 '2027년 1월분 0㎥'가 되므로
       결산 매출 기준 '2026년 12월분 · 56㎥ · 282,800원'으로 그린다.
       체크 계량기가 결산 지침(마지막 매출의 끝 검침, 없으면 최근 검침)과 같을 때만이며,
       지침이 더 커진 임시 체크(+26㎥ 등)는 종전처럼 체크 기준으로 청구한다. */
    var settledMeter = null;
    if (latestVol) {
      var lvr = parseRange(latestVol.memo);
      settledMeter = lvr ? lvr.b : nz(c.lastReading);
    }
    var lastReadMeter = nz(c.lastReading);
    var chkMeter = latestChk ? nz(latestChk.meter) : null;
    var chkSameAsSettled = !!(latestVol && latestChk && chkMeter != null &&
      ((settledMeter != null && chkMeter === settledMeter) ||
       (lastReadMeter != null && chkMeter === lastReadMeter)));
    var useChk = !!(latestChk && (!latestVol || cleanDate(latestChk.date) > cleanDate(latestVol.date)) && !chkSameAsSettled);

    var cur = null, prev = null, curDate = '', prevDate = '', usage = null, price = null, amount = null;
    var fromLedger = false, prevVol = null;

    if (useChk) {
      cur = nz(latestChk.meter);
      curDate = cleanDate(latestChk.date);
      prev = nz(c.lastReading);
      prevDate = cleanDate(c.lastReadingDate) || '';
      /* 전월 검침일도 실제 검침한 날로 (v1.4.48) — 이번 검침(latestChk)보다 이전 기록 중
         지침이 전월 검침(prev)과 같은 가장 최근 기록의 날짜 (없으면 종전 그대로) */
      if (prev != null) {
        var chkCd = cleanDate(latestChk.date);
        for (var ci = 0; ci < meterChecks.length; ci++) {
          var cmc = meterChecks[ci];
          var cmcd = cleanDate(cmc.date);
          if (!cmcd || cmcd >= chkCd) continue;
          if (nz(cmc.meter) === prev) { prevDate = cmcd; break; }
        }
      }
      usage = (cur != null && prev != null) ? round3(cur - prev) : null;
      price = nz(c.unitPrice) || (latestVol ? nz(latestVol.price) : null) || null;
      amount = (usage != null && price != null && price > 0) ? Math.round(usage * price) : null;
      prevVol = latestVol;   /* 장부의 최신 체적 매출은 지난달 것 */
    } else if (latestVol) {
      fromLedger = true;
      curDate = cleanDate(latestVol.date);
      usage = txQty(latestVol);
      price = nz(latestVol.price) || nz(c.unitPrice) || null;
      amount = nz(latestVol.amount);
      var r = parseRange(latestVol.memo);
      if (r) {
        prev = r.a; cur = r.b;
      } else {
        prev = nz(c.lastReading);
        cur = (prev != null && usage != null) ? round3(prev + usage) : null;
      }
      if (!(price != null && price > 0) && amount != null && usage) price = Math.round(amount / usage);
      if (amount == null && usage != null && price != null) amount = Math.round(usage * price);
      /* 금월 검침일이 월말 정산일(예 12-31)로 적혀 있으면, 같은 지침을 실제로 검침한
         최근 체크일(예 12-27)을 검침일로 쓴다 (v1.4.48) */
      if (latestChk && cur != null) {
        var lcd = cleanDate(latestChk.date);
        if (lcd && nz(latestChk.meter) === cur && lcd <= curDate && lcd.slice(0, 7) === curDate.slice(0, 7)) curDate = lcd;
      }
      prevVol = volSales[1] || null;
      if (prevVol) prevDate = cleanDate(prevVol.date);
      else prevDate = cleanDate(c.lastReadingDate) || '';
    } else {
      prev = nz(c.lastReading);
      curDate = cleanDate(c.lastReadingDate) || today;
      prevDate = cleanDate(c.lastReadingDate) || '';
      price = nz(c.unitPrice) || null;
    }

    /* 전월 사용량 띠 (두 줄) — 품목: 1행 검침 start → end · 사용량 ㎥ / 2행 단가 · 사용금액 */
    var pm = { start: null, end: null, usage: null, price: null, amount: null };
    if (prevVol) {
      var pr = parseRange(prevVol.memo);
      if (pr) { pm.start = pr.a; pm.end = pr.b; }
      pm.usage = txQty(prevVol);
      pm.price = nz(prevVol.price) || nz(c.unitPrice) || null;
      pm.amount = nz(prevVol.amount);
      if (pm.amount == null && pm.usage != null && pm.price != null) pm.amount = Math.round(pm.usage * pm.price);
      if (pm.amount != null && pm.usage && !(pm.price > 0)) pm.price = Math.round(pm.amount / pm.usage);
    }
    /* 전월 띠 검침일 (v1.4.60) — 전월 검침 start·end 를 찍은 날.
       체크 기록(같은 지침)을 우선하고, 없으면 장부 매출일을 쓴다. */
    pm.startDate = '';
    pm.endDate = '';
    if (pm.end != null) {
      for (var de = 0; de < meterChecks.length; de++) {
        var decd = cleanDate(meterChecks[de].date);
        if (!decd || (curDate && decd >= curDate)) continue;
        if (nz(meterChecks[de].meter) === pm.end) { pm.endDate = decd; break; }
      }
      if (!pm.endDate && prevVol) pm.endDate = cleanDate(prevVol.date) || '';
    }
    if (pm.start != null) {
      for (var ds = 0; ds < meterChecks.length; ds++) {
        var dscd = cleanDate(meterChecks[ds].date);
        if (!dscd || (pm.endDate && dscd >= pm.endDate)) continue;
        if (nz(meterChecks[ds].meter) === pm.start) { pm.startDate = dscd; break; }
      }
      if (!pm.startDate) {
        for (var vs = 0; vs < volSales.length; vs++) {
          if (prevVol && volSales[vs] === prevVol) continue;
          var vsr = parseRange(volSales[vs].memo);
          if (vsr && vsr.b === pm.start) { pm.startDate = cleanDate(volSales[vs].date) || ''; break; }
        }
      }
    }

    /* 월 표기 — 금월 검침일의 달 (예: 2026-12-27 → 2026년 12월분) */
    var q = ymdParts(curDate) || ymdParts(today);
    var monthLabel = '', monthNo = 0, prevMonthNo = 0;
    if (q) {
      monthNo = q.m;
      prevMonthNo = q.m === 1 ? 12 : q.m - 1;
      monthLabel = q.y + '년 ' + q.m + '월분';
    }

    /* 전월 미수금 · 정산금액 */
    var paidOnDate = 0;
    (tx || []).forEach(function (t) {
      if (t && String(t.type || '').indexOf('수금') >= 0 && cleanDate(t.date) === curDate) paidOnDate += num(t.amount);
    });
    var prevUnpaid;
    if (fromCheck || useChk) prevUnpaid = unpaidNow;
    else if (fromLedger) prevUnpaid = Math.max(0, unpaidNow - (amount || 0) + paidOnDate);
    else prevUnpaid = unpaidNow;

    var dueDate = nextMonthEnd(curDate || today);
    var basis = String(c.priceBasis || '');
    var pressure = basis.indexOf('준저압') >= 0 ? '준저압' : '저압';

    var b = {
      monthLabel: monthLabel,
      monthNo: monthNo,
      prevMonthNo: prevMonthNo,
      cur: cur == null ? '' : cur,
      prev: prev == null ? '' : prev,
      curDate: curDate,
      prevDate: prevDate,
      usage: usage == null ? '' : usage,
      price: price == null ? '' : price,
      usageAmount: amount,
      prevUnpaid: prevUnpaid,
      total: (amount != null || prevUnpaid) ? (amount || 0) + prevUnpaid : null,
      noAmount: false,          /* 사용자가 체크한 '금액없음' */
      noAmt: false,             /* 실제 적용 (단가 없음 포함) */
      dueDate: dueDate,
      pressure: pressure,
      fromLedger: fromLedger || fromCheck || useChk,
      hasVolume: volSales.length > 0 || useChk,
      pm: pm
    };
    return recalcBill(b);
  }

  function recalcBill(b) {
    if (!b) return b;
    b.cur = b.cur === null || b.cur === undefined ? '' : b.cur;
    b.prev = b.prev === null || b.prev === undefined ? '' : b.prev;
    b.price = b.price === null || b.price === undefined ? '' : b.price;
    var cur = nz(b.cur), prev = nz(b.prev), price = nz(b.price);
    var prevUnpaid = nz(b.prevUnpaid);
    if (prevUnpaid == null) prevUnpaid = 0;
    b.usage = (cur != null && prev != null) ? round3(cur - prev) : (b.usage === '' ? '' : nz(b.usage));
    if (b.usage == null) b.usage = '';
    var amount = null;
    if (b.usage !== '' && price != null && price > 0) amount = Math.round(nz(b.usage) * price);
    b.usageAmount = amount;
    b.noAmt = !!b.noAmount || !(price != null && price > 0);
    b.total = (amount != null || prevUnpaid) ? (amount || 0) + prevUnpaid : null;

    var pm = b.pm || (b.pm = {});
    var pp = nz(pm.price);
    pm.price = pp == null ? '' : pp;
    var pu = nz(pm.usage);
    pm.usage = pu == null ? '' : pu;
    pm.amount = (pu != null && pp != null && pp > 0) ? Math.round(pu * pp) : null;
    return b;
  }

  function recalc(m) {
    m.total = sumAmount(m.items);
    m.tax = num(m.tax);
    if (m.bill) recalcBill(m.bill);
    return m;
  }

  function cloneModel(m) {
    return JSON.parse(JSON.stringify(m));
  }

  /* 기본 탭: 매달/체적 → 요금청구서 · 일반 미수 → 일반 명세표 · 일반 완납(미수 0, 결제금액 > 0) → 입금영수증 */
  function defaultKind(customer, m) {
    var c = customer || {};
    var kind = String(c.kind || '');
    if (kind === '매달' || kind.indexOf('체적') >= 0 || /volume/i.test(kind)) return 'bill';
    if (m && (num(c.unitPrice) > 0 || (m.bill && m.bill.hasVolume))) return 'bill';
    if (m && num(m.unpaid) <= 0 && num(m.paid) > 0) return 'receipt';
    return 'statement';
  }

  /* ── Canvas 그리기 도우미 ──────────────────────────────────────── */

  function setFont(g, size, weight) { g.font = (weight || '400') + ' ' + size + 'px ' + FONT; }

  function fitFont(g, text, maxW, size, minSize, weight) {
    var s = size;
    setFont(g, s, weight);
    while (s > minSize && g.measureText(String(text)).width > maxW) {
      s -= 0.5;
      setFont(g, s, weight);
    }
    return s;
  }

  function measure(g, text, size, weight) {
    setFont(g, size, weight);
    return g.measureText(String(text)).width;
  }

  function txtL(g, text, x, cy, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || C.ink;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(String(text), x, cy);
  }

  function txtR(g, text, x, cy, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || C.ink;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillText(String(text), x, cy);
  }

  function txtC(g, text, cx, cy, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || C.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(text), cx, cy);
  }

  /* 둥근 사각형 경로 (roundRect 미지원 WebView 도 있어서 직접 그림) */
  function rrPath(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.arcTo(x + w, y, x + w, y + r, r);
    g.lineTo(x + w, y + h - r);
    g.arcTo(x + w, y + h, x + w - r, y + h, r);
    g.lineTo(x + r, y + h);
    g.arcTo(x, y + h, x, y + h - r, r);
    g.lineTo(x, y + r);
    g.arcTo(x, y, x + r, y, r);
    g.closePath();
  }

  function fillRR(g, x, y, w, h, r, color) {
    rrPath(g, x, y, w, h, r);
    g.fillStyle = color;
    g.fill();
  }

  function strokeRR(g, x, y, w, h, r, color, lw) {
    rrPath(g, x, y, w, h, r);
    g.strokeStyle = color;
    g.lineWidth = lw;
    g.stroke();
  }

  function hline(g, x1, x2, y, color, lw) {
    g.beginPath();
    g.moveTo(x1, y);
    g.lineTo(x2, y);
    g.strokeStyle = color;
    g.lineWidth = lw;
    g.stroke();
  }

  function vline(g, x, y1, y2, color, lw) {
    g.beginPath();
    g.moveTo(x, y1);
    g.lineTo(x, y2);
    g.strokeStyle = color;
    g.lineWidth = lw;
    g.stroke();
  }

  /* 한 칸: 회색 작은 라벨 + 값 (값이 없으면 –) */
  function field(g, x, cy, maxW, label, value, opt) {
    opt = opt || {};
    var ls = p(9.6), vs = p(10.8);
    setFont(g, ls, '400');
    var lw = g.measureText(label).width;
    g.fillStyle = C.gray;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(label, x, cy);
    var vx = x + lw + p(6);
    var avail = maxW - lw - p(6);
    if (value === '' || value == null) {
      txtL(g, '\u2013', vx, cy, vs, '400', C.dash);
      return;
    }
    var size = fitFont(g, value, avail, vs, p(8), opt.bold ? '700' : '400');
    txtL(g, String(value), vx, cy, size, opt.bold ? '700' : '400', C.ink);
  }

  /* 히어로 큰 금액: 숫자 + 단위(원/㎥) — 오른쪽 정렬, 밑선 맞춤 */
  function heroAmount(g, numText, unit, rightX, cy, numSize, unitSize, color) {
    if (unit) {
      var uw = measure(g, unit, unitSize, '800');
      txtR(g, unit, rightX, cy + (numSize - unitSize) * 0.36, unitSize, '800', color);
      txtR(g, numText, rightX - uw - p(1), cy, numSize, '800', color);
    } else {
      txtR(g, numText, rightX, cy, numSize, '800', color);
    }
  }

  /* ── 요금청구서 수신자 이름 — 시안 A 연한 남색 칩 (v1.4.58 · 2026-12-28 사용자 선택)
     "A로 하는데 이름색을 진하게 해줘봐" → 시안 A 칩(#EEF2FB 바탕 · #0A3D91 1.5pt 테두리 · 모서리 8pt ·
     높이 40pt, y 101.2~141.2pt, 폭 글씨 폭 + 좌우 14pt)에 이름 글씨만 진한 남색(#061A44) 24pt · 굵기 900.
     자리: 위 머리줄(94.35pt, 두께 2.2pt → 아래 95.45pt)와 정산금액 네이비 박스(147pt) 사이 중심 121.2pt.
     긴 이름: 왼쪽 36.5pt ~ 오른쪽 559pt 안에 들어오게 24pt→14pt까지 0.5pt씩 축소, 그래도 넘치면 말줄임(… 님 유지).
     칩 폭 = 글씨 실제 폭 + 28pt(최대 522.5pt), 칩 높이 = 글씨 크기 + 16pt(24pt면 40pt). */
  function drawBillName(g, text, navy, tint, nameColor) {
    var shown = String(text);
    var LEFT = p(36.5), RIGHT = p(559), cy = p(121.2);
    var PADX = p(14), PADY = p(8);
    var maxW = RIGHT - LEFT - PADX * 2;

    var size = fitFont(g, shown, maxW, p(24), p(14), '900');
    if (measure(g, shown, size, '900') > maxW) {
      var suffix = ' 님';
      var hasSuffix = shown.length > suffix.length && shown.slice(-suffix.length) === suffix;
      var base = hasSuffix ? shown.slice(0, -suffix.length) : shown;
      while (base.length > 1 && measure(g, base + '…' + (hasSuffix ? suffix : ''), size, '900') > maxW) {
        base = base.slice(0, -1);
      }
      shown = base + '…' + (hasSuffix ? suffix : '');
    }
    var tw = measure(g, shown, size, '900');
    var bw = tw + PADX * 2, bh = size + PADY * 2;
    var bx = LEFT, by = cy - bh / 2;
    /* 테두리 1.5pt는 경로 안쪽으로 0.75pt씩 → 바깥 가장자리가 정확히 bx~bx+bw에 오게 경로를 안쪽으로 넣는다 */
    var ilw = p(1.5), in0 = p(0.75);
    fillRR(g, bx + in0, by + in0, bw - ilw, bh - ilw, p(7.25), tint);
    strokeRR(g, bx + in0, by + in0, bw - ilw, bh - ilw, p(7.25), navy, ilw);
    txtL(g, shown, bx + PADX, cy, size, '900', nameColor);
  }

  /* ── ① 요금 청구서 (가스사용료 청구서) 그리기 ─────────────────── */
  function drawBill(cv, m, opt) {
    opt = opt || {};
    var scale = opt.scale || 2;
    recalc(m);
    var b = m.bill || {};
    recalcBill(b);

    var W = PAGE_W, H = PAGE_H;
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    if (opt.css !== false) {
      cv.style.width = '100%';
      cv.style.height = 'auto';
    }
    var g = cv.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);

    var navy = C.navy, tint = C.navyTint, ink = C.ink, gray = C.gray;
    var X0 = p(36), X1 = p(559.5), CW = X1 - X0;

    var acct = accountText(m.customer);
    /* 입금 계좌 박스가 없으면(계좌 문구 비어 있음) 그 아래 내용을 위로 당긴다 */
    var dy = acct ? 0 : -(375.25 - 254);

    /* 2026-12-28 사용자 요청: 청구서 수신자는 사람 이름만 ' … 님' 으로 적는다.
       장부 이름의 괄호(동·설명)와 이름 뒤 (저압) 표시, 그 아래 주소 줄은 뺐다.
       주소 줄이 있던 만큼(20pt) 정산금액 네이비 박스와 그 아래 내용을 위로 올린다. */
    var lift = -20;
    var custName = cleanBillName(m.customer && m.customer.name);

    /* 상단 머리글 — 성우가스 명의 8곳은 성우가스·성우가스 전화 (v1.4.56) */
    var sup = supplierFor(m.customer);
    var supTelHdr = String(sup.tel || '').replace(/^(0\d{2})-(\d{3})-(\d{4})$/, '$1) $2-$3');
    txtL(g, b.monthLabel || '', X0, p(40), p(14), '700', navy);
    txtL(g, '가스사용료 청구서', X0, p(68), p(30), '800', ink);
    txtR(g, sup.name, p(559), p(52.5), p(16.5), '800', ink);
    txtR(g, supTelHdr, p(559), p(75), p(16.8), '700', ink);
    hline(g, X0, X1, p(94.35), ink, p(2.2));

    /* 수신자 — 이름만 (주소 줄·(저압) 표시 없음, 2026-12-28) · v1.4.58 시안 A 연한 남색 칩 + 진한 남색 글씨 */
    var nameText = custName ? custName + ' 님' : '고객 님';
    drawBillName(g, nameText, navy, tint, C.navyDeep);

    /* 정산금액 (네이비 박스) */
    fillRR(g, X0, p(167 + lift), CW, p(66.25), p(11), navy);
    if (b.noAmt) {
      txtL(g, '이번 달 사용량', p(57.4), p(198.9 + lift), p(18.5), '700', '#ffffff');
      heroAmount(g, b.usage === '' ? '\u2013' : qtyNum(b.usage), '㎥', p(539.3), p(203.4 + lift), p(42.2), p(22.3), '#ffffff');
    } else {
      txtL(g, '정산금액', p(57.4), p(201.5 + lift), p(18.5), '700', '#ffffff');
      heroAmount(g, b.total == null ? '' : money(b.total), '원', p(539.3), p(203.4 + lift), p(42.2), p(22.3), '#ffffff');
    }

    /* 입금 계좌 박스 — 계좌 문구가 있을 때만 (공개 저장소에 계좌번호를 두지 않는다) */
    if (acct) {
      fillRR(g, X0, p(247 + lift), CW, p(114.75), p(11), tint);
      strokeRR(g, X0, p(247 + lift), CW, p(114.75), p(11), navy, p(2.25));
      txtL(g, '입금 계좌', p(57.45), p(266 + lift), p(13.5), '700', navy);
      var asize = fitFont(g, acct, CW - p(43), p(27), p(13), '800');
      txtL(g, acct, p(57.75), p(294.65 + lift), asize, '800', ink);
      txtL(g, '※ 입금하실 때 상호와 이름을 꼭 입력해 주세요.', p(58.25), p(342.3 + lift), p(13), '700', C.red);
    }

    /* 검침 3칸 */
    var mTop = p(375.25 + dy + lift), mH = p(75.75), mW = p(150.25);
    var bxs = [p(36), p(222.5), p(409)];

    function mbox(i, title, numText, dateText, isUsage) {
      var x = bxs[i];
      if (isUsage) {
        fillRR(g, x, mTop, mW, mH, p(8), tint);
        strokeRR(g, x, mTop, mW, mH, p(8), navy, p(2));
        txtC(g, title, x + mW / 2, mTop + p(23.45), p(13), '700', navy);
        txtC(g, numText, x + mW / 2, mTop + p(46.65), p(22.6), '800', navy);
      } else {
        fillRR(g, x, mTop, mW, mH, p(8), '#ffffff');
        strokeRR(g, x, mTop, mW, mH, p(8), C.line, p(2));
        txtC(g, title, x + mW / 2, mTop + p(15.1), p(12.5), '400', gray);
        txtC(g, numText, x + mW / 2, mTop + p(37.98), p(22.6), '800', ink);
        txtC(g, dateText, x + mW / 2, mTop + p(60.85), p(12.5), '400', gray);
      }
    }
    mbox(0, '금월 검침', b.cur === '' ? '______' : qtyNum(b.cur), '검침일 ' + fmtMeterDate(b.curDate), false);
    mbox(1, '전월 검침', b.prev === '' ? '______' : qtyNum(b.prev), '검침일 ' + fmtMeterDate(b.prevDate), false);
    mbox(2, '이번 달 사용량', (b.usage === '' ? '______' : qtyNum(b.usage)) + '㎥', '', true);

    /* − 와 = 기호 */
    g.fillStyle = ink;
    g.fillRect(p(198.5), mTop + p(38.25), p(12.25), p(2.5));
    g.fillRect(p(385), mTop + p(35.25), p(12.25), p(2.5));
    g.fillRect(p(385), mTop + p(41.5), p(12.25), p(2.5));

    /* LPG 가스요금 내역 표 (3줄 — 기본료·연체료 없음) */
    var tdy = p(dy + lift);
    txtL(g, 'LPG 가스요금 내역', X0, p(476.6) + tdy, p(15.5), '800', ink);
    hline(g, X0, X1, p(488.5) + tdy, ink, p(1.5));

    /* 1행: {월}월 사용금액 (…㎥ × 단가 …원) */
    var row1y = p(504.25) + tdy;
    var usageLabel = (b.monthNo ? b.monthNo + '월 사용금액' : '사용금액');
    txtL(g, usageLabel, X0 + p(3), row1y, p(12.5), '400', ink);
    var lw = measure(g, usageLabel, p(12.5), '400');
    var expr = '';
    if (b.noAmt) expr = b.usage === '' ? '' : '(' + qtyNum(b.usage) + '㎥)';
    else if (b.usage !== '' && b.price !== '') expr = '(' + qtyNum(b.usage) + '㎥ × 단가 ' + money(b.price) + '원)';
    else if (b.usage !== '') expr = '(' + qtyNum(b.usage) + '㎥)';
    if (expr) txtL(g, expr, X0 + p(3) + lw + p(4), row1y + p(0.6), p(11.5), '400', gray);
    txtR(g, b.noAmt ? '\u2013' : (b.usageAmount == null ? '\u2013' : wonText(b.usageAmount)), X1 - p(3), row1y, p(12.5), '400', ink);
    hline(g, X0, X1, p(516.75) + tdy, C.line, p(0.5));

    /* 2행: 전월 미수금 */
    var row2y = p(532.6) + tdy;
    txtL(g, '전월 미수금', X0 + p(3), row2y, p(12.5), '400', ink);
    txtR(g, b.prevUnpaid ? wonText(b.prevUnpaid) : '\u2013', X1 - p(3), row2y, p(12.5), '400', ink);
    hline(g, X0, X1, p(544.75) + tdy, C.line, p(0.5));

    /* 3행: 정산금액 */
    var row3y = p(565) + tdy;
    txtL(g, '정산금액', X0 + p(3), row3y, p(16.5), '800', ink);
    txtR(g, b.noAmt ? '\u2013' : (b.total == null ? '\u2013' : wonText(b.total)), X1 - p(3), row3y, p(17.5), '800', ink);
    hline(g, X0, X1, p(580.85) + tdy, ink, p(1.25));

    /* 전월 사용량 띠 (두 줄) */
    var pvTop = p(591.25) + tdy;
    var pvH = b.noAmt ? p(32.9) : p(54);
    fillRR(g, X0, pvTop, CW, pvH, p(5.5), C.pale);
    strokeRR(g, X0, pvTop, CW, pvH, p(5.5), C.paleBorder, p(0.75));

    var pm = b.pm || {};
    var BLANK = '______';
    var pvLeft = X0 + p(10.5), pvRight = X0 + CW - p(10.75);
    var pmLabel = '전월(' + (b.prevMonthNo || '') + '월분)';

    if (b.noAmt) {
      var yc = pvTop + pvH / 2;
      txtL(g, pmLabel, pvLeft, yc, p(13), '700', ink);
      var mx = pvLeft + p(184.7) - p(10.5);
      var lx = mx;
      txtL(g, '검침 ', lx, yc, p(12.5), '400', ink);
      lx += measure(g, '검침 ', p(12.5), '400');
      var sTxt = pm.start == null ? BLANK : money(pm.start);
      txtL(g, sTxt, lx, yc, p(13), pm.start == null ? '400' : '700', pm.start == null ? C.dash : ink);
      lx += measure(g, sTxt, p(13), pm.start == null ? '400' : '700');
      var sd1 = pm.start == null ? '' : fmtShortDate(pm.startDate);
      if (sd1) {
        var sd1t = ' (' + sd1 + ')';
        txtL(g, sd1t, lx, yc, p(11), '400', gray);
        lx += measure(g, sd1t, p(11), '400');
      }
      txtL(g, ' → ', lx, yc, p(12.5), '400', ink);
      lx += measure(g, ' → ', p(12.5), '400');
      var e1t = pm.end == null ? BLANK : money(pm.end);
      txtL(g, e1t, lx, yc, p(13), pm.end == null ? '400' : '700', pm.end == null ? C.dash : ink);
      lx += measure(g, e1t, p(13), pm.end == null ? '400' : '700');
      var ed1 = pm.end == null ? '' : fmtShortDate(pm.endDate);
      if (ed1) {
        var ed1t = ' (' + ed1 + ')';
        txtL(g, ed1t, lx, yc, p(11), '400', gray);
        lx += measure(g, ed1t, p(11), '400');
      }

      var rt = '사용량 ' + (pm.usage == null ? BLANK : qtyNum(pm.usage)) + '㎥';
      txtR(g, rt, pvRight, yc, p(12.6), '700', ink);
    } else {
      var y1 = pvTop + p(17.6), y2 = pvTop + p(39.6);
      txtL(g, pmLabel, pvLeft, y1, p(13), '700', ink);
      var mx2 = pvLeft + p(184.7) - p(10.5);
      var lx2 = mx2;
      txtL(g, '검침 ', lx2, y1, p(12.5), '400', ink);
      lx2 += measure(g, '검침 ', p(12.5), '400');
      var s2 = pm.start == null ? BLANK : money(pm.start);
      txtL(g, s2, lx2, y1, p(13), pm.start == null ? '400' : '700', pm.start == null ? C.dash : ink);
      lx2 += measure(g, s2, p(13), pm.start == null ? '400' : '700');
      var sd2 = pm.start == null ? '' : fmtShortDate(pm.startDate);
      if (sd2) {
        var sd2t = ' (' + sd2 + ')';
        txtL(g, sd2t, lx2, y1, p(11), '400', gray);
        lx2 += measure(g, sd2t, p(11), '400');
      }
      txtL(g, ' → ', lx2, y1, p(12.5), '400', ink);
      lx2 += measure(g, ' → ', p(12.5), '400');
      var e2t = pm.end == null ? BLANK : money(pm.end);
      txtL(g, e2t, lx2, y1, p(13), pm.end == null ? '400' : '700', pm.end == null ? C.dash : ink);
      lx2 += measure(g, e2t, p(13), pm.end == null ? '400' : '700');
      var ed2 = pm.end == null ? '' : fmtShortDate(pm.endDate);
      if (ed2) {
        var ed2t = ' (' + ed2 + ')';
        txtL(g, ed2t, lx2, y1, p(11), '400', gray);
        lx2 += measure(g, ed2t, p(11), '400');
      }

      var rt2 = '사용량 ' + (pm.usage == null ? BLANK : qtyNum(pm.usage)) + '㎥';
      txtR(g, rt2, pvRight, y1, p(12.6), '700', ink);

      hline(g, pvLeft, pvRight, pvTop + p(27.6), C.prevSep, p(0.5));

      txtL(g, '단가 ' + (pm.price == null || pm.price === '' ? BLANK : money(pm.price)) + '원/㎥', pvLeft, y2, p(12.6), '700', ink);
      txtR(g, '사용금액 ' + (pm.amount == null ? BLANK : money(pm.amount)) + '원', pvRight, y2, p(12.6), '700', ink);
    }

    /* 하단 안내 — 성우가스 명의 8곳은 성우가스 최봉현 · 주소만 (사업자등록번호 없이, v1.4.56) */
    var swInv = isSeongwooInvoice(m.customer);
    var footLine = swInv
      ? (sup.name + ' ' + sup.owner + ' · ' + sup.addr)
      : (sup.name + ' ' + sup.owner + ' · 사업자등록번호 ' + sup.reg + ' · ' + sup.addr);
    txtC(g, '위와 같이 당월 사용분에 대하여 고지내역을 발송하오니 확인 후 입금 부탁드립니다.', W / 2, p(691.95) + tdy, p(12.2), '400', ink);
    txtC(g, footLine, W / 2, p(709.7) + tdy, p(12.3), '700', ink);

    /* 납부 마감일 띠 */
    fillRR(g, X0, p(724.75) + tdy, CW, p(32), p(6), C.pink);
    var dueTxt = fmtBillDate(b.dueDate);
    txtC(g, '납부 마감일: ' + (dueTxt || '______'), W / 2, p(742.5) + tdy, p(14), '800', C.red);

    return cv;
  }

  /* ── ② 일반 명세표 / ③ 입금영수증 그리기 (같은 레이아웃 · 색과 문구만 다름) ──
     · 일반 명세표(receipt=false): 남색 #0A3D91 · 제목 '거래명세표' · 정산금액 ·
       아래 입금계좌 줄은 accountText 가 있을 때만
     · 입금영수증(receipt=true):  초록 #0B7A53 · 제목 '입금영수증' + '입금 완료/일부 입금' 배지 ·
       결제금액 · 하단 계좌번호 줄은 accountText 가 있어도 절대 그리지 않는다 */
  function drawDoc(cv, m, opt, receipt) {
    opt = opt || {};
    var scale = opt.scale || 2;
    recalc(m);

    var accent = receipt ? C.green : C.navy;
    var tint = receipt ? C.greenTint : C.navyTint;
    var ink = C.ink, gray = C.gray;

    var items = m.items || [];
    var nrow = Math.max(4, items.length);
    var extra = Math.max(0, nrow - 4) * 32;     /* pt */

    var cutY = 780 + extra;
    var Hpt = Math.max(842.25, cutY + 62);
    var W = PAGE_W;
    var H = Math.round(p(Hpt));

    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    if (opt.css !== false) {
      cv.style.width = '100%';
      cv.style.height = 'auto';
    }
    var g = cv.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);

    var X0 = p(36), X1 = p(559.5), CW = X1 - X0;

    /* ── 상단 줄: 거래일자 · 일련번호 · 페이지 ── */
    var metaY = p(40.5);
    var mx = X0;
    txtL(g, '거래일자', mx, metaY, p(11.5), '700', accent);
    mx += measure(g, '거래일자', p(11.5), '700') + p(5);
    txtL(g, m.date || '', mx, metaY, p(11.5), '700', ink);
    mx += measure(g, m.date || '', p(11.5), '700') + p(10);
    g.fillStyle = '#C7CCD4';
    g.fillRect(mx, metaY - p(5), p(1), p(10));
    mx += p(1) + p(10);
    txtL(g, '일련번호', mx, metaY, p(11.5), '700', accent);
    mx += measure(g, '일련번호', p(11.5), '700') + p(5);
    txtL(g, m.serial || '', mx, metaY, p(11.5), '700', ink);
    txtR(g, '페이지 1 / 1', X1, metaY, p(11), '400', gray);

    /* ── 제목 줄: 일반 명세표는 '거래명세표', 입금영수증은 '입금영수증' + 입금 완료/일부 입금 배지 ── */
    var titleY = p(69);
    var title = receipt ? '입금영수증' : '거래명세표';
    txtL(g, title, X0, titleY, p(30), '800', ink);
    var tx = X0 + measure(g, title, p(30), '800') + p(11);

    if (receipt) {
      var badge = num(m.unpaid) <= 0 ? '입금 완료' : '일부 입금';
      var bsize = p(12.5);
      var bw = measure(g, badge, bsize, '700') + p(24);
      fillRR(g, tx, titleY - p(12), bw, p(24), p(12), accent);
      txtC(g, badge, tx + bw / 2, titleY + p(0.2), bsize, '700', '#ffffff');
      tx += bw + p(9);
    }
    txtL(g, '(공급받는자 보관용)', tx, titleY + p(5), p(12.5), '400', gray);

    /* ── 오른쪽 위: 고객명 + ' 님' (v1.4.54) ──
       v1.4.55: 괄호 별칭(동 이름·설명)은 떼고 이름만 — 요금청구서 수신자와 같은 cleanBillName 규칙.
       v1.4.57: 최대 21pt(18.5→21) · 굵기 900 · accent 색(일반 명세표 남색 · 입금영수증 초록).
       v1.4.58: 일반 명세표(receipt=false)는 검은 잉크색(C.ink #0F172A) 21pt·900 글씨만(칩 없음).
                입금영수증(receipt=true)은 요금청구서와 같은 문법의 초록 칩 — 바탕 연한 초록 C.greenTint(#E7F5EE),
                테두리 #0B7A53 1.5pt(경로 0.75pt 안쪽) · 모서리 8pt · 높이 글씨 크기 + 13pt(21pt면 34pt) ·
                폭 글씨 폭 + 좌우 12pt, 오른쪽 끝 559pt 정렬, 글씨는 진한 초록 C.greenDeep(#053D2A) 21pt·900.
       왼쪽 제목·배지·(공급받는자 보관용)과 최소 12pt 이상 떨어뜨리고(칩 왼쪽 경계도 제목 오른쪽 + 12pt 이상),
       길면 글씨를 21pt → 12pt까지 줄인 뒤 이름 끝을 말줄임('… 님' 꼬리는 유지)한다. 칩 폭도 줄어든 글씨 폭 + 24pt. */
    var custRaw = cleanBillName(m.customer && m.customer.name);
    if (custRaw) {
      var custRight = p(559);
      var titleRight = tx + measure(g, '(공급받는자 보관용)', p(12.5), '400');
      var custPADX = receipt ? p(12) : 0;
      var availW = custRight - p(12) - titleRight - custPADX * 2;
      if (availW > p(12)) {
        var custText = custRaw + ' 님';
        var custSize = fitFont(g, custText, availW, p(21), p(12), '900');
        if (measure(g, custText, custSize, '900') > availW) {
          var suffix = ' 님', ell = '…';
          custSize = p(12);
          var cut = custRaw.length;
          while (cut > 1 && measure(g, custRaw.slice(0, cut) + ell + suffix, custSize, '900') > availW) cut--;
          custText = custRaw.slice(0, cut) + ell + suffix;
          if (measure(g, custText, custSize, '900') > availW) custText = ell + suffix;
        }
        var custCY = titleY + p(0.5);
        if (receipt) {
          var custW = measure(g, custText, custSize, '900');
          var custPADY = p(6.5);
          var cbw = custW + custPADX * 2, cbh = custSize + custPADY * 2;
          var cbx = custRight - cbw, cby = custCY - cbh / 2;
          /* 테두리 1.5pt는 경로 안쪽으로 0.75pt씩 → 바깥 가장자리가 정확히 cbx~custRight에 오게 경로를 안쪽으로 넣는다 */
          var cilw = p(1.5), cin0 = p(0.75);
          fillRR(g, cbx + cin0, cby + cin0, cbw - cilw, cbh - cilw, p(7.25), C.greenTint);
          strokeRR(g, cbx + cin0, cby + cin0, cbw - cilw, cbh - cilw, p(7.25), C.green, cilw);
          txtR(g, custText, custRight - custPADX, custCY, custSize, '900', C.greenDeep);
        } else {
          txtR(g, custText, custRight, custCY, custSize, '900', ink);
        }
      }
    }
    hline(g, X0, X1, p(97), ink, p(2.2));

    /* ── 맨 위 큰 박스: 입금영수증은 '결제금액'(받은 금액), 일반 명세표는 '정산금액' ── */
    fillRR(g, X0, p(114), CW, p(72), p(11), accent);
    if (receipt) {
      txtL(g, '결제금액', p(57.4), p(150.25), p(18.5), '700', '#ffffff');
      heroAmount(g, money(m.paid), '원', p(539.3), p(151.5), p(42.2), p(22.3), '#ffffff');
    } else {
      txtL(g, '정산금액', p(57.4), p(150.25), p(18.5), '700', '#ffffff');
      heroAmount(g, money(m.unpaid), '원', p(539.3), p(151.5), p(42.2), p(22.3), '#ffffff');
    }

    /* ── 공급받는자 / 공급자 둥근 박스 ── */
    function party(top, tagText, v) {
      var y = p(top), h = p(68);
      /* 왼쪽 색 태그 (왼쪽 모서리는 둥글게) */
      g.save();
      rrPath(g, X0, y, CW, h, p(9));
      g.clip();
      g.fillStyle = tint;
      g.fillRect(X0, y, p(78), h);
      g.restore();
      strokeRR(g, X0, y, CW, h, p(9), C.line, p(1.25));
      txtC(g, tagText, X0 + p(39), y + h / 2, p(12.5), '700', accent);

      var bx = X0 + p(78 + 13);
      var row1 = y + p(17.5), row2 = y + p(34.5), row3 = y + p(51.5);
      var c1 = bx, c2 = bx + p(155.6), c3 = bx + p(155.6 + 164), cEnd = X1 - p(12);
      field(g, c1, row1, c2 - c1 - p(6), '등록번호', v.reg);
      field(g, c2, row1, c3 - c2 - p(6), '상호', v.name, { bold: true });
      field(g, c3, row1, cEnd - c3, '성명', v.owner);
      field(g, c1, row2, cEnd - c1, '주소', v.addr);
      var m3 = bx + p(210);
      field(g, c1, row3, m3 - c1 - p(6), '전화', v.tel);
      field(g, m3, row3, cEnd - m3, '팩스', v.fax);
    }

    party(201, '공급받는자', {
      reg: m.customer.reg || '', name: m.customer.name || '', owner: m.customer.owner || '',
      addr: m.customer.addr || '', tel: m.customer.tel || '', fax: m.customer.fax || ''
    });
    var supDoc = supplierFor(m.customer);
    party(277, '공급자', {
      reg: supDoc.reg, name: supDoc.name, owner: supDoc.owner,
      addr: supDoc.addr, tel: supDoc.tel, fax: supDoc.fax
    });

    /* ── 품목 내역 표 ── */
    txtL(g, '품목 내역', X0, p(373), p(16), '800', ink);
    hline(g, X0, X1, p(387.5), ink, p(1.5));

    /* 열 경계 (pt): 36 | 70 | 269.5 | 331.5 | 385.5 | 471.5 | 559.5 */
    var C_NO = p(36), C_NM = p(70), C_SP = p(269.5), C_QT = p(331.5), C_PR = p(385.5), C_AM = p(471.5), C_END = X1;

    fillRR(g, X0, p(390.5), CW, p(29), p(6), tint);
    var hy = p(405);
    txtC(g, 'No.', (C_NO + C_NM) / 2, hy, p(10.8), '700', accent);
    txtL(g, '품명', C_NM + p(3), hy, p(10.8), '700', accent);
    txtC(g, '규격', (C_SP + C_QT) / 2, hy, p(10.8), '700', accent);
    txtR(g, '수량', C_PR, hy, p(10.8), '700', accent);
    txtR(g, '단가', C_AM, hy, p(10.8), '700', accent);
    txtR(g, '합계', C_END - p(11), hy, p(10.8), '700', accent);

    var rowTop = p(419.5);
    var rowH = p(32);
    for (var k = 0; k < nrow; k++) {
      var cy = rowTop + k * rowH + rowH / 2;
      var it = items[k];
      if (k > 0) hline(g, X0, X1, rowTop + k * rowH, C.lineSoft, p(0.5));
      if (it) {
        txtC(g, String(k + 1), (C_NO + C_NM) / 2, cy, p(11), '400', gray);
        var nsize = fitFont(g, it.name, C_SP - C_NM - p(12), p(11), p(8), '700');
        txtL(g, it.name, C_NM + p(2), cy, nsize, '700', ink);
        var ssize = fitFont(g, it.spec, C_QT - C_SP - p(6), p(11), p(8), '400');
        txtC(g, it.spec, (C_SP + C_QT) / 2, cy, ssize, '400', ink);
        txtR(g, it.qty === '' || it.qty == null ? '' : money(it.qty), C_PR, cy, p(11), '400', ink);
        txtR(g, it.price === '' || it.price == null ? '' : money(it.price), C_AM, cy, p(11), '400', ink);
        txtR(g, it.amount ? money(it.amount) : '', C_END - p(11), cy, p(11), '700', ink);
      }
    }
    var itemsBottom = rowTop + nrow * rowH;
    hline(g, X0, X1, itemsBottom, ink, p(1.25));

    /* 비고 한 줄 (있으면) + 오른쪽 '이전 교체일' 칩 (일반 명세표 · 직전 교체일이 있을 때만, v1.4.50) */
    var prevTxt = (!receipt && m.prevReplaceDate) ? ('이전 교체일 ' + m.prevReplaceDate) : '';
    var prevW = prevTxt ? (measure(g, prevTxt, p(10.8), '700') + p(16)) : 0;
    if (m.note) {
      var nsize2 = fitFont(g, m.note, CW - (prevW ? prevW + p(10) : 0), p(10.8), p(8), '400');
      txtL(g, m.note, X0, p(560 + extra + 7.5), nsize2, '400', gray);
    }
    if (prevTxt) {
      var pvH = p(15), pvY = p(560 + extra), pvX = X1 - prevW;
      fillRR(g, pvX, pvY, prevW, pvH, pvH / 2, tint);
      txtC(g, prevTxt, pvX + prevW / 2, pvY + pvH / 2, p(10.8), '700', accent);
    }

    /* ── 집계 2×3 + 인수자 ── */
    var sy = p(590 + extra), sh = p(80);
    var gridW = p(395), signX = X0 + gridW + p(10), signW = X1 - signX;

    fillRR(g, X0, sy, gridW, sh, p(10), '#ffffff');
    var colW = gridW / 3, rowH2 = sh / 2;
    var cells = [
      ['공급가액', money(m.total - num(m.tax))],
      ['세액', money(m.tax)],
      ['합계', money(m.total)],
      ['전미수금', money(m.prev)],
      ['결제금액', money(m.paid)],
      ['정산금액', money(m.unpaid)]
    ];
    /* 강조 칸 — 입금영수증(v1.4.51)은 정산금액(0원·잔액) 칸을 연한 주황 바탕 + 주황 글씨로 강조,
       결제금액 칸은 일반 잉크색. 일반 명세표는 정산금액 값을 남색으로 */
    if (receipt) {
      g.save();
      rrPath(g, X0, sy, gridW, sh, p(10));
      g.clip();
      g.fillStyle = C.orangeTint;
      g.fillRect(X0 + colW * 2, sy + rowH2, colW, rowH2);
      g.restore();
    }
    /* 칸 구분선 */
    vline(g, X0 + colW, sy, sy + sh, C.lineSoft, p(0.5));
    vline(g, X0 + colW * 2, sy, sy + sh, C.lineSoft, p(0.5));
    hline(g, X0, X0 + gridW, sy + rowH2, C.lineSoft, p(0.5));
    strokeRR(g, X0, sy, gridW, sh, p(10), C.line, p(1.25));

    for (var ci = 0; ci < 6; ci++) {
      var cx0 = X0 + (ci % 3) * colW;
      var cyy = sy + Math.floor(ci / 3) * rowH2 + rowH2 / 2;
      txtL(g, cells[ci][0], cx0 + p(11), cyy, p(10.2), '400', gray);
      var col = ink;
      if (receipt && ci === 5) col = C.orange;
      if (!receipt && ci === 5) col = accent;
      txtR(g, cells[ci][1], cx0 + colW - p(11), cyy, p(12), '800', col);
    }

    /* 인수자 (인) */
    fillRR(g, signX, sy, signW, sh, p(10), C.pale);
    strokeRR(g, signX, sy, signW, sh, p(10), C.line, p(1.25));
    txtL(g, '인수자', signX + p(12), sy + p(16), p(10.2), '400', gray);
    txtR(g, '(인)', signX + signW - p(12), sy + p(64), p(10.5), '400', gray);

    /* ── 하단 강조 박스 (v1.4.50 · v1.4.51) ──
       · 일반 명세표: 입금계좌 — 연한 하늘색 바탕 + 네이비 테두리 박스, '입금계좌' 칩 + 계좌번호 크고 굵게
         (accountText 가 있을 때만 — 공개 저장소에 계좌번호를 두지 않는다)
       · 입금영수증: 계좌번호는 절대 그리지 않는다 — 남은 정산금액이 없으면 슬림한 연한 주황 박스
         (40pt · 1.5pt 주황 테두리 · 16pt 주황 '완납'만, v1.4.51), 남아 있으면 연초록 박스 '남은 정산금액 OOO원' */
    var boxY = p(696 + extra), boxHpx = p(58), boxRr = p(11);
    var cyBox = boxY + boxHpx / 2;
    if (receipt) {
      if (num(m.unpaid) <= 0) {
        var slimH = p(40);
        var slimY = boxY + (boxHpx - slimH) / 2;
        var slimCy = slimY + slimH / 2;
        fillRR(g, X0, slimY, CW, slimH, p(10), C.orangeTint);
        strokeRR(g, X0, slimY, CW, slimH, p(10), C.orange, p(1.5));
        var doneTxt = '완납';
        var doneSize = fitFont(g, doneTxt, CW - p(28), p(16), p(12), '800');
        txtC(g, doneTxt, X0 + CW / 2, slimCy, doneSize, '800', C.orange);
      } else {
        fillRR(g, X0, boxY, CW, boxHpx, boxRr, '#ECFDF5');
        strokeRR(g, X0, boxY, CW, boxHpx, boxRr, accent, p(2));
        var lblTxt = '남은 정산금액';
        var amtTxt = money(m.unpaid) + '원';
        var lSize = p(17);
        var aSize = fitFont(g, amtTxt, CW - p(190), p(25), p(13), '800');
        var lw2 = measure(g, lblTxt, lSize, '700');
        var aw2 = measure(g, amtTxt, aSize, '800');
        var gap2 = p(10);
        var sx = X0 + (CW - (lw2 + gap2 + aw2)) / 2;
        txtL(g, lblTxt, sx, cyBox + p(1.5), lSize, '700', ink);
        txtL(g, amtTxt, sx + lw2 + gap2, cyBox, aSize, '800', accent);
      }
    } else {
      var acct = accountText(m.customer);
      if (acct) {
        fillRR(g, X0, boxY, CW, boxHpx, boxRr, tint);
        strokeRR(g, X0, boxY, CW, boxHpx, boxRr, accent, p(2));
        /* 왼쪽 '입금계좌' 칩 (네이비 바탕 + 흰 글씨) */
        var chipTxt = '입금계좌';
        var chipW = measure(g, chipTxt, p(12.5), '700') + p(24);
        var chipH = p(28);
        var chipX = X0 + p(12);
        fillRR(g, chipX, cyBox - chipH / 2, chipW, chipH, p(8), accent);
        txtC(g, chipTxt, chipX + chipW / 2, cyBox, p(12.5), '700', '#ffffff');
        var parts = splitAccount(acct);
        var tx0 = chipX + chipW + p(11);
        var avail = X1 - p(14) - tx0;
        if (parts.num) {
          var bankW = parts.bank ? measure(g, parts.bank, p(15.5), '700') + p(8) : 0;
          var holdW = parts.holder ? measure(g, parts.holder, p(12.5), '700') + p(10) : 0;
          var nSize = fitFont(g, parts.num, Math.max(p(80), avail - bankW - holdW), p(25), p(12), '800');
          var nx = tx0;
          if (parts.bank) { txtL(g, parts.bank, nx, cyBox + p(1.5), p(15.5), '700', accent); nx += bankW; }
          txtL(g, parts.num, nx, cyBox, nSize, '800', accent); nx += measure(g, parts.num, nSize, '800');
          if (parts.holder) txtL(g, parts.holder, nx + p(10), cyBox + p(1), p(12.5), '700', gray);
        } else {
          var pSize = fitFont(g, parts.text, avail, p(22), p(11), '800');
          txtL(g, parts.text, tx0, cyBox, pSize, '800', accent);
        }
      }
    }

    g.save();
    g.strokeStyle = C.dash;
    g.lineWidth = p(1.1);
    g.setLineDash([p(6), p(5)]);
    g.beginPath();
    g.moveTo(X0, p(cutY));
    g.lineTo(X1, p(cutY));
    g.stroke();
    g.restore();

    return cv;
  }

  /* ── 그리기 진입점 ─────────────────────────────────────────────
     opt.mode = 'bill' | 'statement' | 'receipt'  (없으면 m.mode · 기본 bill)  */
  function draw(cv, m, opt) {
    opt = opt || {};
    var mode = opt.mode || (m && m.mode) || 'bill';
    if (mode === 'bill') return drawBill(cv, m, opt);
    return drawDoc(cv, m, opt, mode === 'receipt');
  }

  /* ── 파일 이름 · 문자 요약 ───────────────────────────────────── */
  function fileName(m, kind) {
    kind = kind || m.mode || 'bill';
    /* 요금청구서 파일 이름은 이름만 (2026-12-28) — 일반 명세표·입금영수증은 거래처명 그대로 */
    var raw = String((m.customer && m.customer.name) || '거래처') || '거래처';
    var who = String(kind === 'bill' ? cleanBillName(raw) : raw).replace(/[\\\/:*?"<>|\s]+/g, '') || '거래처';
    var ds = String(cleanDate(m.date) || '').replace(/-/g, '');
    if (kind === 'receipt') return '입금영수증_' + who + '_' + ds + '.png';
    if (kind === 'statement') return '일반명세표_' + who + '_' + ds + '.png';
    var d = cleanDate(m.bill && m.bill.curDate) || cleanDate(m.date) || todayISO();
    return '요금청구서_' + who + '_' + d.slice(0, 4) + d.slice(5, 7) + '.png';
  }

  /* 공유·문자로 보낼 본문 — 모드에 맞춘 고정 안내 4줄 */
  function summaryText(m, kind) {
    kind = kind || (m && m.mode) || 'bill';
    var t = kind === 'receipt' ? '입금영수증' : kind === 'statement' ? '거래명세표' : '가스요금 청구서';
    return '[' + t + ']\n안녕하세요. 고객님.\n요청하신 ' + t + ' 입니다.\n감사합니다.';
  }

  /* ══════════════════════════════════════════════════════════════
     화면(시트) — 미리보기 + 탭(요금청구서·일반 명세표·입금영수증) + 고치기 + 공유·저장
     ══════════════════════════════════════════════════════════════ */

  var CSS = [
    '.inv-wrap{position:fixed;inset:0;z-index:9000;display:flex;align-items:flex-end;justify-content:center;font-family:' + FONT + ';}',
    '.inv-wrap[hidden]{display:none;}',
    '.inv-scrim{position:absolute;inset:0;background:rgba(8,12,24,.55);opacity:0;transition:opacity .2s;}',
    '.inv-wrap.open .inv-scrim{opacity:1;}',
    '.inv-sheet{position:relative;width:100%;max-width:560px;max-height:94dvh;background:#fff;color:#141414;',
    '  border-radius:22px 22px 0 0;display:flex;flex-direction:column;overflow:hidden;',
    '  box-shadow:0 -12px 40px rgba(8,12,24,.35);transform:translateY(102%);transition:transform .26s cubic-bezier(.32,.72,0,1);}',
    '.inv-wrap.open .inv-sheet{transform:translateY(0);}',
    '.inv-grip{width:38px;height:4px;border-radius:2px;background:#d8dbe6;margin:8px auto 2px;flex:none;}',
    '.inv-head{display:flex;align-items:flex-start;gap:10px;padding:6px 18px 8px;flex:none;}',
    '.inv-head .t{min-width:0;flex:1;}',
    '.inv-head h2{margin:0;font-size:19px;font-weight:800;letter-spacing:-.03em;}',
    '.inv-head .s{font-size:12.5px;color:#5f6577;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.inv-x{width:34px;height:34px;border:0;border-radius:50%;background:#eef0f6;color:#4b5163;font-size:16px;line-height:1;flex:none;}',
    '.inv-tabs{display:flex;gap:6px;padding:2px 16px 10px;flex:none;}',
    '.inv-tab{flex:1;height:40px;border:1.5px solid #dfe3ee;border-radius:11px;background:#f4f6fb;color:#4b5163;',
    '  font-size:13px;font-weight:800;letter-spacing:-.03em;cursor:pointer;white-space:nowrap;padding:0 2px;}',
    '.inv-tab[data-tone="navy"].on{background:#0A3D91;border-color:#0A3D91;color:#fff;}',
    '.inv-tab[data-tone="green"].on{background:#0B7A53;border-color:#0B7A53;color:#fff;}',
    '.inv-body{flex:1 1 auto;overflow-y:auto;padding:0 16px 14px;-webkit-overflow-scrolling:touch;}',
    '.inv-paper{border:1px solid #d9dce8;border-radius:10px;overflow:hidden;background:#fff;box-shadow:0 2px 10px rgba(10,61,145,.08);}',
    '.inv-paper canvas{display:block;width:100%;height:auto;}',
    '.inv-tip{font-size:12px;color:#6b7280;margin:8px 2px 0;line-height:1.5;}',
    '.inv-edit{margin-top:12px;border:1px solid #e2e5ef;border-radius:12px;background:#fafbff;}',
    '.inv-edit>summary{padding:12px 14px;font-size:14px;font-weight:800;color:#0A3D91;cursor:pointer;list-style:none;}',
    '.inv-edit>summary::-webkit-details-marker{display:none;}',
    '.inv-edit>summary::after{content:"▾";float:right;font-size:12px;color:#8a90a3;}',
    '.inv-edit[open]>summary::after{content:"▴";}',
    '.inv-edit-body{padding:0 12px 12px;}',
    '.inv-f{display:flex;gap:8px;margin-bottom:8px;}',
    '.inv-f label{flex:1;min-width:0;font-size:11.5px;font-weight:700;color:#5f6577;display:block;}',
    '.inv-f input{width:100%;height:42px;margin-top:4px;border:1.5px solid #d9dce8;border-radius:10px;',
    '  padding:0 10px;font-size:14px;font-weight:600;color:#141414;background:#fff;outline:none;box-sizing:border-box;}',
    '.inv-f input:focus{border-color:#0A3D91;}',
    '.inv-f input[readonly]{background:#f2f4f8;color:#5f6577;}',
    '.inv-sub-title{font-size:11.5px;font-weight:800;color:#5f6577;margin:10px 2px 6px;}',
    '.inv-check{display:flex;align-items:center;gap:8px;margin:10px 2px 2px;font-size:13px;font-weight:700;color:#3a4050;}',
    '.inv-check input{width:20px;height:20px;margin:0;flex:none;}',
    '.inv-item{border:1px solid #e2e5ef;border-radius:10px;padding:8px;margin-bottom:8px;background:#fff;}',
    '.inv-item .r1{display:flex;gap:6px;align-items:center;}',
    '.inv-item .r1 input{flex:1;height:38px;border:1.5px solid #d9dce8;border-radius:9px;padding:0 9px;font-size:14px;font-weight:700;box-sizing:border-box;}',
    '.inv-item .r1 button{width:32px;height:32px;flex:none;border:0;border-radius:9px;background:#fdecec;color:#c62828;font-size:13px;}',
    '.inv-item .r2{display:flex;gap:6px;margin-top:6px;}',
    '.inv-item .r2 label{flex:1;min-width:0;font-size:11px;font-weight:700;color:#6b7280;}',
    '.inv-item .r2 input{width:100%;height:36px;margin-top:3px;border:1.5px solid #dfe3ee;border-radius:9px;',
    '  padding:0 8px;font-size:14px;box-sizing:border-box;text-align:right;}',
    '.inv-item .r3{margin-top:6px;font-size:12px;color:#5f6577;text-align:right;}',
    '.inv-item .r3 b{color:#141414;font-size:13.5px;}',
    '.inv-add{width:100%;height:40px;border:1.5px dashed #b9c2e6;border-radius:10px;background:#fff;color:#0A3D91;font-size:13.5px;font-weight:800;}',
    '.inv-calc{margin:12px 2px 6px;font-size:13px;color:#5f6577;text-align:right;}',
    '.inv-calc b{font-size:15px;color:#141414;}',
    '.inv-reset{width:100%;height:38px;margin-top:4px;border:0;background:transparent;color:#8a90a3;font-size:12.5px;text-decoration:underline;}',
    '.inv-foot{flex:none;display:flex;gap:8px;padding:10px 14px calc(10px + env(safe-area-inset-bottom));',
    '  border-top:1px solid #eceef5;background:#fff;}',
    '.inv-btn{flex:1;height:50px;border:1px solid #dfe3ee;border-radius:13px;background:#f4f6fb;color:#141414;',
    '  font-size:14.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:6px;',
    '  text-decoration:none;cursor:pointer;}',
    '.inv-btn.primary{flex:1.7;background:#0A3D91;border-color:#0A3D91;color:#fff;}',
    '.inv-btn:active{transform:scale(.98);}',
    '.inv-btn[disabled]{ opacity:.55; }',
    '@media (prefers-color-scheme: dark){',
    '  .inv-sheet{background:#12161f;color:#eef1f7;}',
    '  .inv-head .s,.inv-tip,.inv-calc,.inv-item .r3{color:#9aa3b8;}',
    '  .inv-paper{background:#fff;}',
    '  .inv-tabs .inv-tab{background:#1b2130;border-color:#2b3346;color:#c3cadb;}',
    '  .inv-tabs .inv-tab.on{color:#fff;}',
    '  .inv-tabs .inv-tab[data-tone="navy"].on{background:#0A3D91;border-color:#0A3D91;}',
    '  .inv-tabs .inv-tab[data-tone="green"].on{background:#0B7A53;border-color:#0B7A53;}',
    '  .inv-edit{background:#171c28;border-color:#242b3a;}',
    '  .inv-edit>summary{color:#8fb2ee;}',
    '  .inv-f input,.inv-item .r1 input,.inv-item .r2 input{background:#1b2130;border-color:#2b3346;color:#eef1f7;}',
    '  .inv-f input[readonly]{background:#20263a;}',
    '  .inv-sub-title,.inv-check{color:#9aa3b8;}',
    '  .inv-item{background:#171c28;border-color:#242b3a;}',
    '  .inv-foot{background:#12161f;border-color:#242b3a;}',
    '  .inv-btn{background:#1b2130;border-color:#2b3346;color:#eef1f7;}',
    '  .inv-btn.primary{background:#2f6fe0;border-color:#2f6fe0;color:#fff;}',
    '  .inv-add{background:#171c28;border-color:#33406b;color:#8fb2ee;}',
    '}'
  ].join('\n');

  var ui = {
    root: null,
    canvas: null,
    base: null,
    model: null,
    opt: null,
    kind: 'bill',
    timer: null,
    dataUrl: null,
    built: false
  };

  function injectCss() {
    if (document.getElementById('inv-style')) return;
    var st = document.createElement('style');
    st.id = 'inv-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function build() {
    if (ui.built) return;
    injectCss();
    var wrap = el('div', 'inv-wrap');
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="inv-scrim" data-inv-close="1"></div>' +
      '<section class="inv-sheet" role="dialog" aria-modal="true" aria-labelledby="invTitle">' +
      '  <div class="inv-grip"></div>' +
      '  <div class="inv-head">' +
      '    <div class="t"><h2 id="invTitle">청구서</h2><div class="s" id="invSub"></div></div>' +
      '    <button class="inv-x" type="button" data-inv-close="1" aria-label="닫기">✕</button>' +
      '  </div>' +
      '  <div class="inv-tabs" id="invTabs" role="tablist">' +
      KINDS.map(function (k) {
        return '<button type="button" class="inv-tab" role="tab" data-kind="' + k.key + '" data-tone="' +
          (k.key === 'receipt' ? 'green' : 'navy') + '">' + esc(k.label) + '</button>';
      }).join('') +
      '  </div>' +
      '  <div class="inv-body" id="invBody">' +
      '    <div class="inv-paper"><canvas id="invCanvas"></canvas></div>' +
      '    <div class="inv-tip">위 모양 그대로 사진이 만들어집니다. 공유를 누르면 문자·카카오톡으로 사진을 첨부해 보낼 수 있습니다.</div>' +
      '    <details class="inv-edit" id="invEdit">' +
      '      <summary id="invEditSum">내용 고치기</summary>' +
      '      <div class="inv-edit-body" id="invEditBody"></div>' +
      '    </details>' +
      '  </div>' +
      '  <div class="inv-foot">' +
      '    <button class="inv-btn" type="button" id="invSave">저장</button>' +
      '    <button class="inv-btn primary" type="button" id="invShare">공유·문자</button>' +
      '  </div>' +
      '</section>';
    document.body.appendChild(wrap);
    ui.root = wrap;
    ui.canvas = wrap.querySelector('#invCanvas');
    ui.built = true;

    wrap.addEventListener('click', onClick);
    wrap.addEventListener('input', onInput);
    wrap.addEventListener('change', onChange);
  }

  /* ── 이벤트 (모든 필드를 위임으로 처리 — 모드마다 폼이 달라지므로) ── */
  function onClick(ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    if (t.closest('[data-inv-close]')) { closePanel(); return; }
    var tab = t.closest('[data-kind]');
    if (tab) { var k = tab.getAttribute('data-kind'); if (k && k !== ui.kind) setKind(k); return; }
    if (t.closest('#invAdd')) {
      if (ui.kind === 'bill') return;
      ui.model.items.push(blankItem());
      renderItems();
      paint();
      return;
    }
    var del = t.closest('[data-del]');
    if (del) {
      var row = del.closest('.inv-item');
      var idx = Number(row.getAttribute('data-i'));
      ui.model.items.splice(idx, 1);
      if (!ui.model.items.length) ui.model.items.push(blankItem());
      renderItems();
      paint();
      return;
    }
    if (t.closest('#invReset')) {
      ui.model = cloneModel(ui.base);
      syncForm();
      paint();
      toast('처음 값으로 되돌렸습니다');
      return;
    }
    if (t.closest('#invSave')) { saveImage(); return; }
    if (t.closest('#invShare')) { shareImage(); return; }
  }

  function onInput(ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.id === 'invSerial') {
      ui.model.serial = String(t.value || '').toUpperCase();
      paint();
      return;
    }
    if (t.id === 'invPrev' || t.id === 'invPaid') {
      var v = num(t.value);
      if (t.id === 'invPrev') ui.model.prev = v; else ui.model.paid = v;
      ui.model.unpaid = num(ui.model.prev) + num(ui.model.total) - num(ui.model.paid);
      var uEl = ui.root.querySelector('#invUnpaid');
      if (uEl) uEl.textContent = money(ui.model.unpaid);
      paint();
      return;
    }
    if (t.getAttribute('data-k')) {
      var row = t.closest('.inv-item');
      if (!row) return;
      var idx = Number(row.getAttribute('data-i'));
      var key = t.getAttribute('data-k');
      var it = ui.model.items[idx];
      if (!it) return;
      if (key === 'qty' || key === 'price') {
        it[key] = t.value === '' ? '' : num(t.value);
        it.amount = num(it.qty) * num(it.price);
        var bb = row.querySelector('.r3 b');
        if (bb) bb.textContent = money(it.amount);
      } else {
        it[key] = t.value;
      }
      paint();
      return;
    }
    if (t.getAttribute('data-b')) billField(t, false);
  }

  function onChange(ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.id === 'invDate') {
      var d = cleanDate(t.value) || todayISO();
      ui.model.date = d;
      ui.model.serial = serialFor(d);
      var se = ui.root.querySelector('#invSerial');
      if (se) se.value = ui.model.serial;
      paint();
      return;
    }
    if (t.getAttribute('data-b')) billField(t, true);
  }

  /* 요금 청구서 폼 입력 → m.bill */
  function billField(t, final) {
    var b = ui.model.bill;
    if (!b) return;
    var key = t.getAttribute('data-b');
    if (key === 'noAmount') {
      b.noAmount = !!t.checked;
      paint();
      return;
    }
    if (key === 'monthLabel') { b.monthLabel = String(t.value || ''); paint(); return; }
    if (key === 'dueDate' || key === 'curDate' || key === 'prevDate') {
      if (!final) return;
      b[key] = String(t.value || '');
      if (key === 'curDate') {
        var q = ymdParts(t.value);
        if (q) {
          b.monthNo = q.m;
          b.prevMonthNo = q.m === 1 ? 12 : q.m - 1;
          if (!b._monthEdited) {
            b.monthLabel = q.y + '년 ' + q.m + '월분';
            var ml = ui.root.querySelector('[data-b="monthLabel"]');
            if (ml) ml.value = b.monthLabel;
          }
        }
      }
      paint();
      return;
    }
    if (key === 'cur' || key === 'prev' || key === 'price' || key === 'prevUnpaid') {
      var v = String(t.value || '').replace(/,/g, '').trim();
      b[key] = v === '' ? '' : num(v);
      paint();
      return;
    }
    if (key === 'pmStart' || key === 'pmEnd' || key === 'pmUsage' || key === 'pmPrice') {
      var pm = b.pm || (b.pm = {});
      var vv = String(t.value || '').replace(/,/g, '').trim();
      var fld = key === 'pmStart' ? 'start' : key === 'pmEnd' ? 'end' : key === 'pmUsage' ? 'usage' : 'price';
      pm[fld] = vv === '' ? '' : num(vv);
      if ((key === 'pmStart' || key === 'pmEnd') && nz(pm.start) != null && nz(pm.end) != null) {
        pm.usage = round3(num(pm.end) - num(pm.start));
        var pu = ui.root.querySelector('[data-b="pmUsage"]');
        if (pu) pu.value = qtyNum(pm.usage);
      }
      paint();
    }
  }

  /* ── 모드별 내용 고치기 폼 ───────────────────────────────────── */
  function renderEdit() {
    var box = ui.root.querySelector('#invEditBody');
    if (!box) return;
    if (ui.kind === 'bill') {
      var b = (ui.model && ui.model.bill) || {};
      box.innerHTML =
        '<div class="inv-f">' +
        '  <label>월 표기<input type="text" data-b="monthLabel" value="' + esc(b.monthLabel || '') + '" placeholder="2026년 12월분"></label>' +
        '  <label>납부 마감일<input type="date" data-b="dueDate" value="' + esc(codeDate(b.dueDate)) + '"></label>' +
        '</div>' +
        '<div class="inv-f">' +
        '  <label>금월 검침<input type="text" inputmode="decimal" data-b="cur" value="' + esc(b.cur === '' || b.cur == null ? '' : qtyNum(b.cur)) + '"></label>' +
        '  <label>검침일<input type="date" data-b="curDate" value="' + esc(codeDate(b.curDate)) + '"></label>' +
        '</div>' +
        '<div class="inv-f">' +
        '  <label>전월 검침<input type="text" inputmode="decimal" data-b="prev" value="' + esc(b.prev === '' || b.prev == null ? '' : qtyNum(b.prev)) + '"></label>' +
        '  <label>검침일<input type="date" data-b="prevDate" value="' + esc(codeDate(b.prevDate)) + '"></label>' +
        '</div>' +
        '<div class="inv-f">' +
        '  <label>단가 (원/㎥)<input type="text" inputmode="numeric" data-b="price" value="' + esc(b.price === '' || b.price == null ? '' : money(b.price)) + '"></label>' +
        '  <label>전월 미수금<input type="text" inputmode="numeric" data-b="prevUnpaid" value="' + esc(money(b.prevUnpaid || 0)) + '"></label>' +
        '</div>' +
        '<div class="inv-sub-title">전월 사용량 띠 (지난달 내역)</div>' +
        '<div class="inv-f">' +
        '  <label>시작 검침<input type="text" inputmode="decimal" data-b="pmStart" value="' + esc(b.pm && b.pm.start != null && b.pm.start !== '' ? qtyNum(b.pm.start) : '') + '"></label>' +
        '  <label>끝 검침<input type="text" inputmode="decimal" data-b="pmEnd" value="' + esc(b.pm && b.pm.end != null && b.pm.end !== '' ? qtyNum(b.pm.end) : '') + '"></label>' +
        '  <label>사용량 (㎥)<input type="text" inputmode="decimal" data-b="pmUsage" value="' + esc(b.pm && b.pm.usage != null && b.pm.usage !== '' ? qtyNum(b.pm.usage) : '') + '"></label>' +
        '</div>' +
        '<div class="inv-f">' +
        '  <label>전월 단가 (원/㎥)<input type="text" inputmode="numeric" data-b="pmPrice" value="' + esc(b.pm && b.pm.price != null && b.pm.price !== '' ? money(b.pm.price) : '') + '"></label>' +
        '  <label>전월 사용금액<input type="text" readonly id="invPmAmount" value="' + esc(b.pm && b.pm.amount != null ? money(b.pm.amount) + '원' : '') + '"></label>' +
        '</div>' +
        '<label class="inv-check"><input type="checkbox" data-b="noAmount"' + (b.noAmount ? ' checked' : '') + '> 금액 없이 검침·사용량만 (금액없음)</label>' +
        '<div class="inv-calc">정산금액 <b id="invBillTotal">' + esc(b.noAmt ? '–' : (b.total == null ? '–' : money(b.total))) + '</b> 원</div>' +
        '<button type="button" class="inv-reset" id="invReset">처음 값으로 되돌리기</button>';
      return;
    }
    box.innerHTML =
      '<div class="inv-f">' +
      '  <label>거래일자<input type="date" id="invDate"></label>' +
      '  <label>일련번호<input type="text" id="invSerial" inputmode="text"></label>' +
      '</div>' +
      '<div id="invItems"></div>' +
      '<button type="button" class="inv-add" id="invAdd">+ 품목 줄 추가</button>' +
      '<div class="inv-f" style="margin-top:10px">' +
      '  <label>전미수금<input type="text" inputmode="numeric" id="invPrev"></label>' +
      '  <label>결제금액<input type="text" inputmode="numeric" id="invPaid"></label>' +
      '</div>' +
      '<div class="inv-calc">정산금액 <b id="invUnpaid">0</b> 원</div>' +
      '<button type="button" class="inv-reset" id="invReset">처음 값으로 되돌리기</button>';
    renderItems();
  }

  function codeDate(v) {
    var d = cleanDate(v);
    return d || '';
  }

  function renderItems() {
    var box = ui.root.querySelector('#invItems');
    if (!box) return;
    box.innerHTML = (ui.model.items || []).map(function (it, i) {
      return '<div class="inv-item" data-i="' + i + '">' +
        '<div class="r1">' +
        '<input data-k="name" value="' + esc(it.name) + '" placeholder="품명 (예: LPG / 저압 6411~6469)">' +
        '<button type="button" data-del="1" aria-label="품목 삭제">✕</button>' +
        '</div>' +
        '<div class="r2">' +
        '<label>규격<input data-k="spec" value="' + esc(it.spec) + '" placeholder="20kg / m³"></label>' +
        '<label>수량<input data-k="qty" inputmode="numeric" value="' + (it.qty === '' || it.qty == null ? '' : money(it.qty)) + '"></label>' +
        '<label>단가<input data-k="price" inputmode="numeric" value="' + (it.price === '' || it.price == null ? '' : money(it.price)) + '"></label>' +
        '</div>' +
        '<div class="r3">합계 <b>' + money(it.amount) + '</b> 원</div>' +
        '</div>';
    }).join('');
  }

  function syncForm() {
    var w = ui.root;
    if (ui.kind === 'bill') {
      var b = ui.model.bill || {};
      var set = function (key, val) {
        var inp = w.querySelector('[data-b="' + key + '"]');
        if (!inp) return;
        if (inp.type === 'checkbox') inp.checked = !!val;
        else inp.value = val;
      };
      set('monthLabel', b.monthLabel || '');
      set('dueDate', codeDate(b.dueDate));
      set('cur', b.cur === '' || b.cur == null ? '' : qtyNum(b.cur));
      set('curDate', codeDate(b.curDate));
      set('prev', b.prev === '' || b.prev == null ? '' : qtyNum(b.prev));
      set('prevDate', codeDate(b.prevDate));
      set('price', b.price === '' || b.price == null ? '' : money(b.price));
      set('prevUnpaid', money(b.prevUnpaid || 0));
      set('pmStart', b.pm && b.pm.start != null && b.pm.start !== '' ? qtyNum(b.pm.start) : '');
      set('pmEnd', b.pm && b.pm.end != null && b.pm.end !== '' ? qtyNum(b.pm.end) : '');
      set('pmUsage', b.pm && b.pm.usage != null && b.pm.usage !== '' ? qtyNum(b.pm.usage) : '');
      set('pmPrice', b.pm && b.pm.price != null && b.pm.price !== '' ? money(b.pm.price) : '');
      set('noAmount', !!b.noAmount);
      var pmA = w.querySelector('#invPmAmount');
      if (pmA) pmA.value = b.pm && b.pm.amount != null ? money(b.pm.amount) + '원' : '';
      var bt = w.querySelector('#invBillTotal');
      if (bt) bt.textContent = b.noAmt ? '\u2013' : (b.total == null ? '\u2013' : money(b.total));
      return;
    }
    var dateEl = w.querySelector('#invDate');
    if (dateEl) dateEl.value = ui.model.date || '';
    var serEl = w.querySelector('#invSerial');
    if (serEl) serEl.value = ui.model.serial || '';
    var pe = w.querySelector('#invPrev');
    if (pe) pe.value = money(ui.model.prev);
    var pd = w.querySelector('#invPaid');
    if (pd) pd.value = money(ui.model.paid);
    var un = w.querySelector('#invUnpaid');
    if (un) un.textContent = money(ui.model.unpaid);
    renderItems();
  }

  function updateCalcOnly() {
    if (!ui.root) return;
    if (ui.kind === 'bill') {
      var b = ui.model.bill || {};
      var bt = ui.root.querySelector('#invBillTotal');
      if (bt) bt.textContent = b.noAmt ? '\u2013' : (b.total == null ? '\u2013' : money(b.total));
      var pmA = ui.root.querySelector('#invPmAmount');
      if (pmA) pmA.value = b.pm && b.pm.amount != null ? money(b.pm.amount) + '원' : '';
    } else {
      var uEl = ui.root.querySelector('#invUnpaid');
      if (uEl) uEl.textContent = money(ui.model.unpaid);
    }
  }

  function sheetSub() {
    var raw = (ui.model.customer && ui.model.customer.name) || '거래처';
    /* 요금청구서는 이름만 (2026-12-28) — 예: "김삼영 · 2026년 12월분 · 정산금액 …" */
    var name = ui.kind === 'bill' ? (cleanBillName(raw) || '거래처') : raw;
    if (ui.kind === 'bill') {
      var b = ui.model.bill || {};
      if (b.noAmt) return name + ' · ' + (b.monthLabel || '') + ' · 사용량 ' + (b.usage === '' ? '–' : qtyNum(b.usage) + '㎥');
      return name + ' · ' + (b.monthLabel || '') + ' · 정산금액 ' + (b.total == null ? '–' : money(b.total) + '원');
    }
    if (ui.kind === 'receipt') {
      return name + ' · ' + ui.model.date + ' · 결제금액 ' + money(ui.model.paid) + '원';
    }
    return name + ' · ' + ui.model.date + ' · 정산금액 ' + money(ui.model.unpaid) + '원';
  }

  function updateHead() {
    if (!ui.root) return;
    var tt = ui.root.querySelector('#invTitle');
    if (tt) tt.textContent = kindLabel(ui.kind);
    var sub = ui.root.querySelector('#invSub');
    if (sub) sub.textContent = sheetSub();
    var sum = ui.root.querySelector('#invEditSum');
    if (sum) sum.textContent = ui.kind === 'bill'
      ? '내용 고치기 (월 · 검침 · 단가 · 마감일)'
      : '내용 고치기 (날짜 · 품목 · 미수금)';
    var tabs = ui.root.querySelectorAll('.inv-tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-kind') === ui.kind;
      tabs[i].classList.toggle('on', on);
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  function setKind(k) {
    if (!k || ui.kind === k) return;
    /* 미수 거래처라도 입금표를 고르면 전미수금+합계를 다 받은 것으로 제안 (직접 고칠 수 있음) */
    if (k === 'receipt' && num(ui.model.paid) === 0) {
      var full = num(ui.model.prev) + num(ui.model.total);
      if (full > 0) ui.model.paid = full;
    }
    ui.kind = k;
    ui.model.mode = k;
    renderEdit();
    updateHead();
    syncForm();
    paint();
  }

  function paint() {
    clearTimeout(ui.timer);
    ui.timer = setTimeout(function () {
      if (!ui.model) return;
      recalc(ui.model);
      ui.model.unpaid = num(ui.model.prev) + num(ui.model.total) - num(ui.model.paid);
      if (ui.model.mode !== ui.kind) { ui.model.mode = ui.kind; }
      updateHead();
      updateCalcOnly();
      draw(ui.canvas, ui.model, { scale: 2, css: true, mode: ui.kind });
      refreshDataUrl();
    }, 70);
  }

  /* 미니앱에서는 탭과 같은 동작 흐름 안에서 <a download>를 눌러야
     공유 시트가 열립니다. 그래서 그림을 그릴 때 data URL을 만들어 둡니다. */
  function refreshDataUrl() {
    ui.dataUrl = null;
    if (!ui.opt || ui.opt.mode !== 'miniapp') return;
    try { ui.dataUrl = ui.canvas.toDataURL('image/png'); } catch (e) { ui.dataUrl = null; }
  }

  function toast(msg) {
    if (ui.opt && typeof ui.opt.toast === 'function') ui.opt.toast(msg);
  }

  function openPanel(customer, transactions, checks, opt) {
    build();
    ui.opt = opt || {};
    ui.base = buildModel(customer, transactions, checks, ui.opt.today);
    ui.model = cloneModel(ui.base);
    ui.kind = ui.opt.kind || defaultKind(customer, ui.model);
    ui.model.mode = ui.kind;
    renderEdit();
    updateHead();
    syncForm();
    ui.root.hidden = false;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { ui.root.classList.add('open'); });
    recalc(ui.model);
    ui.model.unpaid = num(ui.model.prev) + num(ui.model.total) - num(ui.model.paid);
    draw(ui.canvas, ui.model, { scale: 2, css: true, mode: ui.kind });
    refreshDataUrl();
  }

  function closePanel() {
    if (!ui.root) return;
    ui.root.classList.remove('open');
    setTimeout(function () {
      if (ui.root && !ui.root.classList.contains('open')) ui.root.hidden = true;
    }, 240);
    document.body.style.overflow = '';
  }

  function isOpen() { return !!(ui.root && !ui.root.hidden); }

  /* ── 저장 / 공유 / 문자 ───────────────────────────────────────── */

  function canvasBlob(cb) {
    recalc(ui.model);
    draw(ui.canvas, ui.model, { scale: 2, css: true, mode: ui.kind });
    if (ui.canvas.toBlob) {
      ui.canvas.toBlob(function (b) { cb(b); }, 'image/png');
    } else {
      cb(null);
    }
  }

  function clickDownload(href, name) {
    var a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 1200);
  }

  /* APK(안드로이드 WebView)에서는 앱이 넣어 주는 다리(window.SG)로
     사진과 전화번호를 직접 넘깁니다. 일반 브라우저에는 없으니 그대로 지나갑니다. */
  function nativeBridge() {
    var b = window.SG;
    if (!b) return null;
    if (typeof b.saveBase64 !== 'function' && typeof b.shareReceipt !== 'function') return null;
    return b;
  }

  function pngBase64() {
    return String(ui.canvas.toDataURL('image/png')).split(',')[1] || '';
  }

  /* 거래처 연락처에서 첫 번째 전화번호의 숫자만 (예: "033-343-1234" → "0333431234") */
  function firstTel(m) {
    var raw = String((m.customer && m.customer.tel) || '');
    var found = raw.match(/0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/);
    var digits = (found ? found[0] : raw).replace(/[^0-9]/g, '');
    if (digits.indexOf('82') === 0 && digits.length > 10) digits = '0' + digits.slice(2);
    return digits.length >= 9 ? digits : '';
  }

  function saveImage() {
    var name = fileName(ui.model, ui.kind);
    var bridge = nativeBridge();
    if (bridge && typeof bridge.saveBase64 === 'function') {
      try {
        recalc(ui.model);
        draw(ui.canvas, ui.model, { scale: 2, css: true, mode: ui.kind });
        bridge.saveBase64(pngBase64(), 'image/png', name);
        toast('이미지로 저장했습니다 · ' + name);
        return;
      } catch (e) { /* 앱 다리가 안 되면 웹 방식으로 */ }
    }
    if (ui.dataUrl) {
      clickDownload(ui.dataUrl, name);
      toast('이미지로 저장했습니다 · ' + name);
      return;
    }
    canvasBlob(function (blob) {
      var href;
      if (blob) {
        try { href = URL.createObjectURL(blob); } catch (e) { href = ui.canvas.toDataURL('image/png'); }
      } else {
        href = ui.canvas.toDataURL('image/png');
      }
      clickDownload(href, name);
      toast('이미지로 저장했습니다 · ' + name);
      setTimeout(function () { if (blob && href.indexOf('blob:') === 0) URL.revokeObjectURL(href); }, 30000);
    });
  }

  function shareImage() {
    var name = fileName(ui.model, ui.kind);
    var text = summaryText(ui.model, ui.kind);

    /* APK: 청구서 PNG + 거래처 전화번호 + 문자 문구를 안드로이드로 넘긴다.
       전화번호가 있으면 기본 문자 앱에 사진·본문이 채워진 채로 열리고,
       없으면 앱이 공유 시트를 연다. */
    var bridge = nativeBridge();
    if (bridge && typeof bridge.shareReceipt === 'function') {
      try {
        recalc(ui.model);
        draw(ui.canvas, ui.model, { scale: 2, css: true, mode: ui.kind });
        var tel = firstTel(ui.model);
        bridge.shareReceipt(pngBase64(), tel, text, name);
        toast(tel ? '문자 앱을 엽니다 · ' + name : '공유 화면을 엽니다 · ' + name);
        return;
      } catch (e) { /* 앱 다리가 안 되면 아래 웹 방식으로 */ }
    }

    /* 공유 시트가 없으면: 미리 만든 data URL로 바로 공유/저장 */
    if (!(navigator.share && navigator.canShare)) {
      if (ui.dataUrl) {
        clickDownload(ui.dataUrl, name);
        toast('공유 화면에서 문자·카카오톡을 고르거나 이미지로 저장하세요');
        return;
      }
      saveImage();
      return;
    }

    canvasBlob(function (blob) {
      var file = null;
      if (blob && window.File) {
        try { file = new File([blob], name, { type: 'image/png' }); } catch (e) { file = null; }
      }
      var canShareFiles = !!(file && navigator.canShare({ files: [file] }));
      if (canShareFiles) {
        navigator.share({ files: [file], title: name, text: text }).catch(function (err) {
          if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
          fallbackShare(blob, name);
        });
        return;
      }
      fallbackShare(blob, name);
    });
  }

  /* 공유 시트가 없는 환경(안드로이드 WebView 등) — 파일 저장 + 안내 */
  function fallbackShare(blob, name) {
    var href = blob ? URL.createObjectURL(blob) : ui.canvas.toDataURL('image/png');
    clickDownload(href, name);
    toast('이미지를 저장했습니다. 문자·카카오톡에서 사진을 붙여 보내세요.');
    setTimeout(function () { if (blob && href.indexOf('blob:') === 0) URL.revokeObjectURL(href); }, 30000);
  }

  window.SwgasInvoice = {
    SUPPLIER: SUPPLIER,
    SW_SUPPLIER: SW_SUPPLIER,
    SEONGWOO_INVOICE_CODES: SEONGWOO_INVOICE_CODES,
    isSeongwooInvoice: isSeongwooInvoice,
    supplierFor: supplierFor,
    PRICE: PRICE,
    KINDS: KINDS,
    buildModel: buildModel,
    recalc: recalc,
    draw: draw,
    money: money,
    num: num,
    cleanDate: cleanDate,
    cleanBillName: cleanBillName,
    todayISO: todayISO,
    serialFor: serialFor,
    itemsFromText: itemsFromText,
    fileName: fileName,
    summaryText: summaryText,
    firstTel: firstTel,
    defaultKind: defaultKind,
    open: openPanel,
    close: closePanel,
    isOpen: isOpen,
    kind: function () { return ui.kind; },
    setKind: function (k) { if (ui.built && ui.model) setKind(k); },
    current: function () { return ui.model; }
  };
})(window, document);
