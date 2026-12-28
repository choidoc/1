/* =====================================================================
   서원가스 현장체크 — 앱 로직
   데이터는 폰(localStorage)에 먼저 저장하고, 구글 시트(Apps Script)와
   연결되어 있으면 자동으로 올리고 내려받습니다.
   ===================================================================== */
(function () {
  'use strict';

  var KEY = 'swgas.v1';
  var PAGE = 25;
  var DUE_DAYS = 30;            // 이 일수가 지나면 '방문 추천'
  var VERSION = '1.4.56';

  /* 매달 거래처 68곳 고정 순서 — 2026-12-05 종이 검침표 사진(1000020954) 순서
     사진 왼쪽 열 1~34 → 오른쪽 열 35~65 → 삼공밥상·송림식당 맨 마지막 → 사진에 없는 물안두부 */
  var MONTHLY_ORDER = [
    '71', '69', '1', '2', '3', '76', '78', '68', '200', '33', '4', '46',
    '165', '173', '166', '167', '14', '47', '49', '199', '11', '50', '25', '109',
    '145', '9', '5', '29', '28', '128', '122', '106', '12', '6', '59', '60',
    '56', '57', '212', '168', '61', '164', '154', '188', '38', '66', '67', '35',
    '121', '37', '63', '64', '85', '211', '75', '27', '144', '127', '135', '108',
    '217', '42', '36', '48', '62', '210', '98', '224'
  ];
  var MONTHLY_RANK = {};
  MONTHLY_ORDER.forEach(function (code, i) { MONTHLY_RANK[code] = i + 1; });

  function monthlyRank(c) {
    var r = MONTHLY_RANK[String(c && c.code != null ? c.code : '')];
    return r == null ? MONTHLY_ORDER.length + 1 : r;
  }

  /* 공급처 — 시트 '거래처현황' R열(동원·횡성·성우), 2026-12-09 기준 31곳.
     Apps Script(Code.gs v1.3.2)가 supplier를 내려주면 그 값을 먼저 쓰고,
     시트가 아직 안 내려줄 때만 아래 표를 씁니다. 시트에서 공급처를 바꾸면
     이 표도 함께 고쳐 주세요. (Code.gs 배포 후에는 이 표를 지워도 됩니다) */
  var SUPPLIERS = ['동원', '횡성', '성우'];
  var SUP_CLASS = { '동원': 'dw', '횡성': 'hj', '성우': 'sw' };
  var SUPPLIER_BY_CODE = {
    '1': '동원', '2': '동원', '3': '동원', '4': '동원', '5': '동원', '6': '동원',
    '9': '동원', '11': '동원', '12': '동원', '14': '동원', '29': '동원', '109': '동원',
    '145': '동원',
    '36': '횡성', '42': '횡성', '48': '횡성', '75': '횡성', '78': '횡성', '199': '횡성',
    '210': '횡성',
    '49': '성우', '56': '성우', '127': '성우', '128': '성우', '135': '성우', '144': '성우',
    '164': '성우', '166': '성우', '167': '성우', '168': '성우', '217': '성우'
  };
  var SUP_FROM_SHEET = false;   // 시트가 공급처를 내려주기 시작하면 true (표 대신 시트가 기준)

  /* 🏷️ 대납 거래처 (v1.4.45, 2026-12-27 사용자 요청 · v1.4.56 2026-12-28 유병서(석화2리, 75) 추가) — 대납 = 공급처가 가스를 충전해 주면
     그 대금은 서원가스가 공급처에 지불하고, 사용료는 서원가스가 소비자에게 받는 거래.
     · 동원 — 공급처가 '동원'인 거래처 전부가 대납 (시트에서 동원 공급처가 늘면 자동으로 붙는다, 2026-12-27 기준 거래중지 원명옥을 뺀 12곳)
     · 성우 — 지정된 3곳만: 주식회사 에이이티피(128) · 김재훈(168) · 물안두부(224)
     · 횡성 — 지정된 3곳만: 고기나게(199) · 소잡는날(42) · 소소반(78)
     · 따로 지정 — 유병서(석화2리, 75) 대납 (2026-12-28 사용자 지시 "유병서 대납이야 수정해")
     공급처 배지 옆에 작은 '대납' 표시만 붙인다. 시트/장부 데이터는 바꾸지 않는다. */
  var DAENAP_CODES = [128, 168, 224, 42, 78, 199, 75];

  var state = {
    customers: [],
    checks: [],
    collections: [],
    outbox: [],
    meta: {
      url: '', token: '', lastSync: '', sort: 'route', sample: false, infoPending: {},
      plan: {},                // 🚚 날짜별 '오늘 일정' [YYYY-MM-DD]: [코드…]
      callsHandled: {},        // 📞 처리 표시한 전화 기록 (키 → 시각)
      callHidden: {},          // 📞 앱에서 지운(숨긴) 전화 기록 (키 → 지운 시각) — v1.4.28
      dueHidden: {},           // 🚚 '방문 추천'에서 이번 달 숨긴 거래처 (코드 → 'YYYY-MM', KST) — v1.4.32 · v1.4.36 방문 탭 추천과 공유
      accountText: '',         // 🧾 청구서·입금영수증 입금계좌 문구 (비어 있으면 계좌 줄·박스를 그리지 않음) — v1.4.43
      accountTextSw: ''        // 🏷️ 성우가스 명의 8곳 청구서 입금계좌 문구 (비어 있으면 계좌 박스·줄을 그리지 않음) — v1.4.56
    },
    calls: [],                 // 📞 전화 기록 (Code.gs 1.3.8 calls)
    callsAt: 0,
    callsErr: '',
    callFilter: 'all',         // all | missed | in
    callShowAll: false,
    tab: 'list',
    filter: 'all',
    q: '',
    shown: PAGE,
    txCache: {},
    checkCode: null,
    check: null,
    detailCode: null,
    stopCode: null,
    collectCode: null,
    collect: null,
    collectEdit: null,     // 수정 중인 수금 기록 (없으면 새 수금)
    colMap: {},            // 화면에 그린 수금 기록 참조 (키 → 고칠 값)
    colSeq: 0,
    visitDate: '',         // 방문 기록 탭에서 보고 있는 날짜 (YYYY-MM-DD)
    editRef: null,         // 수정 중인 체크 기록
    delRef: null,          // 삭제 확인 중인 체크 기록
    ckMap: {},             // 화면에 그린 체크 기록 참조 (키 → 기록)
    ckSeq: 0,
    unpaid: null,         // 📅 날짜별 거래 내역 시트 {code, range, kind, tx}
    insp: {},             // 📋 거래처코드 → 최근 안전점검일 (YYYY-MM-DD)
    inspCount: {},        // 📋 거래처코드 → 점검 횟수
    inspAt: 0,            // 점검 요약을 받아 온 시각 (ms)
    inspRows: [],         // 📋 시트 안전점검표 요약 목록 (inspectionSummary rows) — v1.4.27
    inspFull: null,       // 📋 getInspections&limit=100 전체 상세 캐시 {at, rows} — v1.4.27
    inspOpen: null,       // 📋 지금 열어 둔 안전점검표 기록 키
    inspMap: {},          // 📋 화면에 그린 안전점검표 기록 참조 (키 → 행)
    logFilter: 'all',     // 기록 탭 필터: all | check | collect | insp
    sug: null,            // 서버(visitSuggest)가 고른 추천
    sugCounts: {},
    sugAt: 0,
    sugServer: false,
    sugOpen: false,       // 방문 탭 추천 ‘더 보기’ 펼침
    infoCode: null,       // 🧾 사업자번호 시트에서 고치는 거래처
    photos: {},           // 📷 거래처코드 → 사진 목록
    photosAt: {},         // 사진 목록을 마지막으로 받아 온 시각 (ms)
    photosErr: {},        // 📷 거래처코드 → 사진 목록을 못 받았을 때 보여 줄 안내 (v1.4.26)
    photoImg: {},         // 📷 파일ID → dataURL (한 번 받은 사진은 다시 받지 않음)
    photoLoading: {},     // 지금 받고 있는 파일ID
    photoCode: null,      // 크게 보고 있는 사진의 거래처
    photoIdx: 0,
    photoTarget: null,    // 사진을 올릴 거래처
    photoShot: null       // 줄여 둔 사진 {dataUrl, kb, name}
  };


  /* ═══════════════ 도우미 · 상대 시간 ═══════════════ */

  function relTime(iso) {
    var t = iso ? new Date(iso).getTime() : 0;
    if (!t || isNaN(t)) return '';
    var m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return '방금';
    if (m < 60) return m + '분 전';
    var h = Math.round(m / 60);
    if (h < 24) return h + '시간 전';
    return Math.round(h / 24) + '일 전';
  }

  /* ═══════════════ 🚚 오늘 일정 (배달 계획) ═══════════════ */

  /* 오래된 날짜는 지운다 (7일 이전) */
  function purgePlan() {
    var plan = state.meta && state.meta.plan;
    if (!plan) return;
    var keep = addDaysISO(todayISO(), -7);
    Object.keys(plan).forEach(function (d) { if (d < keep || !Array.isArray(plan[d])) delete plan[d]; });
  }

  function planCodes() {
    var list = (state.meta.plan || {})[todayISO()];
    return Array.isArray(list) ? list.slice() : [];
  }

  function isPlanned(code) { return planCodes().indexOf(String(code)) >= 0; }

  function togglePlan(code) {
    code = String(code);
    var d = todayISO();
    var list = (state.meta.plan[d] || []).slice();
    var i = list.indexOf(code);
    var c = findCustomer(code);
    if (i >= 0) { list.splice(i, 1); toast((c ? c.name + ' — ' : '') + '오늘 일정에서 뺐습니다', 'ok'); }
    else { list.push(code); toast((c ? c.name + ' — ' : '') + '오늘 일정에 넣었습니다 🚚', 'ok'); }
    state.meta.plan[d] = list;
    save();
    renderChips(); renderList(); renderVisit(); renderDetailPlanBtn();
    if (state.detailCode && $('#detailSheet').classList.contains('open') && findCustomer(state.detailCode)) renderDetail(findCustomer(state.detailCode), null);
  }

  function movePlan(code, dir) {
    var list = planCodes();
    var i = list.indexOf(String(code));
    var j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    var t = list[i]; list[i] = list[j]; list[j] = t;
    state.meta.plan[todayISO()] = list;
    save(); renderChips(); renderVisit(); renderList();
  }

  function removePlan(code) {
    var list = planCodes().filter(function (x) { return x !== String(code); });
    state.meta.plan[todayISO()] = list;
    save(); renderChips(); renderVisit(); renderList();
    if (state.detailCode && $('#detailSheet').classList.contains('open') && findCustomer(state.detailCode)) renderDetail(findCustomer(state.detailCode), null);
  }

  /* 오늘 이 거래처 체크 기록 — 완료 표시에 씀 */
  function checkTodayOf(code) {
    var t = todayISO();
    return state.checks.filter(function (x) { return String(x.code) === String(code) && isoFromAny(x.date) === t; })[0] || null;
  }

  function renderPlan() {
    var box = $('#visitPlan');
    if (!box) return;
    var codes = planCodes().filter(function (code) { return !!findCustomer(code); });
    if (!codes.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var done = 0;
    var rows = '';
    codes.forEach(function (code, i) {
      var c = findCustomer(code);
      var ck = checkTodayOf(code);
      if (ck) done++;
      var unpaid = Number(c.unpaid || 0);
      var info = [];
      if (ck) info.push('체크 완료 ' + (ck.vessel ? ck.vessel : '') + (ck.meter !== '' && ck.meter != null ? ' · ' + fmtNum(ck.meter) : ''));
      else if (c.address) info.push(c.address);
      if (unpaid > 0) info.push('미수 ' + fmtNum(unpaid) + '원');
      var last = i === codes.length - 1, first = i === 0;
      rows += '<div class="plan-row' + (ck ? ' done' : '') + '" data-code="' + esc(code) + '">' +
        '<span class="plan-no">' + (ck ? '✓' : (i + 1)) + '</span>' +
        '<span class="plan-body">' +
          '<span class="plan-name">' + esc(c.name) + '</span>' +
          '<span class="plan-info">' + esc(info.join(' · ')) + '</span>' +
        '</span>' +
        '<span class="plan-acts">' +
          '<button type="button" class="plan-act" data-plan-up="' + esc(code) + '"' + (first ? ' disabled' : '') + ' aria-label="순서 올리기">↑</button>' +
          '<button type="button" class="plan-act" data-plan-down="' + esc(code) + '"' + (last ? ' disabled' : '') + ' aria-label="순서 내리기">↓</button>' +
          '<button type="button" class="plan-act x" data-plan-x="' + esc(code) + '" aria-label="빼기">✕</button>' +
        '</span></div>';
    });
    box.innerHTML =
      '<div class="plan-head">' +
        '<div><div class="plan-title">🚚 오늘 일정</div>' +
        '<div class="plan-sub">' + codes.length + '곳 · ' + done + '곳 완료' + (done === codes.length ? ' — 오늘 배달 끝 👍' : '') + '</div></div>' +
        '<button type="button" class="plan-clear" data-plan-clear="1">전체 비우기</button>' +
      '</div>' + rows;
  }

  function renderDetailPlanBtn() {
    var b = $('#detailPlan');
    if (!b || !state.detailCode) return;
    var on = isPlanned(state.detailCode);
    b.textContent = on ? '🚚 오늘 일정 — 빼기' : '🚚 오늘 일정에 넣기';
    b.className = 'btn' + (on ? ' plan-on' : '');
  }

  /* ═══════════════ 📞 전화 기록 (Code.gs 1.3.8 calls) ═══════════════ */

  /* 시트의 일시는 '2026-12-19 17:44:29' (nowDateTimeText, KST) 이거나
     'Sun Dec 20 2026 02:44:29 GMT+0900 (Korean Standard Time)' (String(Date)) 입니다.
     v1.4.31 — 시트 타임존(UTC)이 KST 문자열을 UTC 날짜로 읽어 두면 Code.gs 1.3.8 의
     String(row[0]) 이 그 순간을 스크립트 타임존(KST)으로 한 번 더 옮겨 '+9시간' 밀린
     Date.toString() 형태로 내려옵니다. 이 형태면 적힌 시각에서 9시간을 빼 원래
     시트에 적힌 한국시간으로 되돌립니다. (Code.gs 1.3.9 는 'YYYY-MM-DD HH:MM:SS'
     문자열을 그대로 내려주므로 첫 번째 형식으로 읽혀 9시간을 빼지 않습니다) */
  var CALL_MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  function parseCallTime(v) {
    var t = String(v || '').trim();
    if (!t) return null;
    var m = t.match(/^(\d{4})[-.\/](\d{1,2})[-.\/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
    if (/GMT\+0900|Korean Standard Time/i.test(t)) {
      var dm = t.match(/^(?:[A-Za-z]{3,4} )?([A-Za-z]{3}) (\d{1,2}) (\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?/);
      var mon = dm && CALL_MONTHS[dm[1].charAt(0).toUpperCase() + dm[1].slice(1).toLowerCase()];
      if (dm && mon !== undefined) {
        return new Date(Number(dm[3]), mon, Number(dm[2]), Number(dm[4]) - 9, Number(dm[5]), Number(dm[6] || 0));
      }
    }
    var d = new Date(t);
    return isNaN(d.getTime()) ? null : d;
  }

  function callType(x) {
    var t = String((x && x.type) || '');
    if (/부재|miss|거절|reject|보류|hold/i.test(t)) return 'missed';
    if (/발신|out|dial/i.test(t)) return 'out';
    return 'in';
  }

  var CALL_TYPE_KO = { in: '수신', missed: '부재중', out: '발신' };

  function callKey(x) { return String(x.time || '') + '|' + digits(x.number || '') || ''; }

  function callWhen(x) { return parseCallTime(x && x.time); }

  function callIso(x) {
    var d = callWhen(x);
    if (!d) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function callHm(x) {
    var d = callWhen(x);
    return d ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : '';
  }

  function tailPhone(v) {
    var d = digits(v);
    return d.length >= 8 ? d.slice(-8) : (d.length >= 7 ? d : '');
  }

  function customerByPhone(number) {
    var t = tailPhone(number);
    if (!t) return null;
    for (var i = 0; i < state.customers.length; i++) {
      var c = state.customers[i];
      if (!c.phone) continue;
      var parts = String(c.phone).split(/[\/,;]+/);
      for (var k = 0; k < parts.length; k++) {
        if (tailPhone(parts[k]) === t) return c;
      }
    }
    return null;
  }

  /* 서버가 거래처코드를 붙여 줬으면 그 거래처, 아니면 이 폰의 연락처로 찾는다 */
  function callCustomer(x) {
    if (!x) return null;
    if (x.code) { var c = findCustomer(x.code); if (c) return c; }
    return customerByPhone(x.number);
  }

  function callName(x) {
    var c = callCustomer(x);
    if (c) return c.name;
    if (x && x.customerName) return x.customerName;
    if (x && x.name && !/^\+?\d/.test(x.name)) return x.name;
    return x && x.number ? String(x.number) : '번호 없음';
  }

  function isHandledCall(x) { return !!(state.meta.callsHandled && state.meta.callsHandled[callKey(x)]); }

  /* 📞 v1.4.53 — 통화 기록에서 자동으로 빼는 번호 (2026-12-28 사장님 지시)
     고기나게(199 · 집) · 서원산장식당(11 · 부모님 댁) · 동원에너지 충전소 2곳 · 가스안전공사 · 성우가스 기사(010-8072-2800) · 070 인터넷전화 */
  var CALL_MUTE_CODES = { '199': 1, '11': 1 };
  var CALL_MUTE_NUMBERS = { '01048001341': 1, '01093013642': 1, '01059502349': 1, '01064171066': 1, '01050918712': 1, '01082086534': 1, '01080722800': 1 };
  var CALL_MUTE_NAME = /고기나게|서원산장|충전소|동원에너지|안전공사|성우가스/;
  function isMutedCall(x) {
    if (!x) return false;
    var code = String(x.code || '').trim();
    if (code && CALL_MUTE_CODES[code]) return true;
    var d = digits(x.number || '');
    if (d && CALL_MUTE_NUMBERS[d]) return true;
    /* 시트에서 앞자리 0이 빠진 070 번호(예: 7077381530)도 함께 거른다 */
    if (d && ((d.indexOf('070') === 0 && (d.length === 10 || d.length === 11)) || (d.indexOf('70') === 0 && d.length === 10))) return true;
    var nm = String(x.name || '') + ' ' + String(x.customerName || '');
    if (CALL_MUTE_NAME.test(nm)) return true;
    return false;
  }

  /* 앱에서 지운 전화 기록 — 시트에는 그대로 있고 이 폰에서만 숨깁니다.
     v1.4.53부터는 isMutedCall(자동 제외 규칙)에 걸리는 번호도 여기서 함께 숨김 처리해
     화면·배지·숫자(안 처리·오늘 통화) 모두에서 빠집니다. */
  function isHiddenCall(x) { return isMutedCall(x) || !!(state.meta.callHidden && state.meta.callHidden[callKey(x)]); }

  function pruneCallHidden() {
    if (!state.meta.callHidden || typeof state.meta.callHidden !== 'object') return;
    /* 60일 넘은 숨김 표시는 지운다 (전화 목록도 최근 것만 보여 줌) */
    var lim = Date.now() - 60 * 86400000;
    Object.keys(state.meta.callHidden).forEach(function (k) { if (Number(state.meta.callHidden[k]) < lim) delete state.meta.callHidden[k]; });
  }

  function refreshCallViews() {
    renderVisit(); renderList(); renderLog();
    if ($('#callSheet') && $('#callSheet').classList.contains('open')) renderCallList();
  }

  function deleteCall(x) {
    if (!x) return;
    var k = callKey(x);
    if (!state.meta.callHidden || typeof state.meta.callHidden !== 'object' || Array.isArray(state.meta.callHidden)) state.meta.callHidden = {};
    state.meta.callHidden[k] = Date.now();
    pruneCallHidden();
    save();
    refreshCallViews();
    toast('통화 기록을 지웠습니다', 'ok', {
      label: '되살리기',
      fn: function () {
        if (state.meta.callHidden) delete state.meta.callHidden[k];
        save();
        refreshCallViews();
        toast('통화 기록을 되살렸습니다', 'ok');
      }
    });
  }

  function toggleHandledCall(x) {
    var k = callKey(x);
    if (state.meta.callsHandled[k]) delete state.meta.callsHandled[k];
    else state.meta.callsHandled[k] = Date.now();
    /* 60일 넘은 표시는 지운다 */
    var lim = Date.now() - 60 * 86400000;
    Object.keys(state.meta.callsHandled).forEach(function (y) { if (Number(state.meta.callsHandled[y]) < lim) delete state.meta.callsHandled[y]; });
    save();
    renderVisit(); renderList();
    if ($('#callSheet').classList.contains('open')) renderCallList();
  }

  /* 아직 안 처리한 오늘의 전화 (수신·부재중만) */
  function unhandledCallsToday() {
    var t = todayISO();
    return state.calls.filter(function (x) { return callIso(x) === t && callType(x) !== 'out' && !isHandledCall(x) && !isHiddenCall(x); });
  }

  /* 카드 배지 — 최근 2일 안 전화 (부재중 우선) */
  function recentCallOf(code) {
    var lim = addDaysISO(todayISO(), -2);
    var hit = null;
    for (var i = 0; i < state.calls.length; i++) {
      var x = state.calls[i];
      if (isHiddenCall(x)) continue;
      var iso = callIso(x);
      if (!iso || iso < lim) continue;
      if (callType(x) === 'out') continue;
      var c = callCustomer(x);
      if (!c || String(c.code) !== String(code)) continue;
      if (!hit) { hit = x; continue; }
      if (callType(x) === 'missed' && callType(hit) !== 'missed') hit = x;
    }
    return hit;
  }

  function readCallsCache() {
    try { return JSON.parse(localStorage.getItem('swgas.calls.v1') || 'null'); } catch (e) { return null; }
  }

  function loadCalls(force) {
    if (!state.meta.url) return Promise.resolve();
    if (!force && state.callsAt && (Date.now() - state.callsAt) < 5 * 60 * 1000) return Promise.resolve();
    return apiGet('action=calls&limit=200').then(function (d) {
      if (d && d.ok && Array.isArray(d.calls)) {
        state.calls = d.calls;
        state.callsAt = Date.now();
        state.callsErr = '';
        try { localStorage.setItem('swgas.calls.v1', JSON.stringify({ at: state.callsAt, calls: d.calls })); } catch (e) {}
      } else {
        state.callsErr = /알 수 없는 요청/.test(String((d && d.error) || ''))
          ? '전화 기록은 시트 앱(Code.gs 1.3.8)을 배포해야 보입니다'
          : ('전화 기록을 받지 못했습니다' + (d && d.error ? ' (' + d.error + ')' : ''));
      }
      renderVisit(); renderList();
      if ($('#callSheet').classList.contains('open')) renderCallList();
    }).catch(function () {
      if (!state.calls.length) state.callsErr = '전화 기록을 받지 못했습니다 · 연결을 확인하세요';
    });
  }

  function callRowHTML(x, opts) {
    opts = opts || {};
    var c = callCustomer(x);
    var type = callType(x);
    var handled = isHandledCall(x);
    var tel = digits(x.number || (c && c.phone) || '');
    var note = String(x.note || '');
    return '<div class="call-row t-' + type + (handled ? ' handled' : '') + '" data-ckey="' + esc(callKey(x)) + '">' +
      '<button type="button" class="call-main" data-call-open="' + esc(callKey(x)) + '">' +
        '<span class="call-t">' + esc(callHm(x) || '—') + '</span>' +
        '<span class="call-b">' +
          '<span class="call-name"><span class="call-nm">' + esc(callName(x)) + '</span>' + (c ? '<span class="badge ' + (c.kind === '매달' ? 'monthly' : 'general') + '">' + esc(c.kind || '일반') + '</span>' : '<span class="badge call-new">장부에 없음</span>') + '</span>' +
          '<span class="call-sub"><span class="call-type">' + esc(CALL_TYPE_KO[type]) + '</span>' +
            (!c && x.number ? ' · ' + esc(x.number) : '') +
            (note ? ' · ' + esc(note) : '') + '</span>' +
        '</span>' +
      '</button>' +
      '<span class="call-acts">' +
        (tel ? '<a class="call-act tel" href="tel:' + esc(tel) + '" aria-label="전화 걸기">📞</a>' : '') +
        (c && !opts.noCheck ? '<button type="button" class="call-act" data-call-check="' + esc(c.code) + '" aria-label="체크 기록">✓</button>' : '') +
        '<button type="button" class="call-act ok' + (handled ? ' on' : '') + '" data-call-ok="' + esc(callKey(x)) + '" aria-label="처리 표시">' + (handled ? '✓' : '○') + '</button>' +
        '<button type="button" class="call-act del" data-call-del="' + esc(callKey(x)) + '" aria-label="통화 기록 삭제">✕</button>' +
      '</span></div>';
  }

  function findCallByKey(k) {
    for (var i = 0; i < state.calls.length; i++) if (callKey(state.calls[i]) === k) return state.calls[i];
    return null;
  }

  /* 방문 탭 위쪽 — 📞 통화 기록 (v1.4.38 전에는 '오늘 전화 온 곳') */
  function renderVisitCalls() {
    var box = $('#visitCalls');
    if (!box) return;
    var t = todayISO();
    var today = state.calls.filter(function (x) { return callIso(x) === t && !isHiddenCall(x); });
    if (!today.length && !state.callsErr) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    var show = state.callShowAll ? today : today.slice(0, 5);
    var left = unhandledCallsToday().length;
    var html = '<div class="calls-head">' +
      '<div><div class="calls-title">📞 통화 기록 <span class="calls-n">' + today.length + '</span></div>' +
      '<div class="calls-sub">' + (left ? '아직 안 처리한 전화 <b class="w-hot">' + left + '건</b>' : (today.length ? '모두 처리했습니다' : '')) + '</div></div>' +
      '<button type="button" class="calls-more" data-calls-open="1">전체 보기 ›</button></div>';
    if (state.callsErr && !today.length) {
      html += '<div class="calls-empty">' + esc(state.callsErr) + '</div>';
    } else {
      show.forEach(function (x) { html += callRowHTML(x); });
      if (today.length > 5) {
        html += '<button type="button" class="calls-more all" data-calls-toggle="1">' +
          (state.callShowAll ? '접기' : '나머지 ' + (today.length - 5) + '건 보기') + '</button>';
      }
    }
    box.innerHTML = html;
  }

  /* 전화 기록 전체 시트 */
  function openCalls() {
    state.callShowAll = true;
    renderVisitCalls();
    renderCallList();
    openSheet('#callSheet');
    loadCalls(true);
  }

  function renderCallList() {
    var box = $('#callBody');
    if (!box) return;
    var f = state.callFilter;
    var lim = addDaysISO(todayISO(), -14);
    var recent = state.calls.filter(function (x) {
      var iso = callIso(x);
      return !!iso && iso >= lim && !isHiddenCall(x);
    });
    var rows = recent.filter(function (x) {
      var ty = callType(x);
      if (f === 'missed') return ty === 'missed';
      if (f === 'in') return ty === 'in';
      if (f === 'todo') return ty !== 'out' && !isHandledCall(x);
      return true;
    });
    var todo = recent.filter(function (x) { return callType(x) !== 'out' && !isHandledCall(x); }).length;
    $('#callSub').textContent = '최근 14일 · ' + recent.length + '건' + (todo ? ' · 안 처리 ' + todo + '건' : '');
    var html = '<div class="up-chips sm call-chips">' +
      upChip('data-cfilter', 'all', '전체', f === 'all') +
      upChip('data-cfilter', 'todo', '안 처리 ' + (todo || ''), f === 'todo') +
      upChip('data-cfilter', 'missed', '부재중', f === 'missed') +
      upChip('data-cfilter', 'in', '수신', f === 'in') +
      '</div>';
    if (state.callsErr) html += '<div class="calls-empty">' + esc(state.callsErr) + '</div>';
    if (!rows.length) {
      html += '<div class="loading-line">' + (state.callsErr ? '' : '이 기간에 전화 기록이 없습니다') + '</div>';
    } else {
      var g = {};
      rows.forEach(function (x) { var iso = callIso(x); (g[iso] = g[iso] || []).push(x); });
      Object.keys(g).sort().reverse().forEach(function (iso) {
        var d = daysSince(iso);
        var label = iso === todayISO() ? '오늘' : (d === 1 ? '어제' : fmtDateFull(iso) + ' (' + weekdayKo(iso) + ')');
        html += '<div class="call-day"><div class="call-day-t">' + esc(label) + '<span class="line"></span><span>' + g[iso].length + '건</span></div>';
        g[iso].forEach(function (x) { html += callRowHTML(x); });
        html += '</div>';
      });
    }
    html += '<div class="up-note">전화 기록은 MacroDroid 등으로 시트 ‘통화기록’에 자동으로 쌓입니다 · ○ 를 누르면 처리 표시</div>';
    box.innerHTML = html;
  }

  /* 전화 기록에서 거래처를 눌렀을 때 */
  function onCallOpen(k) {
    var x = findCallByKey(k);
    if (!x) return;
    var c = callCustomer(x);
    if (c) { closeSheet('#callSheet'); setTimeout(function () { openDetail(c.code); }, 160); }
    else if (x.number) { if (confirm(callName(x) + ' 님께 전화를 걸까요?\n' + x.number)) location.href = 'tel:' + digits(x.number); }
  }

  /* ------------------------------ 저장소 ------------------------------ */

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      state.customers = visibleCustomers(d.customers || []);
      state.checks = sortChecksDesc((d.checks || []).map(normalizeCheck));
      state.collections = d.collections || [];
      state.outbox = d.outbox || [];
      state.meta = Object.assign(state.meta, d.meta || {});
      state.meta.token = state.meta.token == null ? '' : String(state.meta.token);
      state.meta.accountText = state.meta.accountText == null ? '' : String(state.meta.accountText);
      state.meta.accountTextSw = state.meta.accountTextSw == null ? '' : String(state.meta.accountTextSw);
      if (!state.meta.infoPending) state.meta.infoPending = {};
      if (!state.meta.plan || typeof state.meta.plan !== 'object' || Array.isArray(state.meta.plan)) state.meta.plan = {};
      if (!state.meta.callsHandled || typeof state.meta.callsHandled !== 'object' || Array.isArray(state.meta.callsHandled)) state.meta.callsHandled = {};
      if (!state.meta.callHidden || typeof state.meta.callHidden !== 'object' || Array.isArray(state.meta.callHidden)) state.meta.callHidden = {};
      if (!state.meta.dueHidden || typeof state.meta.dueHidden !== 'object' || Array.isArray(state.meta.dueHidden)) state.meta.dueHidden = {};
      pruneDueHidden();
      if (!Array.isArray(state.collections)) state.collections = [];
      purgePlan();
      var cc = readCallsCache();
      if (cc) { state.calls = cc.calls || []; state.callsAt = cc.at || 0; }
      state.insp = (d.meta && d.meta.insp) || {};
      state.inspCount = (d.meta && d.meta.inspCount) || {};
      state.inspAt = (d.meta && d.meta.inspAt) || 0;
      var ic = readInspCache();
      if (ic && ic.rows) state.inspRows = ic.rows.map(normalizeInspSummary).filter(function (r) { return r.code || r.name; });
      return true;
    } catch (e) { return false; }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        v: 1,
        customers: state.customers,
        checks: state.checks.slice(0, 1200).map(function (c) {
          if (!c.__ck) return c;
          var copy = Object.assign({}, c);
          delete copy.__ck;
          return copy;
        }),
        collections: state.collections.slice(0, 400),
        outbox: state.outbox,
        meta: Object.assign({}, state.meta, { insp: state.insp, inspCount: state.inspCount, inspAt: state.inspAt })
      }));
    } catch (e) {
      toast('저장 공간이 부족합니다', 'err');
    }
  }

  /* ------------------------------ 도우미 ------------------------------ */

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escBr(s) { return esc(s).replace(/\n/g, '<br>'); }

  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·.,()\-]/g, ''); }

  function digits(s) { return String(s || '').replace(/[^0-9]/g, ''); }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function pad(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  /* 시트의 날짜 칸이 서식 없이 저장되면 46361 같은 엑셀 일련번호로 내려옵니다.
     그런 값도 2026-12-05처럼 풀어 읽습니다. */
  function fromExcelSerial(n) {
    if (!isFinite(n) || n < 20000 || n > 80000) return null;
    var d = new Date(Math.round((n - 25569) * 86400000));
    if (isNaN(d.getTime())) return null;
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  function parseDate(s) {
    if (s === null || s === undefined || s === '') return null;
    var t = String(s).trim();
    if (/^\d{5}$/.test(t)) return fromExcelSerial(Number(t));
    var m = t.match(/(\d{4})[-.\/]\s?(\d{1,2})[-.\/]\s?(\d{1,2})/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  /* 어떤 형태로 와도 날짜별로 묶을 수 있게 YYYY-MM-DD로 맞춥니다 */
  function isoFromAny(s) {
    var d = parseDate(s);
    if (d) return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return String(s == null ? '' : s).trim();
  }

  /* 최근 날짜가 위로 오도록 정렬 (같은 날짜는 들어온 순서 유지) */
  function sortChecksDesc(list) {
    return (list || []).map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) {
      var da = parseDate(a.c.date), db = parseDate(b.c.date);
      var ta = da ? da.getTime() : -Infinity, tb = db ? db.getTime() : -Infinity;
      if (ta !== tb) return tb - ta;
      return a.i - b.i;
    }).map(function (x) { return x.c; });
  }

  function daysSince(s) {
    var d = parseDate(s);
    if (!d) return null;
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((t - d) / 86400000);
  }

  function fmtDateShort(s) {
    var d = parseDate(s);
    if (!d) return '—';
    return (d.getFullYear() % 100) + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
  }

  function fmtDateKo(s) {
    var d = parseDate(s);
    if (!d) return '—';
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }

  /* '11/30' — 말일 검침 날짜를 짧게 */
  function fmtMonthDay(s) {
    var d = parseDate(s);
    if (!d) return '';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function fmtNum(n) {
    if (n === '' || n == null || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('ko-KR');
  }

  /* 압력 구분(단가기준) — 저압 0.4810 · 준저압 0.3978 (m³ ÷ 계수 = kg) */
  function pressureInfo(c) {
    var b = String((c && c.priceBasis) || '');
    if (b.indexOf('준저압') >= 0) return { name: '준저압', factor: 0.3978 };
    if (b.indexOf('저압') >= 0) return { name: '저압', factor: 0.4810 };
    return null;
  }
  function fmtKg(qty, c) {
    var p = pressureInfo(c);
    if (!p || qty === '' || qty == null || isNaN(Number(qty))) return '';
    return (Number(qty) / p.factor).toFixed(2) + ' kg (' + p.name + ')';
  }

  function fmtMoney(n) {
    var v = Number(n);
    if (!v) return '0';
    if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (v >= 10000) return Math.round(v / 10000).toLocaleString('ko-KR') + '만';
    return v.toLocaleString('ko-KR');
  }

  /* 마지막 방문일 — 실제 체크한 날(최근체크일)과 V020 검침일 중 실제 날짜.
     V020 최근검침일은 월말 정산 관례로 그 달 말일(예 12-31)로 적히므로 (v1.4.48)
       1) 아직 오지 않은 날이면 버린다 (말일은 실제 방문일이 아니다)
       2) 같은 달에 최근체크일 <= 최근검침일이면 검침일은 말일 정산일 → 실제 체크일을 쓴다
          (월말이 지난 뒤에도 실제 날짜가 유지된다)
       3) 둘 다 없으면 이 거래처의 체크 기록 중 오늘 이하 가장 최근 날짜 */
  function lastVisit(c) {
    var today = todayISO();
    var a = parseDate(c.lastCheck) ? isoFromAny(c.lastCheck) : '';
    var b = parseDate(c.lastReadingDate) ? isoFromAny(c.lastReadingDate) : '';
    if (b && b > today) b = '';
    if (a && b && a <= b && a.slice(0, 7) === b.slice(0, 7)) b = '';
    if (a && b) return a >= b ? { date: a, source: 'check' } : { date: b, source: 'reading' };
    if (a) return { date: a, source: 'check' };
    if (b) return { date: b, source: 'reading' };
    var best = '';
    (state.checks || []).forEach(function (x) {
      if (!x || String(x.code) !== String(c.code)) return;
      if (!parseDate(x.date)) return;
      var d = isoFromAny(x.date);
      if (d && d <= today && d > best) best = d;
    });
    if (best) return { date: best, source: 'check' };
    return { date: '', source: '' };
  }

  /* 상세 '최근 검침' 날짜 — V020 검침일이 그 달 말일 정산일로 적혀 있으면 실제 체크한 날 (v1.4.48) */
  function readingDateOf(c) {
    var rd = parseDate(c.lastReadingDate) ? isoFromAny(c.lastReadingDate) : '';
    var ck = parseDate(c.lastCheck) ? isoFromAny(c.lastCheck) : '';
    if (ck && rd && ck <= rd && ck.slice(0, 7) === rd.slice(0, 7)) return ck;
    return rd || ck || '';
  }

  function isStopped(c) { return String(c.note || '').indexOf('거래중지') >= 0; }

  /* 거래처의 공급처 — 시트 값이 있으면 시트 것, 없으면 위 표 */
  function supplierOf(c) {
    if (!c) return '';
    if (c.supplier) return String(c.supplier);
    if (SUP_FROM_SHEET) return '';
    return SUPPLIER_BY_CODE[String(c.code != null ? c.code : '')] || '';
  }

  /* 🏷️ 대납 거래처인지 — 공급처가 '동원'이면 전부 대납, 성우·횡성 지정 6곳과 유병서(석화2리, 75)까지 위 DAENAP_CODES 7곳만 대납.
     (거래중지 거래처는 목록·검색에 나오지 않으므로 따로 빼지 않는다) */
  function isDaenap(c) {
    if (!c) return false;
    if (supplierOf(c) === '동원') return true;
    return DAENAP_CODES.indexOf(Number(c.code)) >= 0;
  }

  function supBadge(c) {
    var s = supplierOf(c);
    if (!s) return '';
    var cls = SUP_CLASS[s];
    return '<span class="badge sup' + (cls ? ' ' + cls : '') + '">' + esc(s) + '</span>' +
      (isDaenap(c) ? '<span class="badge daenap">대납</span>' : '');
  }

  /* 🧾 전자세금계산서 발행 대상 배지 */
  function taxBadge(c) {
    if (!c || !c.taxInvoice) return '';
    return '<span class="badge tax">🧾 세금계산서</span>';
  }

  /* 📋 안전점검 — 마지막 점검일(없으면 '')과 횟수 */
  function inspOf(c) {
    var code = String((c && c.code) != null ? c.code : '');
    return {
      date: state.insp[code] || '',
      count: Number(state.inspCount[code] || 0)
    };
  }

  function inspBadge(c) {
    var i = inspOf(c);
    if (!i.date) return '';
    return '<span class="badge insp">📋 ' + esc(fmtDateShort(i.date)) + ' 점검</span>';
  }

  /* 📞 최근(2일) 안 받은/받은 전화 배지 — 처리 표시하면 사라집니다 */
  function callBadge(c) {
    if (typeof recentCallOf !== 'function') return '';
    var x = recentCallOf(c.code);
    if (!x || isHandledCall(x)) return '';
    var miss = callType(x) === 'missed';
    return '<span class="badge call' + (miss ? ' miss' : '') + '">📞 ' + esc(callHm(x)) + (miss ? ' 부재중' : '') + '</span>';
  }

  function bizNoText(v) {
    var s = String(v == null ? '' : v).trim();
    var d = s.replace(/[^0-9]/g, '');
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5);
    return s;
  }

  /* 거래중지 거래처는 목록·검색·음성 매칭·통계 어디에도 띄우지 않습니다 (시트에 기록만 남김) */
  function visibleCustomers(list) {
    return (list || []).filter(function (c) { return !isStopped(c); });
  }

  /* 자동 생성된 메모("거래처명 ○○|●● 100 [5391] ")는 이름·용기·계량기를 떼고 사람이 쓴 부분만 보여 줍니다 */
  function memoText(memo, name) {
    var m = cleanMemo(memo, name);
    var n = String(name || '').trim();
    if (m && !/\s/.test(m) && n && (n.indexOf(m) >= 0 || m.indexOf(n) >= 0)) m = '';
    return m;
  }

  /* 수정 시트에 채울 사람이 쓴 메모만 남깁니다. Code.gs 의 cleanMemoText 와 같은 규칙입니다. */
  function cleanMemo(raw, name) {
    var m = String(raw || '').trim();
    if (!m) return '';
    var n = String(name || '').trim();
    var base = n.split('(')[0].trim();
    [n, base].forEach(function (p) {
      if (p && m.indexOf(p) === 0) m = m.slice(p.length).trim();
    });
    m = m.replace(/^[○●|]+\s*\d*\s*%?\s*~?\s*/, '').trim();
    m = m.replace(/^\[[^\]]*\]\s*/, '').trim();
    m = m.replace(/[○●|]+\s*\d*\s*%?\s*~?\s*(\[[^\]]*\])?\s*$/, '').trim();
    m = m.replace(/\[[^\]]*\]\s*$/, '').trim();
    return m;
  }

  /* 메모에 적힌 '선입금 58,000원'은 체크 카드에서 따로 눈에 띄게 보여 줍니다 */
  function payAmount(memo) {
    var m = String(memo || '').match(/선입금\s*([\d,]+)\s*원/);
    return m ? m[1] : '';
  }

  /* 기록·방문 탭 메모 안의 '선입금 58,000원'만 색을 입혀 보여 줍니다 */
  function hlPay(text) {
    return esc(text).replace(/선입금\s*[\d,]+\s*원/g, function (s) { return '<b class="pay">' + s + '</b>'; });
  }

  /* 화면에 그린 체크 기록을 다시 찾을 수 있게 붙이는 임시 키 */
  function ckRef(x) {
    if (!x.__ck) { state.ckSeq += 1; x.__ck = 'k' + state.ckSeq; }
    state.ckMap[x.__ck] = x;
    return x.__ck;
  }

  function ckByKey(k) { return k ? state.ckMap[k] || null : null; }

  function checkActs(x) {
    // 삭제 버튼은 화면에서 뺐습니다(수정만 남김). deleteCheck 는 Apps Script 쪽에 그대로 있습니다.
    return '<span class="ck-acts">' +
      '<button class="ck-act" type="button" data-ck-edit="' + esc(ckRef(x)) + '" aria-label="이 체크 기록 수정">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="m14 6 4 4"/></svg>수정</button>' +
      '</span>';
  }

  function dueInfo(c) {
    var lv = lastVisit(c);
    var days = daysSince(lv.date);
    if (days === null) return { days: null, cls: 'none', text: '기록 없음', date: '', source: '' };
    if (days < 0) days = 0;        /* v1.4.48 — 미래 날짜가 와도 음수(D+-)를 보이지 않는다 */
    var text = 'D+' + days;
    if (days <= 7) return { days: days, cls: 'fresh', text: text, date: lv.date, source: lv.source };
    if (days <= DUE_DAYS) return { days: days, cls: 'mid', text: text, date: lv.date, source: lv.source };
    return { days: days, cls: 'late', text: text, date: lv.date, source: lv.source };
  }

  /* 🚚 v1.4.33 — 최근잔량 숫자(0~100). 비어 있으면 null (0%는 숫자로 본다) */
  function levelNum(c) {
    if (!c || c.level === '' || c.level == null) return null;
    var n = Number(String(c.level).replace(/[^0-9.\-]/g, ''));
    return isNaN(n) ? null : n;
  }

  /* 🚚 v1.4.34 — '방문 추천' 두 그룹:
     위(용기 교체) = 공급처가 없는 거래처 + 145(처가집수타불짬뽕, 공급처가 있어도 용기를 놓고 있음)
     아래(탱크) = 공급처(동원·횡성·성우)가 표시된 거래처(145 제외) — 방문 일수만 본다 */
  var DUE_CYLINDER_ALWAYS = { '145': true };

  function isDueCylinder(c) {
    if (!c) return false;
    if (DUE_CYLINDER_ALWAYS[String(c.code != null ? c.code : '')]) return true;
    return supplierOf(c) === '';
  }

  /* 🚚 v1.4.33 — 용기 교체 그룹 정렬: 잔량 적은 순 → 같은 잔량은 오래된 순,
     잔량 없는 곳은 그 뒤에 오래된 순 → 이름 순 (방문 기록 없는 곳은 맨 뒤) */
  function dueCylinderSort(a, b) {
    var la = levelNum(a), lb = levelNum(b);
    if (la !== null && lb !== null) {
      if (la !== lb) return la - lb;
    } else if (la !== null) {
      return -1;
    } else if (lb !== null) {
      return 1;
    }
    var da = dueInfo(a).days, db = dueInfo(b).days;
    if (da === null && db === null) return String(a.name).localeCompare(String(b.name), 'ko');
    if (da === null) return 1;
    if (db === null) return -1;
    if (da !== db) return db - da;
    return String(a.name).localeCompare(String(b.name), 'ko');
  }

  /* 🚚 v1.4.34 — 탱크(공급처) 그룹 정렬: 잔량과 무관하게 방문 경과일 오래된 순 → 이름 순 */
  function dueTankSort(a, b) {
    var da = dueInfo(a).days, db = dueInfo(b).days;
    if (da === null && db === null) return String(a.name).localeCompare(String(b.name), 'ko');
    if (da === null) return 1;
    if (db === null) return -1;
    if (da !== db) return db - da;
    return String(a.name).localeCompare(String(b.name), 'ko');
  }

  /* 🚚 v1.4.34 — '방문 추천' 전체 정렬: 용기 교체 그룹 위 → 탱크 그룹 아래 */
  function dueRecommendSort(a, b) {
    var ca = isDueCylinder(a) ? 0 : 1, cb = isDueCylinder(b) ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return ca === 0 ? dueCylinderSort(a, b) : dueTankSort(a, b);
  }

  /* 🚚 v1.4.32 — '방문 추천' 이번 달 숨김 (스와이프 삭제)
     숨긴 달을 'YYYY-MM'으로 저장해 두고, 달이 바뀌면(매달 1일) 지난달 키가 자동으로 지워져 다시 보입니다.
     한국시간(Asia/Seoul, UTC+9) 기준으로 계산해 폰·서버 시간대가 달라도 자정 경계가 어긋나지 않게 합니다. */
  function currentMonthKey(date) {
    var d = date instanceof Date ? date : new Date();
    var kst = new Date(d.getTime() + 9 * 3600000);   /* KST는 고정 UTC+9 (서머타임 없음) */
    return kst.getUTCFullYear() + '-' + pad(kst.getUTCMonth() + 1);
  }

  function isDueHidden(code) {
    var h = state.meta && state.meta.dueHidden;
    if (!h || typeof h !== 'object') return false;
    return h[String(code)] === currentMonthKey();
  }

  function pruneDueHidden() {
    var h = state.meta && state.meta.dueHidden;
    if (!h || typeof h !== 'object' || Array.isArray(h)) return;
    var cur = currentMonthKey();
    Object.keys(h).forEach(function (k) { if (h[k] !== cur) delete h[k]; });
  }

  /* v1.4.36 — 방문 탭 '방문 추천' 목록(renderSuggest)도 같은 dueHidden 을 쓰므로 함께 다시 그린다 */
  function refreshDueViews() { renderChips(); renderList(); renderSuggest(); }

  function restoreAllDueHidden() {
    var h = state.meta && state.meta.dueHidden;
    if (!h || typeof h !== 'object') return;
    var cur = currentMonthKey();
    Object.keys(h).forEach(function (k) { if (h[k] === cur) delete h[k]; });
    save();
    refreshDueViews();
    toast('이번 달 숨긴 방문 추천을 모두 되살렸습니다', 'ok');
  }

  function hideDueCustomer(code) {
    var key = String(code);
    if (!state.meta.dueHidden || typeof state.meta.dueHidden !== 'object' || Array.isArray(state.meta.dueHidden)) state.meta.dueHidden = {};
    var prev = state.meta.dueHidden[key];
    state.meta.dueHidden[key] = currentMonthKey();
    pruneDueHidden();
    save();
    refreshDueViews();
    toast('이번 달 방문 추천에서 숨겼습니다', 'ok', {
      label: '되살리기',
      fn: function () {
        if (state.meta.dueHidden) {
          if (prev === currentMonthKey()) state.meta.dueHidden[key] = prev;
          else delete state.meta.dueHidden[key];
        }
        pruneDueHidden();
        save();
        refreshDueViews();
        toast('방문 추천에 다시 보였습니다', 'ok');
      }
    });
  }

  /* 카드 좌우 스와이프 제스처 — 터치(touch*)와 마우스(mouse*)를 함께 받는다.
     첫 이동 방향이 세로면 스크롤에 양보하고, 수평으로 확실히 움직일 때만 슬라이드 모드로 들어간다.
     스와이프 직후 들어오는 click 은 막아서 상세 화면이 열리지 않게 한다. */
  var sw = null;
  var swipeSuppressClickUntil = 0;
  var swipeLastTouchAt = 0;

  function swipeStart(el, x, y, touch) {
    /* v1.4.36 — 거래처 탭 방문 추천(.due-swipe-wrap/.card-due)과 방문 탭 방문 추천(.sug-swipe-wrap/.sug-item) 모두 같은 스와이프 로직 */
    var wrap = el && el.closest ? el.closest('.due-swipe-wrap, .sug-swipe-wrap') : null;
    if (!wrap || !wrap.parentNode) return;
    var card = wrap.querySelector('.card-due, .sug-item');
    if (!card) return;
    if (sw && sw.wrap !== wrap) swipeReset(sw);
    sw = { wrap: wrap, card: card, code: wrap.getAttribute('data-code'), x0: x, y0: y, dx: 0, w: wrap.getBoundingClientRect().width || 320, dir: null, touch: !!touch, moved: false };
  }

  function swipeMove(x, y, ev) {
    if (!sw) return false;
    var dx = x - sw.x0, dy = y - sw.y0;
    if (!sw.dir) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return false;
      /* 세로로 더 많이 움직이면 스크롤에 양보 */
      if (Math.abs(dy) > Math.abs(dx)) { sw = null; return false; }
      /* 수평으로 확실히 움직였을 때만 슬라이드 시작 */
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        sw.dir = dx < 0 ? 'left' : 'right';
        sw.wrap.classList.add('swiping');
        sw.card.style.transition = 'none';
      } else {
        return false;
      }
    }
    sw.moved = true;
    sw.dx = dx;
    var lim = sw.w + 24;
    var tx = Math.max(-lim, Math.min(lim, dx));
    sw.card.style.transform = 'translateX(' + tx + 'px)';
    sw.wrap.classList.toggle('swipe-left', dx < 0);
    sw.wrap.classList.toggle('swipe-right', dx > 0);
    if (ev && ev.cancelable) ev.preventDefault();
    return true;
  }

  function swipeReset(s) {
    if (!s) return;
    s.wrap.classList.remove('swiping', 'swipe-left', 'swipe-right');
    s.card.style.transition = 'transform .18s ease';
    s.card.style.transform = '';
    setTimeout(function () {
      if (!s.wrap.classList.contains('swiping')) s.card.style.transition = '';
    }, 220);
  }

  function swipeEnd() {
    if (!sw) return;
    var s = sw;
    sw = null;
    if (!s.dir) return;
    /* 스와이프였으면 바로 뒤의 click(상세 열기)을 막는다 */
    swipeSuppressClickUntil = Date.now() + 500;
    if (!s.moved) { swipeReset(s); return; }
    var th = Math.min(110, s.w * 0.35);
    if (Math.abs(s.dx) >= th) {
      var outX = (s.dx < 0 ? -1 : 1) * (s.w + 40);
      s.card.style.transition = 'transform .18s ease';
      s.card.style.transform = 'translateX(' + outX + 'px)';
      setTimeout(function () { hideDueCustomer(s.code); }, 190);
    } else {
      swipeReset(s);
    }
  }

  function swipeCancel() {
    if (!sw) return;
    var s = sw;
    sw = null;
    if (s.dir) {
      swipeSuppressClickUntil = Date.now() + 500;
      swipeReset(s);
    }
  }

  function dueSwipeClickGuard() {
    if (swipeSuppressClickUntil && Date.now() < swipeSuppressClickUntil) {
      swipeSuppressClickUntil = 0;
      return true;
    }
    return false;
  }

  function bindDueSwipe() {
    var list = $('#list');
    if (!list) return;
    /* 터치 */
    list.addEventListener('touchstart', function (e) {
      if (state.filter !== 'due' || e.touches.length !== 1) return;
      swipeLastTouchAt = Date.now();
      swipeStart(e.target, e.touches[0].clientX, e.touches[0].clientY, true);
    }, { passive: true });
    list.addEventListener('touchmove', function (e) {
      if (!sw || !sw.touch) return;
      if (e.touches.length !== 1) { swipeCancel(); return; }
      swipeMove(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });
    list.addEventListener('touchend', function () { if (sw && sw.touch) swipeEnd(); }, { passive: true });
    list.addEventListener('touchcancel', function () { if (sw && sw.touch) swipeCancel(); }, { passive: true });
    /* 마우스 (데스크톱·테스트) — 터치 직후 따라오는 가짜 마우스 이벤트는 무시 */
    list.addEventListener('mousedown', function (e) {
      if (state.filter !== 'due' || e.button !== 0) return;
      if (Date.now() - swipeLastTouchAt < 800) return;
      swipeStart(e.target, e.clientX, e.clientY, false);
      if (sw) e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!sw || sw.touch) return;
      swipeMove(e.clientX, e.clientY, e);
    });
    document.addEventListener('mouseup', function () {
      if (sw && !sw.touch) swipeEnd();
    });

    /* 🗓️ v1.4.36 — 방문 탭 '방문 추천' 행 스와이프 삭제 (거래처 탭 방문 추천과 dueHidden·되살리기 토스트 공유) */
    var sug = $('#visitSuggest');
    if (!sug) return;
    sug.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      swipeLastTouchAt = Date.now();
      swipeStart(e.target, e.touches[0].clientX, e.touches[0].clientY, true);
    }, { passive: true });
    sug.addEventListener('touchmove', function (e) {
      if (!sw || !sw.touch) return;
      if (e.touches.length !== 1) { swipeCancel(); return; }
      swipeMove(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });
    sug.addEventListener('touchend', function () { if (sw && sw.touch) swipeEnd(); }, { passive: true });
    sug.addEventListener('touchcancel', function () { if (sw && sw.touch) swipeCancel(); }, { passive: true });
    sug.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      if (Date.now() - swipeLastTouchAt < 800) return;
      swipeStart(e.target, e.clientX, e.clientY, false);
      if (sw) e.preventDefault();
    });
  }

  function meterOf(c) {
    var lv = lastVisit(c);
    if (lv.source === 'reading' && c.lastReading !== '' && c.lastReading != null) return c.lastReading;
    if (c.lastMeter !== '' && c.lastMeter != null) return c.lastMeter;
    if (c.lastReading !== '' && c.lastReading != null) return c.lastReading;
    return '';
  }

  function vesselText(c) {
    if (c.vessel) return c.vessel;
    return '';
  }

  /* 용기 상태 문자열 파싱: "○○|●● 100" */
  function parseVessel(s) {
    var out = { left: { state: 'O', count: 2 }, right: { state: 'X', count: 2 }, size: '' };
    if (!s) return out;
    var m = String(s).match(/^\s*([○●]*)\s*\|\s*([○●]*)\s*(\d{1,3})?\s*$/);
    if (!m) {
      var only = String(s).match(/(\d{1,3})\s*$/);
      if (only) out.size = only[1];
      return out;
    }
    if (m[1]) { out.left.count = m[1].length; out.left.state = m[1][0] === '○' ? 'O' : 'X'; }
    else out.left.count = 0;
    if (m[2]) { out.right.count = m[2].length; out.right.state = m[2][0] === '○' ? 'O' : 'X'; }
    else out.right.count = 0;
    if (m[3]) out.size = m[3];
    return out;
  }

  function vesselChars(side) {
    if (!side.count) return '';
    return (side.state === 'O' ? '○' : '●').repeat(Math.min(side.count, 4));
  }

  function buildVessel(v) {
    var l = vesselChars(v.left), r = vesselChars(v.right);
    var s = (l || r) ? (l + '|' + r) : '';
    if (v.size) s = (s ? s + ' ' : '') + v.size;
    return s.trim();
  }

  function weekdayKo(s) {
    var d = parseDate(s) || new Date();
    return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
  }

  /* ------------------------------ 검색/정렬 ------------------------------ */

  function matches(c) {
    if (!state.q) return true;
    var q = norm(state.q);
    var cd = norm(String(c.code == null ? '' : c.code));
    if (cd && cd === q) return true;
    var hay = [c.name, c.address, c.contactNote, c.rawName, c.note, digits(c.phone)].join(' ');
    if (digits(state.q).length >= 3 && digits(c.phone).indexOf(digits(state.q)) >= 0) return true;
    return norm(hay).indexOf(q) >= 0;
  }

  function passesFilter(c) {
    if (state.filter === 'monthly') return c.kind === '매달';
    if (state.filter === 'plan') return isPlanned(c.code) || (isPlanned(c.code) && !!checkTodayOf(c.code));
    if (state.filter === 'unpaid') return Number(c.unpaid) > 0;
    if (SUPPLIERS.indexOf(state.filter) >= 0) return supplierOf(c) === state.filter;
    if (state.filter === 'due') {
      if (c.kind !== '매달') return false;     /* v1.4.33 — 방문 추천은 매달 거래처만 */
      if (isStopped(c)) return false;
      if (isDueHidden(c.code)) return false;   /* v1.4.32 — 이번 달 스와이프로 숨긴 곳 */
      if (checkTodayOf(c.code)) return false;  /* v1.4.33 — 오늘 이미 체크한 곳은 뺀다 */
      return true;
    }
    return true;
  }

  var SORTS = [
    { key: 'route', label: '매달 먼저', short: '매달 먼저' },
    { key: 'due', label: '경과일 순', short: '경과일 순' },
    { key: 'unpaid', label: '미수 큰 순', short: '미수 큰 순' },
    { key: 'name', label: '이름 순', short: '이름 순' }
  ];

  function sortLabel(key, field) {
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i].key === key) return SORTS[i][field];
    return SORTS[0][field];
  }

  function filtered() {
    /* 거래중지 거래처는 이 폰에 남아 있어도 목록·검색에 띄우지 않는다 */
    var arr = state.customers.filter(function (c) { return !isStopped(c) && matches(c) && passesFilter(c); });
    if (state.sort === 'route') {
      arr.sort(function (a, b) {
        var sa = isStopped(a) ? 2 : 0, sb = isStopped(b) ? 2 : 0;
        if (sa !== sb) return sa - sb;
        var ka = a.kind === '매달' ? 0 : 1, kb = b.kind === '매달' ? 0 : 1;
        if (ka !== kb) return ka - kb;
        if (ka === 0) {
          /* 매달은 종이 검침표 사진 순서(1~68번) 고정. 목록에 없는 매달 거래처는 뒤로 */
          var ra = monthlyRank(a), rb = monthlyRank(b);
          if (ra !== rb) return ra - rb;
          return a.name.localeCompare(b.name, 'ko');
        }
        var da = dueInfo(a).days, db = dueInfo(b).days;
        if (da === null && db === null) return a.name.localeCompare(b.name, 'ko');
        if (da === null) return 1;
        if (db === null) return -1;
        return db - da;
      });
    } else if (state.sort === 'due') {
      arr.sort(function (a, b) {
        var sa = isStopped(a) ? 1 : 0, sb = isStopped(b) ? 1 : 0;
        if (sa !== sb) return sa - sb;
        var da = dueInfo(a).days, db = dueInfo(b).days;
        if (da === null && db === null) return a.name.localeCompare(b.name, 'ko');
        if (da === null) return 1;
        if (db === null) return -1;
        return db - da;
      });
    } else if (state.sort === 'name') {
      arr.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
    } else if (state.sort === 'unpaid') {
      arr.sort(function (a, b) {
        var ua = Number(a.unpaid || 0), ub = Number(b.unpaid || 0);
        if (ub !== ua) return ub - ua;
        return String(a.name).localeCompare(String(b.name), 'ko');
      });
    }
    /* 🚚 오늘 일정은 어느 정렬이든 맨 위에 — 미리 체크한 곳은 뒤로 */
    if (!state.q) {
      var pc = planCodes();
      if (pc.length) {
        var rank = function (c) {
          var i = pc.indexOf(String(c.code));
          if (i < 0) return 1e6;
          return checkTodayOf(c.code) ? 1e5 + i : i;
        };
        arr = arr.map(function (c, i) { return { c: c, i: i, r: rank(c) }; })
          .sort(function (a, b) { return a.r - b.r || a.i - b.i; })
          .map(function (x) { return x.c; });
      }
    }
    if (state.q) {
      var qe = norm(state.q);
      var xi = -1;
      for (var j = 0; j < arr.length; j++) { if (norm(String(arr[j].code == null ? '' : arr[j].code)) === qe) { xi = j; break; } }
      if (xi > 0) arr.unshift(arr.splice(xi, 1)[0]);
    }
    /* 🚚 v1.4.34 — '방문 추천' 필터는 용기 교체(위)·탱크/공급처(아래) 두 그룹 고정 정렬 (정렬 버튼과 무관) */
    if (state.filter === 'due') arr.sort(dueRecommendSort);
    return arr;
  }

  function highlight(name) {
    var q = state.q.trim();
    if (!q) return esc(name);
    var i = String(name).toLowerCase().indexOf(q.toLowerCase());
    if (i < 0) return esc(name);
    return esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + q.length)) + '</mark>' + esc(name.slice(i + q.length));
  }

  /* ------------------------------ 목록 화면 ------------------------------ */

  /* 🚚 v1.4.29 — '방문 추천' 필터 전용 컴팩트 카드: 거래처명 · D+배지 · 마지막 날짜 · 주소만
     v1.4.34 — 탱크(공급처) 그룹은 잔량 배지를 빼고 방문 일수(D+)만, 날짜 줄 끝에 공급처 이름을 작게 붙인다 */
  function dueCardHTML(c) {
    var due = dueInfo(c);
    var addr = c.address || '';
    var lv = levelNum(c);
    var cylinder = isDueCylinder(c);
    var sup = cylinder ? '' : supplierOf(c);
    var lvCls = lv === null ? '' : (lv <= 25 ? ' low' : (lv <= 50 ? ' mid' : ' high'));
    /* v1.4.32 — 좌우 스와이프로 '이번 달 숨기기'가 되도록 빨간 배경(.due-swipe-bg) 위에 카드를 얹는다 */
    return '<div class="due-swipe-wrap" data-code="' + esc(c.code) + '">' +
      '<div class="due-swipe-bg" aria-hidden="true">' +
        '<span class="due-swipe-lab left">이번 달 숨기기</span>' +
        '<span class="due-swipe-lab right">이번 달 숨기기</span>' +
      '</div>' +
      '<article class="card card-due" data-code="' + esc(c.code) + '">' +
      '<div class="card-head">' +
        '<div class="card-name">' + highlight(c.name) + '</div>' +
        '<span class="due-badges">' +
          ((cylinder && lv !== null) ? '<span class="lv' + lvCls + '">잔량 ' + esc(String(lv)) + '%</span>' : '') +
          '<span class="due ' + due.cls + '">' + due.text + '</span>' +
        '</span>' +
      '</div>' +
      '<div class="due-meta">' +
        '<div class="due-row">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' +
          (due.date
            ? '마지막 <b>' + esc(fmtDateShort(due.date)) + '</b>'
            : '<span class="muted">방문 기록 없음</span>') +
          (sup ? '<span class="due-sup ' + esc(SUP_CLASS[sup] || '') + '">' + esc(sup) + '</span>' : '') +
          (sup && isDaenap(c) ? '<span class="due-daenap">대납</span>' : '') +
        '</div>' +
        (addr
          ? '<div class="due-row addr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span class="addr-t">' + esc(addr) + '</span></div>'
          : '') +
      '</div>' +
      '</article>' +
    '</div>';
  }

  /* 💰 v1.4.30 — '미수금' 필터 전용 컴팩트 카드: 거래처명 · 미수금 금액 배지 · 마지막 날짜 · 주소만 */
  function unpaidCardHTML(c) {
    var due = dueInfo(c);
    var addr = c.address || '';
    return '<article class="card card-due card-unpaid" data-code="' + esc(c.code) + '">' +
      '<div class="card-head">' +
        '<div class="card-name">' + highlight(c.name) + '</div>' +
        '<span class="unpaid-amt">' + fmtNum(c.unpaid) + '원</span>' +
      '</div>' +
      '<div class="due-meta">' +
        '<div class="due-row">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' +
          (due.date
            ? '마지막 <b>' + esc(fmtDateShort(due.date)) + '</b>'
            : '<span class="muted">방문 기록 없음</span>') +
        '</div>' +
        (addr
          ? '<div class="due-row addr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span class="addr-t">' + esc(addr) + '</span></div>'
          : '') +
      '</div>' +
    '</article>';
  }

  function cardHTML(c) {
    if (state.filter === 'due') return dueCardHTML(c);
    if (state.filter === 'unpaid') return unpaidCardHTML(c);
    var due = dueInfo(c);
    var v = vesselText(c);
    var m = meterOf(c);
    var kindCls = c.kind === '매달' ? 'monthly' : 'general';
    var stopped = isStopped(c);
    var addr = c.address || '';
    var sub = c.contactNote || '';

    var meta = '';
    meta += '<div class="meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>' +
      (due.date
        ? '마지막 <b style="font-weight:800;color:var(--text)">' + esc(fmtDateShort(due.date)) + '</b>' +
          '<span class="sep">·</span><span class="muted">' + ((c.kind === '매달' || due.source === 'reading') ? '검침일' : '체크일') + '</span>' +
          (due.days !== null ? '<span class="sep">·</span><span class="muted">' + due.days + '일 전</span>' : '')
        : '<span class="muted">방문 기록 없음</span>') +
      '</div>';

    meta += '<div class="meta-row">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8h10v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2z"/><path d="M9 8V5h6v3"/></svg>' +
      (v ? '<span class="vessel">' + esc(v) + '</span>' : '<span class="muted">계량기</span>') +
      (m !== '' ? (v ? '<span class="sep">|</span>' : ' ') + '<span class="mono">' + esc(fmtNum(m)) + '</span>' : '') +
      (!v && m === '' ? '<span class="muted">기록 없음</span>' : '') +
      '</div>';

    if (addr) {
      meta += '<div class="meta-row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span class="addr">' + esc(addr) + '</span></div>';
    }

    if (Number(c.unpaid) > 0 || Number(c.sales) > 0) {
      meta += '<div class="meta-row"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16v12H4z"/><path d="M8 10h8M8 14h5"/></svg>' +
        (Number(c.unpaid) > 0
          ? '미수 <span class="unpaid">' + fmtNum(c.unpaid) + '원</span>'
          : '<span class="muted">미수금 없음</span>') +
        '<span class="sep">·</span><span class="muted">누적 ' + fmtMoney(c.sales) + '원</span>' +
        '</div>';
    }

    return '<article class="card" data-code="' + esc(c.code) + '">' +
      '<div class="card-head">' +
        '<div class="card-name">' + highlight(c.name) + '</div>' +
        '<span class="due ' + due.cls + '">' + due.text + '</span>' +
      '</div>' +
      '<div class="badges">' +
        supBadge(c) +
        '<span class="badge ' + kindCls + '">' + (c.kind === '매달' ? '매달' : '일반') + '</span>' +
        callBadge(c) +
        taxBadge(c) +
        inspBadge(c) +
        (stopped ? '<span class="badge stopped">중지</span>' : '') +
        '<button class="plan-star' + (isPlanned(c.code) ? ' on' : '') + '" type="button" data-plan="' + esc(c.code) + '" aria-pressed="' + (isPlanned(c.code) ? 'true' : 'false') + '" aria-label="오늘 일정에 ' + (isPlanned(c.code) ? '빼기' : '넣기') + '">' + (isPlanned(c.code) ? '★' : '☆') + '</button>' +
      '</div>' +
      '<div class="meta">' + meta + '</div>' +
      '<div class="quick">' +
        '<button class="qbtn tel" data-act="tel" data-code="' + esc(c.code) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h3l2 5-2.5 1.5a12 12 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>' +
          '전화</button>' +
        '<button class="qbtn map" data-act="map" data-code="' + esc(c.code) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg>' +
          '지도</button>' +
        '<button class="qbtn check" data-act="check" data-code="' + esc(c.code) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>' +
          '체크 기록</button>' +
      '</div>' +
    '</article>';
  }

  /* 🚚 v1.4.34 — '방문 추천' 그룹 머리글: 위=용기 교체(잔량순), 아래=탱크·공급처(방문 경과일순) */
  function dueGroupHeadHTML(cylinder, n) {
    if (cylinder) {
      return '<div class="due-group-h cyl"><span>🚚 용기 교체 <b>' + n + '</b>곳</span><small>잔량 적은 순</small></div>';
    }
    return '<div class="due-group-h tank"><span>🛢 탱크 · 공급처 <b>' + n + '</b>곳</span><small>방문 경과일 순</small></div>';
  }

  function renderList() {
    var all = filtered();
    var box = $('#list');
    var slice = all.slice(0, state.shown);

    box.classList.toggle('due-compact', state.filter === 'due' || state.filter === 'unpaid');
    if (!all.length) {
      box.innerHTML = emptyHTML();
      $('#loadMore').classList.add('hidden');
    } else {
      if (state.filter === 'due') {
        var nCyl = 0, nTank = 0;
        all.forEach(function (c) { if (isDueCylinder(c)) nCyl++; else nTank++; });
        var prevCyl = null;
        box.innerHTML = slice.map(function (c, i) {
          var cyl = isDueCylinder(c);
          var head = '';
          if (i === 0) head = dueGroupHeadHTML(cyl, cyl ? nCyl : nTank);
          else if (prevCyl === true && !cyl) head = dueGroupHeadHTML(false, nTank);
          prevCyl = cyl;
          return head + cardHTML(c);
        }).join('');
      } else {
        box.innerHTML = slice.map(cardHTML).join('');
      }
      $('#loadMore').classList.toggle('hidden', all.length <= state.shown);
      if (all.length > state.shown) $('#loadMore').textContent = '더 보기 (' + (all.length - state.shown) + '곳)';
    }

    var dueMode = state.filter === 'due';
    var label = state.q ? '검색 결과' : (state.filter === 'all' ? '거래처' : (SUPPLIERS.indexOf(state.filter) >= 0 ? state.filter + ' ' : (dueMode ? '방문 추천 ' : '')));
    $('#listCount').innerHTML = label + ' <b>' + all.length + '</b>곳' + ' · ' + (dueMode ? '용기 잔량순 → 탱크 경과일순' : sortLabel(state.sort, 'short'));
    $('#sortBtn').hidden = dueMode;
    if (!dueMode) $('#sortBtn').textContent = sortLabel(state.sort, 'label');
    renderSumBar(all);
    renderTodayBar();
    renderVisitBubble();
  }

  /* 📊 목록 맨 위 — 오늘 체크·수금·오늘 일정·통화 기록 (할 일이 있을 때만) */
  function renderTodayBar() {
    var bar = $('#todayBar');
    if (!bar) return;
    var t = todayISO();
    var checks = state.checks.filter(function (c) { return isoFromAny(c.date) === t; }).length;
    var col = state.collections.filter(function (x) { return isoFromAny(x.date) === t; })
      .reduce(function (sum, x) { return sum + Number(x.amount || 0); }, 0);
    var plan = planCodes().filter(function (code) { return !!findCustomer(code); });
    var planDone = plan.filter(function (code) { return !!checkTodayOf(code); }).length;
    var calls = unhandledCallsToday().length;
    if (!checks && !col && !plan.length && !calls) { bar.hidden = true; bar.innerHTML = ''; return; }
    bar.hidden = false;
    var cell = function (cls, label, val, unit, tab) {
      return '<button type="button" class="tb-item' + cls + '" data-tb="' + tab + '"><span>' + label + '</span>' +
        '<span class="tb-v"><b>' + val + '</b>' + (unit ? '<small>' + unit + '</small>' : '') + '</span></button>';
    };
    bar.innerHTML =
      cell('', '오늘 체크', checks, '곳', 'log') +
      cell(col ? ' money' : '', '오늘 수금', col ? fmtNum(col) : '0', '원', 'log') +
      (plan.length ? cell(planDone === plan.length ? ' done' : '', '🚚 오늘 일정', planDone + '/' + plan.length, '', 'visit') : '') +
      (calls ? cell(' hot', '📞 통화 기록', calls, '건', 'visit') : '');
  }

  /* 하단 방문 탭 빨간 숫자 — 아직 안 처리한 오늘 전화 */
  function renderVisitBubble() {
    var b = $('#visitBubble');
    if (!b) return;
    var n = unhandledCallsToday().length;
    b.textContent = n;
    b.classList.toggle('hidden', !n);
  }

  /* 💰 미수금 필터일 때 — 몇 곳인지 · 모두 합치면 얼마인지 · 가장 큰 곳 */
  function renderSumBar(list) {
    var bar = $('#sumBar');
    if (!bar) return;
    var show = state.filter === 'unpaid' && !state.q;
    bar.classList.toggle('hidden', !show);
    if (!show) { bar.innerHTML = ''; return; }
    var total = 0, top = null;
    list.forEach(function (c) {
      var u = Number(c.unpaid || 0);
      if (u > 0) { total += u; if (!top || u > Number(top.unpaid || 0)) top = c; }
    });
    bar.innerHTML =
      '<div class="sum-row">' +
        '<span class="sum-k">미수 있는 거래처</span>' +
        '<b class="sum-v">' + list.length + '곳</b>' +
      '</div>' +
      '<div class="sum-row">' +
        '<span class="sum-k">미수금 합계</span>' +
        '<b class="sum-v money">' + fmtNum(total) + '원</b>' +
      '</div>' +
      (top ? '<div class="sum-top">가장 큰 곳 <b>' + esc(top.name) + '</b> ' + fmtNum(top.unpaid) + '원</div>' : '');
  }

  function emptyHTML() {
    if (state.q) {
      return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg></div>' +
        '<h3>찾는 거래처가 없습니다</h3><p>“' + esc(state.q) + '”에 맞는 곳이 없어요.<br>이름·주소·전화번호·보일러/탱크 메모로 다시 찾아보세요.</p>' +
        '<a class="link" href="#" data-act="clear-search">검색어 지우기</a></div>';
    }
    if (state.filter === 'due') {
      var anyHidden = state.customers.some(function (c) { return c.kind === '매달' && !isStopped(c) && isDueHidden(c.code); });
      if (anyHidden) {
        return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></div>' +
          '<h3>이번 달 방문 추천을 모두 숨겼습니다</h3><p>다음 달 1일이 되면 지난달에 숨긴 곳이<br>다시 보입니다.</p>' +
          '<a class="link" href="#" data-act="filter-all">전체 보기</a></div>';
      }
      return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></div>' +
        '<h3>방문 추천할 곳이 없습니다</h3><p>오늘 체크한 매달 거래처는<br>추천에서 빠집니다.</p>' +
        '<a class="link" href="#" data-act="filter-all">전체 보기</a></div>';
    }
    if (SUPPLIERS.indexOf(state.filter) >= 0) {
      return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16v12H4z"/><path d="M4 10h16"/></svg></div>' +
        '<h3>' + esc(state.filter) + ' 거래처가 없습니다</h3><p>시트 ‘거래처현황’ R열의 공급처를<br>확인해 주세요.</p>' +
        '<a class="link" href="#" data-act="filter-all">전체 보기</a></div>';
    }
    return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16v12H4z"/><path d="M4 10h16"/></svg></div>' +
      '<h3>거래처가 없습니다</h3><p>설정에서 구글 시트를 연결하거나<br>JSON·엑셀 장부를 가져오면 바로 채워집니다.</p>' +
      '<a class="link" href="#" data-act="go-settings">설정 열기</a></div>';
  }

  function renderChips() {
    /* 방금 거래중지한 곳도 이 폰에 잠시 남아 있을 수 있으므로 보이는 곳만 센다 */
    var shown = visibleCustomers(state.customers);
    var nAll = shown.length;
    var nMonthly = shown.filter(function (c) { return c.kind === '매달'; }).length;
    var nDue = shown.filter(function (c) {
      if (c.kind !== '매달') return false;       /* v1.4.33 — 방문 추천은 매달 거래처만 */
      if (isDueHidden(c.code)) return false;     /* v1.4.32 — 숨긴 곳은 칩 숫자에서도 뺀다 (보이는 카드 수와 일치) */
      if (checkTodayOf(c.code)) return false;    /* v1.4.33 — 오늘 체크한 곳은 뺀다 */
      return true;
    }).length;
    var nUnpaid = shown.filter(function (c) { return Number(c.unpaid) > 0; }).length;
    $('#nAll').textContent = nAll;
    $('#nMonthly').textContent = nMonthly;
    $('#nDue').textContent = nDue;
    $('#nUnpaid').textContent = nUnpaid;
    var nPlanEl = $('#nPlan');
    if (nPlanEl) {
      var plan = planCodes();
      nPlanEl.textContent = plan.filter(function (code) { return !!findCustomer(code) && !checkTodayOf(code); }).length;
    }
    $('#nDw').textContent = shown.filter(function (c) { return supplierOf(c) === '동원'; }).length;
    $('#nHj').textContent = shown.filter(function (c) { return supplierOf(c) === '횡성'; }).length;
    $('#nSw').textContent = shown.filter(function (c) { return supplierOf(c) === '성우'; }).length;
    $$('#chips .chip, #chipsSup .chip').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === state.filter));
    });
    $('#brandSub').textContent = '거래처 ' + nAll + '곳 · 매달 ' + nMonthly + '곳';
    prepUpdateCount();
  }

  /* ------------------------------ 체크 시트 ------------------------------ */

  function findCustomer(code) {
    for (var i = 0; i < state.customers.length; i++) if (String(state.customers[i].code) === String(code)) return state.customers[i];
    return null;
  }

  function openCheck(code) {
    var c = findCustomer(code);
    if (!c) return;
    var pv = parseVessel(c.vessel);
    state.checkCode = String(code);
    state.check = {
      left: { state: pv.left.count ? pv.left.state : 'O', count: pv.left.count || 2 },
      right: { state: pv.right.count ? pv.right.state : 'X', count: pv.right.count || 2 },
      size: pv.size || '',
      level: (c.level === '' || c.level == null) ? null : Number(c.level),
      meter: '',
      date: todayISO(),
      monthly: false,
      monthlyTouched: false,
      price: '',
      meterReset: false
    };

    $('#checkTitle').textContent = c.name;
    var prev = meterOf(c);
    $('#checkSub').textContent = (c.kind || '일반') + ' · ' + (c.address || '주소 없음');
    $('#prevMeter').textContent = prev !== '' ? '직전 ' + fmtNum(prev) : '직전 기록 없음';
    $('#meterInput').value = '';
    $('#memoInput').value = '';
    $('#checkDate').value = state.check.date;
    $('#monthlyPrice').value = '';
    $('#meterResetSwitch').checked = false;
    $('#meterResetNote').hidden = true;
    $('#monthlyBlock').hidden = String(c.kind || '') !== '매달';
    $('#checkDateHint').textContent = String(c.kind || '') === '매달' ? '25일~말일 = 월말 정산' : '';
    resetMonthlyDefault();
    syncCheckUI();

    var ckToday = checkTodayOf(c.code);
    $('#checkDupNote').hidden = !ckToday;
    if (ckToday) {
      $('#checkDupNote').textContent = '⏱ 오늘 이미 체크 기록이 있습니다 · ' +
        [ckToday.meter !== '' && ckToday.meter != null ? '계량기 ' + fmtNum(ckToday.meter) : '', ckToday.vessel].filter(String).join(' · ');
    }
    var colBtn = $('#checkCollect');
    if (colBtn) {
      var u = Number(c.unpaid || 0);
      colBtn.hidden = !(u > 0);
      colBtn.textContent = '💰 수금 ' + fmtMoney(u) + '원';
    }

    openSheet('#checkSheet');
    /* 현장에서는 바로 계량기 숫자를 넣을 수 있게 키보드를 올립니다 */
    setTimeout(function () { var m = $('#meterInput'); if (m && $('#checkSheet').classList.contains('open')) { try { m.focus({ preventScroll: true }); } catch (e) { m.focus(); } } }, 320);
  }

  /* 이 거래처가 보통 쓰는 사용량(최근 12건의 가운데 값) — 계량기 오타 확인용 */
  function typicalUsage(c) {
    if (!c) return 0;
    var list = state.checks.filter(function (x) {
      return String(x.code) === String(c.code) && Number(x.usage) > 0;
    }).slice(0, 12).map(function (x) { return Number(x.usage); });
    if (list.length < 2) return 0;
    list.sort(function (a, b) { return a - b; });
    return list[Math.floor(list.length / 2)];
  }

  /* ---------------------------- 📅 월말 정산 ---------------------------- */

  /* 그 달의 말일을 YYYY-MM-DD로 */
  function monthEndISO(dateStr) {
    var m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]), 0);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function checkDayOf(dateStr) {
    var m = String(dateStr || '').match(/^\d{4}-\d{2}-(\d{2})$/);
    return m ? Number(m[1]) : 0;
  }

  /* 매달 거래처 · 체크 날짜가 25일 이상이면 자동 ON, 아니면 OFF (사용자가 바꾼 뒤엔 그 값을 지킨다) */
  function resetMonthlyDefault() {
    var c = findCustomer(state.checkCode);
    if (!c || String(c.kind || '') !== '매달') { state.check.monthly = false; return; }
    if (state.check.monthlyTouched) return;
    state.check.monthly = checkDayOf(state.check.date || todayISO()) >= 25;
  }

  /* 단가 — 없으면 직접 넣은 값, 있으면 시트의 체적단가 */
  function monthlyPrice(c) {
    var typed = Number(String(state.check.price || '').replace(/[^0-9]/g, ''));
    if (typed > 0) return typed;
    var stored = Number(c && c.unitPrice);
    return stored > 0 ? stored : 0;
  }

  /* 미리보기 계산 — { date, prev, meter, qty, price, amount, item, memo, needPrice, reason } */
  function monthlyInfo(c, meterRaw, dateStr) {
    var info = {
      date: monthEndISO(dateStr || todayISO()),
      prev: '', meter: '', qty: '', price: monthlyPrice(c), amount: '', memo: '',
      item: c && String(c.priceBasis || '').indexOf('준저압') >= 0 ? '준저압' : '저압',
      needPrice: false, reason: ''
    };
    var prevN = Number(c && c.lastReading);
    if (c && c.lastReading !== '' && c.lastReading != null && !isNaN(prevN)) info.prev = prevN;
    var meter = Number(String(meterRaw || '').replace(/[^0-9.]/g, ''));
    if (String(meterRaw || '').replace(/[^0-9.]/g, '') !== '' && !isNaN(meter)) info.meter = meter;

    if (!info.price) info.needPrice = true;
    if (info.meter === '') { info.reason = '계량기를 입력하면 말일 매출을 계산합니다'; return info; }
    if (info.prev === '') { info.reason = '직전 말일 검침이 없어 계산할 수 없습니다'; return info; }
    info.qty = Math.round((info.meter - info.prev) * 1000) / 1000;
    if (!(info.qty > 0)) { info.reason = '이번 계량기가 직전 말일 지침(' + fmtNum(info.prev) + ')보다 작거나 같습니다'; return info; }
    if (!info.price) { info.reason = '체적단가가 비어 있습니다 — 단가를 넣어 주세요'; return info; }
    info.amount = Math.round(info.qty * info.price);
    info.memo = info.prev + '~' + info.meter;
    return info;
  }

  /* 스위치가 꺼져 있어도 직전 말일 검침 대비 사용량을 바로 보여 준다 */
  function monthlyUsageLine(c, meterRaw) {
    var prev = '';
    var prevN = Number(c && c.lastReading);
    if (c && c.lastReading !== '' && c.lastReading != null && !isNaN(prevN)) prev = prevN;
    var md = fmtMonthDay(c && c.lastReadingDate);
    if (prev === '') return '직전 말일 검침이 없어 사용량을 계산할 수 없습니다';
    var base = '직전 말일(' + (md ? md + ' · ' : '') + fmtNum(prev) + ') 대비 ';
    var raw = String(meterRaw || '').replace(/[^0-9.]/g, '');
    if (raw === '') return base + '사용량 — 계량기를 입력하면 바로 계산됩니다';
    var qty = Math.round((Number(raw) - prev) * 1000) / 1000;
    if (!(qty > 0)) return base + '사용량 — 계량기가 직전 지침보다 작습니다';
    var line = base + '사용량 <b class="mp-use">+' + fmtNum(qty) + ' m³</b>';
    var price = monthlyPrice(c);
    if (price > 0) line += ' · <span class="mp-unit">단가 ' + fmtNum(price) + '원/m³</span>';
    return line;
  }

  function updateMonthly() {
    var c = findCustomer(state.checkCode);
    if (!c || String(c.kind || '') !== '매달') return;
    var on = !!state.check.monthly;
    $('#monthlySwitch').checked = on;
    var card = $('#monthlyPreview');
    var note = $('#mpNote');
    var priceWrap = $('#mpPriceWrap');
    if (state.check && state.check.meterReset) {
      card.hidden = true;
      priceWrap.hidden = true;
      note.hidden = false;
      note.className = 'mp-note warn';
      note.textContent = '계량기 교체 기록에서는 월말 정산을 할 수 없습니다';
      return;
    }
    if (!on) {
      card.hidden = true;
      priceWrap.hidden = true;
      note.hidden = false;
      note.className = 'mp-note mp-live';
      note.innerHTML = monthlyUsageLine(c, $('#meterInput').value);
      return;
    }
    var info = monthlyInfo(c, $('#meterInput').value, state.check.date);
    card.hidden = false;
    $('#mpRange').textContent = info.prev === '' ? '직전 말일 검침 없음'
      : fmtNum(info.prev) + (info.meter === '' ? ' → —' : ' → ' + fmtNum(info.meter));
    $('#mpUsage').textContent = info.qty === '' ? '—' : fmtNum(info.qty) + ' m³';
    if ($('#mpKg')) $('#mpKg').textContent = info.qty === '' ? '—' : (fmtKg(info.qty, c) || '압력 구분 없음');
    $('#mpPrice').textContent = info.price ? fmtNum(info.price) + '원/m³' : '단가 없음';
    $('#mpAmount').textContent = info.amount === '' ? '—' : fmtNum(info.amount) + '원';
    $('#mpDate').textContent = info.date ? fmtDateKo(info.date) + ' 매출' : '—';
    priceWrap.hidden = !info.needPrice;
    note.hidden = !info.reason;
    note.className = 'mp-note' + (info.reason ? ' warn' : '');
    note.textContent = info.reason;
  }

  function syncCheckUI() {
    var v = state.check;
    ['left', 'right'].forEach(function (side) {
      $$('[data-state][data-side="' + side + '"]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-state') === v[side].state));
      });
      $('[data-count="' + side + '"]').textContent = v[side].count;
      $('[data-preview="' + side + '"]').textContent = vesselChars(v[side]) || '없음';
    });
    $$('#sizePills .pill').forEach(function (b) {
      b.setAttribute('aria-pressed', String(String(b.getAttribute('data-size')) === String(v.size)));
    });
    $$('#levelPills .pill').forEach(function (b) {
      b.setAttribute('aria-pressed', String(v.level !== null && String(b.getAttribute('data-level')) === String(v.level)));
    });
    updateUsage();
    updateMonthly();
  }

  function updateUsage() {
    var c = findCustomer(state.checkCode);
    var prev = c ? meterOf(c) : '';
    var raw = $('#meterInput').value.replace(/[^0-9.]/g, '');
    var badge = $('#usageBadge');
    var hint = $('#usageHint');

    if (state.check && state.check.meterReset) {
      badge.textContent = '교체';
      badge.className = 'usage-badge';
      hint.textContent = '계량기 교체 — 새 지침을 기준으로 저장하고 이번 회차 사용량은 계산하지 않습니다';
      return;
    }
    if (raw === '') {
      badge.textContent = '—';
      badge.className = 'usage-badge';
      hint.textContent = '계량기를 입력하면 자동으로 계산됩니다';
      return;
    }
    if (prev === '' || prev == null) {
      badge.textContent = '기준 없음';
      badge.className = 'usage-badge';
      hint.textContent = '직전 계량기가 없어 사용량을 계산할 수 없습니다';
      return;
    }
    var diff = Math.round((Number(raw) - Number(prev)) * 1000) / 1000;
    if (isNaN(diff)) { badge.textContent = '—'; return; }
    if (diff < 0) {
      badge.textContent = diff.toLocaleString('ko-KR');
      badge.className = 'usage-badge down';
      hint.textContent = '직전(' + fmtNum(prev) + ')보다 작습니다 · 계량기 교체였나요?';
    } else {
      badge.textContent = '+' + diff.toLocaleString('ko-KR');
      badge.className = 'usage-badge up';
      hint.textContent = '직전 ' + fmtNum(prev) + ' → ' + fmtNum(raw) + (fmtKg(diff, c) ? ' · ' + fmtKg(diff, c) : '');
    }
  }

  function saveCheck(alsoCollect) {
    var c = findCustomer(state.checkCode);
    if (!c) return;
    var v = state.check;
    var reset = !!(state.check && state.check.meterReset);
    var meterRaw = $('#meterInput').value.replace(/[^0-9.]/g, '');
    var memo = $('#memoInput').value.trim();
    if (reset && memo.indexOf('계량기 교체') < 0) memo = (memo ? memo + ' · ' : '') + '계량기 교체';
    var vessel = buildVessel(v);
    var level = v.level;

    var date = $('#checkDate').value || todayISO();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = todayISO();
    var prev = meterOf(c);
    var usage = (!reset && meterRaw !== '' && prev !== '' && prev != null)
      ? Math.round((Number(meterRaw) - Number(prev)) * 1000) / 1000 : '';

    /* 같은 날짜에 이미 체크가 있으면 한 번 묻습니다 (두 번 찍힌 기록 방지) */
    var dup = state.checks.filter(function (x) {
      return String(x.code) === String(c.code) && isoFromAny(x.date) === date;
    })[0];
    if (dup && !window.confirm(c.name + ' — ' + fmtDateKo(date) + ' 체크 기록이 이미 있습니다' +
        (dup.vessel ? ' (' + dup.vessel + ')' : '') + '.\n또 저장할까요?')) return;

    /* 계량기 오타 확인 — 평소의 3배가 넘으면 다시 봐 달라고 묻습니다 (요금 계산 오류 방지) */
    var tu = typicalUsage(c);
    if (!reset && usage !== '' && tu > 0 && usage > tu * 3) {
      if (!window.confirm('사용량이 ' + fmtNum(usage) + '입니다.\n이 거래처는 보통 ' + fmtNum(tu) + ' 정도 씁니다 (' +
          (usage / tu).toFixed(1) + '배).\n계량기 숫자를 다시 확인해 보세요.\n이대로 저장할까요?')) {
        $('#meterInput').focus();
        return;
      }
    }

    // 📅 월말 정산 — 매달 거래처에서 스위치가 쳐 있으면 그 달 말일 매출을 함께 만든다
    if (reset && state.check.monthly) { toast('계량기 교체 기록에서는 월말 정산을 할 수 없습니다. 월말 정산 스위치를 끄고 저장해 주세요', 'warn'); return; }
    var monthly = String(c.kind || '') === '매달' && !!state.check.monthly && !reset;
    var mInfo = null;
    if (monthly) {
      if (meterRaw === '') { toast('월말 정산은 계량기 숫자가 있어야 합니다', 'warn'); return; }
      mInfo = monthlyInfo(c, meterRaw, date);
      if (mInfo.prev === '' || !mInfo.price) {
        toast(mInfo.reason || '월말 정산을 할 수 없습니다', 'warn');
        $('#meterInput').focus();
        return;
      }
    }

    var rec = {
      date: date,
      weekday: weekdayKo(date),
      code: String(c.code),
      name: c.name,
      meter: meterRaw === '' ? '' : Number(meterRaw),
      vessel: vessel,
      level: level === null ? '' : level,
      usage: usage,
      memo: memo,
      source: '현장 체크 앱'
    };

    // 1) 폰에 먼저 저장
    state.checks.unshift(rec);
    /* v1.4.52 — 오늘 체크한 곳은 방문 추천에서 빠져야 하므로 캐시를 비우고 서버에서 다시 받는다 */
    clearSuggestCache();
    c.lastCheck = date;
    if (meterRaw !== '') c.lastMeter = Number(meterRaw);
    if (reset && meterRaw !== '') { c.lastReading = Number(meterRaw); c.lastReadingDate = date; }
    if (vessel) c.vessel = vessel;
    if (level !== null) c.level = level;

    var item = {
      id: 'o' + Date.now() + Math.random().toString(36).slice(2, 7),
      createdAt: new Date().toISOString(),
      status: 'pending',
      payload: { action: 'createCheck', code: String(c.code), name: c.name, date: date, meter: rec.meter, vessel: vessel, level: rec.level, memo: memo }
    };
    if (reset) item.payload.meterReset = true;
    if (monthly) {
      item.payload.monthlySettlement = true;
      item.payload.unitPrice = mInfo.price;
      rec.monthly = true;
      rec.settleDate = mInfo.date;
    }
    state.outbox.push(item);
    save();

    closeSheet('#checkSheet');
    renderChips();
    renderList();
    renderLog();
    renderVisit();
    renderSettings();

    if (!state.meta.url) {
      toast('폰에 저장했습니다 · 시트는 아직 연결 전' + (monthly ? ' (월말 정산은 시트 연결 뒤 반영)' : ''), 'warn');
    } else {
      toast(monthly
        ? '저장했습니다 · ' + fmtDateKo(mInfo.date) + ' 매출 ' + fmtNum(mInfo.amount) + '원 반영 중'
        : '저장했습니다 · 시트로 올리는 중', 'ok');
      flushOutbox();
    }
    /* 체크하면서 바로 수금 — 저장이 끝난 뒤 수금 시트를 이어서 엽니다 */
    if (alsoCollect && Number(c.unpaid || 0) > 0) {
      setTimeout(function () { openCollect(c.code); }, 260);
    }
  }

  /* ------------------------------ ✏️ 체크 기록 수정·삭제 ------------------------------ */

  function openEditCheck(x) {
    if (!x) return;
    var c = findCustomer(x.code) || customerForCheck(x);
    state.editRef = x;
    state.editLevel = (x.level === '' || x.level == null) ? '' : String(x.level);
    var name = x.name || (c && c.name) || '';
    $('#editTitle').textContent = '체크 기록 수정';
    $('#editSub').textContent = name + (x.date ? ' · ' + fmtDateKo(x.date) : '');
    $('#editDate').value = isoFromAny(x.date) || todayISO();
    $('#editMeter').value = (x.meter === '' || x.meter == null) ? '' : String(x.meter);
    $('#editVessel').value = x.vessel || '';
    $('#editMemo').value = cleanMemo(x.memo, name);
    syncEditUI();
    openSheet('#editSheet');
  }

  function syncEditUI() {
    var lv = String(state.editLevel == null ? '' : state.editLevel);
    $$('#editLevelPills .pill').forEach(function (b) {
      var v = b.getAttribute('data-level');
      b.setAttribute('aria-pressed', String(String(v) === String(lv)));
    });
    var raw = $('#editMeter').value.replace(/[^0-9.]/g, '');
    var hint = $('#editUsageHint');
    if (!hint) return;
    var c = state.editRef ? (findCustomer(state.editRef.code) || customerForCheck(state.editRef)) : null;
    var prev = c ? meterOf(c) : '';
    if (raw === '') { hint.textContent = '계량기를 비우면 계량기 없는 기록이 됩니다'; return; }
    if (prev === '' || prev == null) { hint.textContent = '직전 계량기가 없어 사용량을 계산할 수 없습니다'; return; }
    var diff = Math.round((Number(raw) - Number(prev)) * 1000) / 1000;
    hint.textContent = isNaN(diff) ? '직전 ' + fmtNum(prev) : '직전 ' + fmtNum(prev) + ' 대비 ' + (diff > 0 ? '+' : '') + fmtNum(diff) + ' (저장할 때 다시 계산됩니다)';
  }

  function saveEditCheck() {
    var x = state.editRef;
    if (!x) return;
    var date = $('#editDate').value || isoFromAny(x.date) || todayISO();
    var meterRaw = $('#editMeter').value.replace(/[^0-9.]/g, '');
    var vessel = $('#editVessel').value.trim();
    var level = state.editLevel === null || state.editLevel === undefined ? '' : String(state.editLevel);
    var memo = $('#editMemo').value.trim();
    var name = x.name || '';

    var next = {
      row: x.row || 0,
      date: date,
      weekday: weekdayKo(date),
      code: String(x.code),
      name: name,
      meter: meterRaw === '' ? '' : Number(meterRaw),
      vessel: vessel,
      level: level === '' ? '' : Number(level),
      memo: [name, vessel, meterRaw === '' ? '' : '[' + meterRaw + ']', memo].filter(String).join(' '),
      source: x.source || '현장 체크 앱'
    };

    // 사용량은 시트가 이 기록 앞의 계량기로 다시 계산합니다 (화면에는 잠시 기존 값을 둡니다)
    next.usage = x.usage;

    var done = function (customer) {
      applyCheckChange(x, next, false);
      if (customer) {
        var i = state.customers.findIndex(function (y) { return String(y.code) === String(customer.code); });
        if (i >= 0) state.customers[i] = customer;
      }
      save();
      closeSheet('#editSheet');
      renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
      if (state.detailCode && String(state.detailCode) === String(x.code)) refreshDetail(state.detailCode);
      toast('체크 기록을 고쳤습니다', 'ok');
    };

    if (!x.row) {
      // 시트에 아직 안 올라간 폰 기록 — 폰 안에서만 고칩니다
      var item = pendingItemFor(x);
      if (item) {
        item.payload.date = date;
        item.payload.meter = next.meter;
        item.payload.vessel = vessel;
        item.payload.level = next.level;
        item.payload.memo = memo;
      }
      done(null);
      return;
    }
    if (!state.meta.url) { toast('구글 시트 연결이 있어야 기록을 고칠 수 있습니다', 'warn'); return; }

    var payload = {
      action: 'updateCheck',
      code: String(x.code),
      row: Number(x.row) || 0,
      date: date,
      meter: next.meter,
      vessel: vessel,
      level: next.level,
      memo: memo,
      orig: { date: isoFromAny(x.date), meter: x.meter === '' || x.meter == null ? '' : x.meter, vessel: x.vessel || '', memo: x.memo || '' }
    };
    toast('시트에 고치는 중…');
    apiPost(payload).then(function (r) {
      if (r && r.ok) {
        if (r.record) {
          next.row = r.record.row || next.row;
          next.date = isoFromAny(r.record.date) || next.date;
          next.weekday = r.record.weekday || next.weekday;
          next.meter = r.record.meter;
          next.vessel = r.record.vessel || '';
          next.level = r.record.level;
          next.usage = r.record.usage;
          next.memo = r.record.memo || '';
        }
        done(r.customer);
      } else {
        toast('고치지 못했습니다: ' + ((r && r.error) || '시트 응답 오류'), 'err');
      }
    }).catch(function (e) {
      toast('고치지 못했습니다: ' + (e && e.message ? e.message : '연결을 확인해 주세요'), 'err');
    });
  }

  function applyCheckChange(old, next, remove) {
    var i = state.checks.indexOf(old);
    if (i < 0 && old.row) {
      i = state.checks.findIndex(function (y) { return Number(y.row) === Number(old.row) && String(y.code) === String(old.code); });
    }
    if (remove) {
      if (i >= 0) state.checks.splice(i, 1);
      delete state.ckMap[old.__ck];
      return;
    }
    if (i >= 0) state.checks[i] = next; else state.checks.unshift(next);
    if (old.__ck) { state.ckMap[old.__ck] = next; next.__ck = old.__ck; }
  }

  function pendingItemFor(x) {
    return state.outbox.filter(function (o) {
      return o.status === 'pending' && o.payload && o.payload.action === 'createCheck' &&
        String(o.payload.code) === String(x.code) && isoFromAny(o.payload.date) === isoFromAny(x.date) &&
        String(o.payload.meter === '' ? 'x' : o.payload.meter) === String(x.meter === '' ? 'x' : x.meter);
    })[0] || null;
  }

  function openDeleteCheck(x) {
    if (!x) return;
    state.delRef = x;
    $('#ckDelTitle').textContent = '체크 기록 삭제';
    $('#ckDelSub').textContent = x.name || '';
    $('#ckDelRow').textContent = [fmtDateKo(x.date), x.vessel || '용기 기록 없음',
      (x.meter === '' || x.meter == null) ? '' : '계량기 ' + fmtNum(x.meter)].filter(String).join(' · ');
    openSheet('#ckDelSheet');
  }

  function doDeleteCheck() {
    var x = state.delRef;
    if (!x) return;
    var finish = function (customer) {
      applyCheckChange(x, null, true);
      if (customer) {
        var i = state.customers.findIndex(function (y) { return String(y.code) === String(customer.code); });
        if (i >= 0) state.customers[i] = customer;
      }
      save();
      closeSheet('#ckDelSheet');
      renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
      if (state.detailCode && String(state.detailCode) === String(x.code)) refreshDetail(state.detailCode);
      toast('체크 기록을 지웠습니다', 'ok');
    };

    if (!x.row) {
      var item = pendingItemFor(x);
      if (item) state.outbox = state.outbox.filter(function (o) { return o !== item; });
      finish(null);
      return;
    }
    if (!state.meta.url) { toast('구글 시트 연결이 있어야 기록을 지울 수 있습니다', 'warn'); return; }

    var payload = {
      action: 'deleteCheck',
      code: String(x.code),
      row: Number(x.row) || 0,
      orig: { date: isoFromAny(x.date), meter: x.meter === '' || x.meter == null ? '' : x.meter, vessel: x.vessel || '', memo: x.memo || '' }
    };
    toast('시트에서 지우는 중…');
    apiPost(payload).then(function (r) {
      if (r && r.ok) finish(r.customer);
      else toast('지우지 못했습니다: ' + ((r && r.error) || '시트 응답 오류'), 'err');
    }).catch(function (e) {
      toast('지우지 못했습니다: ' + (e && e.message ? e.message : '연결을 확인해 주세요'), 'err');
    });
  }

  /* ------------------------------ 💰 수금 기록 ------------------------------ */

  var METHODS = ['현금', '계좌이체', '카드', '기타'];

  function amountNumber(v) {
    return Number(String(v == null ? '' : v).replace(/[^0-9]/g, '')) || 0;
  }

  function setAmountInput(v) {
    var n = amountNumber(v);
    $('#collectAmount').value = n ? n.toLocaleString('ko-KR') : '';
    syncCollectUI();
  }

  function collectAmountValue() {
    return amountNumber($('#collectAmount').value);
  }

  /* 메모 칸("현금 · 12월분")에서 수금방법과 비고를 나눕니다. */
  function splitCollectMemo(cell) {
    var s = String(cell == null ? '' : cell).trim();
    if (!s) return { method: '', memo: '' };
    var i = s.indexOf('·');
    var first = (i >= 0 ? s.slice(0, i) : s).trim();
    if (METHODS.indexOf(first) >= 0) {
      return { method: first, memo: i >= 0 ? s.slice(i + 1).trim() : '' };
    }
    return { method: '', memo: s };
  }

  function collectionById(id) {
    for (var i = 0; i < state.collections.length; i++) {
      if (String(state.collections[i].id) === String(id)) return state.collections[i];
    }
    return null;
  }

  /* 최근 거래 내역(시트·폰)의 수금 한 줄 → 고칠 값 */
  function collectRefFromTx(t, code) {
    var sp = splitCollectMemo(t.memo);
    return {
      kind: 'tx', code: String(t.code || code || ''), row: Number(t.row) || 0,
      date: isoFromAny(t.date), amount: Number(t.amount) || 0,
      method: sp.method, memo: sp.memo, orig: String(t.memo || '')
    };
  }

  /* 폰에 남긴 수금 기록 → 고칠 값 */
  function collectRefFromRecord(x) {
    return {
      kind: 'col', id: x.id, code: String(x.code), row: Number(x.sheetRow) || 0,
      date: isoFromAny(x.date), amount: Number(x.amount) || 0,
      method: x.method || '', memo: x.memo || '',
      orig: [x.method, x.memo].filter(String).join(' · ')
    };
  }

  /* 화면에 그린 수금 기록을 다시 찾을 수 있게 붙이는 임시 키 */
  function colRef(ref) {
    state.colSeq += 1;
    var k = 'm' + state.colSeq;
    state.colMap[k] = ref;
    return k;
  }

  function colByKey(k) { return k ? state.colMap[k] || null : null; }

  function colActs(ref) {
    return '<span class="ck-acts">' +
      '<button class="ck-act" type="button" data-col-edit="' + esc(colRef(ref)) + '" aria-label="이 수금 기록 수정">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/><path d="m14 6 4 4"/></svg>수정</button>' +
      '</span>';
  }

  function openCollect(code, edit) {
    var c = findCustomer(code);
    if (!c) return;
    state.collectCode = String(code);
    if (edit) {
      state.collectEdit = edit;
      state.collect = { date: edit.date || todayISO(), method: edit.method || '', memo: edit.memo || '' };
      $('#collectTitle').textContent = '수금 기록 수정';
      $('#collectSub').textContent = c.name + (c.contactNote ? ' · ' + c.contactNote : '') + ' · ' + fmtDateKo(edit.date) + ' 기록';
      $('#collectDate').value = state.collect.date;
      $('#collectAmount').value = Number(edit.amount || 0) ? Number(edit.amount).toLocaleString('ko-KR') : '';
      $('#collectMemo').value = state.collect.memo || '';
    } else {
      state.collectEdit = null;
      state.collect = { date: todayISO(), method: '현금', memo: '' };
      $('#collectTitle').textContent = '수금 기록';
      $('#collectSub').textContent = c.name + (c.contactNote ? ' · ' + c.contactNote : '');
      $('#collectDate').value = state.collect.date;
      $('#collectAmount').value = '';
      $('#collectMemo').value = '';
    }
    syncCollectUI();
    openSheet('#collectSheet');
  }

  function syncCollectUI() {
    var c = findCustomer(state.collectCode);
    var unpaid = c ? Number(c.unpaid || 0) : 0;
    var amt = collectAmountValue();
    var edit = state.collectEdit;
    /* 수정 중이면 지금 미수금에 원래 금액이 이미 들어 있으니 그것을 빼고 새 금액을 넣는다 */
    var base = unpaid + (edit ? Number(edit.amount || 0) : 0);
    $('#collectUnpaid').textContent = unpaid > 0 ? '미수금 ' + fmtNum(unpaid) + '원' : '미수금 없음';
    var after = base - amt;
    var badge = $('#collectAfter');
    badge.textContent = amt ? (after > 0 ? fmtNum(after) + '원' : after === 0 ? '0원' : '초과 ' + fmtNum(-after) + '원') : '—';
    badge.className = 'usage-badge' + (amt ? (after < 0 ? ' down' : ' up') : '');
    if (edit) {
      $('#collectHint').textContent = amt
        ? '이 기록을 고치면 미수금이 ' + fmtNum(after) + '원이 됩니다 (지금 ' + fmtNum(unpaid) + '원)'
        : '고칠 금액을 넣어 주세요';
    } else {
      $('#collectHint').textContent = unpaid > 0
        ? (amt ? '미수금 ' + fmtNum(unpaid) + '원에서 ' + fmtNum(amt) + '원을 받습니다' : '‘미수금 전액’을 누르면 ' + fmtNum(unpaid) + '원이 채워집니다')
        : (amt ? '미수금이 없는 곳입니다 · 선수금으로 남습니다' : '이 거래처는 미수금이 없습니다');
    }
    $$('#collectMethods .pill').forEach(function (b) {
      b.setAttribute('aria-pressed', String(!!state.collect && b.getAttribute('data-method') === state.collect.method));
    });
    $$('#collectChips .qchip[data-amt]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(amt > 0 && Number(b.getAttribute('data-amt')) === amt));
    });
    var full = $('#collectFull');
    if (full) full.setAttribute('aria-pressed', String(!edit && unpaid > 0 && amt === unpaid));
  }

  function saveCollect() {
    var amount = collectAmountValue();
    if (!amount) { toast('수금액을 입력해 주세요', 'warn'); $('#collectAmount').focus(); return; }
    var date = $('#collectDate').value || todayISO();
    var method = (state.collect && state.collect.method) || '기타';
    var memo = $('#collectMemo').value.trim();

    if (state.collectEdit) {
      saveCollectEdit(state.collectEdit, { date: date, amount: amount, method: method, memo: memo });
      return;
    }

    var c = findCustomer(state.collectCode);
    if (!c) return;
    var unpaid = Number(c.unpaid || 0);
    if (unpaid > 0 && amount > unpaid) {
      if (!window.confirm('미수금 ' + fmtNum(unpaid) + '원보다 ' + fmtNum(amount - unpaid) + '원 더 받습니다. 초과 수금으로 저장할까요?')) return;
    }

    var rec = {
      id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6),
      createdAt: new Date().toISOString(),
      date: date, code: String(c.code), name: c.name,
      amount: amount, method: method, memo: memo
    };

    // 1) 폰에 먼저 반영 — 누적수금을 늘리고 미수금을 줄인다 (시트의 =누적매출-누적수금 과 같은 계산)
    var sales = Number(c.sales || 0);
    c.collected = Number(c.collected || 0) + amount;
    c.unpaid = sales > 0 ? (sales - c.collected) : (Number(c.unpaid || 0) - amount);
    state.collections.unshift(rec);
    addTxLocal(c.code, {
      date: date, type: '수금', item: '수금', spec: '', qty: '', price: '',
      amount: amount, memo: [method, memo].filter(String).join(' · ')
    });

    // 2) 아웃박스 → Apps Script saveCollection
    state.outbox.push({
      id: 'o' + Date.now() + Math.random().toString(36).slice(2, 7),
      createdAt: new Date().toISOString(),
      status: 'pending',
      payload: { action: 'saveCollection', code: String(c.code), name: c.name, date: date, amount: amount, method: method, memo: memo }
    });
    save();

    closeSheet('#collectSheet');
    renderChips(); renderList(); renderLog(); renderSettings();
    if (state.detailCode && String(state.detailCode) === String(c.code) && $('#detailSheet').classList.contains('open')) {
      renderDetail(findCustomer(c.code), null);
    }

    var afterText = Number(c.unpaid) > 0 ? '미수 ' + fmtNum(c.unpaid) + '원 남음' : '미수금 없음';
    if (!state.meta.url) {
      toast(fmtNum(amount) + '원 수금 · ' + afterText + ' (폰에만 저장)', 'warn');
    } else {
      toast(fmtNum(amount) + '원 수금 · ' + afterText, 'ok');
      flushOutbox();
    }
  }

  /* 고친 수금 한 건을 폰 안 상태에 반영 (시트가 돌려준 record·customer 가 있으면 그 값을 씁니다) */
  function applyCollectEdit(ref, v, rec, customer) {
    var date = rec && rec.date ? isoFromAny(rec.date) : v.date;
    var amount = rec && rec.amount !== undefined && rec.amount !== null ? Number(rec.amount) : Number(v.amount);
    var memoCell = rec && rec.memo !== undefined ? String(rec.memo) : [v.method, v.memo].filter(String).join(' · ');

    // 1) 폰에 남긴 수금 기록
    if (ref.id) {
      var x = collectionById(ref.id);
      if (x) {
        x.date = date; x.amount = amount; x.method = v.method; x.memo = v.memo;
        if (rec && Number(rec.row)) x.sheetRow = Number(rec.row);
      }
    }

    // 2) 거래처 누적수금·미수금
    var c = findCustomer(ref.code);
    if (customer) {
      if (c) Object.assign(c, customer);
    } else if (c) {
      var delta = amount - Number(ref.amount || 0);
      var sales = Number(c.sales || 0);
      c.collected = Number(c.collected || 0) + delta;
      c.unpaid = sales > 0 ? (sales - c.collected) : (Number(c.unpaid || 0) - delta);
    }

    // 3) 이 폰의 최근 거래 내역 사본도 함께 고친다
    var list = state.txCache[ref.code] || state.txCache[String(ref.code)];
    if (list && list.length) {
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        if (String(t.type) !== '수금') continue;
        if (isoFromAny(t.date) !== isoFromAny(ref.date)) continue;
        if (Number(t.amount) !== Number(ref.amount)) continue;
        t.date = date; t.amount = amount; t.memo = memoCell;
        if (rec && Number(rec.row)) t.row = Number(rec.row);
        break;
      }
      try { sessionStorage.setItem('swgas.tx.' + ref.code, JSON.stringify(list)); } catch (e) {}
    }
  }

  /* 수금 기록 수정 — 아직 시트로 안 간 건은 아웃박스에서, 간 건은 시트 updateCollection 으로 */
  function saveCollectEdit(ref, v) {
    if (!ref) return;
    var doneText = '수금 기록을 고쳤습니다';
    var finish = function (rec, customer) {
      applyCollectEdit(ref, v, rec, customer);
      save();
      closeSheet('#collectSheet');
      renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
      if (state.detailCode && String(state.detailCode) === String(ref.code)) refreshDetail(ref.code);
      toast(doneText, 'ok');
    };

    // 1) 아직 시트로 안 올린 수금 — 아웃박스에 담긴 값을 고친다
    var item = null;
    if (ref.id) {
      item = state.outbox.filter(function (o) {
        return o.status === 'pending' && o.payload && o.payload.action === 'saveCollection' &&
          String(o.payload.code) === String(ref.code) &&
          isoFromAny(o.payload.date) === isoFromAny(ref.date) &&
          Number(o.payload.amount) === Number(ref.amount);
      })[0] || null;
    }
    if (item) {
      item.payload.date = v.date;
      item.payload.amount = v.amount;
      item.payload.method = v.method;
      item.payload.memo = v.memo;
      doneText = '수금 기록을 고쳤습니다 · 시트로 올릴 때 함께 반영됩니다';
      finish(null, null);
      return;
    }

    // 2) 시트 연결이 없으면 폰 안에서만 고친다
    if (!state.meta.url) {
      if (ref.kind === 'tx' && ref.row) { toast('구글 시트 연결이 있어야 기록을 고칠 수 있습니다', 'warn'); return; }
      doneText = '수금 기록을 고쳤습니다 (폰에만 저장)';
      finish(null, null);
      return;
    }

    // 3) 시트 최근거래내역의 그 줄을 고친다
    var payload = {
      action: 'updateCollection',
      code: String(ref.code),
      row: Number(ref.row) || 0,
      date: v.date,
      amount: v.amount,
      method: v.method,
      memo: v.memo,
      orig: { date: isoFromAny(ref.date), amount: Number(ref.amount) || 0, memo: ref.orig || '' }
    };
    toast('시트에 고치는 중…');
    apiPost(payload).then(function (r) {
      if (r && r.ok) {
        finish(r.record || null, r.customer || null);
      } else {
        toast('고치지 못했습니다: ' + ((r && r.error) || '시트 응답 오류'), 'err');
      }
    }).catch(function (e) {
      toast('고치지 못했습니다: ' + (e && e.message ? e.message : '연결을 확인해 주세요'), 'err');
    });
  }

  /* ------------------------------ 🚫 거래중지 ------------------------------ */

  function openStop(code) {
    var c = findCustomer(code);
    if (!c || isStopped(c)) return;
    state.stopCode = String(code);
    var unpaid = Number(c.unpaid || 0);
    $('#stopSub').textContent = '거래중지 확인';
    $('#stopName').textContent = c.name + (c.address ? ' · ' + c.address : '');
    $('#stopUnpaid').textContent = unpaid > 0
      ? '남은 미수금 ' + fmtNum(unpaid) + '원 → 수금으로 정리해 0원'
      : '남은 미수금 없음';
    $('#stopUnpaid').className = 'stop-unpaid' + (unpaid > 0 ? ' has' : '');
    openSheet('#stopSheet');
  }

  /* 확인을 누르면 폰에 먼저 반영하고(목록에서 바로 숨김) 시트로 보낸다 */
  function doStop() {
    var c = findCustomer(state.stopCode);
    closeSheet('#stopSheet');
    if (!c) return;
    if (isStopped(c)) { toast('이미 거래중지된 거래처입니다', 'warn'); return; }

    var date = todayISO();
    var name = c.name;
    var unpaid = Number(c.unpaid || 0);
    if (unpaid > 0) {
      // 미수금을 수금으로 돌려 0원으로 (시트의 saveCollection 과 같은 계산)
      c.collected = Number(c.collected || 0) + unpaid;
      c.unpaid = 0;
      state.collections.unshift({
        id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6),
        createdAt: new Date().toISOString(),
        date: date, code: String(c.code), name: name,
        amount: unpaid, method: '거래중지', memo: '미수 정리'
      });
      addTxLocal(c.code, {
        date: date, type: '수금', item: '수금', spec: '', qty: '', price: '',
        amount: unpaid, memo: '거래중지 미수 정리'
      });
    }
    c.note = c.note ? '거래중지 · ' + c.note : '거래중지';

    state.outbox.push({
      id: 'o' + Date.now() + Math.random().toString(36).slice(2, 7),
      createdAt: new Date().toISOString(),
      status: 'pending',
      payload: { action: 'stopCustomer', code: String(c.code), name: name, date: date }
    });
    save();

    closeSheet('#detailSheet');
    renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();

    var doneText = name + ' 거래중지' + (unpaid > 0 ? ' · 미수금 ' + fmtNum(unpaid) + '원 정리' : '');
    if (!state.meta.url) {
      toast(doneText + ' (폰에만 저장)', 'warn');
    } else {
      toast(doneText, 'ok');
      flushOutbox();
    }
  }

  function addTxLocal(code, tx) {
    var key = String(code);
    var list = state.txCache[key];
    if (!list) list = state.txCache[key] = [];
    list.unshift(tx);
    try { sessionStorage.setItem('swgas.tx.' + key, JSON.stringify(list)); } catch (e) {}
  }

  /* ------------------------------ 상세 ------------------------------ */

  function openDetail(code) {
    var c = findCustomer(code);
    if (!c) return;
    state.detailCode = String(code);
    renderDetail(c, null);
    openSheet('#detailSheet');

    if (state.meta.url) refreshDetail(code);
    loadPhotos(code);
    /* 📋 이 거래처 안전점검표 기록이 있으면 상세(성명·서명)를 미리 받아 둡니다 */
    if (state.meta.url) {
      var hasInsp = inspMerge().some(function (r) { return inspForCustomer(r, c); });
      if (hasInsp) {
        loadInspFull(false).then(function () {
          if (String(state.detailCode) === String(code) && $('#detailSheet').classList.contains('open')) renderDetailInsp(code);
        }).catch(function () { /* 오프라인·실패 시 요약 목록만 */ });
      }
    }
  }

  /* 시트에서 이 거래처의 체크·거래를 다시 받아 상세를 다시 그립니다 */
  function refreshDetail(code) {
    if (!state.meta.url) return Promise.resolve();
    return apiGet('action=customer&code=' + encodeURIComponent(code) + '&tx=600').then(function (d) {
      if (!d || !d.ok) return;
      if (d.customer) {
        var i = state.customers.findIndex(function (x) { return String(x.code) === String(code); });
        if (i >= 0) state.customers[i] = d.customer;
        renderDetail(d.customer, d);
        save(); renderList();
      }
    }).catch(function () { /* 오프라인: 폰에 있는 기록만 보여줌 */ });
  }

  function renderDetail(c, remote) {
    var due = dueInfo(c);
    var stopped = isStopped(c);
    var checks = state.checks.filter(function (x) { return String(x.code) === String(c.code); });
    var tx = remote ? (remote.transactions || []) : (state.txCache[c.code] || state.txCache[String(c.code)] || null);
    if (remote && remote.transactions) {
      state.txCache[c.code] = remote.transactions;
      try { sessionStorage.setItem('swgas.tx.' + c.code, JSON.stringify(remote.transactions)); } catch (e) {}
    }
    if (!tx) {
      try { tx = JSON.parse(sessionStorage.getItem('swgas.tx.' + c.code) || 'null'); } catch (e) { tx = null; }
      if (tx) state.txCache[c.code] = tx;
    }

    // 이 폰에서 방금 남긴 수금 건을 시트 내역과 합쳐 최근 순으로
    // (이미 시트에 올라간 건은 같은 날짜·금액으로 보여 두 번 나오지 않게 걷어낸다)
    var remoteCount = {};
    (tx || []).forEach(function (t) {
      if (String(t.type) !== '수금') return;
      var k = String(t.date) + '|' + Number(t.amount);
      remoteCount[k] = (remoteCount[k] || 0) + 1;
    });
    var localTx = state.collections.filter(function (x) { return String(x.code) === String(c.code); })
      .filter(function (x) {
        var k = String(x.date) + '|' + Number(x.amount);
        if (remoteCount[k]) { remoteCount[k]--; return false; }
        return true;
      })
      .map(function (x) {
        return {
          date: x.date, type: '수금', item: '수금', spec: '', amount: x.amount,
          memo: [x.method, x.memo].filter(String).join(' · '), local: true, colId: x.id
        };
      });
    var txAll = sortTx((tx || []).concat(localTx));

    $('#detailTitle').textContent = c.name;
    $('#detailSub').textContent = (c.contactNote ? c.contactNote + ' · ' : '') + (c.address || '주소 없음');

    var html = '';
    html += '<div class="detail-hero">';
    html += '<div class="detail-badges">' +
      supBadge(c) +
      '<span class="badge ' + (c.kind === '매달' ? 'monthly' : 'general') + '">' + (c.kind === '매달' ? '매달 거래처' : '일반 거래처') + '</span>' +
      taxBadge(c) +
      inspBadge(c) +
      '<span class="due ' + due.cls + '">' + due.text + '</span>' +
      (stopped ? '<span class="badge stopped">거래중지</span>' : '') +
      (c.phone ? '' : '<span class="badge general">연락처 없음</span>') +
      '</div>';
    if (c.address) {
      html += '<div class="detail-addr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span>' + esc(c.address) + '</span></div>';
    }
    var tels = String(c.phone || '').split(/[\/,;]+/).map(function (t) { return t.trim(); }).filter(function (t) { return digits(t).length >= 7; });
    html += '<div class="detail-actions">';
    if (tels.length) {
      tels.forEach(function (t) {
        html += '<a class="btn tel-btn" href="tel:' + esc(digits(t)) + '">' +
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h3l2 5-2.5 1.5a12 12 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>' +
          esc(t) + '</a>';
      });
    } else {
      html += '<a class="btn" href="#" aria-disabled="true">연락처 없음</a>';
    }
    html += '<a class="btn map-btn" target="_blank" rel="noopener" href="https://map.naver.com/p/search/' + encodeURIComponent(c.name + ' ' + (c.address || '')) + '">네이버지도</a>' +
      '</div>';
    html += '<div class="detail-pair">' +
      '<a class="btn primary" href="inspection/?code=' + encodeURIComponent(c.code) + '">📋 안전점검표 작성</a>' +
      '<button class="btn collect" id="detailCollect" type="button">💰 수금 기록</button>' +
      '</div>';
    html += '<button class="btn plan-btn' + (isPlanned(c.code) ? ' on' : '') + '" id="detailPlan" type="button">' +
      (isPlanned(c.code) ? '🚚 오늘 일정 — 빼기' : '🚚 오늘 일정에 넣기') + '</button>';

    html += '<div class="money">' +
      moneyCell('누적 매출', c.sales) +
      moneyCell('누적 수금', c.collected) +
      unpaidCell(c) +
      '</div>';
    html += '</div>';

    /* 📷 사진 — 거래처의 보일러·탱크·표지판 사진 (시트 ‘거래처사진’ + 드라이브) */
    html += '<div class="block" id="photoBlock">' +
      '<div class="block-title">📷 사진 <span class="right" id="photoCount"></span>' +
      '<button class="blk-more" id="photoAddBtn" type="button">+ 사진 추가</button></div>' +
      '<div id="photoBody"></div></div>';

    // 최근 체크
    html += '<div class="block"><div class="block-title">최근 체크 <span class="right">' + (checks.length || 0) + '건</span></div>';
    if (!checks.length) {
      html += '<div class="loading-line">폰에 저장된 체크 기록이 없습니다</div>';
    } else {
      html += '<ul class="hist">';
      checks.slice(0, 8).forEach(function (x) {
        var sub = [];
        if (x.level !== '' && x.level != null) sub.push('잔량 ' + x.level + '%');
        if (x.usage !== '' && x.usage != null) sub.push('사용 ' + (x.usage > 0 ? '+' : '') + fmtNum(x.usage));
        var pay = payAmount(x.memo);
        var memo = memoText(x.memo, c.name);
        if (pay && memo.indexOf('선입금') === 0) memo = memo.replace(/^선입금\s*[\d,]+\s*원\s*[·,]?\s*/, '');
        if (memo) sub.push(memo);
        html += '<li><span class="d">' + esc(fmtDateShort(x.date)) + '</span><span class="b">' +
          '<div class="main">' + (x.vessel ? esc(x.vessel) : '용기 기록 없음') +
          (x.meter !== '' && x.meter != null ? ' · <span style="font-variant-numeric:tabular-nums">' + fmtNum(x.meter) + '</span>' : '') +
          (pay ? '<span class="paytag">선입금 ' + esc(pay) + '원</span>' : '') + '</div>' +
          (sub.length ? '<div class="sub">' + esc(sub.join(' · ')) + '</div>' : '') + '</span>' +
          checkActs(x) + '</li>';
      });
      html += '</ul>';
    }
    html += '</div>';

    // 최근 거래
    html += '<div class="block"><div class="block-title">최근 거래 내역 <span class="right">V020 장부</span>' +
      '<button class="blk-more" id="detailTxMore" type="button">전체 보기 ›</button></div>';
    if (!tx && !localTx.length) {
      html += '<div class="loading-line">' + (state.meta.url ? '불러오는 중…' : '시트를 연결하면 거래 내역이 보입니다') + '</div>';
    } else if (!txAll.length) {
      html += '<div class="loading-line">거래 내역이 없습니다</div>';
    } else {
      html += '<ul class="hist tx-row">';
      txAll.slice(0, 12).forEach(function (t) {
        var amt = Number(t.amount || 0);
        var isCol = String(t.type) === '수금';
        /* 수금 줄에는 고칠 수 있는 '수정' 버튼을 붙인다 (폰에 남긴 건은 그 기록을 고친다) */
        var acts = '';
        if (isCol) {
          var rec = t.local && t.colId ? collectionById(t.colId) : null;
          if (rec) acts = colActs(collectRefFromRecord(rec));
          else acts = colActs(collectRefFromTx(t, c.code));
        }
        var spec = String(t.spec || '').replace(/\s/g, '').toLowerCase();
        var vol = spec === 'm³' || spec === 'm3' || /저압/.test(String(t.item || ''));
        if (vol && String(t.type || '') !== '수금') {
          // 📅 체적 매출은 사용량(m³)·검침 지침·단가를 한 줄에 함께 보여 준다
          var q = txQty(t);
          var sub = [];
          if (t.memo) sub.push('지침 ' + t.memo);
          if (t.price !== '' && t.price != null && Number(t.price) > 0) sub.push('단가 ' + fmtNum(t.price) + '원');
          sub.push('매출');
          html += '<li class="vol"><span class="d">' + esc(fmtDateShort(t.date)) + '</span>' +
            '<span class="b"><div class="main">' +
              (q !== '' ? '<b class="q">' + esc(fmtNum(q)) + '</b><span class="u">m³</span>' : '<span class="u">체적</span>') +
              '<span class="tag">' + esc(t.item || '') + '</span></div>' +
            '<div class="sub">' + esc(sub.join(' · ')) + '</div></span>' +
            '<span class="amt out">' + fmtNum(amt) + '</span></li>';
          return;
        }
        html += '<li><span class="d">' + esc(fmtDateShort(t.date)) + '</span>' +
          '<span class="b"><div class="main">' + esc(t.item || '-') + (t.spec ? ' ' + esc(t.spec) : '') + '</div>' +
          '<div class="sub">' + esc(t.type) + (t.memo ? ' · ' + esc(t.memo) : '') + '</div></span>' +
          '<span class="amt ' + (isCol ? 'in' : 'out') + '">' + (isCol ? '−' : '') + fmtNum(amt) + '</span>' +
          acts + '</li>';
      });
      html += '</ul>';
    }
    html += '</div>';

    // 정보
    html += '<div class="block"><div class="block-title">거래처 정보</div><div class="info-list">';
    html += '<div class="row row-btn" id="detailInfo" role="button" tabindex="0">' +
      '<span class="k">사업자번호</span>' +
      '<span class="v">' + (c.bizNo ? esc(bizNoText(c.bizNo)) : '<span class="muted">없음</span>') +
      (c.taxInvoice ? ' <span class="tax-inline">🧾 발행 대상</span>' : '') +
      ' <b class="m-go">수정 ›</b></span></div>';
    var ins = inspOf(c);
    html += '<div class="row"><span class="k">안전점검</span><span class="v">' +
      (ins.date
        ? '<b>' + esc(fmtDateKo(ins.date)) + '</b> 완료' + (ins.count > 1 ? ' · 시트에 ' + ins.count + '건' : '')
        : '<span class="muted">시트에 점검 기록 없음</span>') +
      '</span></div>';
    if (c.phone) html += row('연락처', c.phone);
    if (c.contactNote) html += row('용도 · 담당', c.contactNote);
    if (c.rawName) html += row('장부 원문', c.rawName);
    var rdate = readingDateOf(c);
    html += row('최근 검침', (rdate ? fmtDateKo(rdate) : '—') + (c.lastReading !== '' && c.lastReading != null ? ' · ' + fmtNum(c.lastReading) : ''));
    html += row('최근 체크', c.lastCheck ? fmtDateKo(c.lastCheck) : '—');
    if (c.unitPrice !== '' && c.unitPrice != null) {
      var pKg = pressureInfo(c);
      html += row('체적 단가', fmtNum(c.unitPrice) + '원/m³' + (pKg ? ' · ' + fmtNum(Math.round(Number(c.unitPrice) * pKg.factor)) + '원/kg' : '') + (c.priceBasis ? ' (' + c.priceBasis + ')' : ''));
    }
    if (c.note) html += row('비고', c.note);
    html += row('거래처코드', c.code);
    html += '</div></div>';

    /* 📋 안전점검표 기록 — 이 거래처에 작성된 점검표 (누르면 상세 확인, v1.4.27) */
    var custInsp = inspMerge().filter(function (r) { return inspForCustomer(r, c); });
    html += '<div class="block" id="detailInspBlock"><div class="block-title">📋 안전점검표 기록 ' +
      '<span class="right" id="detailInspCount">' + custInsp.length + '건</span></div>' +
      '<div id="detailInspList">' + detailInspListHtml(custInsp) + '</div></div>';

    // 화면 맨 하단 — 거래를 그만둔 곳을 정리하는 자리
    if (!stopped) {
      html += '<div class="stop-zone">' +
        '<button class="btn danger" id="detailStop" type="button">🚫 거래중지</button>' +
        '<div class="stop-help">거래를 그만둔 곳이면 누르세요. 남은 미수금은 수금으로 정리되어 0원이 되고, 목록·검색에서 숨겨집니다.</div>' +
        '</div>';
    }

    $('#detailBody').innerHTML = html;
    // 청구서·입금영수증은 상세 화면에 불러온 거래·체크 내역을 그대로 쓴다 (v1.4.46)
    state.detailTx = txAll;
    state.detailChecks = checks;
    renderPhotos(c.code);
    var padd = $('#photoAddBtn');
    if (padd) padd.onclick = function () { pickPhoto(c); };
    var dcol = $('#detailCollect');
    if (dcol) dcol.onclick = function () { openCollect(c.code); };
    var dstop = $('#detailStop');
    if (dstop) dstop.onclick = function () { openStop(c.code); };
    var dplan = $('#detailPlan');
    if (dplan) dplan.onclick = function () { togglePlan(c.code); };
    /* 💰 미수금 칸·거래 내역 전체 보기 → 작년까지 날짜별 내역 */
    var dub = $('#detailUnpaidBtn');
    if (dub) dub.onclick = function () { openUnpaid(c.code); };
    var dmore = $('#detailTxMore');
    if (dmore) dmore.onclick = function () { openUnpaid(c.code); };
    var dinfo = $('#detailInfo');
    if (dinfo) dinfo.onclick = function () { openInfo(c.code); };
    $('#detailCheck').onclick = function () { closeSheet('#detailSheet'); setTimeout(function () { openCheck(c.code); }, 180); };
    var dinv = $('#detailInvoice');
    if (dinv) dinv.onclick = function () {
      if (!window.SwgasInvoice) return toast('청구서를 열지 못했습니다', 'err');
      /* 입금계좌 문구는 설정에 저장된 값만 쓴다 (v1.4.43 — 코드에 계좌번호를 두지 않음) */
      window.SWGAS_SUPPLIER = { account: state.meta.accountText || '', accountSw: state.meta.accountTextSw || '' };
      window.SwgasInvoice.open(c, state.detailTx || [], state.detailChecks || [], { toast: toast });
    };
    $('#detailTel').onclick = function () {
      var first = String(c.phone || '').split(/[\/,;]+/).map(function (t) { return digits(t); }).filter(function (t) { return t.length >= 7; })[0];
      if (!first) return toast('연락처가 없습니다', 'warn');
      location.href = 'tel:' + first;
    };
  }

  /* ------------------------------ 📷 사진 ------------------------------ */
  /* 사진 원본은 드라이브에, 목록은 시트 ‘거래처사진’ 탭에 있습니다(Code.gs 1.3.6). */

  /* 사진 목록·올리기·지우기가 시트 백엔드(1.3.6)를 만나지 못했을 때의 안내말 */
  function photoErrText(msg) {
    var m = String(msg || '');
    if (m.indexOf('알 수 없는 요청') >= 0 || m.indexOf('photoUpload') >= 0 ||
        m.indexOf('photoDelete') >= 0 || m.indexOf('photoImage') >= 0) {
      return '사진 기능은 구글 시트 백엔드(Code.gs 1.3.6)를 배포한 뒤에 쓸 수 있습니다';
    }
    if (!m) return '사진을 불러오지 못했습니다';
    if (/Failed to fetch|NetworkError|load failed/i.test(m)) return '사진을 불러오지 못했습니다 · 연결을 확인하세요';
    return '사진을 불러오지 못했습니다 (' + m.slice(0, 60) + ')';
  }

  function loadPhotos(code, force) {
    var key = String(code);
    var now = Date.now();
    if (!state.meta.url) {
      if (!state.photos[key]) state.photos[key] = [];
      renderPhotos(key);
      return;
    }
    if (!force && state.photos[key] && (now - (state.photosAt[key] || 0) < 30000)) {
      renderPhotos(key);
      return;
    }
    apiGet('action=photos&code=' + encodeURIComponent(key))
      .then(function (d) {
        if (!d || !d.ok) throw new Error((d && d.error) || '사진 목록을 받지 못했습니다');
        state.photos[key] = d.photos || [];
        state.photosAt[key] = Date.now();
        state.photosErr = state.photosErr || {};
        state.photosErr[key] = '';
        if (String(state.detailCode) === key) renderPhotos(key);
      })
      .catch(function (err) {
        if (!state.photos[key]) state.photos[key] = [];
        state.photosErr = state.photosErr || {};
        state.photosErr[key] = photoErrText(err && err.message);
        if (String(state.detailCode) === key) renderPhotos(key, true);
      });
  }

  function renderPhotos(code, failed) {
    var box = $('#photoBody');
    if (!box) return;
    var key = String(code);
    var list = state.photos[key];
    var cnt = $('#photoCount');
    if (!list) {
      if (cnt) cnt.textContent = '';
      box.innerHTML = '<div class="loading-line">' +
        (state.meta.url ? '사진을 불러오는 중…' : '시트를 연결하면 사진이 보입니다') + '</div>';
      return;
    }
    if (cnt) cnt.textContent = list.length ? list.length + '장' : '';
    if (!list.length) {
      var why = (state.photosErr && state.photosErr[key]) || '';
      box.innerHTML = failed || why
        ? '<div class="photo-empty">' + esc(why || '사진을 불러오지 못했습니다') +
          '<small>사진은 구글 드라이브 ‘서원가스_거래처_사진’ 폴더에 모입니다</small></div>'
        : '<div class="photo-empty">이 거래처 사진이 아직 없습니다<small>보일러·탱크 명판이나 가스통 자리를 찍어 두면 다음에 찾기 쉬워집니다</small></div>';
      return;
    }
    var html = '<div class="photo-grid">';
    list.forEach(function (p, i) {
      var cap = p.caption || '';
      html += '<button class="photo-cell" type="button" data-pi="' + i + '">' +
        '<img alt="' + esc(cap || '사진') + '" data-fid="' + esc(p.fileId || '') + '">' +
        '<span class="pc-txt">' +
          (cap ? '<span class="cap">' + esc(cap) + '</span>' : '') +
          '<span class="dt">' + esc(fmtMonthDay(p.savedAt)) + '</span>' +
        '</span></button>';
    });
    html += '</div>';
    box.innerHTML = html;
    $$('.photo-cell', box).forEach(function (b) {
      b.onclick = function () { openPhotoView(key, Number(b.getAttribute('data-pi'))); };
    });
    fillPhotos(box);
  }

  /* 썬네일 그림은 한 장씩 받아 채웁니다 (한 번 받은 사진은 기억해 둡니다) */
  function fillPhotos(box) {
    $$('img[data-fid]', box).forEach(function (img) {
      var fid = img.getAttribute('data-fid');
      if (!fid) return;
      if (state.photoImg[fid]) { img.src = state.photoImg[fid]; return; }
      loadPhotoImage(fid, function (url) { if (url) img.src = url; });
    });
  }

  function loadPhotoImage(fileId, cb) {
    if (state.photoImg[fileId]) return cb(state.photoImg[fileId]);
    if (state.photoLoading[fileId]) { state.photoLoading[fileId].push(cb); return; }
    state.photoLoading[fileId] = [cb];
    function done(url) {
      var waits = state.photoLoading[fileId] || [];
      delete state.photoLoading[fileId];
      waits.forEach(function (f) { try { f(url); } catch (e) {} });
    }
    apiGet('action=photoImage&fileId=' + encodeURIComponent(fileId))
      .then(function (d) {
        var url = d && d.ok ? (d.dataUrl || '') : '';
        if (url) state.photoImg[fileId] = url;
        done(url);
      })
      .catch(function () { done(''); });
  }

  /* 큰 사진 보기 */
  function openPhotoView(code, idx) {
    var list = state.photos[String(code)] || [];
    var p = list[idx];
    if (!p) return;
    state.photoCode = String(code);
    state.photoIdx = idx;
    var img = $('#photoViewImg');
    img.removeAttribute('src');
    if (state.photoImg[p.fileId]) img.src = state.photoImg[p.fileId];
    else loadPhotoImage(p.fileId, function (url) { if (url) img.src = url; });
    $('#photoViewCap').textContent = p.caption || '';
    $('#photoViewMeta').textContent = p.savedAt || '사진';
    $('#photoViewDel').hidden = false;
    $('#photoViewDel').disabled = false;
    $('#photoViewDel').textContent = '삭제';
    $('#photoViewConfirm').hidden = true;
    $('#photoView').hidden = false;
    requestAnimationFrame(function () { $('#photoView').classList.add('open'); });
  }

  function closePhotoView() {
    var el = $('#photoView');
    if (!el || el.hidden) return;
    el.classList.remove('open');
    setTimeout(function () {
      el.hidden = true;
      $('#photoViewImg').removeAttribute('src');
    }, 200);
  }

  /* 사진 지우기 — 앱 기본 확인창 대신 화면 안에서 한 번 더 묻습니다 */
  function deletePhoto() {
    var key = state.photoCode;
    var list = state.photos[key] || [];
    var p = list[state.photoIdx];
    if (!p) return;
    var yes = $('#photoViewDelYes');
    yes.disabled = true;
    yes.textContent = '지우는 중…';
    apiPost({ action: 'photoDelete', id: p.id, fileId: p.fileId || '' })
      .then(function (d) {
        yes.disabled = false;
        yes.textContent = '지우기';
        if (!d || !d.ok) {
          toast(photoErrText((d && d.error) || ''), 'err');
          return;
        }
        state.photos[key] = list.filter(function (x) { return x.id !== p.id; });
        state.photosAt[key] = Date.now();
        closePhotoView();
        renderPhotos(key);
        toast('사진을 지웠습니다', 'ok');
      })
      .catch(function () {
        yes.disabled = false;
        yes.textContent = '지우기';
        toast('사진을 지우지 못했습니다 (연결을 확인하세요)', 'err');
      });
  }

  /* 사진 고르기 → 긴 변 1280px · JPEG 0.78 로 줄이기 */
  function pickPhoto(c) {
    state.photoTarget = String(c.code);
    if (!state.meta.url) return toast('시트를 연결하면 사진을 올릴 수 있습니다', 'warn');
    var input = $('#photoFile');
    input.value = '';
    input.click();
  }

  function shrinkPhoto(file, cb) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      var MAX = 1280;
      var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
      if (!w || !h) { URL.revokeObjectURL(url); return cb(new Error('사진 크기를 읽지 못했습니다')); }
      var k = Math.min(1, MAX / Math.max(w, h));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * k));
      cv.height = Math.max(1, Math.round(h * k));
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      var dataUrl = cv.toDataURL('image/jpeg', 0.78);
      cb(null, { dataUrl: dataUrl, kb: Math.max(1, Math.round(dataUrl.length * 0.75 / 1024)) });
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      cb(new Error('사진을 읽지 못했습니다'));
    };
    img.src = url;
  }

  function openPhotoAdd(code, shot) {
    state.photoTarget = String(code);
    state.photoShot = shot;
    $('#photoAddPreview').src = shot.dataUrl;
    $('#photoAddMemo').value = '';
    $('#photoAddSub').textContent = (findCustomer(code) || {}).name || '거래처';
    $('#photoAddHint').textContent = '긴 변 1280px · JPEG · ' + shot.kb + 'KB';
    $('#photoAddSave').disabled = false;
    $('#photoAddSave').textContent = '올리기';
    openSheet('#photoAddSheet');
  }

  function savePhoto() {
    var code = state.photoTarget;
    var shot = state.photoShot;
    if (!code || !shot) return;
    var c = findCustomer(code) || { code: code, name: '' };
    var memo = String($('#photoAddMemo').value || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    var btn = $('#photoAddSave');
    btn.disabled = true;
    btn.textContent = '올리는 중…';
    apiPost({
      action: 'photoUpload',
      code: String(code),
      name: c.name || '',
      caption: memo,
      fileName: '',
      dataUrl: shot.dataUrl
    })
      .then(function (d) {
        btn.disabled = false;
        btn.textContent = '올리기';
        if (!d || !d.ok) {
          toast(photoErrText((d && d.error) || ''), 'err');
          return;
        }
        var p = d.photo || {};
        if (p.id) {
          var key = String(code);
          var list = (state.photos[key] || []).filter(function (x) { return x.id !== p.id; });
          list.unshift(p);
          state.photos[key] = list;
          state.photosAt[key] = Date.now();
          if (p.dataUrl) state.photoImg[p.fileId] = p.dataUrl;
        }
        state.photoShot = null;
        closeSheet('#photoAddSheet');
        renderPhotos(String(code));
        toast('사진을 올렸습니다', 'ok');
      })
      .catch(function () {
        btn.disabled = false;
        btn.textContent = '올리기';
        toast('사진을 올리지 못했습니다 (연결을 확인하세요)', 'err');
      });
  }

  /* 체적 매출 한 줄의 사용량 — 수량 칸이 비면 메모의 '전~후' 지침 차이로 계산 */
  function txQty(t) {
    var q = (t.qty === '' || t.qty == null) ? '' : Number(t.qty);
    if (q !== '' && !isNaN(q) && q > 0) return q;
    var m = String(t.memo || '').match(/(\d+(?:\.\d+)?)\s*[~\-–]\s*(\d+(?:\.\d+)?)/);
    if (!m) return '';
    var d = Math.round((Number(m[2]) - Number(m[1])) * 1000) / 1000;
    return d > 0 ? d : '';
  }

  function row(k, v) {
    return '<div class="row"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '</span></div>';
  }

  function moneyCell(k, v, red) {
    return '<div class="m"><div class="k">' + esc(k) + '</div>' +
      '<div class="v' + (red ? ' red' : '') + '">' + fmtMoney(v) +
      '<small>' + fmtNum(v) + '원</small></div></div>';
  }

  /* 미수금 칸 — 눌러서 작년까지 날짜별 거래 내역을 봅니다 (0원이어도 열립니다) */
  function unpaidCell(c) {
    var n = Number(c.unpaid || 0);
    return '<button type="button" class="m m-btn" id="detailUnpaidBtn" aria-haspopup="dialog">' +
      '<div class="k">미수금 <b class="m-go" aria-hidden="true">내역 ›</b></div>' +
      '<div class="v' + (n > 0 ? ' red' : '') + '">' + fmtMoney(c.unpaid) +
      '<small>' + fmtNum(c.unpaid) + '원</small></div></button>';
  }

  /* ── 🧾 사업자번호 · 세금계산서 발행 대상 ──────────────────── */

  function openInfo(code) {
    var c = findCustomer(code);
    if (!c) return;
    state.infoCode = String(code);
    $('#infoSub').textContent = c.name + (c.address ? ' · ' + c.address : '');
    $('#infoBizNo').value = c.bizNo ? bizNoText(c.bizNo) : '';
    $('#infoTax').checked = !!c.taxInvoice;
    $('#infoBizHint').textContent = c.bizNo
      ? '장부(시트)에 저장된 번호입니다'
      : '번호를 넣으면 말일 전자세금계산서 발행 때 바로 찾을 수 있습니다';
    openSheet('#infoSheet');
  }

  function saveInfo() {
    var code = state.infoCode;
    var c = code ? findCustomer(code) : null;
    if (!c) return;
    var bizNo = bizNoText($('#infoBizNo').value);
    var tax = !!$('#infoTax').checked;
    var d = digits(bizNo);
    if (d && d.length !== 10) return toast('사업자번호는 숫자 10자리입니다', 'warn');
    closeSheet('#infoSheet');
    saveCustomerInfo(code, bizNo, tax);
  }

  /* 폰에 먼저 넣고 시트(Apps Script 1.3.5)에도 보냅니다. 시트가 아직 구버전이면
     meta.infoPending 에 남겨 두었다가 다음 동기화 때 다시 보냅니다. */
  function saveCustomerInfo(code, bizNo, tax) {
    var c = findCustomer(code);
    if (!c) return;
    var payload = { action: 'saveCustomerInfo', code: String(code), bizNo: bizNo, taxInvoice: tax ? 'Y' : '' };
    c.bizNo = bizNo;
    c.taxInvoice = !!tax;
    save();
    renderList();
    if (state.detailCode && String(state.detailCode) === String(code) && $('#detailSheet').classList.contains('open')) {
      renderDetail(c, null);
    }
    if (!state.meta.url) {
      state.meta.infoPending[code] = payload; save();
      toast('폰에 저장했습니다 · 시트에 연결하면 함께 저장됩니다', 'warn');
      return;
    }
    apiPost(payload).then(function (r) {
      if (r && r.ok) {
        delete state.meta.infoPending[code]; save();
        if (r.customer) {
          var i = state.customers.findIndex(function (x) { return String(x.code) === String(code); });
          if (i >= 0) { state.customers[i] = r.customer; save(); }
        }
        toast('시트에 저장했습니다', 'ok');
        renderList();
      } else if (r && /알 수 없는 요청/.test(String(r.error || ''))) {
        state.meta.infoPending[code] = payload; save();
        toast('폰에 저장했습니다 · 시트 저장은 Code.gs 1.3.5를 다시 배포한 뒤에 됩니다', 'warn');
      } else {
        state.meta.infoPending[code] = payload; save();
        toast('시트에 못 올렸습니다 · ' + ((r && r.error) || '연결을 확인해 주세요'), 'warn');
      }
    }).catch(function () {
      state.meta.infoPending[code] = payload; save();
      toast('폰에 저장했습니다 · 연결되면 시트로 올립니다', 'warn');
    });
  }

  /* 동기화 때 아직 시트로 못 보낸 사업자번호를 다시 올립니다 */
  function flushInfoPending() {
    var pend = state.meta.infoPending || {};
    var codes = Object.keys(pend);
    if (!codes.length || !state.meta.url) return Promise.resolve();
    var chain = Promise.resolve();
    var moved = 0;
    codes.forEach(function (code) {
      chain = chain.then(function () {
        return apiPost(pend[code]).then(function (r) {
          if (r && r.ok) { delete state.meta.infoPending[code]; moved++; }
        }).catch(function () {});
      });
    });
    return chain.then(function () {
      if (moved) { save(); toast('사업자번호 ' + moved + '건을 시트에 올렸습니다', 'ok'); }
    });
  }

  /* ── 📋 안전점검 완료 여부 (시트 안전점검표 탭) ────────────────── */

  function readInspCache() {
    try {
      var raw = localStorage.getItem('swgas.insp.v1');
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function loadInspections(force) {
    var cached = readInspCache();
    if (!state.meta.url) {
      if (cached && cached.rows) applyInspRows(cached.rows, cached.at, true);
      return Promise.resolve();
    }
    if (!force && state.inspAt && (Date.now() - state.inspAt) < 6 * 3600 * 1000 && Object.keys(state.insp).length) {
      if ((!state.inspRows || !state.inspRows.length) && cached && cached.rows) {
        state.inspRows = cached.rows.map(normalizeInspSummary).filter(function (r) { return r.code || r.name; });
      }
      return Promise.resolve();
    }
    return apiGet('action=inspectionSummary').then(function (d) {
      if (d && d.ok && d.rows) { applyInspRows(d.rows, Date.now()); return; }
      if (d && /알 수 없는 요청/.test(String(d.error || ''))) {
        /* 아직 Code.gs 1.3.3·3·4 — 예전 점검 목록으로 대신합니다 (서명 이미지가 함께 오므로 건수를 작게) */
        return apiGet('action=getInspections&limit=200').then(function (d2) {
          if (d2 && d2.ok && d2.rows) applyInspRows(d2.rows, Date.now());
        });
      }
    }).catch(function () {
      if (cached && cached.rows) applyInspRows(cached.rows, cached.at, true);
    });
  }

  function applyInspRows(rows, at, quiet) {
    var map = {}, count = {};
    (rows || []).forEach(function (r) {
      if (!r) return;
      var code = String(r.code != null ? r.code : '').trim();
      if (!code && r.name) {
        var n = norm(r.name);
        for (var i = 0; i < state.customers.length; i++) {
          if (norm(state.customers[i].name) === n) { code = String(state.customers[i].code); break; }
        }
      }
      if (!code) return;
      var date = isoFromAny(r.date || r.inspectDate || (r.savedAt ? String(r.savedAt).slice(0, 10) : ''));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      count[code] = (count[code] || 0) + 1;
      if (!map[code] || map[code] < date) map[code] = date;
    });
    state.insp = map;
    state.inspCount = count;
    state.inspAt = at || Date.now();
    state.inspRows = (rows || []).map(normalizeInspSummary).filter(function (r) { return r.code || r.name; });
    try { localStorage.setItem('swgas.insp.v1', JSON.stringify({ at: state.inspAt, rows: rows })); } catch (e) {}
    save();
    if (!quiet) {
      renderList();
      if (state.tab === 'log') renderLog();
      if (state.detailCode && $('#detailSheet').classList.contains('open')) {
        var c = findCustomer(state.detailCode);
        if (c) renderDetail(c, null);
      }
    }
  }

  /* ── 📋 안전점검표 기록 조회 (v1.4.27) ──────────────────────────
     inspectionSummary(요약 목록) + 이 폰에 저장된 inspection/inspection.js 기록
     (localStorage swgas.inspect.v1)을 합쳐 보여 주고, 한 건을 누르면
     action=getInspections&limit=100 상세(점검 JSON·서명 이미지)를 받아 보여 줍니다. */

  var INSP_LOCAL_KEY = 'swgas.inspect.v1';   // inspection/inspection.js 의 STORE_KEY 와 같은 키
  var INSP_FULL_LIMIT = 100;
  var INSP_FULL_TTL = 5 * 60 * 1000;

  /* 점검결과 항목 가~파 13개 — 서식 원문 요약 (inspection/inspection.js ITEMS 와 같은 코드) */
  var INSP_ITEMS = [
    { code: '가', short: '가스계량기~연소기 접속부 누출·압력측정' },
    { code: '나', short: '가스용품 검사품(합격·KS) 표시' },
    { code: '다', short: '퓨즈콕·안전장치 설치' },
    { code: '라', short: '호스 T형 금지 · 호스밴드 접속' },
    { code: '마', short: '목욕탕·화장실 보일러 설치 금지' },
    { code: '바', short: '전용보일러실 설치' },
    { code: '사', short: '배기통 성능인증 제품' },
    { code: '아', short: '배기통 이탈 여부' },
    { code: '자', short: '용기 옥내 설치(보관)' },
    { code: '차', short: '배관 재질 적합(강관·동관·금속플렉시블호스)' },
    { code: '카', short: '일산화탄소 경보기 설치' },
    { code: '타', short: '그 밖에 가스사고 우려' },
    { code: '파', short: '권장사용기간 경과' }
  ];

  /* 요약 행(inspectionSummary) · 전체 행(getInspections)을 같은 모양으로 맞춥니다 */
  function normalizeInspSummary(r) {
    r = r || {};
    var date = isoFromAny(r.date || r.inspectDate || (r.savedAt ? String(r.savedAt).slice(0, 10) : ''));
    return {
      code: String(r.code != null ? r.code : '').trim(),
      name: String(r.name || ''),
      date: date,
      savedAt: String(r.savedAt || ''),
      supplierSigned: !!r.supplierSigned,
      consumerSigned: !!r.consumerSigned,
      local: false,
      sheet: '',
      record: null
    };
  }

  function readLocalInspRecords() {
    try {
      var d = JSON.parse(localStorage.getItem(INSP_LOCAL_KEY) || '[]');
      return Array.isArray(d) ? d : [];
    } catch (e) { return []; }
  }

  function localInspRow(rec) {
    rec = rec || {};
    var sig = rec.sig || {};
    return {
      code: String(rec.code != null ? rec.code : '').trim(),
      name: String(rec.name || ''),
      date: isoFromAny(rec.inspectDate || (rec.savedAt ? String(rec.savedAt).slice(0, 10) : '')),
      savedAt: String(rec.savedAt || ''),
      supplierSigned: !!rec.supplierSigned || !!sig.sup,
      consumerSigned: !!rec.consumerSigned || !!sig.cus,
      local: true,
      sheet: String(rec.sheet || ''),
      record: rec
    };
  }

  /* 시트 요약 목록 + 이 폰 저장분을 합쳐 최신순으로. 같은 날 같은 거래처면 시트 것을 씁니다 */
  function inspMerge() {
    var list = (state.inspRows || []).map(function (r) { return Object.assign({}, r); });
    readLocalInspRecords().forEach(function (rec) {
      var lr = localInspRow(rec);
      if (!lr.code && !lr.name) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(lr.date)) return;
      for (var j = 0; j < list.length; j++) {
        if (String(list[j].date) !== lr.date) continue;
        if (lr.code ? String(list[j].code) === lr.code : norm(list[j].name) === norm(lr.name)) {
          list[j].localRecord = rec;      // 시트 상세에 서명이 없을 때 폰 획으로 대신 그리기
          if (lr.supplierSigned) list[j].supplierSigned = true;
          if (lr.consumerSigned) list[j].consumerSigned = true;
          if (!list[j].name && lr.name) list[j].name = lr.name;
          return;
        }
      }
      list.push(lr);
    });
    list = list.filter(function (r) { return /^\d{4}-\d{2}-\d{2}$/.test(r.date) && (r.code || r.name); });
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.savedAt || '').localeCompare(String(a.savedAt || ''));
    });
    var map = {};
    list.forEach(function (r, i) {
      r.key = (r.local ? 'l:' : 's:') + r.code + '|' + r.name + '|' + r.date + '|' + r.savedAt + '|' + i;
      if (!r.local && state.inspFull && state.inspFull.rows) r.full = inspFindFull(r, state.inspFull.rows);
      map[r.key] = r;
    });
    state.inspMap = map;
    return list;
  }

  function inspFindFull(row, rows) {
    if (!rows || !rows.length) return null;
    var wantDate = row.date || isoFromAny(row.inspectDate || '');
    var wantCode = String(row.code || '').trim();
    var wname = norm(row.name);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r) continue;
      var d = isoFromAny(r.inspectDate || r.date || '');
      if (d !== wantDate) continue;
      var c = String(r.code != null ? r.code : '').trim();
      if (wantCode ? c === wantCode : norm(r.name) === wname) return r;
    }
    return null;
  }

  function inspForCustomer(r, c) {
    if (!r || !c) return false;
    if (r.code && String(r.code) === String(c.code)) return true;
    return !!norm(r.name) && norm(r.name) === norm(c.name);
  }

  function inspPerson(r) {
    if (!r) return '';
    if (r.full && r.full.person) return String(r.full.person);
    var lr = r.localRecord || (r.local ? r.record : null);
    return (lr && lr.person) ? String(lr.person) : '';
  }

  function inspResultsOf(r) {
    if (!r) return null;
    if (r.full && r.full.results) return r.full.results;
    if (r.localRecord && r.localRecord.results) return r.localRecord.results;
    if (r.record && r.record.results) return r.record.results;
    return null;
  }

  function inspBuCount(r) {
    var res = inspResultsOf(r);
    if (!res) return 0;
    var n = 0;
    Object.keys(res).forEach(function (k) { if (res[k] === '부') n++; });
    return n;
  }

  /* getInspections 전체 상세 — 한 번 받아 두고 5분 동안 재사용 */
  function loadInspFull(force) {
    if (!force && state.inspFull && state.inspFull.rows && (Date.now() - state.inspFull.at) < INSP_FULL_TTL) {
      return Promise.resolve(state.inspFull);
    }
    if (!state.meta.url) return Promise.reject(new Error('시트에 연결되어 있지 않습니다'));
    return apiGet('action=getInspections&limit=' + INSP_FULL_LIMIT).then(function (d) {
      if (!d || !d.ok || !d.rows) throw new Error((d && d.error) || '점검표를 불러오지 못했습니다');
      state.inspFull = { at: Date.now(), rows: d.rows };
      return state.inspFull;
    });
  }

  function inspSignBadges(r) {
    return '<span class="sig-tag' + (r.supplierSigned ? ' on' : '') + '">공급자 ' + (r.supplierSigned ? '✓' : '–') + '</span>' +
      '<span class="sig-tag' + (r.consumerSigned ? ' on' : '') + '">소비자 ' + (r.consumerSigned ? '✓' : '–') + '</span>';
  }

  function inspLocalTag(r) {
    if (!r.local) return '';
    return '<span class="state-tag insp-local">' + (r.sheet === 'error' ? '전송 실패' : '폰 저장') + '</span>';
  }

  function inspLogItem(r) {
    var bu = inspBuCount(r);
    return '<div class="log-item insp-item" role="button" tabindex="0" data-insp-open="' + esc(r.key) + '">' +
      '<div class="log-dot insp">📋</div>' +
      '<div class="log-body">' +
        '<div class="log-name">' + esc(r.name || '(이름 없음)') +
          (r.code ? '<span class="badge general">' + esc(r.code) + '</span>' : '') +
          (bu ? '<span class="badge bu">부 ' + bu + '</span>' : '') +
        '</div>' +
        '<div class="log-line">' + esc(fmtDateKo(r.date)) + ' 점검</div>' +
        '<div class="insp-sigs">' + inspSignBadges(r) + inspLocalTag(r) + '</div>' +
      '</div>' +
      '<span class="insp-go">›</span>' +
    '</div>';
  }

  function detailInspListHtml(rows) {
    if (!rows.length) return '<div class="loading-line">작성된 안전점검표가 없습니다</div>';
    var html = '<div class="insp-list">';
    rows.forEach(function (r) {
      var person = inspPerson(r);
      var bu = inspBuCount(r);
      html += '<button type="button" class="insp-row" data-insp-open="' + esc(r.key) + '">' +
        '<span class="insp-row-main">' +
          '<span class="insp-row-date">' + esc(fmtDateKo(r.date)) + '</span>' +
          '<span class="insp-row-sub">' +
            (person ? '<span>' + esc(person) + ' 님</span>' : '') +
            (bu ? '<span class="bu-tag">부 ' + bu + '</span>' : '') +
            inspLocalTag(r) +
          '</span>' +
        '</span>' +
        '<span class="insp-row-sigs">' + inspSignBadges(r) + '</span>' +
        '<span class="insp-go">›</span>' +
      '</button>';
    });
    return html + '</div>';
  }

  function renderDetailInsp(code) {
    var box = $('#detailInspList');
    if (!box) return;
    var c = findCustomer(code);
    if (!c) return;
    var rows = inspMerge().filter(function (r) { return inspForCustomer(r, c); });
    box.innerHTML = detailInspListHtml(rows);
    var cnt = $('#detailInspCount');
    if (cnt) cnt.textContent = rows.length + '건';
  }

  /* 서명 획(signature_pad toData())을 그림으로 — 시트에 이미지를 올리기 전 폰 저장분용 */
  function strokesToDataURL(groups) {
    try {
      if (!groups || !groups.length) return '';
      var pts = [];
      groups.forEach(function (g) {
        (g && g.points || []).forEach(function (p) { if (p && isFinite(p.x) && isFinite(p.y)) pts.push(p); });
      });
      if (!pts.length) return '';
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      pts.forEach(function (p) {
        if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      });
      if (maxX - minX < 1 && maxY - minY < 1) return '';
      var W = 520, H = 170, pad = 16;
      var c = document.createElement('canvas');
      c.width = W; c.height = H;
      var ctx = c.getContext && c.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#111111'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      var s = Math.min((W - pad * 2) / Math.max(1, maxX - minX), (H - pad * 2) / Math.max(1, maxY - minY));
      var ox = pad + ((W - pad * 2) - (maxX - minX) * s) / 2;
      var oy = pad + ((H - pad * 2) - (maxY - minY) * s) / 2;
      groups.forEach(function (g) {
        var ps = (g && g.points) || [];
        if (!ps.length) return;
        var xy = ps.map(function (p) { return { x: ox + (p.x - minX) * s, y: oy + (p.y - minY) * s }; });
        ctx.beginPath();
        ctx.moveTo(xy[0].x, xy[0].y);
        if (xy.length === 1) {
          ctx.lineTo(xy[0].x + 0.1, xy[0].y + 0.1);
        } else {
          for (var i = 1; i < xy.length - 1; i++) {
            ctx.quadraticCurveTo(xy[i].x, xy[i].y, (xy[i].x + xy[i + 1].x) / 2, (xy[i].y + xy[i + 1].y) / 2);
          }
          ctx.lineTo(xy[xy.length - 1].x, xy[xy.length - 1].y);
        }
        ctx.stroke();
      });
      return c.toDataURL('image/png');
    } catch (e) { return ''; }
  }

  function inspSigUrl(rec, which) {
    if (!rec) return '';
    var direct = which === 'sup' ? rec.supSig : rec.cusSig;
    if (direct && /^data:image\//.test(String(direct))) return String(direct);
    if (rec.sig && rec.sig[which]) return strokesToDataURL(rec.sig[which]);
    return '';
  }

  function inspInfoRow(k, v) {
    return '<div class="row"><span class="k">' + esc(k) + '</span><span class="v">' + v + '</span></div>';
  }

  /* 시설현황 JSON을 사람이 읽는 줄로 */
  function inspFacilityHtml(f) {
    if (typeof f === 'string') { try { f = JSON.parse(f); } catch (e) { f = null; } }
    if (!f || typeof f !== 'object' || !Object.keys(f).length) {
      return '<div class="loading-line">시설현황 기록이 없습니다</div>';
    }
    function val(path) {
      var cur = f, parts = path.split('.');
      for (var i = 0; i < parts.length; i++) {
        if (cur == null) return '';
        cur = cur[parts[i]];
      }
      return cur == null ? '' : String(cur).trim();
    }
    function clean(arr) { return arr.filter(function (x) { return x && x.v; }); }
    var groups = [];
    var pipe = clean([
      { k: '강관', v: [val('pipe.steelA') ? val('pipe.steelA') + 'A' : '', val('pipe.steelM') ? val('pipe.steelM') + 'm' : ''].filter(Boolean).join(' · ') },
      { k: '동관', v: [val('pipe.cuA') ? val('pipe.cuA') + 'A' : '', val('pipe.cuM') ? val('pipe.cuM') + 'm' : ''].filter(Boolean).join(' · ') },
      { k: '호스', v: val('pipe.hoseM') ? val('pipe.hoseM') + 'm' : '' },
      { k: '그 밖의 사항' + (val('pipe.etcName') ? '(' + val('pipe.etcName') + ')' : ''),
        v: [val('pipe.etcA') ? val('pipe.etcA') + 'A' : '', val('pipe.etcM') ? val('pipe.etcM') + 'm' : ''].filter(Boolean).join(' · ') }
    ]);
    if (pipe.length) groups.push({ title: '배관', rows: pipe });

    var valve = clean([
      { k: '볼밸브', v: val('valve.ball') ? val('valve.ball') + '개' : '' },
      { k: '퓨즈콕', v: val('valve.fuse') ? val('valve.fuse') + '개' : '' },
      { k: '호스콕', v: val('valve.hose') ? val('valve.hose') + '개' : '' },
      { k: '그 밖의 사항' + (val('valve.etcName') ? '(' + val('valve.etcName') + ')' : ''), v: val('valve.etc') ? val('valve.etc') + '개' : '' }
    ]);
    if (valve.length) groups.push({ title: '중간밸브', rows: valve });

    if (val('etc')) groups.push({ title: '그 밖의 사항', rows: [{ k: '내용', v: val('etc') }] });

    var boil = [];
    if (val('boiler.type')) boil.push({ k: '형식', v: val('boiler.type') });
    if (val('boiler.place')) boil.push({ k: '위치', v: val('boiler.place') });
    if (val('boiler.gas')) boil.push({ k: '가스소비량', v: /^[0-9.]+$/.test(val('boiler.gas')) ? val('boiler.gas') + ' kg/h' : val('boiler.gas') });
    if (val('boiler.by')) boil.push({ k: '시공자', v: val('boiler.by') });
    var heat = [];
    if (val('heater.type')) heat.push({ k: '형식', v: val('heater.type') });
    if (val('heater.place')) heat.push({ k: '위치', v: val('heater.place') });
    if (val('heater.gas')) heat.push({ k: '가스소비량', v: /^[0-9.]+$/.test(val('heater.gas')) ? val('heater.gas') + ' kg/h' : val('heater.gas') });
    if (val('heater.by')) heat.push({ k: '시공자', v: val('heater.by') });

    var burn = clean([
      { k: '2구 레인지', v: val('range.two') ? val('range.two') + '개' : '' },
      { k: '3구 레인지', v: val('range.three') ? val('range.three') + '개' : '' },
      { k: '오븐레인지', v: val('range.oven') ? val('range.oven') + '개' : '' },
      { k: '그 밖의 사항' + (val('range.etcName') ? '(' + val('range.etcName') + ')' : ''), v: val('range.etc') ? val('range.etc') + '개' : '' }
    ]);
    if (burn.length || boil.length || heat.length || val('burnerEtc')) {
      var cRows = burn.slice();
      if (boil.length) cRows.push({ k: '보일러', v: boil.map(function (x) { return x.k + ' ' + x.v; }).join(' · ') });
      if (heat.length) cRows.push({ k: '온수기', v: heat.map(function (x) { return x.k + ' ' + x.v; }).join(' · ') });
      if (val('burnerEtc')) cRows.push({ k: '그 밖의 사항', v: val('burnerEtc') });
      groups.push({ title: '연소기', rows: cRows });
    }

    var known = { pipe: 1, valve: 1, etc: 1, range: 1, boiler: 1, heater: 1, burnerEtc: 1 };
    var extra = [];
    Object.keys(f).forEach(function (k) {
      if (known[k]) return;
      var v = f[k];
      if (v == null || v === '' || (typeof v === 'object' && !Object.keys(v).length)) return;
      extra.push({ k: k, v: typeof v === 'object' ? JSON.stringify(v) : String(v) });
    });
    if (extra.length) groups.push({ title: '기타', rows: extra });
    if (!groups.length) return '<div class="loading-line">시설현황 기록이 없습니다</div>';

    var h = '<div class="fac-list">';
    groups.forEach(function (g) {
      h += '<div class="fac-group"><div class="fac-gtitle">' + esc(g.title) + '</div><div class="info-list">';
      g.rows.forEach(function (r) {
        h += '<div class="row"><span class="k">' + esc(r.k) + '</span><span class="v">' + esc(r.v) + '</span></div>';
      });
      h += '</div></div>';
    });
    return h + '</div>';
  }

  function inspSigBox(label, src, has) {
    return '<div class="sig-box"><div class="sig-label">' + esc(label) + '</div>' +
      (src ? '<img class="sig-img" src="' + esc(src) + '" alt="' + esc(label) + '">'
        : '<div class="sig-none">' + (has ? '서명 이미지 없음' : '서명 없음') + '</div>') +
      '</div>';
  }

  function renderInspDetail(row, rec, opts) {
    opts = opts || {};
    var box = $('#inspBody');
    if (!box) return;
    if (!rec) {
      box.innerHTML = '<div class="insp-err"><p>' + esc(opts.error || '점검표를 불러오지 못했습니다') + '</p>' +
        '<button type="button" class="btn" id="inspRetry">다시 불러오기</button></div>';
      var rt = $('#inspRetry');
      if (rt) rt.onclick = function () { openInsp(row); };
      return;
    }

    var date = isoFromAny(rec.inspectDate || rec.date || row.date || '');
    var code = String(rec.code || row.code || '').trim();
    var results = rec.results || {};
    var jeok = 0, bu = 0;
    INSP_ITEMS.forEach(function (it) {
      var v = results[it.code];
      if (v === '적') jeok++; else if (v === '부') bu++;
    });
    var sigSup = inspSigUrl(rec, 'sup') || (row.localRecord ? inspSigUrl(row.localRecord, 'sup') : '');
    var sigCus = inspSigUrl(rec, 'cus') || (row.localRecord ? inspSigUrl(row.localRecord, 'cus') : '');
    var hasSup = !!rec.supplierSigned || !!sigSup;
    var hasCus = !!rec.consumerSigned || !!sigCus;

    $('#inspTitle').textContent = rec.name || row.name || '안전점검표';
    $('#inspSub').textContent = (date ? fmtDateKo(date) : '') + (code ? ' · 코드 ' + code : '');

    var html = '';
    html += '<div class="detail-badges insp-badges">' +
      (bu ? '<span class="badge bu">부 ' + bu + '건</span>' : '<span class="badge insp">적 ' + jeok + ' · 부 없음</span>') +
      '<span class="badge ' + (hasSup ? 'insp' : 'general') + '">공급자 서명 ' + (hasSup ? '있음' : '없음') + '</span>' +
      '<span class="badge ' + (hasCus ? 'insp' : 'general') + '">소비자 서명 ' + (hasCus ? '있음' : '없음') + '</span>' +
      (row.local ? '<span class="badge general">폰 저장' + (row.sheet === 'error' ? ' · 전송 실패' : '') + '</span>' : '') +
      '</div>';
    if (opts.localOnly) {
      html += '<div class="insp-note">폰에 저장된 점검표입니다. 아직 시트로 보내지 않았거나 전송에 실패한 기록입니다.</div>';
    }
    if (opts.sheetFail) {
      html += '<div class="insp-note warn">시트에서 불러오지 못해 폰에 저장된 내용을 보여 줍니다.</div>';
    }

    html += '<div class="block"><div class="block-title">기본 정보</div><div class="info-list">' +
      inspInfoRow('점검연월일', esc(date ? fmtDateKo(date) + ' (' + weekdayKo(date) + ')' : '—')) +
      inspInfoRow('거래처명', esc(rec.name || row.name || '—') + (code ? ' <span class="muted">(' + esc(code) + ')</span>' : '')) +
      inspInfoRow('주소', rec.address ? esc(rec.address) : '<span class="muted">없음</span>') +
      inspInfoRow('전화번호', rec.phone ? esc(rec.phone) : '<span class="muted">없음</span>') +
      inspInfoRow('성명', rec.person ? esc(rec.person) : '<span class="muted">없음</span>') +
      (rec.savedAt ? inspInfoRow('저장일시', esc(String(rec.savedAt).replace('T', ' '))) : '') +
      '</div></div>';

    html += '<div class="block"><div class="block-title">1. 시설현황</div>' + inspFacilityHtml(rec.facility) + '</div>';

    html += '<div class="block"><div class="block-title">2. 점검결과 <span class="right">적 ' + jeok + ' · 부 ' + bu + '</span></div><div class="res-list">';
    INSP_ITEMS.forEach(function (it) {
      var v = results[it.code] || '';
      var cls = v === '부' ? 'bad' : (v === '적' ? 'good' : 'na');
      var label = v === '부' ? '부' : (v === '적' ? '적' : '해당없음');
      html += '<div class="res-row' + (v === '부' ? ' bu' : '') + '">' +
        '<span class="res-code">' + esc(it.code) + '</span>' +
        '<span class="res-name">' + esc(it.short) + '</span>' +
        '<span class="res-v ' + cls + '">' + esc(label) + '</span>' +
        '</div>';
    });
    Object.keys(results).forEach(function (k) {
      if (INSP_ITEMS.some(function (it) { return it.code === k; })) return;
      var v = results[k] || '';
      if (!v) return;
      var cls2 = v === '부' ? 'bad' : (v === '적' ? 'good' : 'na');
      html += '<div class="res-row' + (v === '부' ? ' bu' : '') + '">' +
        '<span class="res-code">' + esc(k) + '</span>' +
        '<span class="res-name">기타 항목</span>' +
        '<span class="res-v ' + cls2 + '">' + esc(v) + '</span>' +
        '</div>';
    });
    html += '</div></div>';

    html += '<div class="block"><div class="block-title">3. 개선·교체 · 비고</div><div class="info-list">' +
      inspInfoRow('개선통지사항', rec.improve ? escBr(rec.improve) : '<span class="muted">없음</span>') +
      inspInfoRow('교체권장사항', rec.replace ? escBr(rec.replace) : '<span class="muted">없음</span>') +
      inspInfoRow('비고', rec.memo ? escBr(rec.memo) : '<span class="muted">없음</span>') +
      '</div></div>';

    html += '<div class="block"><div class="block-title">서명</div><div class="sig-grid">' +
      inspSigBox('공급자 서명', sigSup, hasSup) +
      inspSigBox('소비자 서명', sigCus, hasCus) +
      '</div></div>';

    box.innerHTML = html;
  }

  function openInspByKey(key) {
    var row = (state.inspMap || {})[key];
    if (!row) { inspMerge(); row = (state.inspMap || {})[key]; }
    if (row) openInsp(row);
  }

  function openInsp(row) {
    state.inspOpen = row.key;
    var localRec = row.local ? row.record : (row.localRecord || null);
    $('#inspTitle').textContent = row.name || '안전점검표';
    $('#inspSub').textContent = (row.date ? fmtDateKo(row.date) : '') + (row.code ? ' · 코드 ' + row.code : '');
    var nl = $('#inspNew');
    if (nl) {
      if (row.code) { nl.href = 'inspection/?code=' + encodeURIComponent(row.code); nl.hidden = false; }
      else { nl.hidden = true; }
    }
    /* ✏️ 수정 (v1.4.39) — 점검연월일·거래처로 안전점검표 앱을 수정 모드로 연다 */
    var ie = $('#inspEdit');
    if (ie) {
      var editName = row.name || (localRec && localRec.name) || '';
      if (row.date && (row.code || editName)) {
        ie.href = 'inspection/?' + (row.code ? 'code=' + encodeURIComponent(row.code) : 'name=' + encodeURIComponent(editName)) +
          '&date=' + encodeURIComponent(row.date);
        ie.hidden = false;
      } else {
        ie.href = '#';
        ie.hidden = true;
      }
    }
    $('#inspBody').innerHTML = '<div class="loading-line">불러오는 중…</div>';
    openSheet('#inspSheet');

    if (localRec) renderInspDetail(row, localRec, { localOnly: !!row.local });

    if (!state.meta.url) {
      if (!localRec) renderInspDetail(row, null, { error: '시트에 연결되어 있지 않아 점검표를 불러올 수 없습니다' });
      return;
    }
    loadInspFull(false).then(function (full) {
      if (state.inspOpen !== row.key) return;
      var m = inspFindFull(row, full.rows);
      if (m) {
        renderInspDetail(row, m, {});
        if (state.detailCode && $('#detailSheet').classList.contains('open')) renderDetailInsp(state.detailCode);
      } else if (!localRec) {
        renderInspDetail(row, null, { error: '시트의 최근 ' + INSP_FULL_LIMIT + '건 안에서 이 점검표를 찾지 못했습니다' });
      }
    }).catch(function (err) {
      if (state.inspOpen !== row.key) return;
      if (localRec) renderInspDetail(row, localRec, { localOnly: true, sheetFail: true });
      else renderInspDetail(row, null, { error: (err && err.message && err.message !== '시트에 연결되어 있지 않습니다' ? err.message : '시트에서 점검표를 불러오지 못했습니다') });
    });
  }

  /* ── 🗓️ 방문 추천 (방문 탭 · 잔량 부족 · 작년 이맘때) ─────────── */

  var LOW_LEVEL = 25;      // 이 이하로 남았으면 들를 때
  var RECENT_DAYS = 21;    // 작년 이맘때 곳은 이 안에 다녀왔으면 뺀다
  var LOW_RECENT_DAYS = 7; // 잔량 부족은 이 안에 다녀왔을 때만 뺀다

  function addDaysISO(iso, days) {
    var d = parseDate(iso);
    if (!d) return iso;
    d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function suggestList() {
    var today = todayISO();
    var lyFrom = addDaysISO(today, -372);
    var lyTo = addDaysISO(today, -358);
    var by = {}, order = [];

    /* ① 작년 이맘때(±7일) 방문한 곳 */
    state.checks.forEach(function (x) {
      var code = String(x.code || '');
      if (!code) return;
      var d = isoFromAny(x.date);
      if (!d || d < lyFrom || d > lyTo) return;
      if (!by[code]) { by[code] = { code: code, lastYear: d, low: false }; order.push(code); }
      else if (d > by[code].lastYear) by[code].lastYear = d;
    });

    /* ② 잔량이 LOW_LEVEL% 이하로 남은 곳 */
    state.customers.forEach(function (c) {
      if (isStopped(c)) return;
      var lv = c.level;
      if (lv === '' || lv == null || !(Number(lv) <= LOW_LEVEL)) return;
      var code = String(c.code);
      if (!by[code]) { by[code] = { code: code, low: true, level: Number(lv) }; order.push(code); }
      else { by[code].low = true; by[code].level = Number(lv); }
    });

    var items = [];
    order.forEach(function (code) {
      var c = findCustomer(code);
      if (!c || isStopped(c)) return;
      var it = by[code];
      var dv = dueInfo(c);
      if (dv.days !== null && dv.days < (it.low ? LOW_RECENT_DAYS : RECENT_DAYS)) return;   // 최근에 다녀온 곳은 뺀다
      items.push({
        code: code, name: c.name, kind: c.kind,
        lastYear: it.lastYear || '', low: !!it.low, level: it.level,
        days: dv.days, lastCheck: dv.date
      });
    });
    items.sort(function (a, b) {
      if (a.low !== b.low) return a.low ? -1 : 1;
      if (a.low && b.low && a.level !== b.level) return a.level - b.level;
      var da = a.days == null ? 100000 : a.days, db = b.days == null ? 100000 : b.days;
      return db - da;
    });
    return items;
  }

  /* v1.4.52 — 오늘 체크한 거래처 코드들의 집합(정렬 문자열).
     sync 가 시트에서 받아온 체크로 이 집합이 바뀔 때만 방문 추천 캐시를 비운다. */
  function todayCheckKey() {
    var t = todayISO(), m = {};
    state.checks.forEach(function (x) {
      if (isoFromAny(x.date) === t) m[String(x.code)] = 1;
    });
    return Object.keys(m).sort().join(',');
  }

  /* v1.4.52 — 방문 추천 캐시(swgas.sug.v1)와 메모리 목록을 비운다.
     체크를 저장하거나 sync 로 오늘 체크가 새로 생기면 다음 renderVisit 의 loadSuggest(false)가
     서버 visitSuggest 를 다시 받도록 한다. */
  function clearSuggestCache() {
    try { localStorage.removeItem('swgas.sug.v1'); } catch (e) {}
    state.sug = null;
    state.sugCounts = {};
    state.sugAt = 0;
    state.sugServer = false;
  }

  /* 서버(Code.gs visitSuggest)가 고른 추천 — 매출만 있던 작년 거래처까지 봅니다.
     시트가 아직 1.3.3·4면 이 폰의 체크 기록만으로(위 suggestList) 보여 줍니다. */
  function readSugCache() {
    try { return JSON.parse(localStorage.getItem('swgas.sug.v1') || 'null'); } catch (e) { return null; }
  }

  function loadSuggest(force) {
    if (!state.meta.url) { state.sugServer = false; state.sug = null; return Promise.resolve(); }
    var cached = readSugCache();
    if (!force && cached && cached.at && cached.today === todayISO() && (Date.now() - cached.at) < 2 * 3600 * 1000) {
      state.sug = cached.items || [];
      state.sugCounts = cached.counts || {};
      state.sugAt = cached.at;
      state.sugServer = true;
      renderSuggest();
      return Promise.resolve();
    }
    return apiGet('action=visitSuggest').then(function (d) {
      if (d && d.ok && d.items) {
        state.sug = d.items;
        state.sugCounts = d.counts || {};
        state.sugAt = Date.now();
        state.sugServer = true;
        try {
          localStorage.setItem('swgas.sug.v1', JSON.stringify({ at: state.sugAt, today: todayISO(), items: d.items, counts: d.counts || {} }));
        } catch (e) {}
      } else {
        state.sugServer = false;
        state.sug = null;
      }
      renderSuggest();
    }).catch(function () {
      state.sugServer = false;
      state.sug = null;
      renderSuggest();
    });
  }

  function renderSuggest() {
    var box = $('#visitSuggest');
    if (!box) return;
    var items, counts, server = !!(state.sugServer && state.sug);
    if (server) {
      items = state.sug.map(function (x) {
        return { code: String(x.c), name: x.n, kind: x.k, low: x.lv !== '' && x.lv != null, level: x.lv,
                 lastYear: x.ly || '', days: x.d, lastCheck: x.lc || '' };
      });
      counts = state.sugCounts || {};
    } else {
      items = suggestList();
      counts = {
        low: items.filter(function (i) { return i.low; }).length,
        lastYear: items.filter(function (i) { return i.lastYear; }).length
      };
    }
    /* 🗓️ v1.4.36 — 이번 달 스와이프로 숨긴 곳은 방문 탭 '방문 추천'에서도 빼고, 요약 숫자·더 보기 숫자도 남은 곳만 센다.
       거래처 탭 '방문 추천'과 같은 state.meta.dueHidden 을 쓰므로 한쪽에서 숨기면 양쪽에서 함께 빠진다. */
    var totalBefore = items.length;
    var hiddenLow = 0, hiddenYear = 0;
    if (totalBefore) {
      items = items.filter(function (i) {
        if (!isDueHidden(i.code)) return true;
        if (i.low) hiddenLow++;
        if (i.lastYear) hiddenYear++;
        return false;
      });
    }
    /* v1.4.52 — 오늘 이미 체크한 거래처는 방문 추천에서 뺀다.
       서버 응답·2시간 캐시(swgas.sug.v1)·로컬 suggestList() 어느 쪽 목록이든
       화면에 그리기 전에 state.checks 의 오늘 체크(checkTodayOf)로 무조건 걸러 낸다.
       (캐시에 남은 days·level 표기가 실제와 달라도 오늘 체크한 코드는 보이지 않는다) */
    var afterHidden = items.length;
    var todayLow = 0, todayYear = 0;
    if (afterHidden) {
      items = items.filter(function (i) {
        if (!checkTodayOf(i.code)) return true;
        if (i.low) todayLow++;
        if (i.lastYear) todayYear++;
        return false;
      });
    }
    if (totalBefore && !afterHidden) {
      /* 이번 달 숨김 때문에 모두 빠졌을 때만 복원 박스를 보여 준다 (오늘 체크로 빠진 곳은 숨김이 아니다) */
      box.hidden = false;
      box.innerHTML = '<div class="suggest-head">' +
        '<div class="suggest-title">🗓️ 방문 추천</div>' +
        '<div class="suggest-sub">이번 달 숨긴 곳</div>' +
        '</div>' +
        '<div class="suggest-empty">이번 달 방문 추천을 모두 숨겼습니다' +
          '<small>다음 달 1일이 되면 지난달에 숨긴 곳이 다시 보입니다.</small>' +
          '<button type="button" class="suggest-restore" data-sug-restore="all">모두 되살리기</button>' +
        '</div>';
      return;
    }
    if (!items.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;

    if (server) {
      counts = {
        low: Math.max(0, Number(counts.low || 0) - hiddenLow - todayLow),
        lastYear: Math.max(0, Number(counts.lastYear || 0) - hiddenYear - todayYear)
      };
    } else {
      counts = {
        low: items.filter(function (i) { return i.low; }).length,
        lastYear: items.filter(function (i) { return i.lastYear; }).length
      };
    }

    var sub = [];
    if (counts.low) sub.push('잔량 ' + LOW_LEVEL + '% 이하 ' + counts.low + '곳');
    if (counts.lastYear) sub.push('작년 이맘때 다녀온 ' + counts.lastYear + '곳');
    if (!sub.length) sub.push('방문하면 좋은 곳');

    var show = state.sugOpen ? items : items.slice(0, 6);
    var html = '<div class="suggest-head">' +
      '<div class="suggest-title">🗓️ 방문 추천</div>' +
      '<div class="suggest-sub">' + esc(sub.join(' · ')) + '</div>' +
      '</div><div class="suggest-list">';
    show.forEach(function (i) {
      var why = [];
      if (i.low) why.push('<b class="w-low">잔량 ' + i.level + '%</b>');
      if (i.days !== null && i.days !== undefined) why.push(i.days + '일 전 방문');
      else if (!i.lastCheck) why.push('방문 기록 없음');
      if (i.lastYear) why.push('작년 ' + esc(fmtDateShort(i.lastYear)));
      /* v1.4.36 — 좌우 스와이프로 '이번 달 숨기기'가 되도록 빨간 배경(.sug-swipe-bg) 위에 행을 얹는다 */
      html += '<div class="sug-swipe-wrap" data-code="' + esc(i.code) + '">' +
        '<div class="sug-swipe-bg" aria-hidden="true">' +
          '<span class="sug-swipe-lab left">이번 달 숨기기</span>' +
          '<span class="sug-swipe-lab right">이번 달 숨기기</span>' +
        '</div>' +
        '<button class="sug-item" type="button" data-code="' + esc(i.code) + '">' +
        '<span class="sug-ico">' + (i.low ? '🛢️' : '🗓️') + '</span>' +
        '<span class="sug-body">' +
          '<span class="sug-name">' + esc(i.name) +
            (i.kind ? '<span class="badge ' + (i.kind === '매달' ? 'monthly' : 'general') + '">' + esc(i.kind) + '</span>' : '') +
          '</span>' +
          '<span class="sug-why">' + why.join(' · ') + '</span>' +
        '</span>' +
        '<span class="sug-go">›</span></button>' +
      '</div>';
    });
    html += '</div>';
    if (items.length > 6) {
      html += '<button class="suggest-more" type="button" data-sug="more">' +
        (state.sugOpen ? '접기' : '더 보기 (' + (items.length - 6) + '곳)') + '</button>';
    }
    if (state.meta.url && !state.sugServer) {
      html += '<div class="suggest-note">이 폰의 방문 기록만으로 골랐습니다 · 시트 앱(Code.gs 1.3.5)을 다시 배포하면 매출 이력까지 봅니다</div>';
    }
    box.innerHTML = html;
  }

  /* ── 📅 미수·거래 내역 (작년까지 날짜별) ─────────────────────── */

  function upYear() { return new Date().getFullYear(); }

  function upFrom(range) {
    if (range === 'prev') return (upYear() - 1) + '-01-01';
    if (range === 'year') return upYear() + '-01-01';
    return '';
  }

  /* 2025.03.10 — 어느 해 거래인지 한눈에 */
  function fmtDateFull(s) {
    var d = parseDate(s);
    if (!d) return '—';
    return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate());
  }

  /* 이 거래가 미수금을 얼마나 움직였는지 (매출 +, 수금 −) */
  function txDelta(t) {
    var amt = Number(t.amount || 0);
    return String(t.type) === '수금' ? -amt : amt;
  }

  /* 최신순 — 날짜 내림차순, 같은 날짜 안에서는 수금이 위·매출이 아래 (v1.4.41)
     잔액이 하루 안에서도 거꾸로 자연스럽게 이어진다 (수금 행 아래에 수금 직전 미수금을 보여 주는 매출 행) */
  function upSort(list) {
    return sortTx(list);
  }

  /* 거래 내역 정렬 규칙 (v1.4.41) — 최근 거래 내역·전체 보기(날짜별 거래 내역) 공통
     - 1순위: 날짜 내림차순 (최신 날짜가 위)
     - 2순위: 같은 날짜면 수금이 위(0), 매출·그 외가 아래(1) — 시트 행 순서와 무관하게 항상 같다
     - 3순위: 같은 날짜·같은 구분이면 시트 행 번호(row)가 큰(나중에 적힌) 줄이 위
     - 이 폰에서 방금 남긴 거래(local, 아직 시트 행 없음)는 같은 구분 맨 위 */
  function txRowNo(t) {
    if (!t) return 0;
    var r = t.row != null && t.row !== '' ? Number(t.row)
      : (t.seq != null && t.seq !== '' ? Number(t.seq) : 0);
    return isNaN(r) || r <= 0 ? 0 : r;
  }
  function txCmp(a, b) {
    var da = String((a && a.date) || ''), db = String((b && b.date) || '');
    if (da !== db) return da < db ? 1 : -1;
    var ca = String(a && a.type) === '수금' ? 0 : 1;
    var cb = String(b && b.type) === '수금' ? 0 : 1;
    if (ca !== cb) return ca - cb;
    var ra = (a && a.local) ? Infinity : txRowNo(a);
    var rb = (b && b.local) ? Infinity : txRowNo(b);
    if (ra === rb) return 0;
    return ra < rb ? 1 : -1;
  }
  function sortTx(list) {
    return (list || []).slice().sort(txCmp);
  }

  /* 시트에서 받은 수금 줄과 이 폰에서 방금 남긴 수금을 겹치지 않게 합친다 */
  function mergeLocalTx(code, tx) {
    var remoteCount = {};
    (tx || []).forEach(function (t) {
      if (String(t.type) !== '수금') return;
      var k = String(t.date) + '|' + Number(t.amount);
      remoteCount[k] = (remoteCount[k] || 0) + 1;
    });
    var localTx = state.collections.filter(function (x) { return String(x.code) === String(code); })
      .filter(function (x) {
        var k = String(x.date) + '|' + Number(x.amount);
        if (remoteCount[k]) { remoteCount[k]--; return false; }
        return true;
      })
      .map(function (x) {
        return {
          date: x.date, type: '수금', item: '수금', spec: '', amount: x.amount,
          memo: [x.method, x.memo].filter(String).join(' · '), local: true, colId: x.id
        };
      });
    return (tx || []).concat(localTx);
  }

  function openUnpaid(code) {
    var c = findCustomer(code);
    if (!c) return;
    var same = state.unpaid && String(state.unpaid.code) === String(code);
    state.unpaid = {
      code: String(code),
      range: (same && state.unpaid.range) || 'prev',
      kind: (same && state.unpaid.kind) || 'all',
      tx: null
    };
    renderUnpaid();
    openSheet('#unpaidSheet');
    var cached = state.txCache[c.code] || state.txCache[String(c.code)] || null;
    if (cached && cached.length > 30) {
      state.unpaid.tx = cached;
      renderUnpaid();
      return;
    }
    if (!state.meta.url) {
      state.unpaid.tx = cached || [];
      renderUnpaid();
      return;
    }
    apiGet('action=customer&code=' + encodeURIComponent(code) + '&tx=600')
      .then(function (d) {
        if (!state.unpaid || String(state.unpaid.code) !== String(code)) return;
        if (!d || !d.ok) throw new Error((d && d.error) || 'fail');
        if (d.customer) {
          var i = state.customers.findIndex(function (x) { return String(x.code) === String(code); });
          if (i >= 0) state.customers[i] = d.customer;
          save();
        }
        var tx = d.transactions || [];
        state.txCache[c.code] = tx;
        try { sessionStorage.setItem('swgas.tx.' + c.code, JSON.stringify(tx)); } catch (e) {}
        if (!state.unpaid || String(state.unpaid.code) !== String(code)) return;
        state.unpaid.tx = tx;
        renderUnpaid();
      })
      .catch(function () {
        if (!state.unpaid || String(state.unpaid.code) !== String(code)) return;
        if (!state.unpaid.tx) state.unpaid.tx = cached || [];
        renderUnpaid();
      });
  }

  function upChip(attr, val, label, on) {
    return '<button type="button" class="qchip" ' + attr + '="' + esc(val) + '" aria-pressed="' +
      (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
  }

  function renderUnpaid() {
    var st = state.unpaid;
    if (!st) return;
    var c = findCustomer(st.code);
    if (!c) return;
    var unpaidNow = Number(c.unpaid || 0);

    $('#unpaidTitle').textContent = (c.name || '거래처') + ' · 날짜별 거래 내역';
    $('#unpaidSub').textContent = '현재 미수금 ' + fmtNum(unpaidNow) + '원 (누적 매출 ' +
      fmtNum(c.sales) + ' · 수금 ' + fmtNum(c.collected) + ')';

    var html = '';
    html += '<div class="up-chips">' +
      upChip('data-urange', 'prev', '작년부터 (' + (upYear() - 1) + '~)', st.range === 'prev') +
      upChip('data-urange', 'year', '올해만 (' + upYear() + ')', st.range === 'year') +
      upChip('data-urange', 'all', '전체 기간', st.range === 'all') +
      '</div>';
    html += '<div class="up-chips sm">' +
      upChip('data-ukind', 'all', '전체', st.kind === 'all') +
      upChip('data-ukind', 'sales', '매출만', st.kind === 'sales') +
      upChip('data-ukind', 'collect', '수금만', st.kind === 'collect') +
      '</div>';

    /* 시트에서 받은 거래 + 이 폰에서 방금 남긴 수금을 합쳐 최신순으로 */
    var all = upSort(mergeLocalTx(st.code, st.tx || []));
    /* 잔액 흐름 — 지금 미수금에서 최신순으로 거꾸로 가감해 각 거래 직후의 잔액 */
    var run = unpaidNow;
    all.forEach(function (t) { t._bal = run; run -= txDelta(t); });

    var from = upFrom(st.range);
    var rows = all.filter(function (t) { return !from || String(t.date || '') >= from; });
    if (st.kind === 'sales') rows = rows.filter(function (t) { return String(t.type) !== '수금'; });
    else if (st.kind === 'collect') rows = rows.filter(function (t) { return String(t.type) === '수금'; });

    var sales = 0, cols = 0;
    rows.forEach(function (t) {
      var amt = Number(t.amount || 0);
      if (String(t.type) === '수금') cols += amt; else sales += amt;
    });
    html += '<div class="up-sum">' +
      '<div class="cell"><span class="k">매출 합계</span><b class="out">+' + fmtNum(sales) + '</b></div>' +
      '<div class="cell"><span class="k">수금 합계</span><b class="in">−' + fmtNum(cols) + '</b></div>' +
      '<div class="cell"><span class="k">차액</span><b>' + fmtNum(sales - cols) + '</b></div>' +
      '<div class="cell"><span class="k">건수</span><b>' + fmtNum(rows.length) + '건</b></div>' +
      '</div>';

    if (!st.tx) {
      html += '<div class="loading-line">거래 내역을 불러오는 중…</div>';
    } else if (!rows.length) {
      html += '<div class="loading-line">이 기간에 거래 내역이 없습니다</div>';
    } else {
      html += '<ul class="hist tx-row up-list">';
      rows.forEach(function (t) { html += upRow(t, st.kind === 'all'); });
      html += '</ul>';
      if (st.kind === 'all') {
        html += '<div class="up-note">잔액은 그 거래 직후의 미수금입니다 · 최신순</div>';
      }
    }

    $('#unpaidBody').innerHTML = html;
  }

  /* 날짜별 내역 한 줄 — 품목·규격·사용량·지침·수금방법과 잔액 */
  function upRow(t, showBal) {
    var amt = Number(t.amount || 0);
    var isCol = String(t.type) === '수금';
    var bal = (showBal && t._bal != null)
      ? '<small class="bal">잔액 ' + fmtNum(t._bal) + '원</small>' : '';
    var spec = String(t.spec || '').replace(/\s/g, '').toLowerCase();
    var vol = spec === 'm³' || spec === 'm3' || /저압/.test(String(t.item || ''));

    if (vol && !isCol) {
      var q = txQty(t);
      var sub = [];
      if (t.memo) sub.push('지침 ' + t.memo);
      if (t.price !== '' && t.price != null && Number(t.price) > 0) sub.push('단가 ' + fmtNum(t.price) + '원');
      sub.push('매출');
      return '<li class="vol"><span class="d">' + esc(fmtDateFull(t.date)) + '</span>' +
        '<span class="b"><div class="main">' +
          (q !== '' ? '<b class="q">' + esc(fmtNum(q)) + '</b><span class="u">m³</span>' : '<span class="u">체적</span>') +
          '<span class="tag">' + esc(t.item || '') + '</span></div>' +
        '<div class="sub">' + esc(sub.join(' · ')) + '</div></span>' +
        '<span class="up-amt"><span class="amt out">+' + fmtNum(amt) + '</span>' + bal + '</span></li>';
    }

    return '<li><span class="d">' + esc(fmtDateFull(t.date)) + '</span>' +
      '<span class="b"><div class="main">' + esc(t.item || (isCol ? '수금' : '-')) +
        (t.spec ? ' ' + esc(t.spec) : '') + '</div>' +
      '<div class="sub">' + esc(isCol ? (t.memo || '수금')
        : (String(t.type || '') + (t.memo ? ' · ' + t.memo : ''))) + '</div></span>' +
      '<span class="up-amt"><span class="amt ' + (isCol ? 'in' : 'out') + '">' +
        (isCol ? '−' : '+') + fmtNum(amt) + '</span>' + bal + '</span></li>';
  }

  /* ------------------------------ 기록 탭 ------------------------------ */

  function renderLog() {
    var today = todayISO();
    var thisMonth = today.slice(0, 7);
    $('#statToday').textContent = state.checks.filter(function (c) { return isoFromAny(c.date) === today; }).length;
    $('#statMonth').textContent = state.checks.filter(function (c) { return isoFromAny(c.date).slice(0, 7) === thisMonth; }).length;
    var collectedToday = state.collections.filter(function (x) { return x.date === today; })
      .reduce(function (s, x) { return s + Number(x.amount || 0); }, 0);
    $('#statCollect').textContent = fmtMoney(collectedToday);
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; }).length;
    $('#statPending').textContent = pending;
    var stCalls = $('#statCalls');
    if (stCalls) stCalls.textContent = state.calls.filter(function (x) { return callIso(x) === today && callType(x) !== 'out' && !isHiddenCall(x); }).length;
    var stCallsBox = $('#statCallsBox');
    if (stCallsBox) stCallsBox.onclick = function () { switchTab('visit'); };
    var bubble = $('#navBubble');
    bubble.textContent = pending;
    bubble.classList.toggle('hidden', pending === 0);

    var f = state.logFilter || 'all';
    var inspRows = inspMerge();
    $$('#logChips .qchip').forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-logfilter') === f ? 'true' : 'false');
    });

    var html = '';

    if ((f === 'all' || f === 'check') && pending) {
      html += '<div class="day-group"><div class="day-label"><span>시트로 올릴 기록</span><span class="line"></span></div>';
      state.outbox.filter(function (o) { return o.status === 'pending'; }).slice().reverse().forEach(function (o) {
        var p = o.payload || {};
        var isCol = p.action === 'saveCollection';
        var line = esc(p.date || '') + (isCol
          ? ' · 수금 ' + fmtNum(p.amount) + '원' + (p.method ? ' · ' + esc(p.method) : '')
          : (p.vessel ? ' · ' + esc(p.vessel) : '') + (p.meter ? ' · ' + fmtNum(p.meter) : ''));
        html += '<div class="log-item"><div class="log-dot' + (isCol ? ' money' : '') + '">' + (isCol ? '₩' : '↑') + '</div><div class="log-body">' +
          '<div class="log-name">' + esc(p.name || '') + '</div>' +
          '<div class="log-line">' + line + '</div>' +
          (o.error ? '<div class="log-memo">시트: ' + esc(o.error) + '</div>' : '') +
          '</div><span class="state-tag">대기</span></div>';
      });
      html += '</div>';
    }

    if (f === 'all' || f === 'insp') {
      html += '<div class="day-group"><div class="day-label"><span>📋 안전점검표 기록</span><span class="line"></span><span>' + inspRows.length + '건</span></div>';
      if (inspRows.length) {
        inspRows.forEach(function (r) { html += inspLogItem(r); });
      } else if (f === 'insp') {
        html += '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg></div>' +
          '<h3>아직 작성된 안전점검표가 없습니다</h3><p>거래처 상세의 <b>📋 안전점검표 작성</b>을 누르면<br>현장에서 점검표를 작성해 저장할 수 있습니다.</p></div>';
      } else {
        html += '<div class="insp-empty">아직 작성된 안전점검표가 없습니다</div>';
      }
      html += '</div>';
    }

    var cols = state.collections.slice(0, 30);
    if ((f === 'all' || f === 'collect') && cols.length) {
      html += '<div class="day-group"><div class="day-label"><span>수금 기록</span><span class="line"></span><span>' + cols.length + '건</span></div>';
      cols.forEach(function (x) {
        html += '<div class="log-item" data-code="' + esc(x.code) + '">' +
          '<div class="log-dot money">₩</div>' +
          '<div class="log-body">' +
            '<div class="log-name">' + esc(x.name || '') + '</div>' +
            '<div class="log-line">' + esc(fmtDateShort(x.date)) + ' · ' + esc(x.method || '기타') + (x.memo ? ' · ' + esc(x.memo) : '') + '</div>' +
          '</div>' +
          '<span class="amt-tag">' + fmtNum(x.amount) + '원</span>' +
          colActs(collectRefFromRecord(x)) +
        '</div>';
      });
      html += '</div>';
    } else if (f === 'collect' && !cols.length) {
      html += '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M7 8h8a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h8"/></svg></div>' +
        '<h3>아직 수금 기록이 없습니다</h3><p>거래처 상세에서 <b>💰 수금 기록</b>을 누르면<br>여기에 쌓입니다.</p></div>';
    }

    var groups = {};
    if (f === 'all' || f === 'check') {
      state.checks.slice(0, 120).forEach(function (c) {
        var d = isoFromAny(c.date || '');
        if (!groups[d]) groups[d] = [];
        groups[d].push(c);
      });
    }
    var dates = Object.keys(groups).sort().reverse();

    if ((f === 'all' || f === 'check') && !dates.length) {
      html += '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg></div>' +
        '<h3>아직 체크 기록이 없습니다</h3><p>거래처 카드에서 <b>체크 기록</b>을 누르면<br>현장에서 바로 남길 수 있습니다.</p></div>';
    }

    dates.forEach(function (d) {
      var days = daysSince(d);
      var label = fmtDateKo(d) + ' (' + weekdayKo(d) + ')' + (d === today ? ' · 오늘' : days !== null && days > 0 ? ' · ' + days + '일 전' : '');
      html += '<div class="day-group"><div class="day-label"><span>' + esc(label) + '</span><span class="line"></span><span>' + groups[d].length + '건</span></div>';
      groups[d].forEach(function (c) {
        var isPending = state.outbox.some(function (o) { return o.status === 'pending' && o.payload && o.payload.date === c.date && String(o.payload.code) === String(c.code); });
        var line = [];
        if (c.vessel) line.push(c.vessel);
        if (c.meter !== '' && c.meter != null) line.push(fmtNum(c.meter));
        if (c.level !== '' && c.level != null) line.push('잔량 ' + c.level + '%');
        if (c.usage !== '' && c.usage != null) line.push('사용 ' + (c.usage > 0 ? '+' : '') + fmtNum(c.usage));
        var memo = memoText(c.memo, c.name);
        html += '<div class="log-item" data-code="' + esc(c.code) + '">' +
          '<div class="log-dot">' + esc(String(c.name || '?').slice(0, 1)) + '</div>' +
          '<div class="log-body">' +
            '<div class="log-name">' + esc(c.name || '') + '</div>' +
            '<div class="log-line">' + esc(line.join(' · ') || '기록') + '</div>' +
            (memo ? '<div class="log-memo">' + hlPay(memo) + '</div>' : '') +
          '</div>' +
          (isPending ? '<span class="state-tag">대기</span>' : '<span class="state-tag done">저장됨</span>') +
          checkActs(c) +
        '</div>';
      });
      html += '</div>';
    });

    $('#logList').innerHTML = html;
    $('#logSub').textContent = '체크 ' + state.checks.length + '건 · 수금 ' + state.collections.length + '건 · 안전점검 ' + inspRows.length + '건 · 최근 순';
  }

  /* ------------------------------ 방문 기록 탭 ------------------------------ */

  function customerForCheck(c) {
    var found = findCustomer(c.code);
    if (found) return found;
    var n = norm(c.name);
    if (!n) return null;
    for (var i = 0; i < state.customers.length; i++) {
      if (norm(state.customers[i].name) === n) return state.customers[i];
    }
    return null;
  }

  function visitItems(date) {
    return state.checks.filter(function (c) { return isoFromAny(c.date) === date; });
  }

  function setVisitDate(d) {
    state.visitDate = isoFromAny(d) || todayISO();
    renderVisit();
  }

  function shiftVisitDate(days) {
    var base = parseDate(state.visitDate) || parseDate(todayISO());
    base.setDate(base.getDate() + days);
    setVisitDate(base.getFullYear() + '-' + pad(base.getMonth() + 1) + '-' + pad(base.getDate()));
  }

  function renderVisit() {
    var box = $('#visitList');
    if (!box) return;

    var today = todayISO();
    var date = state.visitDate ? isoFromAny(state.visitDate) : today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = today;
    state.visitDate = date;

    var d = parseDate(date);
    var items = visitItems(date);
    var isToday = date === today;

    $('#visitDate').value = date;
    $('#visitDayName').textContent = isToday ? '오늘' : (d ? (d.getMonth() + 1) + '월 ' + d.getDate() + '일' : '—');
    var cnt = $('#visitCount');
    cnt.textContent = items.length + '곳';
    if (isToday) { var pc2 = planCodes().filter(function (code) { return !!findCustomer(code); }).length; if (pc2) cnt.textContent += ' · 계획 ' + pc2; }
    cnt.classList.toggle('zero', items.length === 0);
    $('#visitToday').setAttribute('aria-pressed', isToday ? 'true' : 'false');

    var sub = d ? d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 (' + weekdayKo(date) + ')' : '';
    var fromToday = (d && parseDate(today)) ? Math.round((parseDate(today) - d) / 86400000) : 0;
    if (fromToday > 0) sub += ' · ' + fromToday + '일 전';
    else if (fromToday < 0) sub += ' · ' + (-fromToday) + '일 후';
    if (items.length) {
      var withMeter = items.filter(function (c) { return c.meter !== '' && c.meter != null; }).length;
      sub += ' · 계량기 ' + withMeter + '곳';
    }
    $('#visitSub').textContent = sub;
    renderPlan();
    renderVisitCalls();
    renderVisitBubble();
    renderSuggest();
    loadSuggest(false);

    if (!items.length) {
      box.innerHTML = '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg></div>' +
        '<h3>해당 날짜의 방문 기록이 없습니다</h3><p>' +
        (isToday ? '오늘 체크를 남기면 여기에 바로 쌓입니다.' : '다른 날짜를 골라 보세요.') +
        '</p></div>';
      return;
    }

    var srcSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3v5h5"/><path d="M19 8v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7z"/></svg>';

    var html = '<div class="day-group">';
    items.forEach(function (c) {
      var cust = customerForCheck(c);
      var kind = cust ? cust.kind : '';

      var line = [];
      if (c.vessel) line.push(c.vessel);
      if (c.meter !== '' && c.meter != null) line.push(fmtNum(c.meter));
      if (c.level !== '' && c.level != null) line.push('잔량 ' + c.level + '%');
      if (c.usage !== '' && c.usage != null) line.push('사용 ' + (c.usage > 0 ? '+' : '') + fmtNum(c.usage));
      var memo = memoText(c.memo, c.name);
      var bodyLine = line.join(' · ');
      if (memo && bodyLine && memo.indexOf(bodyLine) === 0) bodyLine = '';

      html += '<div class="log-item vitem" data-code="' + esc(c.code) + '">' +
        '<div class="log-dot">' + esc(String(c.name || '?').slice(0, 1)) + '</div>' +
        '<div class="log-body">' +
          '<div class="log-name">' + esc(c.name || '(이름 없음)') +
            (kind ? '<span class="badge ' + (kind === '매달' ? 'monthly' : 'general') + '">' + esc(kind) + '</span>' : '') +
          '</div>' +
          (bodyLine ? '<div class="log-line">' + esc(bodyLine) + '</div>' : '') +
          (memo ? '<div class="log-memo">' + hlPay(memo) + '</div>' : '') +
          (c.source ? '<div class="vsrc">' + srcSvg + esc(c.source) + '</div>' : '') +
        '</div>' +
        checkActs(c) +
      '</div>';
    });
    html += '</div>';
    box.innerHTML = html;
  }

  /* ------------------------------ 설정 ------------------------------ */

  function renderSettings() {
    $('#scriptUrl').value = state.meta.url || '';
    if ($('#apiToken')) $('#apiToken').value = state.meta.token || '';
    if ($('#accountText')) $('#accountText').value = state.meta.accountText || '';
    if ($('#accountTextSw')) $('#accountTextSw').value = state.meta.accountTextSw || '';
    $('#connState').textContent = state.meta.url ? '연결됨' : '미연결';
    $('#lastSync').textContent = state.meta.lastSync ? fmtDateTime(state.meta.lastSync) : '—';
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; }).length;
    $('#pendingCount').textContent = pending + '건';
    $('#loadedCount').textContent = state.customers.length + '곳';
    $('#appVersion').textContent = VERSION;
    $('#connNote').textContent = state.meta.url
      ? '구글 시트에 연결되어 있습니다. 저장한 체크는 자동으로 시트에 올라갑니다.'
      : '아직 연결 전입니다. 연결 없이도 기록은 폰에 저장되고, 연결하면 시트로 올라갑니다.';
    setSync(pending ? 'wait' : (state.meta.url ? 'on' : 'off'));
  }

  function fmtDateTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function setSync(mode, text) {
    var dot = $('#syncDot');
    dot.className = 'dot ' + (mode === 'sync' ? 'wait' : mode === 'ok' || mode === 'on' ? 'on' : mode === 'error' || mode === 'off' ? 'off' : '');
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; }).length;
    var label = text || (mode === 'on' ? '연결됨' : mode === 'off' ? '시트 미연결' : mode === 'wait' ? '대기 ' + pending + '건' : '연결 실패');
    if (!text && mode === 'on') {
      var ago = relTime(state.meta.lastSync);
      label = (pending ? '대기 ' + pending + '건' : '연결됨') + (ago ? ' · ' + ago : '');
    }
    $('#syncText').textContent = label;
  }

  /* ------------------------------ 통신 ------------------------------ */

  var UNAUTH_MSG = '접근 토큰이 맞지 않습니다. 설정에서 비밀 토큰을 확인해 주세요';

  function isUnauthorized(r) { return !!(r && r.error === 'unauthorized'); }

  function apiUrl(query) {
    var base = (state.meta.url || '').trim();
    if (!base) throw new Error('시트 주소가 없습니다');
    var tok = String(state.meta.token || '').trim();
    if (tok) query += '&token=' + encodeURIComponent(tok);
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + query;
  }

  function apiGet(query) {
    var url = apiUrl(query);
    return fetch(url, { method: 'GET', redirect: 'follow', cache: 'no-store' })
      .then(function (res) { return res.text(); })
      .then(function (t) { return JSON.parse(t); })
      .catch(function () { return jsonp(url); })
      .then(function (d) {
        if (isUnauthorized(d)) toast(UNAUTH_MSG, 'err');
        return d;
      });
  }

  function jsonp(url) {
    return new Promise(function (resolve, reject) {
      var cb = '__swgas_cb_' + Date.now() + Math.floor(Math.random() * 1000);
      var s = document.createElement('script');
      var timer = setTimeout(function () { cleanup(); reject(new Error('응답 시간 초과')); }, 20000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      window[cb] = function (data) { cleanup(); resolve(data); };
      s.onerror = function () { cleanup(); reject(new Error('연결할 수 없습니다')); };
      s.src = url + '&callback=' + cb;
      document.body.appendChild(s);
    });
  }

  /* no-cors 로 보낸 요청은 응답을 읽을 수 없어서, 요청ID(reqId)로 서버에 결과를 다시 물어 확인한다 (v1.4.25) */
  function confirmPosted(reqId) {
    if (!reqId) return Promise.resolve({ ok: true, unconfirmed: true });
    return apiGet('action=reqStatus&reqId=' + encodeURIComponent(reqId)).then(function (r) {
      if (isUnauthorized(r)) return r;
      if (r && r.ok && r.found && r.response) return r.response;
      return { ok: false, unconfirmed: true, error: '시트 응답을 확인하지 못했습니다 — 다시 시도합니다' };
    }).catch(function () {
      return { ok: false, unconfirmed: true, error: '시트 응답을 확인하지 못했습니다 — 다시 시도합니다' };
    });
  }

  function apiPost(payload) {
    var url = state.meta.url.trim();
    var tok = String(state.meta.token || '').trim();
    var body = payload;
    if (tok) { body = Object.assign({}, payload); body.token = tok; }
    var bodyText = JSON.stringify(body);
    return fetch(url, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: bodyText
    }).then(function (res) { return res.text(); })
      .then(function (t) { return JSON.parse(t); })
      .then(function (d) {
        if (isUnauthorized(d)) toast(UNAUTH_MSG, 'err');
        return d;
      })
      .catch(function () {
        return fetch(url, {
          method: 'POST', mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: bodyText
        }).then(function () { return confirmPosted(payload && payload.reqId); })
          .catch(function () { return { ok: false, unconfirmed: true, error: '연결할 수 없습니다 — 다시 시도합니다' }; });
      });
  }

  function flushOutbox() {
    if (!state.meta.url) return Promise.resolve();
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; });
    if (!pending.length) return Promise.resolve();

    var chain = Promise.resolve();
    var sent = 0, failed = 0, firstError = '';
    pending.forEach(function (o) {
      if (!o.payload.reqId) o.payload.reqId = o.id;
      chain = chain.then(function () {
        return apiPost(o.payload).then(function (r) {
          if (r && r.ok && !r.unconfirmed) {
            o.status = 'done';
            sent++;
            if (r.customer) {
              var i = state.customers.findIndex(function (x) { return String(x.code) === String(o.payload.code); });
              if (i >= 0) state.customers[i] = r.customer;
            }
            /* 올라간 수금은 시트 행 번호를 기억해 두면 나중에 수정할 때 그 줄을 바로 찾습니다 */
            if (r.txRow && o.payload && (o.payload.action === 'saveCollection' || o.payload.action === 'savePayment')) {
              var col = state.collections.filter(function (x) {
                return !x.sheetRow && String(x.code) === String(o.payload.code) &&
                  isoFromAny(x.date) === isoFromAny(o.payload.date) &&
                  Number(x.amount) === Number(o.payload.amount);
              })[0];
              if (col) col.sheetRow = Number(r.txRow);
            }
            // 📅 월말 정산 결과 — 말일 매출이 생겼으면 상세 화면에도 바로 보이게
            var st = r.settlement;
            if (st && st.ok) {
              addTxLocal(o.payload.code, { date: st.date, type: '매출', item: st.item, spec: 'm³',
                qty: st.qty, price: st.price, amount: st.amount, memo: st.memo });
              toast(fmtDateKo(st.date) + ' 매출 ' + fmtNum(st.amount) + '원을 올렸습니다 (' + st.memo + ')', 'ok');
            } else if (st && st.ok === false && st.reason) {
              toast('월말 정산 미반영: ' + st.reason, 'warn');
            }
          } else {
            // 시트가 거절한 기록도 지우지 않고 '대기'로 남겨, 앱 스크립트를 새 버전으로 배포한 뒤 다시 올라가게 한다
            o.status = 'pending';
            o.error = (r && r.error) || '시트 응답 오류';
            failed++;
          }
        }).catch(function (e) {
          o.error = String(e && e.message || e);
        });
      });
    });

    return chain.then(function () {
      state.outbox = state.outbox.filter(function (o) { return o.status !== 'done'; });
      save();
      renderSettings();
      renderLog();
      if (sent) {
        toast(sent + '건을 시트에 올렸습니다', 'ok');
        renderChips(); renderList();
      }
      var left = state.outbox.filter(function (o) { return o.status === 'pending'; });
      if (left.length) {
        var why = (left[0] && left[0].error) ? ' · ' + left[0].error : '';
        toast('시트에 못 올린 기록이 ' + left.length + '건 있습니다' + why, 'warn');
      }
    });
  }

  function sync(opts) {
    opts = opts || {};
    if (!state.meta.url) {
      if (!opts.silent) toast('설정에서 구글 시트를 먼저 연결해 주세요', 'warn');
      return Promise.resolve();
    }
    setSync('sync', '동기화 중');
    return apiGet('action=bootstrap&limit=3000').then(function (d) {
      if (!d || !d.ok) throw new Error(isUnauthorized(d) ? UNAUTH_MSG : ((d && d.error) || '시트 응답 오류'));
      var localOnly = keepLocalOnly();
      var incoming = d.customers || [];
      var sugKeyBefore = todayCheckKey();   /* v1.4.52 — 오늘 체크 코드 집합이 바뀔 때만 방문 추천 캐시를 비운다 */
      /* Code.gs가 공급처를 내려주면 표를 버리고 시트 값을 씀 */
      SUP_FROM_SHEET = incoming.some(function (c) { return c && c.supplier != null; });
      state.customers = visibleCustomers(incoming);
      state.checks = sortChecksDesc((d.checks || []).map(normalizeCheck).concat(localOnly));
      if (todayCheckKey() !== sugKeyBefore) clearSuggestCache();
      state.meta.lastSync = new Date().toISOString();
      save();
      renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
      setSync('on');
      if (!opts.silent) toast('시트와 동기화했습니다 · 거래처 ' + state.customers.length + '곳', 'ok');
      loadInspections(false);
      loadCalls(false);
      return flushOutbox().then(flushInfoPending);
    }).catch(function (e) {
      setSync('error');
      if (!opts.silent) toast('동기화 실패: ' + (e.message || '연결을 확인해 주세요'), 'err');
    });
  }

  // 시트에 아직 안 올라간 폰 기록은 유지
  function keepLocalOnly() {
    var pendingKeys = {};
    state.outbox.filter(function (o) { return o.status === 'pending'; }).forEach(function (o) {
      pendingKeys[o.payload.code + '|' + o.payload.date + '|' + (o.payload.meter === '' ? 'x' : o.payload.meter)] = true;
    });
    return state.checks.filter(function (c) {
      return pendingKeys[String(c.code) + '|' + c.date + '|' + (c.meter === '' ? 'x' : c.meter)];
    });
  }

  /* ------------------------------ 내보내기 / 가져오기 ------------------------------ */

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  }

  function exportJSON() {
    var payload = {
      app: '서원가스 현장체크', version: VERSION, exportedAt: new Date().toISOString(),
      customers: state.customers, checks: state.checks, collections: state.collections, outbox: state.outbox
    };
    download('서원가스_현장체크_백업_' + todayISO() + '.json', JSON.stringify(payload, null, 1));
    toast('JSON 파일로 내보냈습니다', 'ok');
  }

  /* 시트 3탭(거래처현황·방문·체크기록·최근거래내역)을 통째로 받아 JSON으로 (v1.4.25 / Code.gs 1.3.7) */
  function exportFullBackup() {
    if (!state.meta.url) { toast('설정에서 구글 시트를 먼저 연결해 주세요', 'warn'); return; }
    toast('시트 전체를 받아오는 중…');
    apiGet('action=fullBackup').then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || '시트 응답 오류');
      d.app = '서원가스 현장체크'; d.appVersion = VERSION; d.kind = '전체 백업'; d.exportedAt = new Date().toISOString();
      download('서원가스_전체백업_' + todayISO() + '.json', JSON.stringify(d));
      toast('전체 백업을 내려받았습니다', 'ok');
    }).catch(function (e) {
      toast('전체 백업 실패: ' + (e && e.message ? e.message : '연결을 확인해 주세요'), 'err');
    });
  }

  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        var customers = d.customers || (Array.isArray(d) ? d : null);
        if (!customers) throw new Error('거래처 목록을 찾을 수 없습니다');
        state.customers = visibleCustomers(customers.map(normalizeCustomer));
        if (Array.isArray(d.checks)) state.checks = d.checks.map(normalizeCheck);
        if (Array.isArray(d.collections)) state.collections = d.collections;
        state.meta.sample = false;
        save();
        renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
        toast('거래처 ' + state.customers.length + '곳을 가져왔습니다', 'ok');
      } catch (e) {
        toast('가져오기 실패: ' + e.message, 'err');
      }
    };
    reader.readAsText(file);
  }

  function normalizeCustomer(c) {
    return {
      code: String(c.code != null ? c.code : c['거래처코드'] || ''),
      name: c.name || c['거래처명'] || '',
      phone: c.phone || c['연락처'] || '',
      address: c.address || c['주소'] || '',
      lastCheck: isoFromAny(c.lastCheck || c['최근체크일'] || ''),
      lastMeter: pick(c.lastMeter, c['최근계량기']),
      vessel: c.vessel || c['용기상태(○사용중·●사용전)'] || '',
      lastReadingDate: isoFromAny(c.lastReadingDate || c['최근검침일(V020)'] || ''),
      lastReading: pick(c.lastReading, c['최근검침(V020)']),
      sales: numOr0(pick(c.sales, c['누적매출'])),
      collected: numOr0(pick(c.collected, c['누적수금'])),
      unpaid: numOr0(pick(c.unpaid, c['미수금'])),
      note: c.note || c['비고'] || '',
      contactNote: c.contactNote || c['연락처표시'] || '',
      rawName: c.rawName || c['연락처 원본명'] || '',
      kind: c.kind || c['구분'] || '',
      level: pick(c.level, c['최근잔량']),
      supplier: c.supplier || c['공급처'] || '',
      bizNo: c.bizNo || c['사업자번호'] || '',
      taxInvoice: !!(c.taxInvoice || String(c['세금계산서'] || '').trim().toUpperCase() === 'Y')
    };
  }

  function normalizeCheck(c) {
    return {
      row: Number(c.row) || 0,
      date: isoFromAny(c.date || c['일자'] || ''),
      weekday: c.weekday || c['요일'] || '',
      code: String(c.code != null ? c.code : c['거래처코드'] || ''),
      name: c.name || c['거래처명'] || '',
      meter: pick(c.meter, c['계량기']),
      vessel: c.vessel || c['용기상태(○사용중·●사용전)'] || '',
      level: pick(c.level, c['잔량(%)']),
      usage: pick(c.usage, c['사용량']),
      memo: c.memo || c['원본 메모'] || '',
      source: c.source || c['출처'] || ''
    };
  }

  function pick(a, b) { return a !== undefined && a !== null && a !== '' ? a : (b !== undefined && b !== null ? b : ''); }
  function numOr0(v) { var n = Number(String(v).replace(/,/g, '')); return isNaN(n) ? 0 : n; }

  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = function () { resolve(window.XLSX); };
      s.onerror = function () { reject(new Error('엑셀 기능을 불러오지 못했습니다 (인터넷 확인)')); };
      document.head.appendChild(s);
    });
  }

  function exportXLSX() {
    toast('엑셀 파일을 만드는 중…');
    loadSheetJS().then(function (XLSX) {
      var wb = XLSX.utils.book_new();
      var acct = [['거래처코드', '거래처명', '연락처', '주소', '최근체크일', '최근계량기', '용기상태(○사용중·●사용전)', '최근검침일(V020)', '최근검침(V020)', '누적매출', '누적수금', '미수금', '비고', '연락처표시', '연락처 원본명', '구분', '최근잔량']];
      state.customers.forEach(function (c) {
        acct.push([c.code, c.name, c.phone, c.address, c.lastCheck, c.lastMeter, c.vessel, c.lastReadingDate, c.lastReading, c.sales, c.collected, c.unpaid, c.note, c.contactNote, c.rawName, c.kind, c.level]);
      });
      var logs = [['일자', '요일', '거래처코드', '거래처명', '계량기', '용기상태(○사용중·●사용전)', '원본 메모', '출처', '잔량(%)', '사용량']];
      state.checks.forEach(function (c) {
        logs.push([c.date, c.weekday, c.code, c.name, c.meter, c.vessel, c.memo, c.source, c.level, c.usage]);
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(acct), '거래처현황');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logs), '방문·체크기록');
      XLSX.writeFile(wb, '서원가스_현장체크_' + todayISO() + '.xlsx');
      toast('엑셀로 내보냈습니다', 'ok');
    }).catch(function (e) { toast(e.message, 'err'); });
  }

  function importXLSX(file) {
    loadSheetJS().then(function (XLSX) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var wb = XLSX.read(reader.result, { type: 'array', cellDates: true });
          var acctName = wb.SheetNames.filter(function (n) { return n.indexOf('거래처') >= 0; })[0] || wb.SheetNames[0];
          var rows = XLSX.utils.sheet_to_json(wb.Sheets[acctName], { defval: '', raw: false });
          var customers = rows.map(normalizeCustomer).filter(function (c) { return c.code && c.name; });
          if (!customers.length) throw new Error('거래처현황 시트에서 거래처를 찾지 못했습니다');
          state.customers = visibleCustomers(customers);

          var logName = wb.SheetNames.filter(function (n) { return n.indexOf('체크') >= 0 || n.indexOf('방문') >= 0; })[0];
          if (logName) {
            var logs = XLSX.utils.sheet_to_json(wb.Sheets[logName], { defval: '', raw: false });
            state.checks = logs.map(normalizeCheck).filter(function (c) { return c.date; });
          }
          state.meta.sample = false;
          save();
          renderChips(); renderList(); renderLog(); renderSettings();
          toast('거래처 ' + state.customers.length + '곳 · 체크 ' + state.checks.length + '건을 가져왔습니다', 'ok');
        } catch (e) {
          toast('엑셀 가져오기 실패: ' + e.message, 'err');
        }
      };
      reader.readAsArrayBuffer(file);
    }).catch(function (e) { toast(e.message, 'err'); });
  }

  /* ------------------------------ 샘플 데이터 ------------------------------ */

  function sampleData() {
    var t = new Date();
    function ago(n) { var d = new Date(t.getTime() - n * 86400000); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    var C = [
      ['S01', '한빛식당', '010-0000-1001', '강원 횡성군 서원면 서원로 12 (샘플)', '매달', '식당 · 보일러', 6, '○○|●● 100', 4120, 4860000, 4680000, '샘플 데이터'],
      ['S02', '새들농원', '010-0000-1002', '강원 횡성군 서원면 옥계길 8 (샘플)', '일반', '탱크 · 비닐하우스', 43, '○○|●● 50', 2210, 1920000, 1620000, '샘플 데이터'],
      ['S03', '청솔보일러', '010-0000-1003', '강원 횡성군 서원면 월송로 41 (샘플)', '매달', '보일러', 12, '○○|●● 20', 880, 645000, 645000, '샘플 데이터'],
      ['S04', '도담카페', '010-0000-1004', '강원 횡성군 서원면 창촌리 22-3 (샘플)', '일반', '카페 · 20kg', 68, '●●|○○ 20', 1450, 380000, 340000, '샘플 데이터'],
      ['S05', '만복분식', '010-0000-1005', '강원 횡성군 서원면 금대길 5 (샘플)', '매달', '식당', 3, '○○|●● 50', 3020, 2740000, 2740000, '샘플 데이터'],
      ['S06', '태양축산', '010-0000-1006', '강원 횡성군 서원면 유현리 118 (샘플)', '일반', '탱크 · 축사', 96, '○○|●● 100', 5510, 7380000, 6100000, '샘플 데이터'],
      ['S07', '미리내펜션', '010-0000-1007', '강원 횡성군 서원면 석화리 301 (샘플)', '일반', '펜션 · 보일러', 21, '○○|●● 30', 1980, 1240000, 1240000, '샘플 데이터'],
      ['S08', '정다운세탁소', '010-0000-1008', '강원 횡성군 서원면 서원로 88 (샘플)', '매달', '세탁소', 34, '○○|●● 20', 720, 410000, 330000, '샘플 데이터'],
      ['S09', '고개마을회관', '010-0000-1009', '강원 횡성군 서원면 고갯길 3 (샘플)', '일반', '회관 · 탱크', 140, '●●|●● 100', 2310, 960000, 960000, '샘플 데이터'],
      ['S10', '별빛캠핑장', '010-0000-1010', '강원 횡성군 서원면 압곡리 77 (샘플)', '일반', '캠핑장 · 50kg', 9, '○○|●● 50', 1120, 1520000, 900000, '샘플 데이터']
    ];
    state.customers = C.map(function (r) {
      return normalizeCustomer({
        code: r[0], name: r[1], phone: r[2], address: r[3], kind: r[4], contactNote: r[5],
        lastCheck: ago(r[6]), vessel: r[7],
        lastMeter: r[8], lastReadingDate: ago(r[6] + 1), lastReading: r[8],
        sales: r[9], collected: r[10], unpaid: r[9] - r[10], note: r[11], level: 100
      });
    });
    state.checks = [
      { date: ago(3), weekday: weekdayKo(ago(3)), code: 'S05', name: '만복분식', meter: 3020, vessel: '○○|●● 50', level: 75, usage: 24, memo: '가스통 1개 교체', source: '현장 체크 앱' },
      { date: ago(6), weekday: weekdayKo(ago(6)), code: 'S01', name: '한빛식당', meter: 4120, vessel: '○○|●● 100', level: 100, usage: 31, memo: '', source: '현장 체크 앱' },
      { date: ago(9), weekday: weekdayKo(ago(9)), code: 'S10', name: '별빛캠핑장', meter: 1120, vessel: '○○|●● 50', level: 50, usage: 18, memo: '연락처 변경', source: '현장 체크 앱' }
    ];
    state.outbox = [];
    state.meta.sample = true;
    save();
    renderChips(); renderList(); renderLog(); renderSettings();
    toast('샘플 데이터로 채웠습니다 · 실제 장부가 아닙니다', 'warn');
  }

  /* ------------------------------ 시트 열기/닫기 ------------------------------ */

  var sheetZ = 60;

  function openSheet(sel) {
    var el = $(sel);
    sheetZ += 1;
    el.style.zIndex = String(sheetZ);   // 나중에 연 시트가 위에 오게
    $('#scrim').classList.add('open');
    el.classList.add('open');
    document.body.style.overflow = 'hidden';
    var first = el.querySelector('button, a, input');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 200);
  }

  function closeSheet(sel) {
    $(sel).classList.remove('open');
    if (!$('.sheet.open')) {
      $('#scrim').classList.remove('open');
      document.body.style.overflow = '';
    }
  }

  function closeAllSheets() {
    $$('.sheet').forEach(function (s) { s.classList.remove('open'); s.style.zIndex = ''; });
    sheetZ = 60;
    $('#scrim').classList.remove('open');
    document.body.style.overflow = '';
    state.inspOpen = null;
    var ie = $('#inspEdit');
    if (ie) ie.hidden = true;
  }

  /* ------------------------------ 토스트 ------------------------------ */

  var toastTimer = null;
  function toast(msg, kind, action) {
    var el = $('#toast');
    var hasAct = !!(action && action.label && action.fn);
    if (hasAct) {
      el.innerHTML = esc(msg) + ' <button type="button" class="toast-act">' + esc(action.label) + '</button>';
      var btn = el.querySelector('.toast-act');
      if (btn) btn.onclick = function () {
        clearTimeout(toastTimer);
        el.className = 'toast ' + (kind || '');
        el.textContent = '';
        action.fn();
      };
    } else {
      el.textContent = msg;
    }
    el.className = 'toast show ' + (kind || '') + (hasAct ? ' act' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast ' + (kind || ''); }, hasAct ? 4500 : 2600);
  }

  /* ------------------------------ 탭 ------------------------------ */

  function switchTab(tab) {
    state.tab = tab;
    $$('.view').forEach(function (v) { v.classList.remove('active'); });
    $('#view-' + tab).classList.add('active');
    $$('.nav-btn').forEach(function (b) {
      if (b.getAttribute('data-tab') === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    document.querySelector('.top').classList.toggle('compact', tab !== 'list');
    if (tab === 'visit') renderVisit();
    if (tab === 'list') renderTodayBar();
    if (tab === 'log') renderLog();
    if (tab === 'settings') renderSettings();
  }

  /* ══════════════ 🧾 매달 거래처 청구서 준비 (v1.4.56) ══════════════
     거래처 탭 버튼 → 매달 거래처 중 청구서 끊을 곳 고르기 시트 → 고른 곳 준비하기
     → 요금청구서 미리보기(캔버스) + 문자 초안(복사·공유). 저장·발송 없음, 장부·시트 무변경. */

  /* 🧾 문자 초안 6줄 — TODO: 병석님이 준 6줄 원문으로 교체 (2026-12-28 뮤즈 단톡에 원문 요청, 아직 못 받음).
     지금은 임시 문구이고, {상호} {이름} {월} {사용량} {사용금액} {전월미수} {정산금액} {마감일} {전화} 자리는
     buildPrepDraft(c, model) 이 고객별 값으로 채운다(성우가스 명의 8곳은 상호·전화도 성우가스). 원문을 받으면 아래 6줄만 바꾸면 된다. */
  var PREP_DRAFT = [
    '[{상호}] {이름}님, {월} 가스요금 청구서입니다.',
    '이번 달 사용량 {사용량}㎥ · 사용금액 {사용금액}',
    '전월 미수금 {전월미수} · 정산금액 {정산금액}',
    '납부 마감일은 {마감일}입니다.',
    '문의 전화는 {상호} {전화}입니다.',
    '감사합니다.'
  ];

  var prep = {
    filter: 'unpaid',      // 'unpaid' = 미수 있는 곳 | 'all' = 전체
    checked: {},           // 코드 → true
    items: [],             // '준비하기'로 고른 거래처 코드 (순서)
    idx: 0,                // 지금 보고 있는 거래처
    cache: {},             // 코드 → {transactions, checks}
    seq: 0,
    model: null,
    draft: '',
    ready: false
  };

  /* 이름에서 첫 '(' 앞부분만 — invoice.js cleanBillName 과 같은 규칙 */
  function prepCleanName(c) {
    var raw = String((c && c.name) || '');
    if (window.SwgasInvoice && typeof window.SwgasInvoice.cleanBillName === 'function') {
      return window.SwgasInvoice.cleanBillName(raw);
    }
    var at = raw.indexOf('(');
    if (at < 0) at = raw.indexOf('（');
    if (at > 0) { var cut = raw.slice(0, at).trim(); if (cut) return cut; }
    return raw;
  }

  /* 매달 거래처 목록 — 거래처 탭과 같은 정렬(route·due·unpaid·name), 거래중지 제외 */
  function prepSort(arr) {
    var key = state.sort || 'route';
    if (key === 'route') {
      arr.sort(function (a, b) {
        var ra = monthlyRank(a), rb = monthlyRank(b);
        if (ra !== rb) return ra - rb;
        return String(a.name).localeCompare(String(b.name), 'ko');
      });
    } else if (key === 'due') {
      arr.sort(function (a, b) {
        var da = dueInfo(a).days, db = dueInfo(b).days;
        if (da === null && db === null) return String(a.name).localeCompare(String(b.name), 'ko');
        if (da === null) return 1;
        if (db === null) return -1;
        return db - da;
      });
    } else if (key === 'unpaid') {
      arr.sort(function (a, b) {
        var ua = Number(a.unpaid || 0), ub = Number(b.unpaid || 0);
        if (ub !== ua) return ub - ua;
        return String(a.name).localeCompare(String(b.name), 'ko');
      });
    } else {
      arr.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko'); });
    }
    return arr;
  }

  function prepMonthly() {
    return prepSort(state.customers.filter(function (c) { return c.kind === '매달' && !isStopped(c); }));
  }

  function prepUpdateCount() {
    var el = $('#prepCount');
    if (!el) return;
    el.textContent = prepMonthly().length + '곳';
  }

  function prepRowHTML(c) {
    var code = String(c.code);
    var full = String(c.name || '');
    var clean = prepCleanName(c) || full || '거래처';
    var alias = clean !== full ? full : '';
    var mk = c.lastMeter;
    if (mk === '' || mk == null) mk = c.lastReading;
    var meterTxt = (mk === '' || mk == null) ? '—' : String(mk);
    var u = Number(c.unpaid || 0);
    var on = !!prep.checked[code];
    return '<label class="prep-row' + (on ? ' checked' : '') + '" data-prep-code="' + esc(code) + '">' +
      '<input type="checkbox" class="prep-cb" data-prep-code="' + esc(code) + '"' + (on ? ' checked' : '') + ' aria-label="' + esc(clean) + ' 선택">' +
      '<span class="prep-box" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg></span>' +
      '<span class="prep-main">' +
        '<span class="prep-l1">' +
          '<span class="prep-name">' + esc(clean) + '</span>' +
          (alias ? '<span class="prep-alias">' + esc(alias) + '</span>' : '') +
          (c.taxInvoice ? taxBadge(c) : '') +
        '</span>' +
        '<span class="prep-meta">마지막 체크 ' + esc(c.lastCheck || '—') + ' · 계량기 ' + esc(meterTxt) + '</span>' +
      '</span>' +
      '<span class="prep-amt' + (u > 0 ? ' on' : '') + '">' + fmtNum(u) + '원</span>' +
    '</label>';
  }

  function prepUpdateSummary() {
    var all = prepMonthly();
    var m = 0, sum = 0;
    all.forEach(function (c) {
      if (!prep.checked[String(c.code)]) return;
      m += 1;
      var u = Number(c.unpaid || 0);
      if (u > 0) sum += u;
    });
    var sumEl = $('#prepSum');
    if (sumEl) sumEl.textContent = '고른 ' + m + '곳 · 미수 ' + fmtNum(sum) + '원';
    var go = $('#prepGo');
    if (go) { go.disabled = m === 0; go.textContent = '고른 ' + m + '곳 준비하기'; }
  }

  function prepRender() {
    var all = prepMonthly();
    var sub = $('#prepSub');
    if (sub) sub.textContent = '매달 거래처 ' + all.length + '곳 중 청구서 끊을 곳만 골라 주세요';
    $$('#prepChips .prep-chip').forEach(function (b) {
      var f = b.getAttribute('data-prep-filter');
      if (f) b.setAttribute('aria-pressed', String(f === prep.filter));
    });
    var vis = prep.filter === 'unpaid'
      ? all.filter(function (c) { return Number(c.unpaid || 0) > 0; })
      : all;
    var box = $('#prepList');
    if (box) {
      box.innerHTML = vis.length
        ? vis.map(prepRowHTML).join('')
        : '<div class="loading-line">' + (prep.filter === 'unpaid' ? '미수금 있는 매달 거래처가 없습니다' : '매달 거래처가 없습니다') + '</div>';
    }
    prepUpdateSummary();
    prepUpdateCount();
  }

  /* 버튼을 누르면 시트를 기본 상태로 연다 — '미수 있는 곳' 필터, 미수>0 인 곳 모두 체크 */
  function prepOpen() {
    var all = prepMonthly();
    prep.filter = 'unpaid';
    prep.checked = {};
    all.forEach(function (c) { if (Number(c.unpaid || 0) > 0) prep.checked[String(c.code)] = true; });
    prep.items = [];
    prep.idx = 0;
    prep.cache = {};
    prep.draft = '';
    prep.model = null;
    prep.ready = false;
    prep.seq += 1;
    prepRender();
    openSheet('#prepSheet');
  }

  function prepSetFilter(f) {
    if (f !== 'unpaid' && f !== 'all') return;
    prep.filter = f;             /* 필터를 바꿔도 체크 상태는 그대로 */
    prepRender();
  }

  function prepClear() {
    prep.checked = {};
    prepRender();
  }

  function prepGo() {
    var all = prepMonthly();
    var chosen = all.filter(function (c) { return !!prep.checked[String(c.code)]; });
    if (!chosen.length) return;
    prep.items = chosen.map(function (c) { return String(c.code); });
    prep.idx = 0;
    prep.seq += 1;
    prep.ready = false;
    closeSheet('#prepSheet');
    openSheet('#prepView');
    prepShow();
  }

  function prepMove(dir) {
    var j = prep.idx + dir;
    if (j < 0 || j >= prep.items.length) return;
    prep.idx = j;
    prepShow();
    var body = $('#prepViewBody');
    if (body) body.scrollTop = 0;
  }

  /* 거래처 한 곳의 거래 내역·체크 — 상세 화면과 같은 방식(캐시 → 시트 customer, 로컬 수금 합침) */
  function prepDataFor(c) {
    var code = String(c.code);
    if (prep.cache[code]) return Promise.resolve(prep.cache[code]);
    var checks = state.checks.filter(function (x) { return String(x.code) === code; });
    function build(tx) {
      var remoteCount = {};
      (tx || []).forEach(function (t) {
        if (String(t.type) !== '수금') return;
        var k = String(t.date) + '|' + Number(t.amount);
        remoteCount[k] = (remoteCount[k] || 0) + 1;
      });
      var localTx = state.collections.filter(function (x) { return String(x.code) === code; })
        .filter(function (x) {
          var k = String(x.date) + '|' + Number(x.amount);
          if (remoteCount[k]) { remoteCount[k]--; return false; }
          return true;
        })
        .map(function (x) {
          return {
            date: x.date, type: '수금', item: '수금', spec: '', amount: x.amount,
            memo: [x.method, x.memo].filter(String).join(' · '), local: true, colId: x.id
          };
        });
      return sortTx((tx || []).concat(localTx));
    }
    var cached = state.txCache[code] || state.txCache[String(code)] || null;
    if (!cached) {
      try { cached = JSON.parse(sessionStorage.getItem('swgas.tx.' + code) || 'null'); } catch (e) { cached = null; }
      if (cached) state.txCache[code] = cached;
    }
    if (state.meta.url && !cached) {
      return apiGet('action=customer&code=' + encodeURIComponent(code) + '&tx=600').then(function (d) {
        var tx = (d && d.ok && d.transactions) ? d.transactions : [];
        if (d && d.ok && d.transactions) {
          state.txCache[code] = tx;
          try { sessionStorage.setItem('swgas.tx.' + code, JSON.stringify(tx)); } catch (e) {}
        }
        var out = { transactions: build(tx), checks: checks };
        prep.cache[code] = out;
        return out;
      }).catch(function () {
        var out = { transactions: build(cached || []), checks: checks };
        prep.cache[code] = out;
        return out;
      });
    }
    var out = { transactions: build(cached || []), checks: checks };
    prep.cache[code] = out;
    return Promise.resolve(out);
  }

  /* 고객별 문자 초안 — PREP_DRAFT 6줄의 {…} 자리를 채운다 */
  function buildPrepDraft(c, model) {
    var b = (model && model.bill) || {};
    var name = prepCleanName(c) || '고객';
    function won(v) { return (v === '' || v == null) ? '–' : fmtNum(v) + '원'; }
    var usage = (b.usage === '' || b.usage == null) ? '–' : fmtNum(b.usage);
    var map = {
      '이름': name,
      '월': b.monthLabel || '',
      '사용량': usage,
      '사용금액': b.noAmt ? '–' : won(b.usageAmount),
      '전월미수': won(b.prevUnpaid || 0),
      '정산금액': b.noAmt ? '–' : won(b.total),
      '마감일': b.dueDate || '–'
    };
    var sup = (window.SwgasInvoice && window.SwgasInvoice.supplierFor)
      ? window.SwgasInvoice.supplierFor(c)
      : { name: '서원가스', tel: '033-342-2290' };
    map['상호'] = sup.name || '서원가스';
    map['전화'] = sup.tel || '033-342-2290';
    return PREP_DRAFT.map(function (line) {
      return line.replace(/\{([^}]+)\}/g, function (m, k) { return map[k] != null ? map[k] : m; });
    }).join('\n');
  }

  function prepShow() {
    var code = prep.items[prep.idx];
    var c = code ? findCustomer(code) : null;
    if (!c) return;
    var name = prepCleanName(c) || '거래처';
    var n = prep.items.length;
    var cnt = $('#prepViewCnt');
    if (cnt) cnt.textContent = (prep.idx + 1) + ' / ' + n;
    var sub = $('#prepViewSub');
    if (sub) sub.innerHTML = esc(name) + ' · 미수 <b class="prep-vunpaid' + (Number(c.unpaid || 0) > 0 ? ' on' : '') + '">' + fmtNum(Number(c.unpaid || 0)) + '원</b>';
    var pv = $('#prepPrev'); if (pv) pv.disabled = prep.idx <= 0;
    var nx = $('#prepNext'); if (nx) nx.disabled = prep.idx >= n - 1;
    prep.ready = false;
    var draftEl = $('#prepDraft');
    if (draftEl) draftEl.textContent = '불러오는 중…';
    var invBtn = $('#prepOpenInv');
    if (invBtn) invBtn.disabled = true;
    var seq = ++prep.seq;
    prepDataFor(c).then(function (d) {
      if (seq !== prep.seq) return;
      if (prep.items[prep.idx] !== String(c.code)) return;
      if (!window.SwgasInvoice) { if (draftEl) draftEl.textContent = '청구서를 열지 못했습니다'; return; }
      var model = window.SwgasInvoice.buildModel(c, d.transactions || [], d.checks || []);
      window.SWGAS_SUPPLIER = { account: state.meta.accountText || '', accountSw: state.meta.accountTextSw || '' };
      try {
        window.SwgasInvoice.draw($('#prepCanvas'), model, { scale: 2, css: true, mode: 'bill' });
      } catch (e) {
        if (draftEl) draftEl.textContent = '청구서 미리보기를 그리지 못했습니다';
      }
      prep.model = model;
      prep.draft = buildPrepDraft(c, model);
      if (draftEl) draftEl.textContent = prep.draft;
      prep.ready = true;
      if (invBtn) invBtn.disabled = false;
    });
  }

  function prepOpenInv() {
    var code = prep.items[prep.idx];
    var c = code ? findCustomer(code) : null;
    if (!c) return;
    if (!window.SwgasInvoice) return toast('청구서를 열지 못했습니다', 'err');
    var d = prep.cache[String(c.code)];
    if (!d) return toast('거래 내역을 불러오는 중…', 'warn');
    window.SWGAS_SUPPLIER = { account: state.meta.accountText || '', accountSw: state.meta.accountTextSw || '' };
    window.SwgasInvoice.open(c, d.transactions || [], d.checks || [], { toast: toast });
  }

  function prepExecCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function prepCopyDraft() {
    var text = prep.draft || '';
    if (!text) return;
    function done(ok) { toast(ok ? '문자 초안을 복사했습니다' : '복사하지 못했습니다', ok ? 'ok' : 'warn'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); })
        .catch(function () { done(prepExecCopy(text)); });
    } else {
      done(prepExecCopy(text));
    }
  }

  function prepShareDraft() {
    var text = prep.draft || '';
    if (!text) return;
    if (navigator.share) {
      navigator.share({ title: '서원가스 청구서 문자 초안', text: text }).catch(function (err) {
        if (err && (err.name === 'AbortError' || err.name === 'NotAllowedError')) return;
        prepCopyDraft();
      });
    } else {
      var ok = prepExecCopy(text);
      toast(ok ? '공유 기능이 없어 초안을 복사했습니다' : '공유·복사가 되지 않았습니다', ok ? 'ok' : 'warn');
    }
  }

  function bindPrep() {
    var op = $('#prepOpen');
    if (op) op.addEventListener('click', prepOpen);
    var pcl = $('#prepClose');
    if (pcl) pcl.addEventListener('click', function () { closeSheet('#prepSheet'); });
    var pca = $('#prepCancel');
    if (pca) pca.addEventListener('click', function () { closeSheet('#prepSheet'); });
    var pvc = $('#prepViewClose');
    if (pvc) pvc.addEventListener('click', function () { closeSheet('#prepView'); });
    var pgo = $('#prepGo');
    if (pgo) pgo.addEventListener('click', prepGo);
    var chips = $('#prepChips');
    if (chips) chips.addEventListener('click', function (e) {
      var b = e.target.closest('.prep-chip');
      if (!b) return;
      if (b.hasAttribute('data-prep-clear')) { prepClear(); return; }
      var f = b.getAttribute('data-prep-filter');
      if (f) prepSetFilter(f);
    });
    var plist = $('#prepList');
    if (plist) plist.addEventListener('change', function (e) {
      var cb = e.target.closest('.prep-cb');
      if (!cb) return;
      var code = String(cb.getAttribute('data-prep-code'));
      if (cb.checked) prep.checked[code] = true; else delete prep.checked[code];
      var row = cb.closest('.prep-row');
      if (row) row.classList.toggle('checked', cb.checked);
      prepUpdateSummary();
    });
    var pv = $('#prepPrev');
    if (pv) pv.addEventListener('click', function () { prepMove(-1); });
    var nx = $('#prepNext');
    if (nx) nx.addEventListener('click', function () { prepMove(1); });
    var cp = $('#prepCopy');
    if (cp) cp.addEventListener('click', prepCopyDraft);
    var sh = $('#prepShare');
    if (sh) sh.addEventListener('click', prepShareDraft);
    var oi = $('#prepOpenInv');
    if (oi) oi.addEventListener('click', prepOpenInv);
  }

  /* ------------------------------ 이벤트 연결 ------------------------------ */

  function bind() {
    // 검색
    var search = $('#search');
    var timer = null;
    search.addEventListener('input', function () {
      $('#searchClear').classList.toggle('show', !!search.value);
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.q = search.value;
        state.shown = PAGE;
        renderList();
      }, 90);
    });
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var only = filtered();
        search.blur();
        /* 한 곳만 남았으면 바로 그 거래처를 엽니다 (현장에서 한 손으로 쓰기) */
        if (only.length === 1) openDetail(only[0].code);
      }
      if (e.key === 'Escape') { search.value = ''; state.q = ''; $('#searchClear').classList.remove('show'); renderList(); }
    });
    $('#searchClear').addEventListener('click', function () {
      search.value = ''; state.q = ''; state.shown = PAGE;
      $('#searchClear').classList.remove('show');
      renderList(); search.focus();
    });

    // 필터 (거래처 구분 · 공급처)
    ['#chips', '#chipsSup'].forEach(function (sel) {
      $(sel).addEventListener('click', function (e) {
        var b = e.target.closest('.chip');
        if (!b) return;
        state.filter = b.getAttribute('data-filter');
        state.shown = PAGE;
        renderChips(); renderList();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    // 정렬
    $('#sortBtn').addEventListener('click', function () {
      var order = SORTS.map(function (s) { return s.key; });
      state.sort = order[(order.indexOf(state.sort) + 1) % order.length];
      state.meta.sort = state.sort;
      save();
      renderList();
    });

    // 목록 클릭
    $('#list').addEventListener('click', function (e) {
      /* 스와이프 직후 click 이면 상세를 열지 않는다 (v1.4.32) */
      if (dueSwipeClickGuard()) { e.preventDefault(); e.stopPropagation(); return; }
      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.getAttribute('data-act');
        if (a === 'clear-search') { e.preventDefault(); $('#searchClear').click(); return; }
        if (a === 'go-settings') { e.preventDefault(); switchTab('settings'); return; }
        if (a === 'filter-all') {
          e.preventDefault();
          state.filter = 'all'; state.shown = PAGE;
          renderChips(); renderList();
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
      }
      var ps = e.target.closest('[data-plan]');
      if (ps) { e.preventDefault(); togglePlan(ps.getAttribute('data-plan')); return; }
      var btn = e.target.closest('.qbtn');
      if (btn) {
        var code = btn.getAttribute('data-code');
        var kind = btn.getAttribute('data-act');
        var c = findCustomer(code);
        if (!c) return;
        if (kind === 'tel') {
          if (!c.phone) return toast('연락처가 없습니다', 'warn');
          location.href = 'tel:' + digits(c.phone.split('/')[0]);
        } else if (kind === 'map') {
          window.open('https://map.naver.com/p/search/' + encodeURIComponent(c.name + ' ' + (c.address || '')), '_blank', 'noopener');
        } else if (kind === 'check') {
          openCheck(code);
        }
        return;
      }
      var card = e.target.closest('.card');
      if (card) openDetail(card.getAttribute('data-code'));
    });

    // 오늘 요약 바 → 해당 탭으로
    var tbar = $('#todayBar');
    if (tbar) tbar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tb]');
      if (b) switchTab(b.getAttribute('data-tb'));
    });

    /* 🚚 오늘 일정 — 순서 바꾸기·빼기·비우기, 줄 누르면 바로 체크 */
    var vp = $('#visitPlan');
    if (vp) vp.addEventListener('click', function (e) {
      var up = e.target.closest('[data-plan-up]');
      var dn = e.target.closest('[data-plan-down]');
      var x = e.target.closest('[data-plan-x]');
      var cl = e.target.closest('[data-plan-clear]');
      if (up) return movePlan(up.getAttribute('data-plan-up'), -1);
      if (dn) return movePlan(dn.getAttribute('data-plan-down'), 1);
      if (x) return removePlan(x.getAttribute('data-plan-x'));
      if (cl) {
        if (!planCodes().length || confirm('오늘 일정 목록을 모두 비울까요?')) {
          state.meta.plan[todayISO()] = []; save(); renderChips(); renderVisit(); renderList();
        }
        return;
      }
      var row = e.target.closest('.plan-row');
      if (row) openCheck(row.getAttribute('data-code'));
    });

    /* 📞 전화 기록 — 방문 탭 카드와 전체 시트 */
    function onCallClick(e) {
      var op = e.target.closest('[data-call-open]');
      var ck = e.target.closest('[data-call-check]');
      var ok = e.target.closest('[data-call-ok]');
      var del = e.target.closest('[data-call-del]');
      var all = e.target.closest('[data-calls-open]');
      var tg = e.target.closest('[data-calls-toggle]');
      var cf = e.target.closest('[data-cfilter]');
      if (op) return onCallOpen(op.getAttribute('data-call-open'));
      if (ck) { var cc = ck.getAttribute('data-call-check'); closeSheet('#callSheet'); return openCheck(cc); }
      if (ok) { var x = findCallByKey(ok.getAttribute('data-call-ok')); if (x) toggleHandledCall(x); return; }
      if (del) { var dx = findCallByKey(del.getAttribute('data-call-del')); if (dx) deleteCall(dx); return; }
      if (all) return openCalls();
      if (tg) { state.callShowAll = !state.callShowAll; renderVisitCalls(); return; }
      if (cf) { state.callFilter = cf.getAttribute('data-cfilter'); renderCallList(); return; }
    }
    var vc = $('#visitCalls');
    if (vc) vc.addEventListener('click', onCallClick);
    var cbody = $('#callBody');
    if (cbody) cbody.addEventListener('click', onCallClick);
    var cclose = $('#callClose');
    if (cclose) cclose.addEventListener('click', function () { closeSheet('#callSheet'); });

    $('#loadMore').addEventListener('click', function () {
      state.shown += PAGE;
      renderList();
    });

    // 하단 탭
    $('.nav').addEventListener('click', function (e) {
      var b = e.target.closest('.nav-btn');
      if (b) switchTab(b.getAttribute('data-tab'));
    });

    // 상단 동기화
    $('#btnSyncTop').addEventListener('click', function () {
      if (!state.meta.url) { switchTab('settings'); toast('먼저 구글 시트를 연결해 주세요', 'warn'); return; }
      sync();
    });

    // 체크 시트
    $('#checkClose').addEventListener('click', function () { closeSheet('#checkSheet'); });
    $('#checkCancel').addEventListener('click', function () { closeSheet('#checkSheet'); });
    $('#checkSave').addEventListener('click', function () { saveCheck(false); });
    var ccol = $('#checkCollect');
    if (ccol) ccol.addEventListener('click', function () { saveCheck(true); });
    $('#scrim').addEventListener('click', closeAllSheets);

    // 수금 시트
    $('#collectClose').addEventListener('click', function () { closeSheet('#collectSheet'); });
    $('#collectCancel').addEventListener('click', function () { closeSheet('#collectSheet'); });
    $('#collectSave').addEventListener('click', saveCollect);
    $('#collectDate').addEventListener('change', function () {
      if (state.collect) state.collect.date = this.value || todayISO();
    });
    $('#collectAmount').addEventListener('input', function () {
      var n = amountNumber(this.value);
      this.value = n ? n.toLocaleString('ko-KR') : '';
      try { this.setSelectionRange(this.value.length, this.value.length); } catch (e) {}
      syncCollectUI();
    });
    $('#collectFull').addEventListener('click', function () {
      var c = findCustomer(state.collectCode);
      var unpaid = c ? Math.max(0, Number(c.unpaid || 0)) : 0;
      /* 수정 중이면 이 기록의 원래 금액이 미수금에 이미 들어 있어 한 번 더한다 */
      if (state.collectEdit) unpaid += Math.max(0, Number(state.collectEdit.amount || 0));
      if (!unpaid) { toast('미수금이 없습니다', 'warn'); return; }
      setAmountInput(unpaid);
    });
    $('#collectChips').addEventListener('click', function (e) {
      var b = e.target.closest('.qchip[data-amt]');
      if (!b) return;
      var amt = Number(b.getAttribute('data-amt'));
      setAmountInput(collectAmountValue() === amt ? 0 : amt);
    });
    $('#collectMethods').addEventListener('click', function (e) {
      var b = e.target.closest('[data-method]');
      if (!b) return;
      state.collect.method = b.getAttribute('data-method');
      syncCollectUI();
    });

    $('#meterInput').addEventListener('input', function () { updateUsage(); updateMonthly(); });
    $('#meterResetSwitch').addEventListener('change', function () {
      state.check.meterReset = this.checked;
      $('#meterResetNote').hidden = !this.checked;
      updateUsage();
      updateMonthly();
    });

    // 📅 월말 정산 스위치·단가·날짜
    $('#monthlySwitch').addEventListener('change', function () {
      if (!state.check) return;
      state.check.monthly = this.checked;
      state.check.monthlyTouched = true;
      updateMonthly();
    });
    $('#monthlyPrice').addEventListener('input', function () {
      var n = Number(String(this.value).replace(/[^0-9]/g, ''));
      this.value = n ? n.toLocaleString('ko-KR') : '';
      try { this.setSelectionRange(this.value.length, this.value.length); } catch (e) {}
      if (state.check) state.check.price = this.value;
      updateMonthly();
    });
    $('#checkDate').addEventListener('change', function () {
      if (!state.check) return;
      var v = String(this.value || '');
      // 날짜 칸이 반쯤 지워진 값이면 오늘로 되돌린다 (말일 계산이 빈 값이 되지 않게)
      state.check.date = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : todayISO();
      resetMonthlyDefault();
      updateMonthly();
    });

    $('#checkSheet').addEventListener('click', function (e) {
      var st = e.target.closest('[data-state]');
      if (st) {
        var side = st.getAttribute('data-side');
        state.check[side].state = st.getAttribute('data-state');
        syncCheckUI();
        return;
      }
      var step = e.target.closest('[data-step]');
      if (step) {
        var s2 = step.getAttribute('data-side');
        var d = Number(step.getAttribute('data-step'));
        state.check[s2].count = Math.max(0, Math.min(4, state.check[s2].count + d));
        syncCheckUI();
        return;
      }
      var size = e.target.closest('[data-size]');
      if (size) {
        var val = size.getAttribute('data-size');
        state.check.size = String(state.check.size) === String(val) ? '' : val;
        syncCheckUI();
        return;
      }
      var lv = e.target.closest('[data-level]');
      if (lv) {
        var v2 = Number(lv.getAttribute('data-level'));
        state.check.level = state.check.level === v2 ? null : v2;
        syncCheckUI();
        return;
      }
    });

    $('#memoChips').addEventListener('click', function (e) {
      var b = e.target.closest('.qchip');
      if (!b) return;
      var ta = $('#memoInput');
      var v = b.textContent;
      ta.value = ta.value.trim() ? ta.value.trim() + ', ' + v : v;
      ta.focus();
    });

    // 상세
    $('#detailClose').addEventListener('click', function () { closeSheet('#detailSheet'); });
    // 📋 안전점검표 기록 확인 시트
    function closeInspSheet() {
      state.inspOpen = null;
      var ie = $('#inspEdit');
      if (ie) ie.hidden = true;
      closeSheet('#inspSheet');
    }
    $('#inspClose').addEventListener('click', closeInspSheet);
    $('#inspCloseBtn').addEventListener('click', closeInspSheet);

    /* 📷 사진 — 고르기·올리기·크게 보기·지우기 */
    $('#photoFile').addEventListener('change', function () {
      var f = this.files && this.files[0];
      var code = state.photoTarget;
      this.value = '';
      if (!f || !code) return;
      if (f.type && f.type.indexOf('image/') !== 0) return toast('사진 파일만 올릴 수 있습니다', 'warn');
      shrinkPhoto(f, function (err, shot) {
        if (err) return toast(err.message || '사진을 읽지 못했습니다', 'err');
        openPhotoAdd(code, shot);
      });
    });
    $('#photoAddClose').addEventListener('click', function () { closeSheet('#photoAddSheet'); });
    $('#photoAddCancel').addEventListener('click', function () { closeSheet('#photoAddSheet'); });
    $('#photoAddSave').addEventListener('click', savePhoto);
    $('#photoViewClose').addEventListener('click', closePhotoView);
    $('#photoViewBack').addEventListener('click', closePhotoView);
    $('#photoViewDel').addEventListener('click', function () {
      $('#photoViewDel').hidden = true;
      $('#photoViewConfirm').hidden = false;
    });
    $('#photoViewDelNo').addEventListener('click', function () {
      $('#photoViewConfirm').hidden = true;
      $('#photoViewDel').hidden = false;
    });
    $('#photoViewDelYes').addEventListener('click', deletePhoto);

    /* 📅 미수·거래 내역 — 기간·구분 칩 */
    $('#unpaidClose').addEventListener('click', function () { closeSheet('#unpaidSheet'); });
    $('#unpaidBody').addEventListener('click', function (e) {
      var b = e.target.closest('[data-urange], [data-ukind]');
      if (!b || !state.unpaid) return;
      var r = b.getAttribute('data-urange');
      var k = b.getAttribute('data-ukind');
      if (r) state.unpaid.range = r;
      if (k) state.unpaid.kind = k;
      renderUnpaid();
    });

    // ✏️ 체크 기록 수정·삭제 (기록 목록·방문 목록·상세 어디서든)
    document.addEventListener('click', function (e) {
      var io = e.target.closest('[data-insp-open]');
      if (io) { e.preventDefault(); openInspByKey(io.getAttribute('data-insp-open')); return; }
      var ed = e.target.closest('[data-ck-edit]');
      if (ed) { e.preventDefault(); openEditCheck(ckByKey(ed.getAttribute('data-ck-edit'))); return; }
      var dl = e.target.closest('[data-ck-del]');
      if (dl) { e.preventDefault(); openDeleteCheck(ckByKey(dl.getAttribute('data-ck-del'))); return; }
      var ce = e.target.closest('[data-col-edit]');
      if (ce) {
        e.preventDefault();
        var ref = colByKey(ce.getAttribute('data-col-edit'));
        if (ref) openCollect(ref.code, ref);
        return;
      }
    });

    $('#editClose').addEventListener('click', function () { closeSheet('#editSheet'); });
    $('#editCancel').addEventListener('click', function () { closeSheet('#editSheet'); });
    $('#editSave').addEventListener('click', saveEditCheck);
    $('#editMeter').addEventListener('input', function () {
      var n = this.value.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1');
      if (n !== this.value) this.value = n;
      syncEditUI();
    });
    $('#editLevelPills').addEventListener('click', function (e) {
      var b = e.target.closest('[data-level]');
      if (!b) return;
      var v = b.getAttribute('data-level');
      state.editLevel = String(state.editLevel) === String(v) ? '' : v;
      syncEditUI();
    });
    $('#ckDelClose').addEventListener('click', function () { closeSheet('#ckDelSheet'); });
    $('#ckDelCancel').addEventListener('click', function () { closeSheet('#ckDelSheet'); });
    $('#ckDelConfirm').addEventListener('click', doDeleteCheck);

    // 🚫 거래중지 확인
    $('#stopClose').addEventListener('click', function () { closeSheet('#stopSheet'); });
    $('#stopCancel').addEventListener('click', function () { closeSheet('#stopSheet'); });
    $('#stopConfirm').addEventListener('click', doStop);

    // 방문 기록 탭
    $('#visitPrev').addEventListener('click', function () { shiftVisitDate(-1); });
    $('#visitNext').addEventListener('click', function () { shiftVisitDate(1); });
    $('#visitToday').addEventListener('click', function () { setVisitDate(todayISO()); });
    $('#visitDate').addEventListener('change', function () { setVisitDate(this.value || todayISO()); });
    /* 🗓️ 방문 추천 — 누르면 그 거래처 상세로 (스와이프 직후 click 은 무시 · v1.4.36) */
    $('#visitSuggest').addEventListener('click', function (e) {
      if (dueSwipeClickGuard()) { e.preventDefault(); e.stopPropagation(); return; }
      var rst = e.target.closest('[data-sug-restore]');
      if (rst) { restoreAllDueHidden(); return; }
      var more = e.target.closest('[data-sug]');
      if (more) { state.sugOpen = !state.sugOpen; renderSuggest(); return; }
      var item = e.target.closest('.sug-item');
      if (item && item.getAttribute('data-code')) openDetail(item.getAttribute('data-code'));
    });
    $('#visitList').addEventListener('click', function (e) {
      if (e.target.closest('[data-ck-edit],[data-ck-del]')) return;
      var item = e.target.closest('.log-item');
      if (item && item.getAttribute('data-code')) openDetail(item.getAttribute('data-code'));
    });

    // 기록 탭에서 항목 누르면 상세
    $('#logChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-logfilter]');
      if (!b) return;
      state.logFilter = b.getAttribute('data-logfilter') || 'all';
      renderLog();
    });
    $('#logList').addEventListener('click', function (e) {
      if (e.target.closest('[data-insp-open]')) return;   // 안전점검표는 문서 공통 처리
      if (e.target.closest('[data-ck-edit],[data-ck-del],[data-col-edit]')) return;
      var item = e.target.closest('.log-item');
      if (item && item.getAttribute('data-code')) openDetail(item.getAttribute('data-code'));
    });

    // 🧾 사업자번호 · 세금계산서
    $('#infoClose').addEventListener('click', function () { closeSheet('#infoSheet'); });
    $('#infoCancel').addEventListener('click', function () { closeSheet('#infoSheet'); });
    $('#infoSave').addEventListener('click', saveInfo);
    $('#infoBizNo').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveInfo(); } });
    $('#infoBizNo').addEventListener('blur', function () { this.value = bizNoText(this.value); });

    // 설정
    $('#btnSaveUrl').addEventListener('click', function () {
      var url = $('#scriptUrl').value.trim();
      var tok = $('#apiToken') ? $('#apiToken').value.trim() : '';
      var acct = $('#accountText') ? $('#accountText').value.trim() : (state.meta.accountText || '');
      var acctSw = $('#accountTextSw') ? $('#accountTextSw').value.trim() : (state.meta.accountTextSw || '');
      if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url)) {
        if (!url.startsWith('https://')) return toast('https://script.google.com/... 주소를 붙여넣어 주세요', 'warn');
      }
      state.meta.url = url;
      state.meta.token = tok;
      state.meta.accountText = acct;
      state.meta.accountTextSw = acctSw;
      save(); renderSettings();
      toast(url ? (tok ? '주소와 비밀 토큰을 저장했습니다' : '주소를 저장했습니다') : (acct || acctSw ? '입금계좌 문구를 저장했습니다' : '주소를 지웠습니다'), 'ok');
      if (url) {
        apiGet('action=ping').then(function (d) {
          if (d && d.ok) {
            toast('연결 확인됨 · ' + (d.sheet || '시트'), 'ok');
            sync({ silent: true });
          } else if (isUnauthorized(d)) {
            /* apiGet 에서 이미 토큰 안내를 띄웠습니다 */
          } else {
            toast('응답이 이상합니다: ' + ((d && d.error) || '알 수 없음'), 'warn');
          }
        }).catch(function () { toast('연결할 수 없습니다 · 배포 권한(모든 사용자)을 확인하세요', 'err'); });
      }
    });

    $('#btnTest').addEventListener('click', function () {
      var url = $('#scriptUrl').value.trim();
      var tok = $('#apiToken') ? $('#apiToken').value.trim() : '';
      if (!url) return toast('웹 앱 주소를 먼저 붙여넣어 주세요', 'warn');
      var prev = state.meta.url;
      var prevTok = state.meta.token;
      state.meta.url = url;
      state.meta.token = tok;
      toast('연결 확인 중…');
      apiGet('action=ping').then(function (d) {
        if (d && d.ok) {
          toast('연결됨 · ' + (d.sheet || '시트') + ' (v' + (d.version || '?') + ')', 'ok');
        } else if (isUnauthorized(d)) {
          /* apiGet 에서 이미 토큰 안내를 띄웠습니다 */
        } else {
          toast('응답 오류: ' + ((d && d.error) || '알 수 없음'), 'err');
        }
      }).catch(function () {
        state.meta.url = prev;
        state.meta.token = prevTok;
        toast('연결할 수 없습니다 · [모든 사용자] 배포인지 확인하세요', 'err');
      });
    });

    $('#btnSyncNow').addEventListener('click', function () { sync(); });

    $('#btnExportJson').addEventListener('click', exportJSON);
    $('#btnExportFull').addEventListener('click', exportFullBackup);
    $('#btnImportJson').addEventListener('click', function () { $('#fileJson').click(); });
    $('#fileJson').addEventListener('change', function (e) {
      if (e.target.files[0]) importJSON(e.target.files[0]);
      e.target.value = '';
    });
    $('#btnExportXlsx').addEventListener('click', exportXLSX);
    $('#btnImportXlsx').addEventListener('click', function () { $('#fileXlsx').click(); });
    $('#fileXlsx').addEventListener('change', function (e) {
      if (e.target.files[0]) importXLSX(e.target.files[0]);
      e.target.value = '';
    });
    $('#btnSample').addEventListener('click', function () {
      if (state.customers.length && !state.meta.sample) {
        if (!confirm('지금 화면의 장부를 샘플로 바꿉니다. 계속할까요? (폰에 있는 체크 기록은 지워집니다)')) return;
      }
      sampleData();
      switchTab('list');
    });
    $('#btnReset').addEventListener('click', function () {
      if (!confirm('이 폰에 저장된 거래처·체크 기록을 모두 지웁니다. 시트는 그대로입니다. 계속할까요?')) return;
      /* 수금·거래처 수정 대기·전화 기록·안전점검 캐시까지 함께 지웁니다 (v1.4.27) */
      state.customers = []; state.checks = []; state.outbox = []; state.collections = [];
      state.calls = []; state.callsAt = 0; state.callsErr = '';
      state.insp = {}; state.inspCount = {}; state.inspAt = 0;
      state.inspRows = []; state.inspFull = null; state.inspOpen = null; state.inspMap = {};
      state.meta = {
        url: state.meta.url, token: state.meta.token || '', accountText: state.meta.accountText || '',
        accountTextSw: state.meta.accountTextSw || '',
        lastSync: '', sort: 'due', sample: false,
        plan: {}, callsHandled: {}, callHidden: {}, dueHidden: {}, infoPending: {}
      };
      try {
        localStorage.removeItem('swgas.calls.v1');
        Object.keys(localStorage).forEach(function (k) {
          if (/^swgas\.(insp|tx|photo|suggest|calls)/.test(k)) localStorage.removeItem(k);
        });
        Object.keys(sessionStorage).forEach(function (k) { if (/^swgas/.test(k)) sessionStorage.removeItem(k); });
      } catch (e) { /* 무시 */ }
      save();
      renderChips(); renderList(); renderLog(); renderVisit(); renderSettings();
      toast('폰의 데이터를 비웠습니다', 'ok');
    });

    bindDueSwipe();
    bindPrep();

    $('#btnCopyCode').addEventListener('click', copyCode);

    // 뒤로가기/ESC
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAllSheets();
      if (e.key === 'Enter' || e.key === ' ') {
        var t = e.target;
        var io = t && t.closest ? t.closest('.insp-item[data-insp-open]') : null;
        if (io) { e.preventDefault(); openInspByKey(io.getAttribute('data-insp-open')); }
      }
    });

    // 네트워크 복귀
    window.addEventListener('online', function () {
      if (state.meta.url) { sync({ silent: true }); }
    });
  }

  function copyCode() {
    fetch('apps-script/Code.gs').then(function (r) { return r.text(); }).then(function (text) {
      copyText(text);
    }).catch(function () {
      toast('파일을 열어 직접 복사해 주세요: apps-script/Code.gs', 'warn');
    });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { toast('Code.gs를 복사했습니다', 'ok'); })
        .catch(function () { fallbackCopy(text); });
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      toast('Code.gs를 복사했습니다', 'ok');
    } catch (e) {
      toast('복사가 안 되면 apps-script/Code.gs 파일을 열어 주세요', 'warn');
    }
    ta.remove();
  }

  /* ------------------------------ 시작 ------------------------------ */

  function boot() {
    var had = load();

    // 마지막 정렬 유지
    state.sort = state.meta.sort || 'route';

    bind();
    renderChips();
    renderList();
    renderLog();
    renderVisit();
    renderSettings();
    loadInspections(false);
    loadCalls(false);

    /* 다른 화면을 보고 돌아오면 오래 먼저 맞춰 둔 시트 자료를 새로 받습니다 */
    var awayAt = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { awayAt = Date.now(); return; }
      var away = awayAt ? Date.now() - awayAt : 0;
      awayAt = 0;
      if (state.meta.url && away > 60000) sync({ silent: true });
    });
    /* ‘3분 전 받음’ 같은 상대 시간을 계속 최신으로 */
    setInterval(function () {
      if (state.tab === 'settings') renderSettings();
      else if (state.tab === 'list' || state.tab === 'visit') setSync(state.outbox.some(function (o) { return o.status === 'pending'; }) ? 'wait' : (state.meta.url ? 'on' : 'off'));
    }, 60000);

    if (!had) {
      // 첫 실행: 시트 주소가 저장돼 있지 않으면 안내형 빈 화면
      setSync(state.meta.url ? 'wait' : 'off');
    } else {
      setSync(state.meta.url ? 'on' : 'off');
    }

    if (state.meta.url) {
      sync({ silent: true });
      setTimeout(function () { flushOutbox(); }, 1200);
    }

    // 오프라인에서도 열리도록 앱 화면을 폰에 캐시
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 무시 */ });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  // 디버그용 (콘솔에서만 사용)
  window.__swgas = { state: state, sync: sync, render: function () { renderChips(); renderList(); renderLog(); renderVisit(); renderSettings(); } };
})();
