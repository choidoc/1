/* =====================================================================
   소비설비 안전점검표 — 화면 로직
   · 서식: [별지 3의3] <개정 2023.10.10.> [액법 시행규칙 별지 제27호 서식]
   · 거래처 목록·시트 주소는 현장체크 앱과 같은 localStorage(swgas.v1)를 쓴다.
   · 저장: 이 폰(localStorage) + 연결되어 있으면 구글 시트(안전점검표 탭)
   ===================================================================== */
(function () {
  'use strict';

  var STORE_KEY = 'swgas.inspect.v1';   // 저장한 점검표
  var MAIN_KEY  = 'swgas.v1';           // 현장체크 앱 저장소(거래처·시트 주소)
  var SIG_KEY   = 'swgas.inspect.sig';  // 저장해 둔 내 서명

  /* ── 점검결과 항목 가~파 13개 (서식 원문) ─────────────────────── */
  var GROUPS = [
    { name: '가스누출검사', span: 1, useSub: false },
    { name: '가스용품의 상태점검', span: 5, useSub: true },
    { name: '그 밖의 사항', span: 6, useSub: false },
    { name: '가스용품의 권장사용기간', span: 1, useSub: false }
  ];

  var ITEMS = [
    { code: '가', g: 0, sub: null,
      text: '가스계량기 출구(중간밸브의 경우 용기 출구)에서 배관, 호스 및 연소기에 이르는 각 접속부의 가스누출 여부와 압력측정 여부' },

    { code: '나', g: 1, sub: '검사품',
      text: '가스용품의 한국가스안전공사 합격 표시 또는 한국산업표준(KS) 검사표시 유무' },
    { code: '다', g: 1, sub: '중간밸브',
      text: '연소기마다 퓨즈콕·상자콕 또는 이와 같은 수준 이상의 안전장치 설치 여부' },
    { code: '라', g: 1, sub: '호스',
      text: '‘T’형으로의 연결금지 준수 여부 및 호스밴드 접속 여부' },
    { code: '마', g: 1, sub: '연소기', subSpan: 2,
      text: '목욕탕이나 화장실에의 보일러·온수기 설치금지 규정 준수 여부' },
    { code: '바', g: 1, sub: null,
      text: '전용보일러실에의 보일러(밀폐식 보일러 또는 옥외에 설치한 보일러는 제외)를 설치하였는지 여부' },

    { code: '사', g: 2, sub: null,
      text: '배기통이 한국가스안전공사 또는 공인시험기관의 성능인증을 받은 제품인지 여부' },
    { code: '아', g: 2, sub: null,
      text: '가스보일러 및 가스온수기와 배기통, 배기통과 배기통 이탈 여부' },
    { code: '자', g: 2, sub: null,
      text: '용기의 옥내설치(보관) 여부' },
    { code: '차', g: 2, sub: null,
      text: '압력조정기에서 중간밸브까지의 배관이 별표 20 제1호가목4)라)에 적합하게 강관·동관 또는 금속플렉시블호스 등으로 설치되어 있는지 여부' },
    { code: '카', g: 2, sub: null,
      text: '일산화탄소 경보기 설치 여부' },
    { code: '타', g: 2, sub: null,
      text: '그 밖에 가스사고를 유발할 우려가 없는지 여부' },

    { code: '파', g: 3, sub: null,
      text: '압력조정기·고압호스·저압호스·퓨즈콕 및 가스보일러의 권장사용기간 경과 여부' }
  ];

  /* ── 상태 ─────────────────────────────────────────────────────── */
  var state = {
    id: '',
    verdicts: {},
    sig: { sup: null, cus: null },     // 획 데이터(폰 저장용)
    sigImg: { sup: '', cus: '' },      // 시트에서 불러온 서명 이미지(data URL)
    hadSig: { sup: false, cus: false },// 이 점검표에 원래 서명이 있었는지(지우기 판단)
    padSup: null,
    padCus: null,
    records: [],
    customers: [],
    sheetUrl: '',
    sheetToken: '',
    custCode: '',
    pendingCode: '',
    pendingName: '',
    pendingDate: '',     // ✏️ 수정 모드로 열 날짜(YYYY-MM-DD) — v1.4.39
    editDate: '',        // 수정 중인 원래 점검연월일
    editBusy: false
  };

  var errs = (window.__errs = window.__errs || []);
  window.addEventListener('error', function (e) { errs.push(String(e.message || e)); showErrors(); });
  window.addEventListener('unhandledrejection', function (e) {
    errs.push('promise: ' + ((e.reason && e.reason.message) || e.reason));
    showErrors();
  });
  function showErrors() {
    var bar = document.getElementById('errBar');
    if (!bar) return;
    bar.hidden = false;
    bar.textContent = '오류: ' + errs.slice(0, 3).join(' / ');
  }

  /* ── 도우미 ───────────────────────────────────────────────────── */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function pad(n) { n = String(n); return n.length < 2 ? '0' + n : n; }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function nowStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
      pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }
  function newId() {
    var d = new Date();
    return 'IN' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) +
      String(Math.floor(Math.random() * 90) + 10);
  }
  function dateKo(iso) {
    var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    return m[1] + '년 ' + Number(m[2]) + '월 ' + Number(m[3]) + '일';
  }
  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·.,()\-]/g, ''); }

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  var UNAUTH_MSG = '접근 토큰이 맞지 않습니다. 설정에서 비밀 토큰을 확인해 주세요';

  /* 시트 주소에 token 을 붙입니다 (현장체크 앱 meta.token 과 같은 값 · Code.gs 1.4.0) */
  function withToken(url, query, token) {
    var t = String(token != null ? token : (state.sheetToken || '')).trim();
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + query + (t ? '&token=' + encodeURIComponent(t) : '');
  }

  /* ── 저장소 ───────────────────────────────────────────────────── */
  function readMain() {
    try { return JSON.parse(localStorage.getItem(MAIN_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeMain(d) {
    try { localStorage.setItem(MAIN_KEY, JSON.stringify(d)); } catch (e) {}
  }
  function loadRecords() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(d) ? d : [];
    } catch (e) { return []; }
  }
  function saveRecords(list) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, 300)));
      return true;
    } catch (e) {
      toast('저장 공간이 부족합니다. 오래된 점검표를 지워 주세요');
      return false;
    }
  }

  /* ── 점검결과 표 ──────────────────────────────────────────────── */
  function renderResults() {
    var body = $('#resBody');
    var html = '';
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i];
      var grp = GROUPS[it.g];
      var first = (i === 0) || (ITEMS[i - 1].g !== it.g);

      if (first) {
        html += '<tr class="sep"><td colspan="4">' + esc(grp.name) + '</td></tr>';
      }
      html += '<tr>';
      if (first) {
        html += grp.useSub
          ? '<td class="grp" rowspan="' + grp.span + '">' + esc(grp.name) + '</td>'
          : '<td class="grp" colspan="2" rowspan="' + grp.span + '">' + esc(grp.name) + '</td>';
      }
      if (grp.useSub && it.sub !== null) {
        html += '<td class="sub"' + (it.subSpan ? ' rowspan="' + it.subSpan + '"' : '') + '>' +
          (it.sub ? esc(it.sub) : '') + '</td>';
      }
      html += '<td class="item">' +
        (it.sub ? '<span class="chip">' + esc(it.sub) + '</span>' : '') +
        '<span class="code">' + esc(it.code) + '.</span> ' + esc(it.text) + '</td>';
      html += '<td class="verdict"><div class="verdict" role="group" aria-label="' + esc(it.code) + ' 판정">' +
        '<button type="button" class="vb" data-code="' + esc(it.code) + '" data-v="적" aria-pressed="false">적</button>' +
        '<button type="button" class="vb bad" data-code="' + esc(it.code) + '" data-v="부" aria-pressed="false">부</button>' +
        '</div></td>';
      html += '</tr>';
    }
    body.innerHTML = html;
    paintVerdicts();
  }

  function paintVerdicts() {
    $$('#resBody .vb').forEach(function (b) {
      var on = state.verdicts[b.dataset.code] === b.dataset.v;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function setVerdict(code, v) {
    if (!code) return;
    state.verdicts[code] = (state.verdicts[code] === v) ? '' : v;
    paintVerdicts();
    markDirty();
  }

  /* ── 서명 패드 ────────────────────────────────────────────────── */
  function fitPad(pad) {
    if (!pad) return;
    var c = pad.canvas || pad._canvas;
    var w = c.offsetWidth, h = c.offsetHeight;
    if (!w || !h) return;
    var ratio = Math.max(window.devicePixelRatio || 1, 1);
    c.width = Math.round(w * ratio);
    c.height = Math.round(h * ratio);
    var ctx = c.getContext('2d');
    if (ctx.setTransform) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    else ctx.scale(ratio, ratio);
    /* redraw()는 시트에서 불러온 서명 이미지와 새로 그린 획을 함께 다시 그립니다. */
    if (typeof pad.redraw === 'function') pad.redraw();
    else {
      var data = pad.toData();
      pad.clear();
      if (data && data.length) pad.fromData(data);
    }
  }

  /* 서명 패드 한쪽을 획(폰 저장) 또는 이미지(시트)로 복원한다. */
  function loadPad(which, strokes, imageUrl) {
    var pad = which === 'sup' ? state.padSup : state.padCus;
    if (!pad) return false;
    pad.clear();
    if (strokes && strokes.length) { pad.fromData(strokes); return true; }
    if (imageUrl) { pad.fromDataURL(imageUrl); return true; }
    return false;
  }

  /* 서명 패드 → 시트에 넣을 작은 이미지 data URL.
     구글 시트 한 칸 50,000자 제한 안에 들어오도록 줄여서 만든다. */
  function sigUrl(pad) {
    if (!pad || pad.isEmpty()) return '';
    var c = pad.canvas || pad._canvas;
    if (!c || !c.width || !c.height) return '';
    var tries = [
      [520, 200, 'image/png'],
      [420, 160, 'image/png'],
      [340, 130, 'image/webp'],
      [260, 100, 'image/webp']
    ];
    var url = '';
    for (var i = 0; i < tries.length; i++) {
      var scale = Math.min(1, tries[i][0] / c.width, tries[i][1] / c.height);
      var off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(c.width * scale));
      off.height = Math.max(1, Math.round(c.height * scale));
      off.getContext('2d').drawImage(c, 0, 0, off.width, off.height);
      url = tries[i][2] === 'image/webp' ? off.toDataURL('image/webp', 0.8) : off.toDataURL('image/png');
      if (url.length <= 44000) break;
    }
    return url.length <= 48000 ? url : '';
  }

  function initPads() {
    if (typeof window.SignaturePad !== 'function') {
      loadScriptFallback();
      return;
    }
    var opts = { minWidth: 0.7, maxWidth: 2.4, penColor: '#111111', backgroundColor: 'rgba(255,255,255,0)' };
    state.padSup = new window.SignaturePad($('#padSupplier'), opts);
    state.padCus = new window.SignaturePad($('#padConsumer'), opts);
    if (state.sig.sup && state.sig.sup.length) state.padSup.fromData(state.sig.sup);
    else if (state.sigImg.sup) state.padSup.fromDataURL(state.sigImg.sup);
    if (state.sig.cus && state.sig.cus.length) state.padCus.fromData(state.sig.cus);
    else if (state.sigImg.cus) state.padCus.fromDataURL(state.sigImg.cus);
    fitPad(state.padSup); fitPad(state.padCus);
    window.__pads = { sup: state.padSup, cus: state.padCus };
    [state.padSup, state.padCus].forEach(function (p) {
      p.addEventListener('endStroke', function () { markDirty(); });
    });
  }

  function loadScriptFallback() {
    var s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/signature_pad@5.1.8/dist/signature_pad.umd.min.js';
    s.onload = function () { initPads(); };
    s.onerror = function () { toast('서명 판을 불러오지 못했습니다. 새로 고쳐 주세요'); };
    document.head.appendChild(s);
  }

  var resizeTimer = null;
  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var compact = window.innerWidth <= 720;
      document.body.classList.toggle('compact', compact);
      fitPad(state.padSup); fitPad(state.padCus);
    }, 180);
  }

  /* ── 시설현황 수집/복원 ───────────────────────────────────────── */
  var FAC_FIELDS = {
    pSteelA: ['pipe', 'steelA'], pSteelM: ['pipe', 'steelM'],
    pCuA: ['pipe', 'cuA'], pCuM: ['pipe', 'cuM'], pHoseM: ['pipe', 'hoseM'],
    pEtcName: ['pipe', 'etcName'], pEtcA: ['pipe', 'etcA'], pEtcM: ['pipe', 'etcM'],
    vBall: ['valve', 'ball'], vFuse: ['valve', 'fuse'], vHose: ['valve', 'hose'],
    vEtcName: ['valve', 'etcName'], vEtc: ['valve', 'etc'],
    facEtc: ['etc', 'text'],
    r2: ['range', 'two'], r3: ['range', 'three'], rOven: ['range', 'oven'],
    rEtcName: ['range', 'etcName'], rEtc: ['range', 'etc'],
    bType: ['boiler', 'type'], bPos: ['boiler', 'place'], bGas: ['boiler', 'gas'], bBy: ['boiler', 'by'],
    hType: ['heater', 'type'], hPos: ['heater', 'place'], hGas: ['heater', 'gas'], hBy: ['heater', 'by'],
    bEtc: ['burnerEtc', 'text']
  };

  function collectFacility() {
    var out = {
      pipe: { steelA: '', steelM: '', cuA: '', cuM: '', hoseM: '', etcName: '', etcA: '', etcM: '' },
      valve: { ball: '', fuse: '', hose: '', etcName: '', etc: '' },
      etc: '',
      range: { two: '', three: '', oven: '', etcName: '', etc: '' },
      boiler: { type: '', place: '', gas: '', by: '' },
      heater: { type: '', place: '', gas: '', by: '' },
      burnerEtc: ''
    };
    Object.keys(FAC_FIELDS).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var path = FAC_FIELDS[id];
      var v = String(el.value || '').trim();
      if (path[0] === 'etc' || path[0] === 'burnerEtc') out[path[0]] = v;
      else out[path[0]][path[1]] = v;
    });
    return out;
  }

  function applyFacility(f) {
    if (!f) return;
    Object.keys(FAC_FIELDS).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      var path = FAC_FIELDS[id];
      var v = '';
      if (path[0] === 'etc' || path[0] === 'burnerEtc') v = f[path[0]] || '';
      else v = (f[path[0]] && f[path[0]][path[1]]) || '';
      el.value = v;
    });
  }

  /* ── 저장/불러오기 ────────────────────────────────────────────── */
  function collect() {
    var supData = state.padSup && !state.padSup.isEmpty() ? state.padSup.toData() : null;
    var cusData = state.padCus && !state.padCus.isEmpty() ? state.padCus.toData() : null;
    return {
      id: state.id,
      savedAt: nowStamp(),
      code: state.custCode || '',
      name: $('#cusName').value.trim(),
      address: $('#cusAddr').value.trim(),
      phone: $('#cusTel').value.trim(),
      person: $('#cusPerson').value.trim(),
      inspectDate: state.editDate || $('#fDate').value || todayISO(),
      facility: collectFacility(),
      results: JSON.parse(JSON.stringify(state.verdicts)),
      improve: $('#improve').value.trim(),
      replace: $('#replace').value.trim(),
      supplierSigned: !!(state.padSup && !state.padSup.isEmpty()),
      consumerSigned: !!(state.padCus && !state.padCus.isEmpty()),
      sig: {
        sup: supData,
        cus: cusData
      },
      /* 시트에서 불러온 서명 이미지(획 없이 그림만 있는 경우)는 로컬 기록에도 남겨
         다시 수정할 때 서명이 사라지지 않게 한다. (v1.4.39) */
      supSig: (supData && supData.length) ? '' : ((state.padSup && !state.padSup.isEmpty()) ? (state.sigImg.sup || '') : ''),
      cusSig: (cusData && cusData.length) ? '' : ((state.padCus && !state.padCus.isEmpty()) ? (state.sigImg.cus || '') : '')
    };
  }

  function applyRecord(r) {
    if (!r) return;
    state.id = r.id || newId();
    state.custCode = r.code || '';
    $('#fDate').value = r.inspectDate || todayISO();
    $('#cusName').value = r.name || '';
    $('#cusAddr').value = r.address || '';
    $('#cusTel').value = r.phone || '';
    $('#cusPerson').value = r.person || '';
    applyFacility(r.facility);
    state.verdicts = r.results || {};
    paintVerdicts();
    $('#improve').value = r.improve || '';
    $('#replace').value = r.replace || '';
    syncMirrors();
    state.sig = { sup: (r.sig && r.sig.sup) || null, cus: (r.sig && r.sig.cus) || null };
    state.sigImg = { sup: r.supSig || '', cus: r.cusSig || '' };
    state.hadSig = {
      sup: !!(state.sig.sup || state.sigImg.sup),
      cus: !!(state.sig.cus || state.sigImg.cus)
    };
    if (state.padSup) loadPad('sup', state.sig.sup, state.sigImg.sup);
    if (state.padCus) loadPad('cus', state.sig.cus, state.sigImg.cus);
    updateHeader();
    updateDatePrint();
    markClean();
  }

  function updateHeader() {
    var name = $('#cusName').value.trim();
    var d = $('#fDate').value;
    $('#barSub').textContent = (state.editDate ? '✏️ 수정 · ' : '') + (name ? name : '새 점검표') + (d ? ' · ' + d : '');
    $('#menuCount').textContent = String(state.records.length);
  }

  function updateDatePrint() {
    var el = $('#fDatePrint');
    var ko = dateKo($('#fDate').value);
    el.innerHTML = ko ? ko : '년&nbsp;&nbsp;&nbsp;&nbsp;월&nbsp;&nbsp;&nbsp;&nbsp;일';
  }

  function syncMirrors() {
    $('#improvePrint').textContent = $('#improve').value;
    $('#replacePrint').textContent = $('#replace').value;
  }

  var dirty = false;
  function markDirty() { dirty = true; }
  function markClean() { dirty = false; }

  function save(silent) {
    var name = $('#cusName').value.trim();
    if (!name) {
      toast('소비자 상호를 먼저 적어 주세요');
      $('#custSearch').focus();
      return Promise.resolve(false);
    }
    if (!state.id) state.id = newId();
    var rec = collect();
    var list = state.records.filter(function (r) { return r.id !== rec.id; });
    rec.sheet = (state.records.find(function (r) { return r.id === rec.id; }) || {}).sheet || '';
    list.unshift(rec);
    if (!saveRecords(list)) return Promise.resolve(false);
    state.records = loadRecords();
    updateHeader();
    markClean();

    if (!state.sheetUrl) {
      if (!silent) toast('폰에 저장했습니다 (시트 미연결)');
      return Promise.resolve(true);
    }
    if (!silent) toast('폰에 저장했습니다 · 시트로 보내는 중…');
    return sendToSheet(rec).then(function (res) {
      var okFlag = res && res.ok ? 'sent' : 'error';
      setSheetFlag(rec.id, okFlag, (res && res.error) || '');
      if (!silent) {
        var msg;
        if (okFlag !== 'sent') msg = (res && res.error === 'unauthorized') ? UNAUTH_MSG : '폰에만 저장했습니다 · 시트 전송 실패';
        else if (state.editDate && res && res.updated === false) msg = '시트에 새 점검표로 저장했습니다';
        else msg = '시트에도 저장했습니다';
        toast(msg);
      }
      return okFlag === 'sent';
    });
  }

  function setSheetFlag(id, flag, err) {
    var list = loadRecords();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) { list[i].sheet = flag; list[i].sheetError = err || ''; break; }
    }
    saveRecords(list);
    state.records = list;
  }

  function rowForSheet(rec) {
    var supEmpty = !state.padSup || state.padSup.isEmpty();
    var cusEmpty = !state.padCus || state.padCus.isEmpty();
    return {
      action: 'saveInspection',
      id: rec.id,
      savedAt: rec.savedAt,
      code: rec.code,
      name: rec.name,
      address: rec.address,
      phone: rec.phone,
      person: rec.person,
      inspectDate: rec.inspectDate,
      facility: rec.facility,
      results: rec.results,
      improve: rec.improve,
      replace: rec.replace,
      supplierSigned: !supEmpty,
      consumerSigned: !cusEmpty,
      supSig: supEmpty ? '' : sigUrl(state.padSup),
      cusSig: cusEmpty ? '' : sigUrl(state.padCus),
      supSigClear: !!(supEmpty && state.hadSig.sup),
      cusSigClear: !!(cusEmpty && state.hadSig.cus),
      memo: (rec.results && Object.keys(rec.results).some(function (k) { return rec.results[k] === '부'; }))
        ? '부 항목 있음' : ''
    };
  }

  function sendToSheet(rec) {
    var url = state.sheetUrl;
    if (!url) return Promise.resolve({ ok: false, error: '시트 주소 없음' });
    var payload = rowForSheet(rec);
    var tok = String(state.sheetToken || '').trim();
    if (tok) payload.token = tok;
    var body = JSON.stringify(payload);
    return fetch(url, {
      method: 'POST', redirect: 'follow', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body
    }).then(function (r) { return r.text(); })
      .then(function (t) {
        try {
          var d = JSON.parse(t);
          if (d && d.ok) return d;
          return { ok: false, error: (d && d.error) || '시트 응답 오류' };
        } catch (e) { return { ok: false, error: '시트 응답을 읽을 수 없습니다' }; }
      })
      .catch(function () {
        return fetch(url, {
          method: 'POST', mode: 'no-cors', cache: 'no-store',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body
        }).then(function () { return { ok: true, unconfirmed: true }; })
          .catch(function (e) { return { ok: false, error: String((e && e.message) || e) }; });
      });
  }

  /* ── 기록 목록 ────────────────────────────────────────────────── */
  function renderRecords() {
    var box = $('#listBody');
    state.records = loadRecords();
    if (!state.records.length) {
      box.innerHTML = '<p class="muted">저장한 점검표가 없습니다. 작성 후 오른쪽 위 <b>저장</b>을 누르면 이 폰에 남습니다.</p>';
      return;
    }
    box.innerHTML = state.records.map(function (r) {
      var ja = 0, bu = 0;
      Object.keys(r.results || {}).forEach(function (k) {
        if (r.results[k] === '적') ja++; else if (r.results[k] === '부') bu++;
      });
      var flag = r.sheet === 'sent' ? '시트 저장됨' : r.sheet === 'error' ? '시트 전송 실패' : (state.sheetUrl ? '시트 대기' : '폰에만');
      return '<div class="rec" data-id="' + esc(r.id) + '">' +
        '<div class="rec-main"><b>' + esc(r.name || '(상호 없음)') + '</b>' +
        '<span>' + esc(r.inspectDate || '') + ' · 적 ' + ja + ' · 부 ' + bu + ' · ' + esc(flag) + '</span></div>' +
        '<button class="open" data-act="open">열기</button>' +
        '<button class="del" data-act="del">삭제</button>' +
        '</div>';
    }).join('');
  }

  /* ── 파일 내보내기 ────────────────────────────────────────────── */
  function download(name, dataUrlOrBlob) {
    var a = document.createElement('a');
    a.download = name;
    if (typeof dataUrlOrBlob === 'string') a.href = dataUrlOrBlob;
    else a.href = URL.createObjectURL(dataUrlOrBlob);
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { document.body.removeChild(a); }, 500);
  }

  function fileBase() {
    var n = ($('#cusName').value.trim() || '점검표').replace(/[\\/:*?"<>|\s]/g, '_');
    return '안전점검표_' + n + '_' + ($('#fDate').value || todayISO());
  }

  function exportJson() {
    var rec = collect();
    var blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    download(fileBase() + '.json', blob);
    toast('JSON 파일로 저장했습니다');
  }

  function importJson(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try {
        var r = JSON.parse(String(fr.result));
        state.id = r.id || '';
        applyRecord(r);
        toast('불러왔습니다');
      } catch (e) { toast('JSON 파일을 읽지 못했습니다'); }
    };
    fr.readAsText(file);
  }

  function exportPng() {
    if (typeof window.html2canvas !== 'function') {
      toast('이미지 기능을 불러오지 못했습니다 · 인쇄로 PDF 저장을 이용해 주세요');
      return Promise.resolve('');
    }
    var paper = $('#paper');
    var hadCompact = document.body.classList.contains('compact');
    document.body.classList.remove('compact');
    var prevWidth = paper.style.width;
    paper.style.width = '794px';
    return window.html2canvas(paper, { scale: 2, backgroundColor: '#ffffff', logging: false })
      .then(function (canvas) {
        var url = canvas.toDataURL('image/png');
        download(fileBase() + '.png', url);
        toast('PNG 이미지로 저장했습니다');
        return url;
      })
      .catch(function (e) { toast('이미지를 만들지 못했습니다: ' + ((e && e.message) || e)); return ''; })
      .then(function (v) {
        paper.style.width = prevWidth;
        if (hadCompact) document.body.classList.add('compact');
        fitPad(state.padSup); fitPad(state.padCus);
        return v;
      });
  }

  /* ── 거래처 ───────────────────────────────────────────────────── */
  function onlyActive(list) {
    // 거래중지 거래처는 고르기·검색·음성 매칭에 띄우지 않습니다.
    return (list || []).filter(function (c) { return String((c && (c.note || c['비고'])) || '').indexOf('거래중지') < 0; });
  }

  function loadCustomers() {
    var d = readMain();
    state.sheetUrl = (d && d.meta && d.meta.url) || '';
    state.sheetToken = (d && d.meta && d.meta.token) || '';
    state.customers = onlyActive((d && d.customers) || []);
    if (!state.customers.length && state.sheetUrl) {
      fetchBootstrap();
    } else if (!state.customers.length) {
      $('#finderHint').textContent = '아직 거래처 목록이 없습니다. 현장체크 앱에서 시트를 연결하면 여기서도 거래처를 고를 수 있습니다.';
    }
  }

  function fetchBootstrap() {
    fetch(withToken(state.sheetUrl, 'action=bootstrap&limit=1'),
      { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.error === 'unauthorized') { toast(UNAUTH_MSG); return; }
        if (d && d.ok && d.customers && d.customers.length) {
          state.customers = onlyActive(d.customers);
          var store = readMain() || { meta: {} };
          store.customers = onlyActive(d.customers);
          store.meta = store.meta || {};
          store.meta.url = state.sheetUrl;
          writeMain(store);
          applyPendingCode();
        }
      })
      .catch(function () {});
  }

  function searchCustomers(q) {
    var nq = norm(q);
    if (!nq) return state.customers.slice(0, 8);
    return state.customers.filter(function (c) {
      return norm(c.name).indexOf(nq) >= 0 || norm(c.address).indexOf(nq) >= 0 || norm(c.code).indexOf(nq) >= 0;
    }).slice(0, 30);
  }

  function renderCustList(q) {
    var list = $('#custList');
    var items = searchCustomers(q);
    if (!state.customers.length) { list.hidden = true; return; }
    if (!items.length) {
      list.innerHTML = '<div class="empty">찾는 거래처가 없습니다. 상호·주소는 직접 적어도 됩니다.</div>';
      list.hidden = false;
      return;
    }
    list.innerHTML = items.map(function (c) {
      return '<button type="button" data-code="' + esc(c.code) + '">' +
        '<b>' + esc(c.name) + '</b><span>' + esc(c.address || '') + (c.phone ? ' · ' + esc(c.phone) : '') + '</span></button>';
    }).join('');
    list.hidden = false;
  }

  /* ── 현장체크 앱에서 ?code=거래처코드 로 들어온 경우 ───────── */
  function urlParam(name) {
    var m = String(location.search || '').match(new RegExp('[?&]' + name + '=([^&]+)'));
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
  }

  /* ── ✏️ 안전점검표 수정 모드 (v1.4.39) ─────────────────────────
     기록 탭·거래처 상세의 '✏️ 수정'을 누르면 inspection/?code=…&date=…로 들어옵니다.
     같은 날짜·거래처의 점검표를 폰 저장분 → 시트 순으로 찾아 불러오고,
     저장하면 같은 날짜·거래처의 시트 행을 덮어씁니다(Code.gs saveInspection). */
  function isoDateOfRow(r) {
    if (!r) return '';
    var s = String(r.inspectDate || r.date || r.savedAt || '').trim();
    var m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    return m ? m[1] + '-' + pad(m[2]) + '-' + pad(m[3]) : '';
  }

  function matchEditRecord(list, date, code, name) {
    var wantCode = String(code || '').trim();
    var wn = norm(name);
    for (var i = 0; i < (list || []).length; i++) {
      var r = list[i];
      if (!r || isoDateOfRow(r) !== date) continue;
      var rc = String(r.code != null ? r.code : '').trim();
      if (wantCode ? rc === wantCode : (wn && norm(r.name) === wn)) return r;
    }
    return null;
  }

  function clearUrlQuery() {
    try {
      if (history.replaceState) history.replaceState(null, '', location.pathname + location.hash);
    } catch (e) {}
  }

  function setEditMode(date) {
    state.editDate = date || '';
    var el = $('#fDate');
    var hint = $('#editHint');
    if (state.editDate) {
      el.value = state.editDate;
      el.disabled = true;              // 수정 중에는 날짜를 바꿔 새 줄이 생기지 않게 고정
      el.setAttribute('aria-readonly', 'true');
      if (hint) hint.hidden = false;
    } else {
      el.disabled = false;
      el.removeAttribute('aria-readonly');
      if (hint) hint.hidden = true;
    }
    updateHeader();
    updateDatePrint();
  }

  function applyPendingEdit() {
    var date = state.pendingDate;
    var code = String(state.pendingCode || '').trim();
    var name = String(state.pendingName || '').trim();
    state.pendingDate = '';
    state.pendingName = '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (!code && !name)) { applyPendingCode(); return; }

    function useRecord(src, fromSheet) {
      var rec = {};
      Object.keys(src || {}).forEach(function (k) { rec[k] = src[k]; });
      rec.inspectDate = date;
      if (fromSheet) rec.id = '';
      applyRecord(rec);
      setEditMode(date);
      state.pendingCode = '';
      clearUrlQuery();
      toast('기존 점검표를 불러왔습니다 · 고친 뒤 저장을 눌러 주세요');
    }

    var local = matchEditRecord(state.records || [], date, code, name);
    if (local) { useRecord(local, false); return; }

    if (!state.sheetUrl) {
      toast('이 점검표를 찾지 못했습니다');
      clearUrlQuery();
      applyPendingCode();
      return;
    }

    state.editBusy = true;
    fetch(withToken(state.sheetUrl, 'action=getInspections&limit=100'), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        state.editBusy = false;
        if (d && d.error === 'unauthorized') { state.pendingCode = ''; clearUrlQuery(); toast(UNAUTH_MSG); return; }
        var row = matchEditRecord((d && d.ok && d.rows) || [], date, code, name);
        if (row) { useRecord(row, true); return; }
        clearUrlQuery();
        toast('이 점검표를 찾지 못했습니다');
        applyPendingCode();          // 못 찾으면 기존 ?code= 새 점검표 흐름으로
      })
      .catch(function () {
        state.editBusy = false;
        clearUrlQuery();
        toast('시트에서 점검표를 불러오지 못했습니다');
        applyPendingCode();
      });
  }

  function applyPendingCode() {
    if (state.pendingDate) { applyPendingEdit(); return false; }
    if (state.editBusy) return false;
    var code = state.pendingCode;
    if (!code) return false;
    if (!state.customers.length) return false;   // 거래처 목록을 아직 못 받았으면 나중에 다시
    var c = state.customers.filter(function (x) { return String(x.code) === String(code); })[0];
    state.pendingCode = '';
    if (!c) {
      toast('거래처를 찾지 못했습니다 · 목록에서 골라 주세요');
      return false;
    }
    var rec = (state.records || []).filter(function (r) {
      return String(r.code) === String(code) && r.inspectDate === todayISO();
    })[0];
    if (rec) {
      applyRecord(rec);
      toast(c.name + ' · 오늘 저장한 점검표를 이어서 엽니다');
    } else {
      state.id = '';
      state.custCode = c.code;
      $('#cusName').value = c.name || '';
      $('#cusAddr').value = c.address || '';
      $('#cusTel').value = c.phone || '';
      $('#custClear').hidden = false;
      $('#finderHint').textContent = c.name + ' · ' + (c.address || '주소 없음');
      updateHeader();
      markClean();
      toast(c.name + ' · 새 점검표');
    }
    // 주소창의 code는 지워 새로고침할 때 다시 채우지 않게 한다
    clearUrlQuery();
    return true;
  }

  function pickCustomer(code) {
    var c = state.customers.find(function (x) { return String(x.code) === String(code); });
    if (!c) return;
    state.custCode = c.code;
    $('#cusName').value = c.name || '';
    $('#cusAddr').value = c.address || '';
    $('#cusTel').value = c.phone || '';
    $('#custList').hidden = true;
    $('#custClear').hidden = false;
    $('#finderHint').textContent = c.name + ' · ' + (c.address || '주소 없음');
    updateHeader();
    markDirty();
  }

  /* ── 시트 연결 ────────────────────────────────────────────────── */
  function openConn() {
    $('#connUrl').value = state.sheetUrl || '';
    if ($('#connToken')) $('#connToken').value = state.sheetToken || '';
    $('#connResult').textContent = '';
    $('#connOverlay').hidden = false;
  }
  function saveConn() {
    var url = $('#connUrl').value.trim();
    var tok = $('#connToken') ? $('#connToken').value.trim() : '';
    if (url && !/^https:\/\/script\.google\.com\//.test(url) && !/^https:\/\/.+exec/.test(url)) {
      $('#connResult').textContent = 'Apps Script 웹 앱 주소(…/exec)를 붙여넣어 주세요.';
      return;
    }
    var store = readMain() || { meta: {} };
    store.meta = store.meta || {};
    store.meta.url = url;
    store.meta.token = tok;
    writeMain(store);
    state.sheetUrl = url;
    state.sheetToken = tok;
    $('#connResult').textContent = url ? ('저장했습니다. 이제 저장하면 시트로도 올라갑니다.' + (tok ? ' (비밀 토큰 포함)' : '')) : '주소를 비웠습니다. 폰에만 저장합니다.';
    if (url) fetchBootstrap();
  }
  function testConn() {
    var url = $('#connUrl').value.trim();
    var tok = $('#connToken') ? $('#connToken').value.trim() : '';
    if (!url) { $('#connResult').textContent = '주소가 비어 있습니다.'; return; }
    $('#connResult').textContent = '확인 중…';
    fetch(withToken(url, 'action=ping', tok), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.error === 'unauthorized') {
          $('#connResult').textContent = '접근 토큰이 맞지 않습니다. 비밀 토큰을 확인해 주세요.';
          return;
        }
        $('#connResult').textContent = d && d.ok
          ? '연결되었습니다 · 시트: ' + (d.sheet || '?') + ' · 버전 ' + (d.version || '?')
          : '응답: ' + ((d && d.error) || '알 수 없음');
      })
      .catch(function () { $('#connResult').textContent = '연결하지 못했습니다. 주소와 배포 상태를 확인해 주세요.'; });
  }

  /* ── 시트에서 불러오기 ────────────────────────────────────────── */
  function loadFromSheet() {
    if (!state.sheetUrl) { toast('시트 연결 주소가 없습니다'); return; }
    $('#sheetState').textContent = '불러오는 중…';
    fetch(withToken(state.sheetUrl, 'action=getInspections&limit=30'),
      { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.error === 'unauthorized') { $('#sheetState').textContent = UNAUTH_MSG; return; }
        if (!d || !d.ok) { $('#sheetState').textContent = '시트 응답: ' + ((d && d.error) || '오류'); return; }
        var rows = d.rows || [];
        $('#sheetState').textContent = rows.length + '건 (시트)';
        if (!rows.length) return;
        var box = $('#listBody');
        box.innerHTML = rows.map(function (r, i) {
          return '<div class="rec" data-row="' + i + '"><div class="rec-main"><b>' + esc(r.name || '') + '</b>' +
            '<span>' + esc(r.inspectDate || r.savedAt || '') + ' · ' + esc(r.address || '') + '</span></div>' +
            '<button class="open" data-act="sheetopen">열기</button></div>';
        }).join('');
        box._sheetRows = rows;
      })
      .catch(function () { $('#sheetState').textContent = '시트에 연결하지 못했습니다'; });
  }

  /* ── 인쇄 ─────────────────────────────────────────────────────── */
  function doPrint() {
    syncMirrors();
    updateDatePrint();
    setTimeout(function () { window.print(); }, 60);
  }

  /* 인쇄할 때는 화면용 compact 배치를 잠시 풀어 종이 양식(표) 배치로 되돌린다. */
  function beforePrint() {
    state._wasCompact = document.body.classList.contains('compact');
    document.body.classList.remove('compact');
    syncMirrors();
  }
  function afterPrint() {
    document.body.classList.toggle('compact', window.innerWidth <= 720);
    fitPad(state.padSup); fitPad(state.padCus);
  }

  /* 테스트·자체 점검용 */
  window.__inspection = {
    ITEMS: ITEMS,
    state: state,
    sigUrl: sigUrl,
    rowForSheet: rowForSheet,
    applyRecord: applyRecord,
    collect: collect
  };

  /* ── 초기화 ───────────────────────────────────────────────────── */
  function bind() {
    $('#btnSave').addEventListener('click', function () { save(false); });
    $('#btnPrint').addEventListener('click', doPrint);
    $('#btnMenu').addEventListener('click', function () {
      var m = $('#menu');
      m.hidden = !m.hidden;
      this.setAttribute('aria-expanded', m.hidden ? 'false' : 'true');
    });
    document.addEventListener('click', function (e) {
      var m = $('#menu');
      if (!m.hidden && !m.contains(e.target) && e.target !== $('#btnMenu') && !$('#btnMenu').contains(e.target)) {
        m.hidden = true;
      }
    });
    $('#menu').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      $('#menu').hidden = true;
      var act = b.dataset.act;
      if (act === 'new') newDoc();
      else if (act === 'png') exportPng();
      else if (act === 'json') exportJson();
      else if (act === 'jsonload') pickJson();
      else if (act === 'list') { renderRecords(); $('#listOverlay').hidden = false; }
      else if (act === 'connect') openConn();
    });

    $('#resBody').addEventListener('click', function (e) {
      var b = e.target.closest('.vb');
      if (b) setVerdict(b.dataset.code, b.dataset.v);
    });
    $('#allGood').addEventListener('click', function () {
      ITEMS.forEach(function (it) { state.verdicts[it.code] = '적'; });
      paintVerdicts();
      markDirty();
      toast(ITEMS.length + '개 항목을 ‘적’으로 채웠습니다');
    });

    $('#custSearch').addEventListener('input', function () {
      renderCustList(this.value);
    });
    $('#custSearch').addEventListener('focus', function () {
      renderCustList(this.value);
    });
    $('#custList').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-code]');
      if (b) { pickCustomer(b.dataset.code); $('#custSearch').blur(); }
    });
    $('#custClear').addEventListener('click', function () {
      $('#custSearch').value = '';
      $('#custList').hidden = true;
      this.hidden = true;
      state.custCode = '';
      $('#finderHint').textContent = '상호·주소·전화번호를 직접 고쳐도 됩니다.';
    });
    document.addEventListener('click', function (e) {
      var list = $('#custList');
      if (list.hidden) return;
      if (!list.contains(e.target) && e.target !== $('#custSearch')) list.hidden = true;
    });

    $('#fDate').addEventListener('change', function () { updateDatePrint(); updateHeader(); markDirty(); });
    ['cusName', 'cusAddr', 'cusTel', 'cusPerson'].forEach(function (id) {
      $('#' + id).addEventListener('input', function () { updateHeader(); markDirty(); });
    });
    $('#improve').addEventListener('input', function () { syncMirrors(); markDirty(); });
    $('#replace').addEventListener('input', function () { syncMirrors(); markDirty(); });

    $$('.pad-tools button').forEach(function (b) {
      b.addEventListener('click', function () {
        var which = b.dataset.pad, act = b.dataset.act;
        var pad = which === 'sup' ? state.padSup : state.padCus;
        if (!pad) return;
        if (act === 'clear') { pad.clear(); markDirty(); }
        else if (act === 'save') {
          if (pad.isEmpty()) { toast('먼저 서명해 주세요'); return; }
          try {
            localStorage.setItem(SIG_KEY, JSON.stringify(pad.toData()));
            toast('내 서명을 저장했습니다');
          } catch (e) { toast('서명을 저장하지 못했습니다'); }
        } else if (act === 'load') {
          var raw = localStorage.getItem(SIG_KEY);
          if (!raw) { toast('저장해 둔 서명이 없습니다'); return; }
          try {
            pad.clear();
            pad.fromData(JSON.parse(raw));
            markDirty();
            toast('저장해 둔 서명을 불러왔습니다');
          } catch (e) { toast('서명을 불러오지 못했습니다'); }
        }
      });
    });

    $('#listClose').addEventListener('click', function () { $('#listOverlay').hidden = true; });
    $('#listOverlay').addEventListener('click', function (e) {
      if (e.target === this) this.hidden = true;
    });
    $('#listBody').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      var rec = e.target.closest('.rec');
      if (!rec) return;
      var id = rec.dataset.id;
      if (b.dataset.act === 'open') {
        var r = loadRecords().find(function (x) { return x.id === id; });
        if (r) { applyRecord(r); $('#listOverlay').hidden = true; toast('불러왔습니다'); }
      } else if (b.dataset.act === 'del') {
        if (!confirm('이 점검표를 지울까요?')) return;
        saveRecords(loadRecords().filter(function (x) { return x.id !== id; }));
        renderRecords();
        updateHeader();
      } else if (b.dataset.act === 'sheetopen') {
        var rows = $('#listBody')._sheetRows || [];
        var row = rows[Number(rec.dataset.row)];
        if (row) {
          applyRecord({
            id: '', code: row.code, name: row.name, address: row.address, phone: row.phone,
            person: row.person, inspectDate: row.inspectDate, facility: row.facility || {},
            results: row.results || {}, improve: row.improve, replace: row.replace,
            supSig: row.supSig || '', cusSig: row.cusSig || ''
          });
          $('#listOverlay').hidden = true;
          var hasSig = !!(row.supSig || row.cusSig);
          toast(hasSig
            ? '시트 기록을 불러왔습니다 · 서명도 함께 불러왔습니다'
            : '시트 기록을 불러왔습니다 (서명은 다시 받아 주세요)');
        }
      }
    });
    $('#btnSheetLoad').addEventListener('click', loadFromSheet);

    $('#connClose').addEventListener('click', function () { $('#connOverlay').hidden = true; });
    $('#connOverlay').addEventListener('click', function (e) { if (e.target === this) this.hidden = true; });
    $('#connSave').addEventListener('click', saveConn);
    $('#connTest').addEventListener('click', testConn);

    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    window.addEventListener('beforeunload', function (e) {
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  function pickJson() {
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', function () {
      if (this.files && this.files[0]) importJson(this.files[0]);
    });
    input.click();
  }

  function newDoc() {
    if (dirty && !confirm('지금 쓰던 내용을 지우고 새 점검표를 시작할까요?')) return;
    setEditMode('');
    state.id = '';
    state.custCode = '';
    state.verdicts = {};
    state.sig = { sup: null, cus: null };
    state.sigImg = { sup: '', cus: '' };
    state.hadSig = { sup: false, cus: false };
    ['cusName', 'cusAddr', 'cusTel', 'cusPerson', 'improve', 'replace'].forEach(function (id) {
      $('#' + id).value = '';
    });
    Object.keys(FAC_FIELDS).forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = '';
    });
    $('#fDate').value = todayISO();
    if (state.padSup) state.padSup.clear();
    if (state.padCus) state.padCus.clear();
    paintVerdicts();
    syncMirrors();
    updateDatePrint();
    updateHeader();
    markClean();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ── 자체 점검(?selftest=1) ───────────────────────────────────── */
  function drawSynthetic(pad) {
    var c = pad.canvas || pad._canvas;
    var r = c.getBoundingClientRect();
    var pts = [[0.08, 0.75], [0.2, 0.25], [0.34, 0.8], [0.5, 0.2], [0.68, 0.78], [0.92, 0.3]];
    function fire(type, p) {
      c.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true,
        pointerId: 7, pointerType: 'pen', isPrimary: true,
        clientX: r.left + p[0] * r.width, clientY: r.top + p[1] * r.height,
        buttons: type === 'pointerup' ? 0 : 1,
        pressure: type === 'pointerup' ? 0 : 0.5
      }));
    }
    fire('pointerdown', pts[0]);
    for (var i = 1; i < pts.length; i++) fire('pointermove', pts[i]);
    fire('pointerup', pts[pts.length - 1]);
  }

  function selftest() {
    var out = [];
    out.push('URL: ' + location.href);
    out.push('viewport: ' + window.innerWidth + 'x' + window.innerHeight + ' compact=' + document.body.classList.contains('compact'));
    out.push('SignaturePad: ' + (typeof window.SignaturePad));
    out.push('html2canvas: ' + (typeof window.html2canvas));
    out.push('items: ' + ITEMS.length + ' / 렌더된 행: ' + $$('#resBody td.item').length);
    out.push('customers: ' + state.customers.length + ' / sheetUrl: ' + (state.sheetUrl ? 'yes' : 'no'));

    if (state.padSup) {
      drawSynthetic(state.padSup);
      out.push('서명 그리기: empty=' + state.padSup.isEmpty() +
        ' strokes=' + state.padSup.toData().length +
        ' png=' + (state.padSup.isEmpty() ? 0 : state.padSup.toDataURL('image/png').length) + 'bytes');
    } else out.push('서명 패드 없음');

    $('#allGood').click();
    var ja = Object.keys(state.verdicts).filter(function (k) { return state.verdicts[k] === '적'; }).length;
    out.push('전체 적 채우기: ' + ja + '/' + ITEMS.length);

    out.push('errors: ' + (errs.length ? errs.join(' | ') : 'none'));
    var box = $('#selftestOut');
    box.hidden = false;
    box.textContent = out.join('\n');
    window.__selftest = out.join('\n');

    exportPng().then(function (url) {
      var line = 'html2canvas PNG: ' + (url ? url.length + ' bytes' : 'failed');
      box.textContent += '\n' + line;
      window.__selftest += '\n' + line;
    });
  }

  function wrapFacilityCells() {
    $$('.t-fac td.v, .t-fac td.etc, .t-fac td.sel').forEach(function (td) {
      if (td.querySelector(':scope > .fcell')) return;
      var span = document.createElement('span');
      span.className = 'fcell';
      while (td.firstChild) span.appendChild(td.firstChild);
      td.appendChild(span);
    });
  }

  function boot() {
    wrapFacilityCells();
    document.body.classList.toggle('compact', window.innerWidth <= 720);
    $('#fDate').value = todayISO();
    renderResults();
    bind();
    loadCustomers();
    state.records = loadRecords();
    state.pendingCode = urlParam('code');
    state.pendingName = urlParam('name');
    state.pendingDate = urlParam('date');
    applyPendingCode();
    updateHeader();
    updateDatePrint();
    syncMirrors();
    if (window.SignaturePad) initPads();
    else loadScriptFallback();

    if (/[?&]selftest=1/.test(location.search)) {
      setTimeout(selftest, 400);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
