/* =====================================================================
   서원가스 현장체크 — 앱 로직
   데이터는 폰(localStorage)에 먼저 저장하고, 구글 시트(Apps Script)와
   연결되어 있으면 자동으로 올리고 내려받습니다.
   ===================================================================== */
(function () {
  'use strict';

  var KEY = 'swgas.v1';
  var PAGE = 25;
  var DUE_DAYS = 30;            // 이 일수가 지나면 '들를 때 된 곳'
  var VERSION = '1.3.0';

  var state = {
    customers: [],
    checks: [],
    collections: [],
    outbox: [],
    meta: { url: '', lastSync: '', sort: 'route', sample: false },
    tab: 'list',
    filter: 'all',
    q: '',
    shown: PAGE,
    txCache: {},
    checkCode: null,
    check: null,
    detailCode: null,
    collectCode: null,
    collect: null
  };

  /* ------------------------------ 저장소 ------------------------------ */

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      state.customers = visibleCustomers(d.customers || []);
      state.checks = d.checks || [];
      state.collections = d.collections || [];
      state.outbox = d.outbox || [];
      state.meta = Object.assign(state.meta, d.meta || {});
      return true;
    } catch (e) { return false; }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        v: 1,
        customers: state.customers,
        checks: state.checks.slice(0, 1200),
        collections: state.collections.slice(0, 400),
        outbox: state.outbox,
        meta: state.meta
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

  function norm(s) { return String(s || '').toLowerCase().replace(/[\s·.,()\-]/g, ''); }

  function digits(s) { return String(s || '').replace(/[^0-9]/g, ''); }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function pad(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

  function parseDate(s) {
    if (!s) return null;
    var m = String(s).match(/(\d{4})[-.\/]\s?(\d{1,2})[-.\/]\s?(\d{1,2})/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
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

  function fmtNum(n) {
    if (n === '' || n == null || isNaN(Number(n))) return '—';
    return Number(n).toLocaleString('ko-KR');
  }

  function fmtMoney(n) {
    var v = Number(n);
    if (!v) return '0';
    if (v >= 100000000) return (v / 100000000).toFixed(1).replace(/\.0$/, '') + '억';
    if (v >= 10000) return Math.round(v / 10000).toLocaleString('ko-KR') + '만';
    return v.toLocaleString('ko-KR');
  }

  function lastVisit(c) {
    // 현장 체크일과 V020 검침일 중 더 최근 것을 마지막 방문으로 봅니다
    var a = parseDate(c.lastCheck), b = parseDate(c.lastReadingDate);
    if (a && b) return a >= b ? { date: c.lastCheck, source: 'check' } : { date: c.lastReadingDate, source: 'reading' };
    if (a) return { date: c.lastCheck, source: 'check' };
    if (b) return { date: c.lastReadingDate, source: 'reading' };
    return { date: '', source: '' };
  }

  function isStopped(c) { return String(c.note || '').indexOf('거래중지') >= 0; }

  /* 거래중지 거래처는 목록·검색·음성 매칭·통계 어디에도 띄우지 않습니다 (시트에 기록만 남김) */
  function visibleCustomers(list) {
    return (list || []).filter(function (c) { return !isStopped(c); });
  }

  /* 자동 생성된 메모("거래처명 ○○|●● 100 [5391]")는 중복이라 화면에서 걷어냅니다 */
  function memoText(memo, name) {
    var m = String(memo || '').trim();
    if (!m) return '';
    var n = String(name || '').trim();
    var base = n.split('(')[0].trim();
    [n, base].forEach(function (p) {
      if (p && m.indexOf(p) === 0) m = m.slice(p.length).trim();
    });
    m = m.replace(/[○●|]+\s*\d*\s*(\[[^\]]*\])?$/, '').trim();
    m = m.replace(/^\[[^\]]*\]$/, '').trim();
    if (m && !/\s/.test(m) && n && (n.indexOf(m) >= 0 || m.indexOf(n) >= 0)) m = '';
    return m;
  }

  function dueInfo(c) {
    var lv = lastVisit(c);
    var days = daysSince(lv.date);
    if (days === null) return { days: null, cls: 'none', text: '기록 없음', date: '' };
    var text = 'D+' + days;
    if (days <= 7) return { days: days, cls: 'fresh', text: text, date: lv.date };
    if (days <= DUE_DAYS) return { days: days, cls: 'mid', text: text, date: lv.date };
    return { days: days, cls: 'late', text: text, date: lv.date };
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
    var hay = [c.name, c.address, c.contactNote, c.rawName, c.note, digits(c.phone)].join(' ');
    if (digits(state.q).length >= 3 && digits(c.phone).indexOf(digits(state.q)) >= 0) return true;
    return norm(hay).indexOf(q) >= 0;
  }

  function passesFilter(c) {
    if (state.filter === 'monthly') return c.kind === '매달';
    if (state.filter === 'unpaid') return Number(c.unpaid) > 0;
    if (state.filter === 'due') {
      if (isStopped(c)) return false;
      var d = dueInfo(c);
      return d.days === null || d.days >= DUE_DAYS;
    }
    return true;
  }

  var SORTS = [
    { key: 'route', label: '매달 먼저', short: '매달 먼저' },
    { key: 'due', label: '경과일 순', short: '경과일 순' },
    { key: 'name', label: '이름 순', short: '이름 순' }
  ];

  function sortLabel(key, field) {
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i].key === key) return SORTS[i][field];
    return SORTS[0][field];
  }

  function filtered() {
    var arr = state.customers.filter(function (c) { return matches(c) && passesFilter(c); });
    if (state.sort === 'route') {
      arr.sort(function (a, b) {
        var sa = isStopped(a) ? 2 : 0, sb = isStopped(b) ? 2 : 0;
        if (sa !== sb) return sa - sb;
        var ka = a.kind === '매달' ? 0 : 1, kb = b.kind === '매달' ? 0 : 1;
        if (ka !== kb) return ka - kb;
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
      arr.sort(function (a, b) { return Number(b.unpaid || 0) - Number(a.unpaid || 0); });
    }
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

  function cardHTML(c) {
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
          '<span class="sep">·</span><span class="muted">' + (due.source === 'reading' ? '검침일' : '체크일') + '</span>' +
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
        '<div class="badges">' +
          '<span class="badge ' + kindCls + '">' + (c.kind === '매달' ? '매달' : '일반') + '</span>' +
          (stopped ? '<span class="badge stopped">중지</span>' : '') +
        '</div>' +
        '<span class="due ' + due.cls + '">' + due.text + '</span>' +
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

  function renderList() {
    var all = filtered();
    var box = $('#list');
    var slice = all.slice(0, state.shown);

    if (!all.length) {
      box.innerHTML = emptyHTML();
      $('#loadMore').classList.add('hidden');
    } else {
      box.innerHTML = slice.map(cardHTML).join('');
      $('#loadMore').classList.toggle('hidden', all.length <= state.shown);
      if (all.length > state.shown) $('#loadMore').textContent = '더 보기 (' + (all.length - state.shown) + '곳)';
    }

    var label = state.q ? '검색 결과' : (state.filter === 'all' ? '거래처' : '');
    $('#listCount').innerHTML = label + ' <b>' + all.length + '</b>곳' + ' · ' + sortLabel(state.sort, 'short');
    $('#sortBtn').textContent = sortLabel(state.sort, 'label');
  }

  function emptyHTML() {
    if (state.q) {
      return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg></div>' +
        '<h3>찾는 거래처가 없습니다</h3><p>“' + esc(state.q) + '”에 맞는 곳이 없어요.<br>이름·주소·전화번호·보일러/탱크 메모로 다시 찾아보세요.</p>' +
        '<a class="link" href="#" data-act="clear-search">검색어 지우기</a></div>';
    }
    return '<div class="empty"><div class="empty-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16v12H4z"/><path d="M4 10h16"/></svg></div>' +
      '<h3>거래처가 없습니다</h3><p>설정에서 구글 시트를 연결하거나<br>JSON·엑셀 장부를 가져오면 바로 채워집니다.</p>' +
      '<a class="link" href="#" data-act="go-settings">설정 열기</a></div>';
  }

  function renderChips() {
    var nAll = state.customers.length;
    var nMonthly = state.customers.filter(function (c) { return c.kind === '매달'; }).length;
    var nDue = state.customers.filter(function (c) {
      if (isStopped(c)) return false;
      var d = dueInfo(c); return d.days === null || d.days >= DUE_DAYS;
    }).length;
    var nUnpaid = state.customers.filter(function (c) { return Number(c.unpaid) > 0; }).length;
    $('#nAll').textContent = nAll;
    $('#nMonthly').textContent = nMonthly;
    $('#nDue').textContent = nDue;
    $('#nUnpaid').textContent = nUnpaid;
    $$('#chips .chip').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-filter') === state.filter));
    });
    $('#brandSub').textContent = '거래처 ' + nAll + '곳 · 매달 ' + nMonthly + '곳';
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
      meter: ''
    };

    $('#checkTitle').textContent = c.name;
    var prev = meterOf(c);
    $('#checkSub').textContent = (c.kind || '일반') + ' · ' + (c.address || '주소 없음');
    $('#prevMeter').textContent = prev !== '' ? '직전 ' + fmtNum(prev) : '직전 기록 없음';
    $('#meterInput').value = '';
    $('#memoInput').value = '';
    syncCheckUI();

    openSheet('#checkSheet');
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
  }

  function updateUsage() {
    var c = findCustomer(state.checkCode);
    var prev = c ? meterOf(c) : '';
    var raw = $('#meterInput').value.replace(/[^0-9.]/g, '');
    var badge = $('#usageBadge');
    var hint = $('#usageHint');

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
      hint.textContent = '직전 ' + fmtNum(prev) + ' → ' + fmtNum(raw);
    }
  }

  function saveCheck() {
    if (voice.listening) stopVoice();
    var c = findCustomer(state.checkCode);
    if (!c) return;
    var v = state.check;
    var meterRaw = $('#meterInput').value.replace(/[^0-9.]/g, '');
    var memo = $('#memoInput').value.trim();
    var vessel = buildVessel(v);
    var level = v.level;

    var date = todayISO();
    var prev = meterOf(c);
    var usage = (meterRaw !== '' && prev !== '' && prev != null)
      ? Math.round((Number(meterRaw) - Number(prev)) * 1000) / 1000 : '';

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
    c.lastCheck = date;
    if (meterRaw !== '') c.lastMeter = Number(meterRaw);
    if (vessel) c.vessel = vessel;
    if (level !== null) c.level = level;

    var item = {
      id: 'o' + Date.now() + Math.random().toString(36).slice(2, 7),
      createdAt: new Date().toISOString(),
      status: 'pending',
      payload: { action: 'createCheck', code: String(c.code), name: c.name, date: date, meter: rec.meter, vessel: vessel, level: rec.level, memo: memo }
    };
    state.outbox.push(item);
    save();

    closeSheet('#checkSheet');
    renderChips();
    renderList();
    renderLog();
    renderSettings();

    if (!state.meta.url) {
      toast('폰에 저장했습니다 · 시트는 아직 연결 전', 'warn');
    } else {
      toast('저장했습니다 · 시트로 올리는 중', 'ok');
      flushOutbox();
    }
  }

  /* ------------------------------ 💰 수금 기록 ------------------------------ */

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

  function openCollect(code, plan) {
    var c = findCustomer(code);
    if (!c) return;
    state.collectCode = String(code);
    state.collect = {
      date: (plan && plan.date) || todayISO(),
      method: (plan && plan.method) || '현금',
      memo: (plan && plan.memo) || ''
    };
    $('#collectTitle').textContent = '수금 기록';
    $('#collectSub').textContent = c.name + (c.contactNote ? ' · ' + c.contactNote : '');
    $('#collectDate').value = state.collect.date;
    $('#collectAmount').value = plan && plan.amount ? Number(plan.amount).toLocaleString('ko-KR') : '';
    $('#collectMemo').value = state.collect.memo || '';
    syncCollectUI();
    openSheet('#collectSheet');
  }

  function syncCollectUI() {
    var c = findCustomer(state.collectCode);
    var unpaid = c ? Number(c.unpaid || 0) : 0;
    var amt = collectAmountValue();
    $('#collectUnpaid').textContent = unpaid > 0 ? '미수금 ' + fmtNum(unpaid) + '원' : '미수금 없음';
    var after = unpaid - amt;
    var badge = $('#collectAfter');
    badge.textContent = amt ? (after > 0 ? fmtNum(after) + '원' : after === 0 ? '0원' : '초과 ' + fmtNum(-after) + '원') : '—';
    badge.className = 'usage-badge' + (amt ? (after < 0 ? ' down' : ' up') : '');
    $('#collectHint').textContent = unpaid > 0
      ? (amt ? '미수금 ' + fmtNum(unpaid) + '원에서 ' + fmtNum(amt) + '원을 받습니다' : '‘미수금 전액’을 누르면 ' + fmtNum(unpaid) + '원이 채워집니다')
      : (amt ? '미수금이 없는 곳입니다 · 선수금으로 남습니다' : '이 거래처는 미수금이 없습니다');
    $$('#collectMethods .pill').forEach(function (b) {
      b.setAttribute('aria-pressed', String(!!state.collect && b.getAttribute('data-method') === state.collect.method));
    });
    $$('#collectChips .qchip[data-amt]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(amt > 0 && Number(b.getAttribute('data-amt')) === amt));
    });
    var full = $('#collectFull');
    if (full) full.setAttribute('aria-pressed', String(unpaid > 0 && amt === unpaid));
  }

  function saveCollect() {
    if (voice.listening) stopVoice();
    var c = findCustomer(state.collectCode);
    if (!c) return;
    var amount = collectAmountValue();
    if (!amount) { toast('수금액을 입력해 주세요', 'warn'); $('#collectAmount').focus(); return; }
    var date = $('#collectDate').value || todayISO();
    var method = (state.collect && state.collect.method) || '기타';
    var memo = $('#collectMemo').value.trim();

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

    if (state.meta.url) {
      apiGet('action=customer&code=' + encodeURIComponent(code)).then(function (d) {
        if (!d || !d.ok) return;
        if (d.customer) {
          var i = state.customers.findIndex(function (x) { return String(x.code) === String(code); });
          if (i >= 0) state.customers[i] = d.customer;
          renderDetail(d.customer, d);
          save(); renderList();
        }
      }).catch(function () { /* 오프라인: 폰에 있는 기록만 보여줌 */ });
    }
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
          memo: [x.method, x.memo].filter(String).join(' · '), local: true
        };
      });
    var txAll = (tx || []).concat(localTx).sort(function (a, b) {
      return String(b.date).localeCompare(String(a.date));
    });

    $('#detailTitle').textContent = c.name;
    $('#detailSub').textContent = (c.contactNote ? c.contactNote + ' · ' : '') + (c.address || '주소 없음');

    var html = '';
    html += '<div class="detail-hero">';
    html += '<div class="detail-badges">' +
      '<span class="badge ' + (c.kind === '매달' ? 'monthly' : 'general') + '">' + (c.kind === '매달' ? '매달 거래처' : '일반 거래처') + '</span>' +
      '<span class="due ' + due.cls + '">' + due.text + '</span>' +
      (stopped ? '<span class="badge stopped">거래중지</span>' : '') +
      (c.phone ? '' : '<span class="badge general">연락처 없음</span>') +
      '</div>';
    if (c.address) {
      html += '<div class="detail-addr"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/></svg><span>' + esc(c.address) + '</span></div>';
    }
    html += '<div class="detail-actions">' +
      '<a class="btn" href="' + (c.phone ? 'tel:' + esc(digits(c.phone.split('/')[0])) : '#') + '" ' + (c.phone ? '' : 'aria-disabled="true"') + '>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h3l2 5-2.5 1.5a12 12 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>' +
        esc(c.phone ? c.phone.split(' / ')[0] : '연락처 없음') + '</a>' +
      '<a class="btn" target="_blank" rel="noopener" href="https://map.naver.com/p/search/' + encodeURIComponent(c.name + ' ' + (c.address || '')) + '">네이버지도</a>' +
      '</div>';
    html += '<div class="detail-pair">' +
      '<a class="btn primary" href="inspection/?code=' + encodeURIComponent(c.code) + '">📋 안전점검표 작성</a>' +
      '<button class="btn collect" id="detailCollect" type="button">💰 수금 기록</button>' +
      '</div>';

    html += '<div class="money">' +
      moneyCell('누적 매출', c.sales) +
      moneyCell('누적 수금', c.collected) +
      moneyCell('미수금', c.unpaid, Number(c.unpaid) > 0) +
      '</div>';
    html += '</div>';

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
        var memo = memoText(x.memo, c.name);
        if (memo) sub.push(memo);
        html += '<li><span class="d">' + esc(fmtDateShort(x.date)) + '</span><span class="b">' +
          '<div class="main">' + (x.vessel ? esc(x.vessel) : '용기 기록 없음') +
          (x.meter !== '' && x.meter != null ? ' · <span style="font-variant-numeric:tabular-nums">' + fmtNum(x.meter) + '</span>' : '') + '</div>' +
          (sub.length ? '<div class="sub">' + esc(sub.join(' · ')) + '</div>' : '') + '</span></li>';
      });
      html += '</ul>';
    }
    html += '</div>';

    // 최근 거래
    html += '<div class="block"><div class="block-title">최근 거래 내역 <span class="right">V020 장부</span></div>';
    if (!tx && !localTx.length) {
      html += '<div class="loading-line">' + (state.meta.url ? '불러오는 중…' : '시트를 연결하면 거래 내역이 보입니다') + '</div>';
    } else if (!txAll.length) {
      html += '<div class="loading-line">거래 내역이 없습니다</div>';
    } else {
      html += '<ul class="hist tx-row">';
      txAll.slice(0, 12).forEach(function (t) {
        var amt = Number(t.amount || 0);
        html += '<li><span class="d">' + esc(fmtDateShort(t.date)) + '</span>' +
          '<span class="b"><div class="main">' + esc(t.item || '-') + (t.spec ? ' ' + esc(t.spec) : '') + '</div>' +
          '<div class="sub">' + esc(t.type) + (t.memo ? ' · ' + esc(t.memo) : '') + '</div></span>' +
          '<span class="amt ' + (t.type === '수금' ? 'in' : 'out') + '">' + (t.type === '수금' ? '−' : '') + fmtNum(amt) + '</span></li>';
      });
      html += '</ul>';
    }
    html += '</div>';

    // 정보
    html += '<div class="block"><div class="block-title">거래처 정보</div><div class="info-list">';
    if (c.phone) html += row('연락처', c.phone);
    if (c.contactNote) html += row('용도 · 담당', c.contactNote);
    if (c.rawName) html += row('장부 원문', c.rawName);
    html += row('최근 검침', (c.lastReadingDate ? fmtDateKo(c.lastReadingDate) : '—') + (c.lastReading !== '' && c.lastReading != null ? ' · ' + fmtNum(c.lastReading) : ''));
    html += row('최근 체크', c.lastCheck ? fmtDateKo(c.lastCheck) : '—');
    if (c.note) html += row('비고', c.note);
    html += row('거래처코드', c.code);
    html += '</div></div>';

    $('#detailBody').innerHTML = html;
    var dcol = $('#detailCollect');
    if (dcol) dcol.onclick = function () { openCollect(c.code); };
    $('#detailCheck').onclick = function () { closeSheet('#detailSheet'); setTimeout(function () { openCheck(c.code); }, 180); };
    $('#detailTel').onclick = function () {
      if (!c.phone) return toast('연락처가 없습니다', 'warn');
      location.href = 'tel:' + digits(c.phone.split('/')[0]);
    };
  }

  function row(k, v) {
    return '<div class="row"><span class="k">' + esc(k) + '</span><span class="v">' + esc(v) + '</span></div>';
  }

  function moneyCell(k, v, red) {
    return '<div class="m"><div class="k">' + esc(k) + '</div>' +
      '<div class="v' + (red ? ' red' : '') + '">' + fmtMoney(v) +
      '<small>' + fmtNum(v) + '원</small></div></div>';
  }

  /* ------------------------------ 기록 탭 ------------------------------ */

  function renderLog() {
    var today = todayISO();
    var thisMonth = today.slice(0, 7);
    $('#statToday').textContent = state.checks.filter(function (c) { return c.date === today; }).length;
    $('#statMonth').textContent = state.checks.filter(function (c) { return String(c.date).slice(0, 7) === thisMonth; }).length;
    var collectedToday = state.collections.filter(function (x) { return x.date === today; })
      .reduce(function (s, x) { return s + Number(x.amount || 0); }, 0);
    $('#statCollect').textContent = fmtMoney(collectedToday);
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; }).length;
    $('#statPending').textContent = pending;
    var bubble = $('#navBubble');
    bubble.textContent = pending;
    bubble.classList.toggle('hidden', pending === 0);

    var html = '';

    if (pending) {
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

    var cols = state.collections.slice(0, 30);
    if (cols.length) {
      html += '<div class="day-group"><div class="day-label"><span>수금 기록</span><span class="line"></span><span>' + cols.length + '건</span></div>';
      cols.forEach(function (x) {
        html += '<div class="log-item" data-code="' + esc(x.code) + '">' +
          '<div class="log-dot money">₩</div>' +
          '<div class="log-body">' +
            '<div class="log-name">' + esc(x.name || '') + '</div>' +
            '<div class="log-line">' + esc(fmtDateShort(x.date)) + ' · ' + esc(x.method || '기타') + (x.memo ? ' · ' + esc(x.memo) : '') + '</div>' +
          '</div>' +
          '<span class="amt-tag">' + fmtNum(x.amount) + '원</span>' +
        '</div>';
      });
      html += '</div>';
    }

    var groups = {};
    state.checks.slice(0, 120).forEach(function (c) {
      var d = c.date || '';
      if (!groups[d]) groups[d] = [];
      groups[d].push(c);
    });
    var dates = Object.keys(groups).sort().reverse();

    if (!dates.length) {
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
            (memo ? '<div class="log-memo">' + esc(memo) + '</div>' : '') +
          '</div>' +
          (isPending ? '<span class="state-tag">대기</span>' : '<span class="state-tag done">저장됨</span>') +
        '</div>';
      });
      html += '</div>';
    });

    $('#logList').innerHTML = html;
    $('#logSub').textContent = '체크 ' + state.checks.length + '건 · 수금 ' + state.collections.length + '건 · 최근 순';
  }

  /* ------------------------------ 설정 ------------------------------ */

  function renderSettings() {
    $('#scriptUrl').value = state.meta.url || '';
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
    if (!text && mode === 'on' && pending) label = '대기 ' + pending + '건';
    $('#syncText').textContent = label;
  }

  /* ------------------------------ 통신 ------------------------------ */

  function apiUrl(query) {
    var base = (state.meta.url || '').trim();
    if (!base) throw new Error('시트 주소가 없습니다');
    return base + (base.indexOf('?') >= 0 ? '&' : '?') + query;
  }

  function apiGet(query) {
    var url = apiUrl(query);
    return fetch(url, { method: 'GET', redirect: 'follow', cache: 'no-store' })
      .then(function (res) { return res.text(); })
      .then(function (t) { return JSON.parse(t); })
      .catch(function () { return jsonp(url); });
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

  function apiPost(payload) {
    var url = state.meta.url.trim();
    return fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload)
    }).then(function (res) { return res.text(); })
      .then(function (t) { return JSON.parse(t); })
      .catch(function () {
        return fetch(url, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(payload)
        }).then(function () { return { ok: true, unconfirmed: true }; });
      });
  }

  function flushOutbox() {
    if (!state.meta.url) return Promise.resolve();
    var pending = state.outbox.filter(function (o) { return o.status === 'pending'; });
    if (!pending.length) return Promise.resolve();

    var chain = Promise.resolve();
    var sent = 0, failed = 0, firstError = '';
    pending.forEach(function (o) {
      chain = chain.then(function () {
        return apiPost(o.payload).then(function (r) {
          if (r && r.ok) {
            o.status = r.unconfirmed ? 'sent' : 'done';
            sent++;
            if (r.customer) {
              var i = state.customers.findIndex(function (x) { return String(x.code) === String(o.payload.code); });
              if (i >= 0) state.customers[i] = r.customer;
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
    return apiGet('action=bootstrap&limit=400').then(function (d) {
      if (!d || !d.ok) throw new Error((d && d.error) || '시트 응답 오류');
      state.customers = visibleCustomers(d.customers || []);
      state.checks = (d.checks || []).concat(keepLocalOnly());
      state.meta.lastSync = new Date().toISOString();
      save();
      renderChips(); renderList(); renderLog(); renderSettings();
      setSync('on');
      if (!opts.silent) toast('시트와 동기화했습니다 · 거래처 ' + state.customers.length + '곳', 'ok');
      return flushOutbox();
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
        renderChips(); renderList(); renderLog(); renderSettings();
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
      lastCheck: c.lastCheck || c['최근체크일'] || '',
      lastMeter: pick(c.lastMeter, c['최근계량기']),
      vessel: c.vessel || c['용기상태(○사용중·●사용전)'] || '',
      lastReadingDate: c.lastReadingDate || c['최근검침일(V020)'] || '',
      lastReading: pick(c.lastReading, c['최근검침(V020)']),
      sales: numOr0(pick(c.sales, c['누적매출'])),
      collected: numOr0(pick(c.collected, c['누적수금'])),
      unpaid: numOr0(pick(c.unpaid, c['미수금'])),
      note: c.note || c['비고'] || '',
      contactNote: c.contactNote || c['연락처표시'] || '',
      rawName: c.rawName || c['연락처 원본명'] || '',
      kind: c.kind || c['구분'] || '',
      level: pick(c.level, c['최근잔량'])
    };
  }

  function normalizeCheck(c) {
    return {
      date: c.date || c['일자'] || '',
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

  function openSheet(sel) {
    $('#scrim').classList.add('open');
    $(sel).classList.add('open');
    document.body.style.overflow = 'hidden';
    if (sel === '#checkSheet' || sel === '#collectSheet') placeVoicePanel();
    var el = $(sel).querySelector('button, a, input');
    if (el) setTimeout(function () { try { el.focus({ preventScroll: true }); } catch (e) {} }, 200);
  }

  function closeSheet(sel) {
    $(sel).classList.remove('open');
    if (!$('.sheet.open')) {
      $('#scrim').classList.remove('open');
      document.body.style.overflow = '';
    }
    if (sel === '#checkSheet' || sel === '#collectSheet') placeVoicePanel();
  }

  function closeAllSheets() {
    $$('.sheet').forEach(function (s) { s.classList.remove('open'); });
    $('#scrim').classList.remove('open');
    document.body.style.overflow = '';
    placeVoicePanel();
  }

  /* ------------------------------ 토스트 ------------------------------ */

  var toastTimer = null;
  function toast(msg, kind) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show ' + (kind || '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = 'toast ' + (kind || ''); }, 2600);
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
    if (tab === 'log') renderLog();
    if (tab === 'settings') renderSettings();
  }

  /* =====================================================================
     🎤 말로 체크 — 말한 문장에서 거래처·계량기·용기·메모를 뽑아 체크 시트에 채운다
     · window.SpeechRecognition / webkitSpeechRecognition (ko-KR)
     · parseVoiceCheck(문장, 거래처목록) → 채울 값 (헤드리스 점검용으로 노출)
     ===================================================================== */
  var SINO = { '영': 0, '공': 0, '일': 1, '이': 2, '삼': 3, '사': 4, '오': 5, '육': 6, '칠': 7, '팔': 8, '구': 9 };
  var NATIVE = {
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

  function normalizeSpeech(raw) {
    var t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // 소수: "1 점 6" → 1.6
    t = t.replace(/([0-9]+|[영공일이삼사오육칠팔구십]+)\s*(?:점|쩜)\s*([0-9]+|[영공일이삼사오육칠팔구십]+)/g,
      function (m, a, b) {
        var x = /^[0-9]+$/.test(a) ? a : koNumeral(a);
        var y = /^[0-9]+$/.test(b) ? b : koNumeral(b);
        if (x === null || y === null) return m;
        return x + '.' + y;
      });
    // 붙여 쓴 고유수사 + 단위: "한개", "두구"
    t = t.replace(/(하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉|열)(?=(?:개|구|미터|메터|kg|킬로|키로)(?![가-힣]))/g,
      function (m) { return String(NATIVE[m]); });
    // 띄어 쓴 수사
    t = t.split(' ').map(function (w) {
      var m = w.match(/^([영공일이삼사오육칠팔구십백]+)([,.;:!?~]*)$/);
      if (m) { return String(koNumeral(m[1])) + m[2]; }
      var m2 = w.match(/^([가-힣]+)([,.;:!?~]*)$/);
      if (m2 && NATIVE[m2[1]]) return String(NATIVE[m2[1]]) + m2[2];
      return w;
    }).join(' ');
    // 숫자 쉼표
    t = t.replace(/(\d),(\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1$2');
    // "사용중입니다" → "사용중"
    t = t.replace(/(사용\s*중|사용중|사용\s*전|사용전)\s*(?:입니다|이에요|예요|이요|이고|이며|이구요)/g, '$1 ');
    return t;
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

  /* 거래처 이름 부분/유사 일치. 비슷한 곳이 둘 이상이면 고르지 않고 알린다. */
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
    if (scored[0].score >= 100) { res.best = scored[0].c; return res; }
    if (scored.length > 1 && scored[0].score - scored[1].score < 0.05) {
      res.ties = scored.filter(function (x) { return scored[0].score - x.score < 0.05; })
        .map(function (x) { return x.c; });
      return res;
    }
    res.best = scored[0].c;
    return res;
  }

  var MEMO_MAX = 60;
  function uniqJoin(arr) {
    var out = [];
    arr.forEach(function (s) {
      s = String(s || '').trim();
      if (!s) return;
      if (out.indexOf(s) < 0) out.push(s);
    });
    return out.join(', ').slice(0, MEMO_MAX);
  }

  /**
   * 말한 문장 → 체크 시트에 채울 값
   * 예: "서원초등학교 계량기 18667 왼쪽 두 개 사용 중 오른쪽 두 개 사용 전"
   *     "심응식 5400 다 비었음" / "복지골식당 계량기 1234"
   */
  function parseVoiceCheck(rawText, customers) {
    var t = normalizeSpeech(rawText);
    var plan = {
      text: String(rawText || ''), customer: null, customerTies: [], meter: '',
      left: null, right: null, size: '', level: null, memo: '', blocked: ''
    };
    if (!t) return plan;

    var cm = matchCustomer(t, customers);
    plan.customer = cm.best;
    plan.customerTies = cm.ties;

    // 규격(50kg) — 계량기 숫자로 오인하지 않게 먼저 덜어 낸다
    var sizeM = t.match(/(20|30|50|100)\s*(?:kg|킬로|키로|킬로그램)/);
    if (sizeM) plan.size = sizeM[1];
    var core = t.replace(/(20|30|50|100)\s*(?:kg|킬로|키로|킬로그램)/g, ' ');

    // 계량기 숫자: "계량기 18667" 또는 문장 안의 네 자리 이상 숫자
    var mm = core.match(/계량기\s*(?:는|은|이|가|숫자|지침|값|눈금|기록|기)?\s*([0-9]{3,7})/) ||
      core.match(/(?:^|\s)([0-9]{4,7})(?=\s|$)/);
    if (mm) plan.meter = mm[1];

    // 용기 상태: 왼쪽/오른쪽
    var reSide = /(왼쪽|좌측|왼편|오른쪽|우측|오른편)\s*(?:에는|에|은|는|이|가|쪽|편|의)?\s*(?:(\d{1,2})\s*개\s*(?:씩|가|이|는|를|의)?\s*)?(사용\s*중|사용중|쓰는\s*중|쓰고\s*있|사용\s*전|사용전|안\s*씀|안\s*쓴|새\s*것|새거)/g;
    var sm;
    while ((sm = reSide.exec(core))) {
      var side = /^(왼|좌)/.test(sm[1]) ? 'left' : 'right';
      var on = /사용\s*중|사용중|쓰는\s*중|쓰고\s*있/.test(sm[3]);
      plan[side] = { state: on ? 'O' : 'X', count: sm[2] ? Number(sm[2]) : null };
    }

    // 양쪽 모두
    var reBoth = /(양쪽|양측|둘\s*다|두\s*쪽|모두|전부)\s*(?:에는|에|은|는|이|가)?\s*(?:(\d{1,2})\s*개\s*(?:씩)?\s*)?(사용\s*중|사용중|사용\s*전|사용전|새\s*것|안\s*씀)/;
    var bm = core.match(reBoth);
    if (bm) {
      var st = /사용\s*중|사용중/.test(bm[3]) ? 'O' : 'X';
      var cnt = bm[2] ? Number(bm[2]) : null;
      plan.left = { state: st, count: cnt };
      plan.right = { state: st, count: cnt };
    }

    // 잔량
    var lv = core.match(/(\d{1,3})\s*(?:%|프로|퍼센트)/);
    if (lv) plan.level = Math.max(0, Math.min(100, Number(lv[1])));
    else if (/(가득|만땅|꽉\s*찼|다\s*찼|다\s*찬|다\s*차|100\s*프로)/.test(core)) plan.level = 100;
    else if (/(반\s*(?:정도|통|쯤))/.test(core)) plan.level = 50;
    else if (/(다\s*비었|다\s*떨어|바닥|다\s*썼|다\s*씀|비어\s*있|빈\s*통|빈통)/.test(core)) plan.level = 0;

    // 메모
    var parts = [];
    var memoM = core.match(/메모\s*(?:는|에|좀|:)?\s*(.+)$/);
    if (memoM) parts.push(memoM[1].replace(/^[\s,.:]+/, '').replace(/\s*(?:입니다|이에요|예요|이요)$/, '').trim());
    if (/(가스통|통)\s*(교체|바꿈|바꿔|갈이)|교체\s*(했|해|함)/.test(core)) parts.push('가스통 교체');
    if (/(부재중|안\s*계심|없었|못\s*만났)/.test(core)) parts.push('부재중');
    if (/연락처\s*(변경|바뀜|수정)/.test(core)) parts.push('연락처 변경');
    if (/검침만/.test(core)) parts.push('검침만');
    if (plan.level === 0 && /(다\s*비었|비어\s*있|빈\s*통|빈통)/.test(core)) parts.push('다 비었음');
    plan.memo = uniqJoin(parts);

    return plan;
  }

  /* ── 💰 수금 말 알아듣기 ──────────────────────────────────────── */

  /** "50만 원" "150만원" "24,090원" "이십사만 원" "삼십만" → 숫자(원) */
  function parseKrw(raw) {
    var t = normalizeSpeech(raw);
    var total = 0, hit = false;
    // 고유수사 + 만/천 (이십사만, 삼십만, 오천)
    t = t.replace(/([영공일이삼사오육칠팔구십백]+)\s*(만|천)\s*(원)?/g, function (m, num, unit) {
      var v = koNumeral(num);
      if (v === null) return m;
      total += v * (unit === '만' ? 10000 : 1000);
      hit = true;
      return ' ';
    });
    // 숫자 + 만/천 (50만 원, 150만원, 3천원)
    t = t.replace(/(\d[\d,]*)\s*(만|천)\s*(원)?/g, function (m, num, unit) {
      total += Number(String(num).replace(/,/g, '')) * (unit === '만' ? 10000 : 1000);
      hit = true;
      return ' ';
    });
    // 남은 숫자 (24,090원 / 24090)
    var m2 = t.match(/(\d[\d,]{3,})\s*(원)?/);
    if (m2) { total += Number(m2[1].replace(/,/g, '')); hit = true; }
    else {
      var m3 = t.match(/(\d{1,3})\s*원/);
      if (m3) { total += Number(m3[1]); hit = true; }
    }
    return hit && total > 0 ? total : 0;
  }

  /** "오늘" "어제" "12월 2일" "3일" → 2026-12-03 */
  function parseVoiceDate(t) {
    var now = new Date(); now.setHours(0, 0, 0, 0);
    function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function shift(n, label) { return { date: iso(new Date(now.getTime() - n * 86400000)), label: label }; }
    if (/그저께|그제|그끄제/.test(t)) return shift(2, '그제');
    if (/어제|어저께/.test(t)) return shift(1, '어제');
    if (/오늘|금일/.test(t)) return { date: iso(now), label: '오늘' };

    var mo = 0, dy = 0;
    var m = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (m) { mo = Number(m[1]); dy = Number(m[2]); }
    else {
      var m2 = t.match(/(?:^|\s)(\d{1,2})\s*[\/\.]\s*(\d{1,2})(?=\s|$)/);
      if (m2) { mo = Number(m2[1]); dy = Number(m2[2]); }
      else {
        var m3 = t.match(/(\d{1,2})\s*일/);
        if (m3) { mo = now.getMonth() + 1; dy = Number(m3[1]); }
      }
    }
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      var y = now.getFullYear();
      var cand = new Date(y, mo - 1, dy);
      if (cand.getTime() - now.getTime() > 30 * 86400000) cand = new Date(y - 1, mo - 1, dy);
      return { date: iso(cand), label: mo + '월 ' + dy + '일' };
    }
    return { date: iso(now), label: '오늘' };
  }

  /**
   * 말한 문장 → 수금 기록
   * 예: "복지골식당 오늘 50만 원 계좌이체 수금" / "원명욱 12월 2일 24090원 현금 입금"
   */
  function parseVoiceCollection(rawText, customers) {
    var t = normalizeSpeech(rawText);
    var plan = {
      mode: false, text: String(rawText || ''), customer: null, customerTies: [],
      date: '', dateLabel: '', amount: 0, method: '', memo: ''
    };
    if (!t) return plan;

    var strong = /수금|입금|받았|받아|수령|정산|거뒀|거둠/.test(t);
    var methodWord = /계좌|이체|송금|통장|현금|카드/.test(t);
    var moneyWord = /(\d|만|천|백)\s*원/.test(t);
    var checkWord = /계량기|용기|사용중|사용전|잔량|교체|빈통/.test(t);
    var amount = parseKrw(t);

    var isCollect = strong || (amount > 0 && (methodWord || moneyWord));
    if (!isCollect) return plan;
    if (checkWord && !strong) return plan;   // 계량기·용기 이야기는 체크 기록으로

    plan.mode = true;
    plan.amount = amount;
    var dm = parseVoiceDate(t);
    plan.date = dm.date;
    plan.dateLabel = dm.label;

    if (/계좌|이체|송금|통장|뱅킹|온라인/.test(t)) plan.method = '계좌이체';
    else if (/현금/.test(t)) plan.method = '현금';
    else if (/카드/.test(t)) plan.method = '카드';

    var mm = t.match(/메모\s*(?:는|에|좀|:)?\s*(.+)$/);
    if (mm) plan.memo = mm[1].replace(/^[\s,.:]+/, '').replace(/\s*(?:입니다|이에요|예요|이요)$/, '').trim();

    var cm = matchCustomer(t, customers);
    plan.customer = cm.best;
    plan.customerTies = cm.ties;
    return plan;
  }

  function planTagsCol(plan) {
    var tags = [{ t: '💰 수금 기록', k: '' }];
    if (plan.customer) tags.push({ t: '거래처 ' + plan.customer.name, k: '' });
    else if (plan.customerTies && plan.customerTies.length) {
      tags.push({ t: '거래처 확인 필요: ' + plan.customerTies.slice(0, 3).map(function (c) { return c.name; }).join(' / '), k: 'warn' });
    } else tags.push({ t: '거래처를 찾지 못했습니다', k: 'warn' });
    if (plan.date) tags.push({ t: '수금일 ' + plan.date, k: '' });
    if (plan.amount) tags.push({ t: '수금액 ' + fmtNum(plan.amount) + '원', k: '' });
    else tags.push({ t: '금액을 말해 주세요 (예: 50만 원)', k: 'warn' });
    if (plan.method) tags.push({ t: plan.method, k: '' });
    if (plan.memo) tags.push({ t: '메모: ' + plan.memo, k: '' });
    return tags;
  }

  function applyCollectionPlan(plan) {
    if (!plan || !plan.customer) return 0;
    var open = $('#collectSheet').classList.contains('open');
    var same = String(state.collectCode) === String(plan.customer.code);
    if (!open || !same) {
      openCollect(plan.customer.code, plan);
      placeVoicePanel();
      return 1;
    }
    if (plan.date) { $('#collectDate').value = plan.date; state.collect.date = plan.date; }
    if (plan.amount) $('#collectAmount').value = Number(plan.amount).toLocaleString('ko-KR');
    if (plan.method) state.collect.method = plan.method;
    if (plan.memo) $('#collectMemo').value = plan.memo;
    syncCollectUI();
    return 1;
  }

  function renderVoiceLogCol(plan) {
    var box = $('#voiceLog');
    if (!box) return;
    box.innerHTML = planTagsCol(plan).map(function (x) {
      return '<span class="tag ' + (x.k || '') + '">' + esc(x.t) + '</span>';
    }).join('');
  }

  /** 말한 문장을 수금/체크 중 어느 쪽으로 처리할지 정한다 */
  function routeVoice(text) {
    voice.colPlan = null;
    var col = parseVoiceCollection(text, state.customers);
    if (col.mode) {
      voice.colPlan = col;
      applyCollectionPlan(col);
      renderVoiceLogCol(col);
      return 'collect';
    }
    var plan = parseVoiceCheck(text, state.customers);
    voice.plan = plan;
    applyCheckPlan(plan);
    renderVoiceLog(plan);
    return 'check';
  }

  /* ── 채운 값 미리보기 태그 ── */
  function vesselTag(side, label) {
    if (!side) return '';
    var n = side.count == null ? '' : side.count + '개 ';
    return label + ' ' + n + (side.state === 'O' ? '사용중' : '사용전');
  }

  function planTags(plan) {
    var tags = [];
    if (plan.customer) tags.push({ t: '거래처 ' + plan.customer.name, k: '' });
    if (plan.customerTies && plan.customerTies.length) {
      tags.push({ t: '거래처 확인 필요: ' + plan.customerTies.slice(0, 3).map(function (c) { return c.name; }).join(' / '), k: 'warn' });
    }
    if (plan.meter) tags.push({ t: '계량기 ' + fmtNum(plan.meter), k: '' });
    if (plan.left) tags.push({ t: vesselTag(plan.left, '좌측'), k: '' });
    if (plan.right) tags.push({ t: vesselTag(plan.right, '우측'), k: '' });
    if (plan.size) tags.push({ t: plan.size + 'kg', k: '' });
    if (plan.level !== null && plan.level !== undefined) tags.push({ t: '잔량 ' + plan.level + '%', k: plan.level === 0 ? 'bad' : '' });
    if (plan.memo) tags.push({ t: '메모: ' + plan.memo, k: '' });
    if (plan.blocked) tags.push({ t: plan.blocked + '로 바꾸려면 시트를 닫고 다시 말해 주세요', k: 'warn' });
    return tags;
  }

  function applyCheckPlan(plan) {
    var touched = 0;
    plan.blocked = '';
    if (plan.customer) {
      var sheetOpen = $('#checkSheet').classList.contains('open');
      var same = String(state.checkCode) === String(plan.customer.code);
      if (!same || !sheetOpen) {
        var typing = $('#meterInput').value.trim() !== '' || $('#memoInput').value.trim() !== '';
        if (sheetOpen && !same && typing) {
          // 쓰던 체크를 말로 덮어쓰지 않는다
          plan.blocked = plan.customer.name;
          return touched;
        }
        openCheck(plan.customer.code);
        placeVoicePanel();
        touched++;
      }
    }
    if (!$('#checkSheet').classList.contains('open')) return touched;

    var v = state.check;
    if (plan.meter) { $('#meterInput').value = plan.meter; touched++; }
    if (plan.left) { v.left.state = plan.left.state; if (plan.left.count != null) v.left.count = plan.left.count; touched++; }
    if (plan.right) { v.right.state = plan.right.state; if (plan.right.count != null) v.right.count = plan.right.count; touched++; }
    if (plan.size) { v.size = plan.size; touched++; }
    if (plan.level !== null && plan.level !== undefined) { v.level = plan.level; touched++; }
    if (plan.memo) {
      var base = voice.baseSet ? voice.baseMemo : $('#memoInput').value.trim();
      $('#memoInput').value = base ? base + ', ' + plan.memo : plan.memo;
      touched++;
    }
    if (touched) syncCheckUI();
    return touched;
  }

  /* ── 음성 인식 세션 ───────────────────────────────────────────── */
  var voice = {
    rec: null, listening: false, supported: false, finalText: '', plan: null, colPlan: null,
    baseSet: false, baseMemo: '', restarts: 0
  };

  function voiceCtor() { return window.SpeechRecognition || window.webkitSpeechRecognition; }

  function setMicState(on) {
    ['btnMic', 'checkMic', 'collectMic'].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var s = $('#micState');
    if (s) s.textContent = on ? '듣는 중 · 다시 누르면 멈춥니다' : '거래처·계량기·용기를 말로 채웁니다';
  }

  function placeVoicePanel() {
    var p = $('#voicePanel');
    if (!p) return;
    var sheet = $('#collectSheet').classList.contains('open') ? $('#collectSheet') : $('#checkSheet');
    if (sheet.classList.contains('open')) {
      p.classList.add('inline');
      var body = sheet.querySelector('.sheet-body');
      if (body && p.parentNode !== body) body.insertBefore(p, body.firstChild);
    } else {
      p.classList.remove('inline');
      if (p.parentNode !== document.body) document.body.appendChild(p);
    }
  }

  function voicePanel(open) {
    var p = $('#voicePanel');
    if (!p) return;
    if (open) { placeVoicePanel(); p.hidden = false; document.body.classList.add('voice-on'); }
    else { p.hidden = true; document.body.classList.remove('voice-on'); }
  }

  function renderVoiceLog(plan) {
    var box = $('#voiceLog');
    if (!box) return;
    var tags = plan ? planTags(plan) : [];
    if (!tags.length) {
      box.innerHTML = '<span class="none">아직 알아들은 항목이 없습니다. 예: “복지골식당 계량기 1234”</span>';
      return;
    }
    box.innerHTML = tags.map(function (x) {
      return '<span class="tag ' + (x.k || '') + '">' + esc(x.t) + '</span>';
    }).join('');
  }

  function voiceIdleUI() {
    var dot = $('#vdot');
    if (dot) dot.classList.add('idle');
    $('#voiceTitle').textContent = '음성 입력 완료';
    $('#voiceHint').textContent = '채운 내용을 확인하세요';
    $('#voiceStop').hidden = true;
    $('#voiceAgain').hidden = false;
    $('#voiceOk').hidden = false;
  }

  function startVoice() {
    var Ctor = voiceCtor();
    if (!Ctor) {
      toast('이 브라우저는 음성 입력을 지원하지 않습니다 · 크롬에서 열어 주세요', 'warn');
      return;
    }
    if (voice.listening) return;
    voice.finalText = '';
    voice.plan = null;
    voice.colPlan = null;
    voice.restarts = 0;
    voice.baseSet = true;
    voice.baseMemo = $('#memoInput').value.trim();

    voicePanel(true);
    $('#voiceLive').textContent = '말씀해 주세요…';
    $('#voiceLog').innerHTML = '';
    $('#vdot').classList.remove('idle');
    $('#voiceTitle').textContent = '듣고 있습니다';
    $('#voiceHint').textContent = '다시 누르면 멈춥니다';
    $('#voiceTip').textContent = '예: “서원초등학교 계량기 18667 왼쪽 두 개 사용 중” · “복지골식당 오늘 50만 원 계좌이체 수금”';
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
      if (heard) {
        $('#voiceLive').innerHTML = '<span class="said">' + esc(heard.slice(-140)) + '</span>';
      }
      if (voice.finalText) routeVoice(voice.finalText);
    };

    rec.onerror = function (ev) {
      var err = (ev && ev.error) || '';
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI();
        $('#voiceLive').textContent = '마이크 사용이 허용되지 않았습니다. 주소창 옆 자물쇠(또는 ⋮) → 사이트 설정에서 마이크를 허용한 뒤 “다시 말하기”를 눌러 주세요.';
        $('#voiceLive').style.color = '#ffb4ad';
      } else if (err === 'audio-capture') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI();
        $('#voiceLive').textContent = '마이크를 찾지 못했습니다. 폰 설정에서 마이크 권한을 확인해 주세요.';
        $('#voiceLive').style.color = '#ffb4ad';
      } else if (err === 'network') {
        voice.listening = false;
        setMicState(false);
        voiceIdleUI();
        $('#voiceLive').textContent = '음성 인식 서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.';
        $('#voiceLive').style.color = '#ffb4ad';
      } else if (err === 'no-speech' && voice.listening) {
        $('#voiceLive').textContent = '아직 말소리가 들리지 않습니다. 마이크 가까이에서 다시 말씀해 주세요.';
      }
    };

    rec.onend = function () {
      if (!voice.listening) return;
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
      voiceIdleUI();
      $('#voiceLive').textContent = '음성 입력을 시작하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
    }
  }

  function stopVoice() {
    voice.listening = false;
    setMicState(false);
    if (voice.rec) { try { voice.rec.stop(); } catch (e) {} }
    voiceIdleUI();
    $('#voiceLive').style.color = '';
    if (voice.finalText) {
      var kind = routeVoice(voice.finalText);
      var n = kind === 'collect' ? planTagsCol(voice.colPlan || {}).length : planTags(voice.plan || {}).length;
      $('#voiceLive').innerHTML = '<span class="said">들은 말: ' + esc(voice.finalText.slice(-140)) + '</span>';
      $('#voiceHint').textContent = n ? n + '개 항목 채움' : '채운 항목 없음';
      $('#voiceTip').textContent = kind === 'collect'
        ? '거래처·날짜·금액을 확인하고 저장을 누르세요.'
        : ($('#checkSheet').classList.contains('open')
          ? '저장을 누르면 이 내용으로 기록됩니다. 틀린 칸은 직접 고치세요.'
          : '거래처를 찾지 못했습니다면 이름을 또렷하게 다시 말해 주세요.');
      if (n) toast(kind === 'collect' ? '수금 기록을 채웠습니다 · 확인 후 저장' : '말로 채웠습니다 · 저장을 누르세요', 'ok');
    } else {
      $('#voiceLive').textContent = '들은 말이 없습니다.';
      $('#voiceLog').innerHTML = '<span class="none">마이크 가까이에서 또렷하게 말씀해 주세요.</span>';
    }
  }

  function closeVoice() {
    if (voice.listening) stopVoice();
    voicePanel(false);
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
        toast('이 브라우저는 음성 입력을 지원하지 않습니다 · 크롬(안드로이드)에서 열어 주세요', 'warn');
      });
      return;
    }
    btn.addEventListener('click', function () {
      if (voice.listening) stopVoice(); else startVoice();
    });
    ['checkMic', 'collectMic'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('click', function () {
        if (voice.listening) stopVoice(); else startVoice();
      });
    });
    $('#voiceStop').addEventListener('click', stopVoice);
    $('#voiceClose').addEventListener('click', closeVoice);
    $('#voiceOk').addEventListener('click', closeVoice);
    $('#voiceAgain').addEventListener('click', startVoice);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#voicePanel').hidden) closeVoice();
    });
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
      if (e.key === 'Enter') { search.blur(); }
      if (e.key === 'Escape') { search.value = ''; state.q = ''; $('#searchClear').classList.remove('show'); renderList(); }
    });
    $('#searchClear').addEventListener('click', function () {
      search.value = ''; state.q = ''; state.shown = PAGE;
      $('#searchClear').classList.remove('show');
      renderList(); search.focus();
    });

    // 필터
    $('#chips').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      state.filter = b.getAttribute('data-filter');
      state.shown = PAGE;
      renderChips(); renderList();
      window.scrollTo({ top: 0, behavior: 'smooth' });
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
      var act = e.target.closest('[data-act]');
      if (act) {
        var a = act.getAttribute('data-act');
        if (a === 'clear-search') { e.preventDefault(); $('#searchClear').click(); return; }
        if (a === 'go-settings') { e.preventDefault(); switchTab('settings'); return; }
      }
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
    $('#checkSave').addEventListener('click', saveCheck);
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

    $('#meterInput').addEventListener('input', updateUsage);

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

    // 기록 탭에서 항목 누르면 상세
    $('#logList').addEventListener('click', function (e) {
      var item = e.target.closest('.log-item');
      if (item && item.getAttribute('data-code')) openDetail(item.getAttribute('data-code'));
    });

    // 설정
    $('#btnSaveUrl').addEventListener('click', function () {
      var url = $('#scriptUrl').value.trim();
      if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/.test(url)) {
        if (!url.startsWith('https://')) return toast('https://script.google.com/... 주소를 붙여넣어 주세요', 'warn');
      }
      state.meta.url = url;
      save(); renderSettings();
      toast(url ? '주소를 저장했습니다' : '주소를 지웠습니다', 'ok');
      if (url) {
        apiGet('action=ping').then(function (d) {
          if (d && d.ok) {
            toast('연결 확인됨 · ' + (d.sheet || '시트'), 'ok');
            sync({ silent: true });
          } else {
            toast('응답이 이상합니다: ' + ((d && d.error) || '알 수 없음'), 'warn');
          }
        }).catch(function () { toast('연결할 수 없습니다 · 배포 권한(모든 사용자)을 확인하세요', 'err'); });
      }
    });

    $('#btnTest').addEventListener('click', function () {
      var url = $('#scriptUrl').value.trim();
      if (!url) return toast('웹 앱 주소를 먼저 붙여넣어 주세요', 'warn');
      var prev = state.meta.url;
      state.meta.url = url;
      toast('연결 확인 중…');
      apiGet('action=ping').then(function (d) {
        if (d && d.ok) {
          toast('연결됨 · ' + (d.sheet || '시트') + ' (v' + (d.version || '?') + ')', 'ok');
        } else {
          toast('응답 오류: ' + ((d && d.error) || '알 수 없음'), 'err');
        }
      }).catch(function () {
        state.meta.url = prev;
        toast('연결할 수 없습니다 · [모든 사용자] 배포인지 확인하세요', 'err');
      });
    });

    $('#btnSyncNow').addEventListener('click', function () { sync(); });

    $('#btnExportJson').addEventListener('click', exportJSON);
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
      state.customers = []; state.checks = []; state.outbox = [];
      state.meta = { url: state.meta.url, lastSync: '', sort: 'due', sample: false };
      save();
      renderChips(); renderList(); renderLog(); renderSettings();
      toast('폰의 데이터를 비웠습니다', 'ok');
    });

    $('#btnCopyCode').addEventListener('click', copyCode);

    // 뒤로가기/ESC
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeAllSheets();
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
    initVoice();
    renderChips();
    renderList();
    renderLog();
    renderSettings();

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
  window.__swgas = { state: state, sync: sync, render: function () { renderChips(); renderList(); renderLog(); renderSettings(); } };
  window.__swgasVoice = {
    parseVoiceCheck: parseVoiceCheck, applyCheckPlan: applyCheckPlan, planTags: planTags,
    parseVoiceCollection: parseVoiceCollection, applyCollectionPlan: applyCollectionPlan,
    planTagsCol: planTagsCol, routeVoice: routeVoice, voice: voice
  };
})();
