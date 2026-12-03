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
    sig: { sup: null, cus: null },
    padSup: null,
    padCus: null,
    records: [],
    customers: [],
    sheetUrl: '',
    custCode: '',
    pendingCode: ''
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
    var data = pad.toData();
    var ratio = Math.max(window.devicePixelRatio || 1, 1);
    c.width = Math.round(w * ratio);
    c.height = Math.round(h * ratio);
    var ctx = c.getContext('2d');
    if (ctx.setTransform) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    else ctx.scale(ratio, ratio);
    pad.clear();
    if (data && data.length) pad.fromData(data);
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
    if (state.sig.cus && state.sig.cus.length) state.padCus.fromData(state.sig.cus);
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
    return {
      id: state.id,
      savedAt: nowStamp(),
      code: state.custCode || '',
      name: $('#cusName').value.trim(),
      address: $('#cusAddr').value.trim(),
      phone: $('#cusTel').value.trim(),
      person: $('#cusPerson').value.trim(),
      inspectDate: $('#fDate').value || todayISO(),
      facility: collectFacility(),
      results: JSON.parse(JSON.stringify(state.verdicts)),
      improve: $('#improve').value.trim(),
      replace: $('#replace').value.trim(),
      supplierSigned: !!(state.padSup && !state.padSup.isEmpty()),
      consumerSigned: !!(state.padCus && !state.padCus.isEmpty()),
      sig: {
        sup: state.padSup && !state.padSup.isEmpty() ? state.padSup.toData() : null,
        cus: state.padCus && !state.padCus.isEmpty() ? state.padCus.toData() : null
      }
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
    if (state.padSup) { state.padSup.clear(); if (state.sig.sup && state.sig.sup.length) state.padSup.fromData(state.sig.sup); }
    if (state.padCus) { state.padCus.clear(); if (state.sig.cus && state.sig.cus.length) state.padCus.fromData(state.sig.cus); }
    updateHeader();
    updateDatePrint();
    markClean();
  }

  function updateHeader() {
    var name = $('#cusName').value.trim();
    var d = $('#fDate').value;
    $('#barSub').textContent = (name ? name : '새 점검표') + (d ? ' · ' + d : '');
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
      if (!silent) toast(okFlag === 'sent' ? '시트에도 저장했습니다' : '폰에만 저장했습니다 · 시트 전송 실패');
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
      supplierSigned: rec.supplierSigned,
      consumerSigned: rec.consumerSigned,
      memo: (rec.results && Object.keys(rec.results).some(function (k) { return rec.results[k] === '부'; }))
        ? '부 항목 있음' : ''
    };
  }

  function sendToSheet(rec) {
    var url = state.sheetUrl;
    if (!url) return Promise.resolve({ ok: false, error: '시트 주소 없음' });
    var body = JSON.stringify(rowForSheet(rec));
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
    state.customers = onlyActive((d && d.customers) || []);
    if (!state.customers.length && state.sheetUrl) {
      fetchBootstrap();
    } else if (!state.customers.length) {
      $('#finderHint').textContent = '아직 거래처 목록이 없습니다. 현장체크 앱에서 시트를 연결하면 여기서도 거래처를 고를 수 있습니다.';
    }
  }

  function fetchBootstrap() {
    fetch(state.sheetUrl + (state.sheetUrl.indexOf('?') >= 0 ? '&' : '?') + 'action=bootstrap&limit=1',
      { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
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

  function applyPendingCode() {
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
    try {
      if (history.replaceState) history.replaceState(null, '', location.pathname + location.hash);
    } catch (e) {}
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
    $('#connResult').textContent = '';
    $('#connOverlay').hidden = false;
  }
  function saveConn() {
    var url = $('#connUrl').value.trim();
    if (url && !/^https:\/\/script\.google\.com\//.test(url) && !/^https:\/\/.+exec/.test(url)) {
      $('#connResult').textContent = 'Apps Script 웹 앱 주소(…/exec)를 붙여넣어 주세요.';
      return;
    }
    var store = readMain() || { meta: {} };
    store.meta = store.meta || {};
    store.meta.url = url;
    writeMain(store);
    state.sheetUrl = url;
    $('#connResult').textContent = url ? '저장했습니다. 이제 저장하면 시트로도 올라갑니다.' : '주소를 비웠습니다. 폰에만 저장합니다.';
    if (url) fetchBootstrap();
  }
  function testConn() {
    var url = $('#connUrl').value.trim();
    if (!url) { $('#connResult').textContent = '주소가 비어 있습니다.'; return; }
    $('#connResult').textContent = '확인 중…';
    fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 'action=ping', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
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
    fetch(state.sheetUrl + (state.sheetUrl.indexOf('?') >= 0 ? '&' : '?') + 'action=getInspections&limit=30',
      { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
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

  /* =====================================================================
     🎤 음성 입력 — 한국어로 말한 문장에서 점검표 항목을 찾아 채운다
     · window.SpeechRecognition / webkitSpeechRecognition (ko-KR)
     · parseVoiceInspection(문장, 거래처목록) → 채울 값 (헤드리스 점검용으로 노출)
     ===================================================================== */
  var SINO = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  var NATIVE_NUM = {
    '하나': 1, '한': 1, '둘': 2, '두': 2, '셋': 3, '세': 3, '넷': 4, '네': 4,
    '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10
  };

  function koNumeral(tok) {
    var total = 0, cur = null;
    for (var i = 0; i < tok.length; i++) {
      var ch = tok.charAt(i);
      if (ch === '백') { total += (cur === null ? 1 : cur) * 100; cur = null; }
      else if (ch === '십') { total += (cur === null ? 1 : cur) * 10; cur = null; }
      else if (SINO[ch] !== undefined) cur = SINO[ch];
      else return null;
    }
    return total + (cur === null ? 0 : cur);
  }

  /* 말로 한 숫자·단위를 다루기 좋게 다듬는다: "십오 에이 십이 미터" → "15 에이 12 미터" */
  function normalizeSpeech(raw) {
    var t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    t = t.replace(/에프\s*에프/g, 'FF').replace(/에프\s*이/g, 'FE').replace(/씨\s*에프/g, 'CF');
    // 소수: "1 점 6", "일 점 육" → 1.6
    t = t.replace(/([0-9]+|[영공일이삼사오육칠팔구십]+)\s*(?:점|쩜)\s*([0-9]+|[영공일이삼사오육칠팔구십]+)/g,
      function (m, a, b) {
        var x = /^[0-9]+$/.test(a) ? a : koNumeral(a);
        var y = /^[0-9]+$/.test(b) ? b : koNumeral(b);
        if (x === null || y === null) return m;
        return x + '.' + y;
      });
    // 붙여 쓴 고유수사 + 단위: "한개", "두구"
    t = t.replace(/(하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉|열)(?=(?:개|구|미터|메터|메타)(?![가-힣]))/g,
      function (m) { return String(NATIVE_NUM[m]); });
    // 띄어 쓴 수사
    t = t.split(' ').map(function (w) {
      var m = w.match(/^([영공일이삼사오육칠팔구십백]+)([,.;:!?~]*)$/);
      if (m) { var v = koNumeral(m[1]); return String(v) + m[2]; }
      var m2 = w.match(/^([가-힣]+)([,.;:!?~]*)$/);
      if (m2 && NATIVE_NUM[m2[1]] && m2[2]) return String(NATIVE_NUM[m2[1]]) + m2[2];
      if (m2 && NATIVE_NUM[m2[1]]) return String(NATIVE_NUM[m2[1]]);
      return w;
    }).join(' ');
    // "적입니다" → "적"
    t = t.replace(/(부적합|부적|불량|미설치|적합|양호|정상|적|부)\s*(?:입니다|이에요|예요|이요|인데요|인데|이고|이며|이고요|인걸요)/g, '$1 ');
    return t;
  }

  /* 점검결과 항목을 가리키는 말 (기호 가~파 + 핵심 낱말) */
  var ITEM_KEYS = [
    ['가', ['가스누출', '가스 누출', '누출검사', '누설검사', '누출', '누설']],
    ['나', ['검사품', '합격표시', '합격 표시', '검사표시', '검사 표시', 'KS']],
    ['다', ['중간밸브', '중간 밸브', '퓨즈콕', '휴즈콕', '상자콕', '안전장치']],
    ['라', ['호스밴드', '호스 밴드', '티형', 'T형', '호스']],
    ['마', ['목욕탕', '화장실', '연소기']],
    ['바', ['전용보일러실', '보일러실', '전용 보일러실']],
    ['사', ['배기통', '성능인증', '성능 인증']],
    ['아', ['이탈', '배기통 연결']],
    ['자', ['용기', '옥내설치', '옥내 설치', '보관']],
    ['차', ['압력조정기', '압력 조정기', '배관']],
    ['카', ['일산화탄소', '경보기', 'CO']],
    ['타', ['그 밖', '그밖', '기타']],
    ['파', ['권장사용기간', '권장 사용기간', '사용기간', '사용 기간', '교체시기']]
  ];

  function findItemCode(before) {
    var s = ' ' + String(before || '').replace(/\s+/g, ' ');
    var best = null, bestIdx = -1;
    // 1) 항목 기호 (가~파)가 마지막에 있으면 그것을 우선
    var reCode = /(?:^|[\s,.·])([가나다라마바사아자차카타파])(?=$|[\s,.·]|(?:항목|번|은|는|이|가|도|의))/g, m;
    while ((m = reCode.exec(s))) {
      var at = m.index + m[0].length - 1;
      if (at >= bestIdx) { bestIdx = at; best = m[1]; }
    }
    // 2) 핵심 낱말 — 판정 말에 가장 가까이 나온 것
    ITEM_KEYS.forEach(function (pair) {
      pair[1].forEach(function (kw) {
        var k = s.lastIndexOf(kw);
        if (k < 0) return;
        var end = k + kw.length - 1;
        if (end >= bestIdx) { bestIdx = end; best = pair[0]; }
      });
    });
    return best;
  }

  function normName(s) {
    return String(s || '').toLowerCase().replace(/[\s·.,()\-:;!?'"~]/g, '');
  }

  function bigramsOf(s) {
    var out = {}, i;
    for (i = 0; i < s.length - 1; i++) out[s.substr(i, 2)] = (out[s.substr(i, 2)] || 0) + 1;
    return out;
  }
  function diceScore(a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    var A = bigramsOf(a), B = bigramsOf(b), inter = 0, n = 0, k;
    for (k in A) { n += A[k]; if (B[k]) inter += Math.min(A[k], B[k]); }
    for (k in B) n += B[k];
    return n ? (2 * inter) / n : 0;
  }

  /* 거래처 이름 부분/유사 일치. 비슷한 후보가 둘 이상이면 고르지 않고 알려 준다. */
  function matchCustomer(text, customers) {
    var res = { best: null, ties: [] };
    if (!customers || !customers.length) return res;
    var flat = normName(text);
    var scored = [];
    customers.forEach(function (c) {
      var nm = normName(c.name);
      if (nm.length < 2 || !flat) return;
      var score = 0;
      if (flat.indexOf(nm) >= 0) score = 100 + nm.length;
      else if (nm.length >= 3) {
        for (var len = Math.max(3, nm.length - 2); len <= nm.length + 1; len++) {
          for (var i = 0; i + len <= flat.length; i++) {
            var win = flat.substr(i, len);
            if (nm.indexOf(win) === 0) { score = Math.max(score, 0.96); continue; }
            var d = diceScore(win, nm);
            if (d > score) score = d;
          }
        }
      }
      if (score >= 0.8) scored.push({ c: c, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    if (!scored.length) return res;
    // 이름이 그대로 들어 있으면 그것으로 확정
    if (scored[0].score >= 100) { res.best = scored[0].c; return res; }
    // 비슷한 곳이 둘 이상이면 함부로 고르지 않고 후보를 알린다
    if (scored.length > 1 && scored[0].score - scored[1].score < 0.05) {
      res.ties = scored.filter(function (x) { return scored[0].score - x.score < 0.05; })
        .map(function (x) { return x.c; });
      return res;
    }
    res.best = scored[0].c;
    return res;
  }

  function cleanSection(s) {
    return String(s || '')
      .replace(/^[\s:：,.;\-–]+/, '')
      .replace(/(?:입니다|이에요|예요|이요|라고\s*합니다)\s*$/, '')
      .replace(/[\s,.;\-–]+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * 말한 문장 → 채울 값
   * @returns {{text:string, customer:object|null, customerTies:Array, facility:Object,
   *            verdicts:Object, allGood:boolean, allBad:boolean, improve:string, replace:string}}
   */
  function parseVoiceInspection(rawText, customers) {
    var t = normalizeSpeech(rawText);
    var plan = {
      text: String(rawText || ''), customer: null, customerTies: [], facility: {},
      verdicts: {}, allGood: false, allBad: false, improve: '', replace: ''
    };
    if (!t) return plan;

    /* 1) 개선통지 · 교체권장 문구를 먼저 떼어 낸다 (판정 낱말 오인 방지) */
    var RE_REPLACE = /(?:가스\s*용품\s*)?교체\s*권장\s*(?:사항)?\s*(?:은|는|이|가|으로|로)?\s*[:：]?\s*([\s\S]*)$/;
    var RE_IMPROVE = /(?:개선\s*통지\s*(?:사항)?|개선\s*사항)\s*(?:은|는|이|가|으로|로)?\s*[:：]?\s*([\s\S]*?)(?=(?:가스\s*용품\s*)?교체\s*권장|$)/;
    var mRep = RE_REPLACE.exec(t);
    var mImp = RE_IMPROVE.exec(t);
    if (mRep) {
      var rep = cleanSection(mRep[1]);
      if (rep && !/^(없|없음|없습니다|없어요|없어)/.test(rep)) plan.replace = rep;
    }
    if (mImp) {
      var imp = cleanSection(mImp[1]);
      if (imp && !/^(없|없음|없습니다|없어요|없어)/.test(imp)) plan.improve = imp;
    }
    var core = t;
    if (mRep) core = core.replace(mRep[0], ' ');
    if (mImp) core = core.replace(mImp[0], ' ');

    /* 2) 거래처 */
    var cm = matchCustomer(core, customers);
    plan.customer = cm.best;
    plan.customerTies = cm.ties;

    /* 3) 시설현황 */
    var fac = plan.facility;
    function setF(id, v) {
      if (v === '' || v === null || v === undefined) return;
      fac[id] = String(v);
    }

    function pipePair(name) {
      var m;
      m = core.match(new RegExp(name + '\\s*(\\d{1,3}(?:\\.\\d+)?)\\s*(?:A|a|에이|아|암|엠)?\\s*(\\d{1,3}(?:\\.\\d+)?)\\s*(?:m|M|미터|메터|메타|미티)?'));
      if (m) return [m[1], m[2]];
      m = core.match(new RegExp(name + '\\s*(\\d{1,3}(?:\\.\\d+)?)\\s*(?:A|a|에이|아|암|엠)'));
      if (m) return [m[1], ''];
      m = core.match(new RegExp(name + '\\s*(\\d{1,3}(?:\\.\\d+)?)\\s*(?:m|M|미터|메터|메타|미티)'));
      if (m) return ['', m[1]];
      m = core.match(new RegExp(name + '\\s*(\\d{1,3})'));
      if (m && /^(10|13|15|20|25|32|40|50|65|80)$/.test(m[1])) return [m[1], ''];
      return null;
    }
    var pp = pipePair('강관');
    if (pp) { setF('pSteelA', pp[0]); setF('pSteelM', pp[1]); }
    var pc = pipePair('동관');
    if (pc) { setF('pCuA', pc[0]); setF('pCuM', pc[1]); }

    var m;
    m = core.match(/볼\s*밸브\s*(\d{1,3})\s*(?:개|ea|EA)?/);
    if (m) setF('vBall', m[1]);
    m = core.match(/[퓨휴]\s*즈\s*콕\s*(?:크)?\s*(\d{1,3})/);
    if (m) setF('vFuse', m[1]);
    m = core.match(/호스\s*콕\s*(\d{1,3})/);
    if (m) setF('vHose', m[1]);

    // 호스 길이 (호스콕 언급은 빼고 본다)
    var hoseSrc = core.replace(/호스\s*콕\s*\d{1,3}/g, ' ');
    m = hoseSrc.match(/호스\s*(\d{1,3}(?:\.\d+)?)\s*(?:m|M|미터|메터|메타|미티)?/);
    if (m) setF('pHoseM', m[1]);

    // 레인지
    var reRange = /([23])\s*구\s*(?:가스\s*)?레인지\s*(\d{1,2})?/g, mr;
    while ((mr = reRange.exec(core))) setF(mr[1] === '2' ? 'r2' : 'r3', mr[2] || '1');
    var reRange2 = /(?:가스\s*)?레인지\s*([23])\s*구\s*(\d{1,2})?/g, mr2;
    while ((mr2 = reRange2.exec(core))) setF(mr2[1] === '2' ? 'r2' : 'r3', mr2[2] || '1');
    m = core.match(/(?:오븐\s*레인지|오븐렌지)\s*(\d{1,2})?/);
    if (m) setF('rOven', m[1] || '1');

    // 보일러 · 온수기 : 낱말 구간을 잘라 형식·위치·가스소비량·시공자를 본다
    var SEG_STOP = /(?:온수기|레인지|오븐|볼\s*밸브|[퓨휴]\s*즈\s*콕|호스\s*콕|강관|동관|호스\s*\d|전체|모두|전부|다\s*적|개선|교체\s*권장|점검\s*결과|가스\s*누출|경보기|배기통|압력\s*조정기|용기|그\s*밖)/;
    function segmentOf(wordRe) {
      var sm = wordRe.exec(core);
      if (!sm) return null;
      var rest = core.slice(sm.index + sm[0].length);
      var st = SEG_STOP.exec(rest);
      return st ? rest.slice(0, st.index) : rest;
    }
    var bSeg = segmentOf(/보일러/);
    if (bSeg !== null) {
      var bt = bSeg.match(/(FF|FE|CF)/i);
      if (bt) setF('bType', bt[1].toUpperCase());
      var bp = bSeg.match(/(옥내|옥외|전용)/);
      if (bp) setF('bPos', bp[1]);
      var bg = bSeg.match(/(?:가스\s*소비량|소비량)\s*(\d+(?:\.\d+)?)/);
      if (!bg) bg = bSeg.match(/(\d+\.\d+)/);
      if (!bg) bg = bSeg.match(/(?:가스\s*소비량|소비량)\s*(\d+)/);
      if (bg) setF('bGas', bg[1]);
      var bb = bSeg.match(/시공자\s*([가-힣A-Za-z0-9&()]+)/);
      if (bb) setF('bBy', bb[1]);
    }
    var hSeg = segmentOf(/온수기/);
    if (hSeg !== null) {
      var ht = hSeg.match(/(FF|FE|CF)/i);
      if (ht) setF('hType', ht[1].toUpperCase());
      var hp = hSeg.match(/(옥내|옥외)/);
      if (hp) setF('hPos', hp[1]);
      var hg = hSeg.match(/(?:가스\s*소비량|소비량)\s*(\d+(?:\.\d+)?)/);
      if (!hg) hg = hSeg.match(/(\d+\.\d+)/);
      if (!hg) hg = hSeg.match(/(?:가스\s*소비량|소비량)\s*(\d+)/);
      if (hg) setF('hGas', hg[1]);
      var hb = hSeg.match(/시공자\s*([가-힣A-Za-z0-9&()]+)/);
      if (hb) setF('hBy', hb[1]);
    }

    /* 4) 점검결과 */
    var judgeCore = core;
    // "전체 적", "모두 적합", "다 적" 같은 통째 판정
    var reGlobal = /(전체|전부|모두|모든|다|전\s*항목)\s*(?:항목\s*)?(?:를|을|은|는|이|가|도)?\s*(?:전부\s*)?(부적합|부적|불량|적합|적|양호|정상)/;
    var g = reGlobal.exec(judgeCore);
    if (g) {
      var lead = g[1];
      // "다 적"은 보통 '모두 적'이지만, 앞에서 다른 항목(가·나·라…)을 따로 말했다면 항목 '다'로 본다
      if (lead === '다') {
        var pre = judgeCore.slice(0, g.index);
        if (/(?:^|[\s,.·])([가나라마바사아자차카타파])(?=$|[\s,.·]|(?:항목|번|은|는|이|가))/.test(pre)) g = null;
      }
    }
    if (g) {
      if (/^부/.test(g[2])) plan.allBad = true; else plan.allGood = true;
      judgeCore = judgeCore.replace(reGlobal, function (mm) { return new Array(mm.length + 1).join(' '); });
    }
    var reJ = /(부적합|부적|불량|미설치|미비|이상\s*없음|이상\s*없|문제\s*없음|문제\s*없|적합|양호|정상|적|부)(?=$|[\s,.·;:!?~]|(?:입니다|이에요|예요|이요|이고|이며|인데|지요|죠))/g, jm;
    while ((jm = reJ.exec(judgeCore))) {
      var before = judgeCore.slice(Math.max(0, jm.index - 30), jm.index);
      var code = findItemCode(before);
      if (!code) continue;
      plan.verdicts[code] = /^(부적합|부적|불량|미설치|미비|부)$/.test(jm[1]) ? '부' : '적';
    }

    return plan;
  }

  /* ── 음성으로 채운 값 적용 ─────────────────────────────────────── */
  function facilityTags(f) {
    var out = [];
    if (!f) return out;
    function add(k, label, unit) { if (f[k]) out.push(label + ' ' + f[k] + (unit || '')); }
    add('pSteelA', '강관', 'A'); add('pSteelM', '강관', 'm');
    add('pCuA', '동관', 'A'); add('pCuM', '동관', 'm'); add('pHoseM', '호스', 'm');
    add('vBall', '볼밸브', '개'); add('vFuse', '퓨즈콕', '개'); add('vHose', '호스콕', '개');
    add('r2', '2구 레인지', '개'); add('r3', '3구 레인지', '개'); add('rOven', '오븐레인지', '개');
    if (f.bType) out.push('보일러 ' + f.bType);
    if (f.bPos) out.push('보일러 ' + f.bPos);
    add('bGas', '가스소비량', 'kg/h');
    if (f.bBy) out.push('시공자 ' + f.bBy);
    if (f.hType) out.push('온수기 ' + f.hType);
    if (f.hPos) out.push('온수기 ' + f.hPos);
    add('hGas', '온수기 가스소비량', 'kg/h');
    if (f.hBy) out.push('시공자 ' + f.hBy);
    return out;
  }

  function planTags(plan) {
    var tags = [];
    if (plan.customer) tags.push({ t: '거래처 ' + plan.customer.name, k: '' });
    if (plan.customerTies && plan.customerTies.length) {
      tags.push({ t: '거래처 확인 필요: ' + plan.customerTies.slice(0, 3).map(function (c) { return c.name; }).join(' / '), k: 'warn' });
    }
    facilityTags(plan.facility).forEach(function (s) { tags.push({ t: s, k: '' }); });
    if (plan.allGood) tags.push({ t: '판정 전체 적', k: '' });
    if (plan.allBad) tags.push({ t: '판정 전체 부', k: 'bad' });
    Object.keys(plan.verdicts).forEach(function (c) {
      tags.push({ t: c + ' ' + plan.verdicts[c], k: plan.verdicts[c] === '부' ? 'bad' : '' });
    });
    if (plan.improve) tags.push({ t: '개선통지: ' + plan.improve, k: '' });
    if (plan.replace) tags.push({ t: '교체권장: ' + plan.replace, k: '' });
    return tags;
  }

  function applyVoicePlan(plan) {
    var touched = 0;
    if (plan.customer) {
      var c = plan.customer;
      state.custCode = c.code || '';
      $('#cusName').value = c.name || '';
      $('#cusAddr').value = c.address || '';
      $('#cusTel').value = c.phone || '';
      $('#custClear').hidden = false;
      $('#finderHint').textContent = c.name + ' · ' + (c.address || '주소 없음');
      touched++;
    }
    Object.keys(plan.facility).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.value = plan.facility[id];
      touched++;
    });
    var anyV = plan.allGood || plan.allBad || Object.keys(plan.verdicts).length;
    if (anyV) {
      if (plan.allGood) ITEMS.forEach(function (it) { state.verdicts[it.code] = '적'; });
      if (plan.allBad) ITEMS.forEach(function (it) { state.verdicts[it.code] = '부'; });
      Object.keys(plan.verdicts).forEach(function (c) { state.verdicts[c] = plan.verdicts[c]; });
      paintVerdicts();
      touched++;
    }
    // 문구는 말하는 중에 계속 길어지므로, 세션을 시작할 때의 원래 글에 최신 문장을 붙인다
    if (plan.improve) {
      var baseI = voice.baseSet ? voice.baseImprove : $('#improve').value.trim();
      $('#improve').value = baseI ? baseI + '\n' + plan.improve : plan.improve;
      syncMirrors();
      touched++;
    }
    if (plan.replace) {
      var baseR = voice.baseSet ? voice.baseReplace : $('#replace').value.trim();
      $('#replace').value = baseR ? baseR + '\n' + plan.replace : plan.replace;
      syncMirrors();
      touched++;
    }
    if (touched) { updateHeader(); markDirty(); }
    return touched;
  }

  /* ── 음성 인식 세션 ───────────────────────────────────────────── */
  var voice = { rec: null, listening: false, supported: false, finalText: '', plan: null, closing: false,
    baseSet: false, baseImprove: '', baseReplace: '', restarts: 0 };

  function voiceCtor() { return window.SpeechRecognition || window.webkitSpeechRecognition; }

  function setMicState(on) {
    var b = $('#btnMic');
    if (!b) return;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    var s = $('#micState');
    if (s) s.textContent = on ? '듣는 중 · 다시 누르면 멈춥니다' : '거래처·시설·판정을 말로 채웁니다';
  }

  function voicePanel(open) {
    var p = $('#voicePanel');
    if (!p) return;
    p.hidden = !open;
    document.body.classList.toggle('voice-on', !!open);
  }

  function renderVoiceLog(plan) {
    var box = $('#voiceLog');
    if (!box) return;
    var tags = plan ? planTags(plan) : [];
    if (!tags.length) {
      box.innerHTML = '<span class="none">아직 알아들은 항목이 없습니다. 예: “전체 적”, “카 부”, “강관 15A 12미터”</span>';
      return;
    }
    box.innerHTML = tags.map(function (x) {
      return '<span class="tag ' + (x.k || '') + '">' + esc(x.t) + '</span>';
    }).join('');
  }

  function voiceNote(msg, bad) {
    var live = $('#voiceLive');
    if (!live) return;
    live.innerHTML = '<span class="said">' + esc(msg) + '</span>';
    if (bad) live.style.color = '#ffb4ad'; else live.style.color = '';
  }

  function voiceIdleUI(stopped) {
    var dot = $('#vdot');
    if (dot) dot.classList.add('idle');
    var title = $('#voiceTitle');
    if (title) title.textContent = stopped ? '음성 입력 완료' : '음성 입력';
    var hint = $('#voiceHint');
    if (hint) hint.textContent = stopped ? '채운 내용을 확인하세요' : '';
    $('#voiceStop').hidden = true;
    $('#voiceAgain').hidden = false;
    $('#voiceOk').hidden = false;
  }

  function startVoice() {
    var Ctor = voiceCtor();
    if (!Ctor) {
      toast('이 브라우저는 음성 입력을 지원하지 않습니다 · 크롬에서 열어 주세요');
      return;
    }
    if (voice.listening) return;
    voice.finalText = '';
    voice.plan = null;
    voice.closing = false;
    voice.restarts = 0;
    voice.baseSet = true;
    voice.baseImprove = $('#improve').value.trim();
    voice.baseReplace = $('#replace').value.trim();
    voicePanel(true);
    $('#voiceLive').textContent = '말씀해 주세요…';
    $('#voiceLive').style.color = '';
    $('#voiceLog').innerHTML = '';
    $('#vdot').classList.remove('idle');
    $('#voiceTitle').textContent = '듣고 있습니다';
    $('#voiceHint').textContent = '다시 누르면 멈춥니다';
    $('#voiceTip').textContent = '예: “전체 적”, “카 부”, “강관 15A 12미터”, “보일러 FE 옥내 1.6”, “퓨즈콕 2개”';
    $('#voiceStop').hidden = false;
    $('#voiceAgain').hidden = true;
    $('#voiceOk').hidden = true;

    var rec = new Ctor();
    rec.lang = 'ko-KR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onresult = function (e) {
      var interim = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) voice.finalText = (voice.finalText + ' ' + r[0].transcript).replace(/\s+/g, ' ').trim();
        else interim += r[0].transcript;
      }
      var heard = (voice.finalText + ' ' + interim).replace(/\s+/g, ' ').trim();
      if (interim || voice.finalText) {
        $('#voiceLive').innerHTML = '<span class="said">' + esc(heard.slice(-140)) + '</span>';
        $('#voiceLive').style.color = '';
      }
      if (interim && voice.finalText) {
        // 말하는 중 미리보기 (양식에는 아직 넣지 않음)
        var preview = parseVoiceInspection(voice.finalText + ' ' + interim, state.customers);
        if (planTags(preview).length) renderVoiceLog(preview);
      }
      if (voice.finalText) {
        var plan = parseVoiceInspection(voice.finalText, state.customers);
        voice.plan = plan;
        applyVoicePlan(plan);
        renderVoiceLog(plan);
      }
    };

    rec.onerror = function (ev) {
      var err = (ev && ev.error) || '';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI(true);
        voiceNote('마이크 사용이 허용되지 않았습니다. 주소창 옆 자물쇠(또는 ⋮) → 사이트 설정에서 마이크를 허용으로 바꾼 뒤 “다시 말하기”를 눌러 주세요.', true);
      } else if (err === 'audio-capture') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI(true);
        voiceNote('마이크를 찾지 못했습니다. 마이크가 꽂혀 있는지(또는 폰 설정에서 마이크 권한)를 확인해 주세요.', true);
      } else if (err === 'network') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI(true);
        voiceNote('음성 인식 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.', true);
      } else if (err === 'no-speech') {
        if (voice.listening) voiceNote('아직 말소리가 들리지 않습니다. 마이크 가까이에서 다시 말씀해 주세요.');
      }
      // 'aborted' 등은 무시
    };

    rec.onend = function () {
      if (!voice.listening) return;
      // 조용해서 스스로 끝난 경우: 계속 듣는다 (너무 여러 번 끊기면 그만둔다)
      voice.restarts++;
      if (voice.restarts > 40) { stopVoice(); return; }
      try { rec.start(); }
      catch (e) { setTimeout(function () { if (voice.listening) { try { rec.start(); } catch (e2) { stopVoice(); } } }, 350); }
    };

    voice.rec = rec;
    voice.listening = true;
    setMicState(true);
    try { rec.start(); }
    catch (e) {
      voice.listening = false;
      setMicState(false);
      voiceIdleUI(true);
      voiceNote('음성 입력을 시작하지 못했습니다. 잠시 뒤 다시 눌러 주세요.', true);
    }
  }

  function stopVoice() {
    voice.listening = false;
    setMicState(false);
    if (voice.rec) { try { voice.rec.stop(); } catch (e) {} }
    voiceIdleUI(true);
    if (voice.finalText) {
      var plan = parseVoiceInspection(voice.finalText, state.customers);
      voice.plan = plan;
      renderVoiceLog(plan);
      var n = planTags(plan).length;
      $('#voiceLive').innerHTML = '<span class="said">들은 말: ' + esc(voice.finalText.slice(-140)) + '</span>';
      $('#voiceLive').style.color = '';
      $('#voiceHint').textContent = n ? n + '개 항목 채움 · 직접 고칠 수 있습니다' : '채운 항목이 없습니다';
      $('#voiceTip').textContent = n
        ? '채운 내용은 그대로 두거나 직접 고쳐도 됩니다. 서명하고 저장하세요.'
        : '예: “전체 적”, “카 부”, “강관 15A 12미터”, “퓨즈콕 2개”';
    } else {
      $('#voiceLive').textContent = '들은 말이 없습니다.';
      $('#voiceLog').innerHTML = '<span class="none">마이크 가까이에서 또렷하게 말씀해 주세요.</span>';
    }
  }

  function closeVoice() {
    if (voice.listening) stopVoice();
    voicePanel(false);
    voice.baseSet = false;
  }

  function initVoice() {
    var btn = $('#btnMic');
    if (!btn) return;
    voice.supported = !!voiceCtor();
    if (!voice.supported) {
      btn.classList.add('unsupported');
      btn.title = '이 브라우저는 음성 입력을 지원하지 않습니다';
      $('#micState').textContent = '이 브라우저는 음성 입력을 지원하지 않습니다';
      btn.addEventListener('click', function () {
        toast('이 브라우저는 음성 입력을 지원하지 않습니다 · 크롬(안드로이드)이나 엣지에서 열어 주세요');
      });
      return;
    }
    btn.addEventListener('click', function () {
      if (voice.listening) stopVoice(); else startVoice();
    });
    $('#voiceStop').addEventListener('click', stopVoice);
    $('#voiceClose').addEventListener('click', closeVoice);
    $('#voiceOk').addEventListener('click', closeVoice);
    $('#voiceAgain').addEventListener('click', function () { startVoice(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#voicePanel').hidden) closeVoice();
    });
  }

  /* 테스트·자체 점검용 */
  window.__inspection = {
    parseVoiceInspection: parseVoiceInspection,
    normalizeSpeech: normalizeSpeech,
    applyVoicePlan: applyVoicePlan,
    facilityTags: facilityTags,
    planTags: planTags,
    ITEMS: ITEMS,
    state: state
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
            results: row.results || {}, improve: row.improve, replace: row.replace
          });
          $('#listOverlay').hidden = true;
          toast('시트 기록을 불러왔습니다 (서명은 다시 받아 주세요)');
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
    state.id = '';
    state.custCode = '';
    state.verdicts = {};
    state.sig = { sup: null, cus: null };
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

    try {
      var demo = parseVoiceInspection('서원산장 강관 15A 12미터 볼밸브 2개 퓨즈콕 2개 보일러 FE 옥내 1.6 전체 적 카 부 개선통지 호스 교체 필요', state.customers);
      out.push('음성 파서: ' + JSON.stringify({
        cust: demo.customer && demo.customer.name, fac: demo.facility,
        allGood: demo.allGood, verdicts: demo.verdicts, improve: demo.improve
      }));
    } catch (e) { out.push('음성 파서 오류: ' + e.message); }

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
    initVoice();
    loadCustomers();
    state.records = loadRecords();
    state.pendingCode = urlParam('code');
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
