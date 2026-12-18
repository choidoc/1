/* 서원가스 현장체크 PRO 2.0.0
 * Local-first prototype: IndexedDB + PWA offline shell.
 * No Google Sheets endpoint is called by this version.
 */
(function () {
  'use strict';

  const DB_NAME = 'seowongas-testapp-pro-db';
  const DB_VERSION = 1;
  const STORE = 'appState';
  const LOW_FACTOR = 0.4810;
  const SEMI_FACTOR = 0.3978;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const freshState = () => ({
    version: 2,
    customers: [],
    checks: [],
    collections: [],
    sales: [],
    legacyPendingCount: 0,
    updatedAt: null,
    settings: { currency: 'KRW', lastBackupAt: null }
  });

  let state = freshState();
  let db = null;
  let selectedCode = null;
  let editingCode = null;
  let toastTimer = null;
  let vesselStatus = { left: '사용중', right: '사용중' };

  function id() {
    if (window.crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'sg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('이 브라우저는 안전한 로컬 저장소를 지원하지 않습니다. Chrome 최신 버전을 사용해 주세요.'));
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('저장소를 열지 못했습니다.'));
      request.onblocked = () => reject(new Error('다른 탭에서 데이터베이스를 사용 중입니다. 다른 서원가스 탭을 닫고 다시 열어 주세요.'));
    });
  }
  function dbRead() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get('main');
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error || new Error('저장 데이터를 읽지 못했습니다.'));
    });
  }
  function dbWrite(value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ key: 'main', value });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('저장하지 못했습니다.'));
      tx.onabort = () => reject(tx.error || new Error('저장이 취소됐습니다.'));
    });
  }
  async function persist() {
    state.updatedAt = new Date().toISOString();
    try {
      await dbWrite(state);
      $('#saveStatus').textContent = '저장 완료';
      setTimeout(() => { $('#saveStatus').textContent = '이 기기에 저장'; }, 1600);
    } catch (error) {
      $('#saveStatus').textContent = '저장 확인 필요';
      showToast('저장 실패: ' + (error.message || '저장 공간을 확인해 주세요.'), 'error');
      throw error;
    }
  }
  async function initializeStorage() {
    db = await openDatabase();
    const stored = await dbRead();
    if (stored && typeof stored === 'object') {
      state = Object.assign(freshState(), stored);
      ['customers', 'checks', 'collections', 'sales'].forEach(key => { if (!Array.isArray(state[key])) state[key] = []; });
    } else {
      await dbWrite(state);
    }
    if (navigator.storage && navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch (_) { /* browser may decline */ }
    }
  }

  function localISO(date = new Date()) {
    const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  }
  function parseDate(value) {
    if (!value) return null;
    const s = String(value).trim();
    let match = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function normalizeDate(value) {
    if (!value) return '';
    const parsed = parseDate(value);
    return parsed ? localISO(parsed) : String(value).trim().slice(0, 10);
  }
  function dateText(value) {
    const d = parseDate(value);
    if (!d) return '미기록';
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  }
  function monthEnd(value) {
    const d = parseDate(value) || new Date();
    return localISO(new Date(d.getFullYear(), d.getMonth() + 1, 0));
  }
  function fmt(value) {
    return Math.round(Number(value) || 0).toLocaleString('ko-KR');
  }
  function fmtDecimal(value, digits = 3) {
    if (value === '' || value == null || !Number.isFinite(Number(value))) return '—';
    return Number(value).toLocaleString('ko-KR', { maximumFractionDigits: digits });
  }
  function num(value) {
    if (value === '' || value == null) return 0;
    const n = Number(String(value).replace(/[₩,원\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }
  function customer(code) { return state.customers.find(item => String(item.code) === String(code)); }
  function factorFor(c) {
    if (!c) return null;
    if (c.pressure === '준저압') return SEMI_FACTOR;
    if (c.pressure === '저압') return LOW_FACTOR;
    return null;
  }
  function balanceFor(c) {
    if (!c) return 0;
    const newSales = state.sales.filter(x => String(x.code) === String(c.code) && !x.legacy).reduce((sum, x) => sum + num(x.amount), 0);
    const newCollections = state.collections.filter(x => String(x.code) === String(c.code) && !x.legacy).reduce((sum, x) => sum + num(x.amount), 0);
    return num(c.openingBalance) + newSales - newCollections;
  }
  function totalNewSales() { return state.sales.filter(x => !x.legacy).reduce((s, x) => s + num(x.amount), 0); }
  function totalNewCollections() { return state.collections.filter(x => !x.legacy).reduce((s, x) => s + num(x.amount), 0); }
  function lastCheckFor(code) {
    return state.checks.filter(x => String(x.code) === String(code)).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
  }
  function showToast(message, type) {
    const el = $('#toast');
    el.textContent = message;
    el.className = 'toast show' + (type === 'error' ? ' danger-text' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 3000);
  }
  function setTab(tab) {
    $$('.tab-panel').forEach(el => el.classList.toggle('active', el.id === 'tab-' + tab));
    $$('[data-tab]').forEach(el => el.classList.toggle('active', el.dataset.tab === tab));
    if (tab === 'check') renderCheckPreview();
    if (tab === 'collections') renderCollections();
    if (tab === 'reports') renderReports();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function fillSelect(select, selected, placeholder) {
    const current = selected == null ? select.value : String(selected);
    select.innerHTML = '<option value="">' + escapeHTML(placeholder || '거래처 선택') + '</option>' +
      state.customers.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(c =>
        `<option value="${escapeHTML(c.code)}">${escapeHTML(c.name)}${c.kind === '매달' ? ' · 매달' : ''}</option>`
      ).join('');
    if (current && customer(current)) select.value = current;
  }
  function renderSelects() {
    fillSelect($('#checkCustomer'), $('#checkCustomer').value, '거래처 선택');
    fillSelect($('#collectionCustomer'), $('#collectionCustomer').value, '거래처 선택');
  }
  function daysSince(value) {
    const d = parseDate(value);
    if (!d) return 9999;
    return Math.floor((new Date().setHours(0, 0, 0, 0) - d.setHours(0, 0, 0, 0)) / 86400000);
  }
  function isDue(c) { return daysSince(c.lastCheck) >= 30; }
  function isLow(c) { return c.level !== '' && c.level != null && Number(c.level) <= 25; }
  function renderDashboard() {
    const unpaid = state.customers.map(balanceFor);
    const unpaidCount = unpaid.filter(x => x > 0).length;
    const due = state.customers.filter(isDue);
    const low = state.customers.filter(isLow);
    $('#todayLabel').textContent = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'full' }).format(new Date());
    $('#metricCustomers').innerHTML = `${state.customers.length}<span>곳</span>`;
    $('#metricUnpaid').innerHTML = `${fmt(unpaid.reduce((a, b) => a + b, 0))}<span>원</span>`;
    $('#metricUnpaidFoot').textContent = `미수 거래처 ${unpaidCount}곳`;
    $('#metricDue').innerHTML = `${due.length}<span>곳</span>`;
    $('#metricLow').innerHTML = `${low.length}<span>곳</span>`;
    const suggestions = [];
    low.sort((a, b) => num(a.level) - num(b.level)).forEach(c => suggestions.push({ c, tag: `잔량 ${c.level}%`, reason: '잔량이 적어 확인이 필요합니다.' }));
    due.filter(c => !low.includes(c)).sort((a, b) => daysSince(b.lastCheck) - daysSince(a.lastCheck)).forEach(c => suggestions.push({ c, tag: `${daysSince(c.lastCheck) >= 9000 ? '방문 기록 없음' : daysSince(c.lastCheck) + '일 경과'}`, reason: '마지막 현장 체크가 오래되었습니다.' }));
    $('#todayList').innerHTML = suggestions.length ? suggestions.slice(0, 6).map(({ c, tag }) => `
      <button class="stack-item" type="button" data-detail="${escapeHTML(c.code)}" style="width:100%;background:#fff;text-align:left;cursor:pointer">
        <span class="stack-main"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(c.address || c.phone || '주소·전화번호 미등록')}</small></span>
        <span class="stack-side"><span class="badge alert">${escapeHTML(tag)}</span><small>상세 보기 ›</small></span>
      </button>`).join('') : '<div class="empty-state">지금 바로 확인할 곳이 없습니다.</div>';
    const latest = state.checks.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
    $('#recentChecks').innerHTML = tableHTML(latest.map(x => {
      const c = customer(x.code);
      return [dateText(x.date), c ? c.name : (x.name || x.code), x.meter === '' ? '—' : fmtDecimal(x.meter), x.usageM3 === '' ? '—' : fmtDecimal(x.usageM3) + ' m³', x.level === '' || x.level == null ? '—' : x.level + '%'];
    }), ['검침일', '거래처', '현재 지침', '사용량', '잔량']);
    if (!state.customers.length) $('#todayList').innerHTML = '<div class="empty-state">첫 거래처를 등록하면 현장 체크와 방문 추천을 시작할 수 있습니다.</div>';
  }
  function tableHTML(rows, headers) {
    if (!rows.length) return '<div class="empty-state">표시할 자료가 없습니다.</div>';
    return `<table class="data-table"><thead><tr>${headers.map(h => `<th>${escapeHTML(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map((cell, i) => `<td class="${i > 1 ? 'num' : ''}">${cell == null ? '—' : cell}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function renderCustomers() {
    const query = $('#customerSearch').value.trim().toLocaleLowerCase('ko');
    const filter = $('#customerFilter').value;
    const supplier = $('#supplierFilter').value;
    let list = state.customers.filter(c => {
      const haystack = [c.code, c.name, c.phone, c.address, c.note, c.supplier].join(' ').toLocaleLowerCase('ko');
      if (query && !haystack.includes(query)) return false;
      if (supplier !== 'all' && c.supplier !== supplier) return false;
      if (filter === 'monthly' && c.kind !== '매달') return false;
      if (filter === 'general' && c.kind === '매달') return false;
      if (filter === 'unpaid' && balanceFor(c) <= 0) return false;
      if (filter === 'low' && !isLow(c)) return false;
      if (filter === 'due' && !isDue(c)) return false;
      return true;
    });
    list.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    $('#customerCount').textContent = `${list.length}곳 표시`;
    $('#customerSortHint').textContent = `${state.customers.length}곳 등록`;
    $('#customerGrid').innerHTML = list.length ? list.map(c => {
      const balance = balanceFor(c);
      const tags = [c.kind === '매달' ? '<span class="badge monthly">매달</span>' : '<span class="badge">일반</span>', c.supplier ? `<span class="badge supplier">${escapeHTML(c.supplier)}</span>` : '', isLow(c) ? '<span class="badge alert">잔량 부족</span>' : '', balance > 0 ? '<span class="badge alert">미수 있음</span>' : ''].join('');
      return `<article class="customer-card" data-detail="${escapeHTML(c.code)}" tabindex="0" role="button" aria-label="${escapeHTML(c.name)} 상세 보기">
        <div class="customer-card-top"><div class="customer-title"><b>${escapeHTML(c.name)}</b><small>${escapeHTML(c.code)} · ${escapeHTML(c.phone || '전화번호 미등록')}</small></div><span class="arrow">›</span></div>
        <div class="badge-row">${tags}</div>
        <div class="customer-card-foot"><small>${escapeHTML(c.address || '주소 미등록')}<br>최근 체크 ${dateText(c.lastCheck)}</small><b class="${balance > 0 ? 'danger-text' : ''}">${fmt(balance)}원</b></div>
      </article>`;
    }).join('') : '<div class="empty-state" style="grid-column:1/-1">검색 조건에 맞는 거래처가 없습니다.</div>';
  }
  function renderCollections() {
    const code = $('#collectionCustomer').value;
    const c = customer(code);
    $('#collectionBalance').innerHTML = c ? `현재 미수 잔액 <b>${fmt(balanceFor(c))}원</b>` : '거래처를 선택하세요.';
    const rows = state.collections.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 25);
    $('#collectionHistory').innerHTML = rows.length ? rows.map(x => `
      <div class="stack-item"><span class="stack-main"><b>${escapeHTML(customer(x.code)?.name || x.name || x.code)}</b><small>${dateText(x.date)} · ${escapeHTML(x.method || '방법 미기록')}${x.memo ? ' · ' + escapeHTML(x.memo) : ''}</small></span><span class="stack-side positive-text">${fmt(x.amount)}원<small>${x.legacy ? '가져온 과거 기록' : '이 기기 신규 기록'}</small></span></div>`).join('') : '<div class="empty-state">수금 기록이 없습니다.</div>';
  }
  function renderReports() {
    const openingSales = state.customers.reduce((s, c) => s + num(c.openingSales), 0);
    const openingCollected = state.customers.reduce((s, c) => s + num(c.openingCollected), 0);
    $('#reportSales').innerHTML = `${fmt(openingSales + totalNewSales())}<span>원</span>`;
    $('#reportCollected').innerHTML = `${fmt(openingCollected + totalNewCollections())}<span>원</span>`;
    $('#reportBalance').innerHTML = `${fmt(state.customers.reduce((s, c) => s + balanceFor(c), 0))}<span>원</span>`;
    const start = localISO(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
    $('#reportChecks').innerHTML = `${state.checks.filter(x => String(x.date || '') >= start).length}<span>건</span>`;
    const ranking = state.customers.map(c => ({ c, balance: balanceFor(c) })).filter(x => x.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 10);
    $('#unpaidRanking').innerHTML = ranking.length ? tableHTML(ranking.map((x, i) => [i + 1, escapeHTML(x.c.name), fmt(x.balance) + '원', escapeHTML(x.c.phone || '—')]), ['순위', '거래처', '미수금', '전화번호']) : '<div class="empty-state">미수금이 남은 거래처가 없습니다.</div>';
    const latest = state.checks.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 100);
    $('#allChecks').innerHTML = tableHTML(latest.map(x => [dateText(x.date), escapeHTML(customer(x.code)?.name || x.name || x.code), x.meter === '' ? '—' : fmtDecimal(x.meter), x.usageM3 === '' ? '—' : fmtDecimal(x.usageM3) + ' m³', x.level === '' || x.level == null ? '—' : x.level + '%', escapeHTML(x.memo || '')]), ['검침일', '거래처', '현재 지침', '사용량', '잔량', '메모']);
  }

  function stableRecordId(kind, parts) {
    return kind + ':' + parts.map(value => encodeURIComponent(String(value == null ? '' : value))).join('|');
  }
  function normalizeLegacyFlag(raw, defaultValue = true) {
    if (raw.legacy !== undefined) return raw.legacy === true || raw.legacy === 1 || String(raw.legacy).toLowerCase() === 'true' || String(raw.legacy).toUpperCase() === 'Y';
    const status = String(raw['기록상태'] || '').trim();
    if (status === '신규' || status.toLowerCase() === 'new') return false;
    if (status === '과거' || status.toLowerCase() === 'legacy') return true;
    return defaultValue;
  }
  function normalizeCustomer(raw) {
    const pick = (...keys) => { for (const key of keys) if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return raw[key]; return ''; };
    const code = String(pick('code', '거래처코드')).trim();
    const basis = String(pick('priceBasis', '단가기준', '압력구분', 'pressure') || '');
    const billingUnit = String(pick('billingUnit', '요금단위') || 'm³');
    return {
      code: code || ('N' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)),
      name: String(pick('name', '거래처명') || '이름 미등록').trim(),
      phone: String(pick('phone', '연락처') || ''),
      address: String(pick('address', '주소') || ''),
      kind: String(pick('kind', '구분') || '일반'),
      supplier: String(pick('supplier', '공급처') || ''),
      pressure: /준저압/.test(basis) ? '준저압' : (/저압/.test(basis) ? '저압' : ''),
      billingUnit: billingUnit === 'kg' || billingUnit === '㎏' ? 'kg' : 'm³',
      unitPrice: num(pick('unitPrice', '체적단가(원/m³)', '단가')),
      lastMeter: pick('lastMeter', '최근계량기', '최근 계량기 지침') === '' ? '' : num(pick('lastMeter', '최근계량기', '최근 계량기 지침')),
      lastReading: pick('lastReading', '최근검침(V020)', '직전말일검침', '직전 말일 검침') === '' ? '' : num(pick('lastReading', '최근검침(V020)', '직전말일검침', '직전 말일 검침')),
      lastReadingDate: String(pick('lastReadingDate', '최근검침일(V020)', '직전말일검침일') || ''),
      lastCheck: String(pick('lastCheck', '최근체크일', '최근검침일') || ''),
      level: pick('level', '최근잔량', '잔량(%)', '잔량'),
      vessel: String(pick('vessel', '용기상태', '용기상태(○사용중·●사용전)') || ''),
      note: String(pick('note', '비고', '메모') || ''),
      contactNote: String(pick('contactNote', '연락처표시') || ''),
      rawName: String(pick('rawName', '연락처 원본명') || ''),
      bizNo: String(pick('bizNo', '사업자번호') || ''),
      taxInvoice: Boolean(pick('taxInvoice', 'taxBill', '세금계산서') === true || String(pick('taxInvoice', 'taxBill', '세금계산서') || '').toUpperCase() === 'Y'),
      taxBill: Boolean(pick('taxBill', 'taxInvoice', '세금계산서') === true || String(pick('taxBill', 'taxInvoice', '세금계산서') || '').toUpperCase() === 'Y'),
      openingSales: num(pick('sales', '누적매출', '초기매출')),
      openingCollected: num(pick('collected', '누적수금', '초기수금')),
      openingBalance: num(pick('openingBalance', 'unpaid', '미수금', '초기미수금')),
      createdAt: raw.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }
  function normalizeCheck(raw) {
    const pick = (...keys) => { for (const key of keys) if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return raw[key]; return ''; };
    const meterValue = pick('meter', '현재지침', '계량기', '계량기 지침', '현재 계량기', '검침지침');
    const usageValue = pick('usageM3', 'usage', '사용량m3', '사용량(m3)', '사용량(m³)', '사용량');
    const code = String(pick('code', '거래처코드') || '');
    const date = normalizeDate(pick('date', '일자', '검침일'));
    const memo = pick('memo', '원본 메모', '메모') || '';
    const meter = meterValue === '' ? '' : num(meterValue);
    const row = pick('row', '행번호', 'sheetRow');
    return {
      id: String(pick('id', '__id', '기록ID') || stableRecordId('check', [code, date, meter, memo, row])),
      row: row === '' ? '' : num(row),
      code,
      name: pick('name', '거래처명') || '',
      date,
      meter,
      previousMeter: pick('previousMeter', '이전지침', '직전지침') === '' ? '' : num(pick('previousMeter', '이전지침', '직전지침')),
      usageM3: usageValue === '' ? '' : num(usageValue),
      kgUsage: pick('kgUsage', '사용량kg', '사용량(kg)') === '' ? '' : num(pick('kgUsage', '사용량kg', '사용량(kg)')),
      vessel: pick('vessel', '용기상태', '용기상태(○사용중·●사용전)') || '',
      level: pick('level', '잔량(%)', '잔량') === '' ? '' : num(pick('level', '잔량(%)', '잔량')),
      memo,
      source: pick('source', '출처') || '',
      meterReset: ['Y', 'YES', 'TRUE', '1'].includes(String(pick('meterReset', '계량기초기화')).toUpperCase()),
      legacy: normalizeLegacyFlag(raw, true),
      createdAt: raw.createdAt || new Date().toISOString()
    };
  }
  function normalizeCollection(raw, legacy = true) {
    const pick = (...keys) => { for (const key of keys) if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return raw[key]; return ''; };
    const code = String(pick('code', '거래처코드') || '');
    const date = normalizeDate(pick('date', '일자', '수금일'));
    const amount = num(pick('amount', '금액'));
    const method = pick('method', '수금방법', '방법') || '';
    const memo = pick('memo', '메모', '비고') || '';
    const row = pick('row', '행번호', 'sheetRow', 'txRow');
    return {
      id: String(pick('id', '기록ID') || stableRecordId('collection', [code, date, amount, method, memo, row])),
      code,
      name: pick('name', '거래처명') || '',
      date,
      amount,
      method,
      memo,
      sheetRow: row === '' ? '' : num(row),
      legacy: normalizeLegacyFlag(raw, legacy),
      createdAt: raw.createdAt || new Date().toISOString()
    };
  }
  function normalizeSale(raw, legacy = true) {
    const pick = (...keys) => { for (const key of keys) if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return raw[key]; return ''; };
    const code = String(pick('code', '거래처코드') || '');
    const date = normalizeDate(pick('date', '일자'));
    const amount = num(pick('amount', '금액'));
    const qtyM3 = num(pick('qtyM3', '사용량m3', '수량'));
    const unitPrice = num(pick('unitPrice', '단가'));
    const item = pick('item', '품목', '압력구분') || '';
    const spec = pick('spec', '규격') || '';
    const memo = pick('memo', '메모(검침 전~후)', '메모') || '';
    const row = pick('row', '행번호', 'sheetRow', 'txRow');
    return {
      id: String(pick('id', '기록ID') || stableRecordId('sale', [code, date, amount, qtyM3, unitPrice, item, memo, row])),
      code,
      name: pick('name', '거래처명') || '',
      date,
      amount,
      qtyM3,
      kgUsage: num(pick('kgUsage', '사용량kg')),
      unitPrice,
      unit: pick('unit', '요금단위') || '',
      item,
      spec,
      memo,
      settleKey: pick('settleKey', '정산키') || '',
      legacy: normalizeLegacyFlag(raw, legacy),
      createdAt: raw.createdAt || new Date().toISOString()
    };
  }
  function mergeUnique(target, incoming, keyFn) {
    const keys = new Set(target.map(keyFn));
    let added = 0;
    incoming.forEach(item => {
      const key = keyFn(item);
      if (!keys.has(key)) { target.push(item); keys.add(key); added++; }
    });
    return added;
  }
  function importLegacyObject(data) {
    const customers = Array.isArray(data.customers) ? data.customers : (Array.isArray(data) ? data : null);
    if (!customers) throw new Error('거래처 목록을 찾지 못했습니다. 기존 앱의 JSON 백업 파일인지 확인해 주세요.');
    const fieldAliases = {
      name: ['name', '거래처명'], phone: ['phone', '연락처'], address: ['address', '주소'],
      kind: ['kind', '구분'], supplier: ['supplier', '공급처'], pressure: ['pressure', 'priceBasis', '단가기준', '압력구분'],
      billingUnit: ['billingUnit', '요금단위'], unitPrice: ['unitPrice', '체적단가(원/m³)', '단가'],
      lastMeter: ['lastMeter', '최근계량기', '최근 계량기 지침'], lastReading: ['lastReading', '최근검침(V020)', '직전말일검침', '직전 말일 검침'],
      lastReadingDate: ['lastReadingDate', '최근검침일(V020)', '직전말일검침일'], lastCheck: ['lastCheck', '최근체크일', '최근검침일'],
      level: ['level', '최근잔량', '잔량(%)', '잔량'], vessel: ['vessel', '용기상태', '용기상태(○사용중·●사용전)'],
      note: ['note', '비고', '메모'], contactNote: ['contactNote', '연락처표시'], rawName: ['rawName', '연락처 원본명'],
      bizNo: ['bizNo', '사업자번호'], taxInvoice: ['taxInvoice', 'taxBill', '세금계산서'], taxBill: ['taxBill', 'taxInvoice', '세금계산서'],
      openingSales: ['sales', '누적매출', '초기매출'], openingCollected: ['collected', '누적수금', '초기수금'],
      openingBalance: ['openingBalance', 'unpaid', '미수금', '초기미수금']
    };
    const hasField = (raw, keys) => keys.some(key => Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== undefined && raw[key] !== null && raw[key] !== '');
    let addedCustomers = 0;
    customers.forEach(raw => {
      const incoming = normalizeCustomer(raw);
      const old = customer(incoming.code);
      if (old) {
        Object.entries(fieldAliases).forEach(([field, aliases]) => {
          if (hasField(raw, aliases)) old[field] = incoming[field];
        });
        old.updatedAt = new Date().toISOString();
      } else {
        state.customers.push(incoming);
        addedCustomers++;
      }
    });
    let addedChecks = 0, addedCollections = 0, addedSales = 0;
    if (Array.isArray(data.checks)) {
      const rows = data.checks.map(normalizeCheck);
      addedChecks = mergeUnique(state.checks, rows, x => x.id || [x.code, x.date, x.meter, x.memo].join('|'));
    }
    if (Array.isArray(data.collections)) {
      const rows = data.collections.map(x => normalizeCollection(x, true));
      addedCollections = mergeUnique(state.collections, rows, x => x.id || [x.code, x.date, x.amount, x.method, x.memo].join('|'));
    }
    if (Array.isArray(data.sales)) {
      const rows = data.sales.map(x => normalizeSale(x, true));
      addedSales = mergeUnique(state.sales, rows, x => x.id || [x.code, x.date, x.amount, x.item, x.memo].join('|'));
    }
    if (Array.isArray(data.outbox)) {
      const pending = data.outbox.filter(x => x && (x.status === 'pending' || x.status === 'sent')).length;
      state.legacyPendingCount = Math.max(state.legacyPendingCount || 0, pending);
    }
    return { addedCustomers, addedChecks, addedCollections, addedSales };
  }

  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false;
    const src = String(text).replace(/^\uFEFF/, '');
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { row.push(field); field = ''; }
      else if (ch === '\n') { row.push(field.replace(/\r$/, '')); if (row.some(x => x !== '')) rows.push(row); row = []; field = ''; }
      else field += ch;
    }
    row.push(field.replace(/\r$/, ''));
    if (row.some(x => x !== '')) rows.push(row);
    if (rows.length < 2) throw new Error('CSV 파일에 자료가 없습니다.');
    const headers = rows[0].map(x => x.trim());
    return rows.slice(1).map(values => Object.fromEntries(headers.map((h, i) => [h, values[i] == null ? '' : values[i]])));
  }
  function importCSVText(text) {
    const rows = parseCSV(text);
    const headers = Object.keys(rows[0] || {});
    const h = headers.join('|');
    const typeKey = headers.find(x => x.replace(/\s/g, '') === '기록유형' || x === 'recordType');
    if (typeKey) {
      const byType = type => rows.filter(r => String(r[typeKey] || '').trim() === type);
      let result = { type: '통합 자료', addedCustomers: 0, addedChecks: 0, addedCollections: 0, addedSales: 0 };
      const customers = byType('거래처');
      if (customers.length) result.addedCustomers = importLegacyObject({ customers }).addedCustomers;
      const checks = byType('검침').map(normalizeCheck);
      result.addedChecks = mergeUnique(state.checks, checks, x => x.id || [x.code, x.date, x.meter, x.memo].join('|'));
      const collections = byType('수금').map(x => normalizeCollection(x, true));
      result.addedCollections = mergeUnique(state.collections, collections, x => x.id || [x.code, x.date, x.amount, x.method, x.memo].join('|'));
      const sales = byType('매출').map(x => normalizeSale(x, true));
      result.addedSales = mergeUnique(state.sales, sales, x => x.id || [x.code, x.date, x.amount, x.item, x.memo].join('|'));
      if (!customers.length && !checks.length && !collections.length && !sales.length) throw new Error('기록유형 열은 있지만 가져올 자료 행을 찾지 못했습니다.');
      return result;
    }
    const hasCode = headers.some(x => x.replace(/\s/g, '') === '거래처코드' || x === 'code');
    if (!hasCode) throw new Error('거래처코드 열을 찾지 못했습니다. 머리글을 포함해 CSV로 저장해 주세요.');
    if (h.includes('거래처명') && (h.includes('연락처') || h.includes('최근계량기') || h.includes('주소'))) {
      const result = importLegacyObject({ customers: rows });
      return { type: '거래처 목록', ...result };
    }
    if (h.includes('수금방법') && h.includes('금액')) {
      const mapped = rows.map(x => normalizeCollection(x, true));
      const added = mergeUnique(state.collections, mapped, x => x.id || [x.code, x.date, x.amount, x.method, x.memo].join('|'));
      return { type: '수금 기록', addedCollections: added };
    }
    if (h.includes('품목') && h.includes('금액')) {
      const mapped = rows.map(x => normalizeSale(x, true));
      const added = mergeUnique(state.sales, mapped, x => x.id || [x.code, x.date, x.amount, x.item, x.memo].join('|'));
      return { type: '매출 기록', addedSales: added };
    }
    if (h.includes('구분') && h.includes('금액')) {
      let sales = [], collections = [];
      rows.forEach(r => {
        const kind = String(r['구분'] || '');
        if (kind.includes('수금')) collections.push(normalizeCollection(r, true));
        else if (kind.includes('매출')) sales.push(normalizeSale(r, true));
      });
      const addedSales = mergeUnique(state.sales, sales, x => x.id || [x.code, x.date, x.amount, x.item, x.memo].join('|'));
      const addedCollections = mergeUnique(state.collections, collections, x => x.id || [x.code, x.date, x.amount, x.method, x.memo].join('|'));
      return { type: '거래 내역', addedSales, addedCollections };
    }
    if ((h.includes('사용량') || h.includes('계량기')) && (h.includes('일자') || h.includes('검침일'))) {
      const mapped = rows.map(normalizeCheck);
      const added = mergeUnique(state.checks, mapped, x => x.id || [x.code, x.date, x.meter, x.memo].join('|'));
      return { type: '현장 체크 기록', addedChecks: added };
    }
    throw new Error('CSV 형식을 확인할 수 없습니다. 거래처, 검침, 수금 또는 매출 자료인지 확인해 주세요.');
  }

  function setDefaultDates() {
    $('#checkDate').value = localISO();
    $('#collectionDate').value = localISO();
  }
  function setSelectedCheckCustomer() {
    const c = customer($('#checkCustomer').value);
    if (!c) { $('#readingHint').textContent = '거래처를 선택하면 직전 지침이 표시됩니다.'; $('#monthlySettlement').checked = false; renderCheckPreview(); return; }
    $('#readingHint').textContent = `직전 계량기 ${c.lastMeter === '' ? '미등록' : fmtDecimal(c.lastMeter)} · 직전 말일 지침 ${c.lastReading === '' ? '미등록' : fmtDecimal(c.lastReading)} · ${c.pressure || '압력 구분 미설정'} · ${c.billingUnit} 요금`;
    $('#monthlySettlement').checked = c.kind === '매달' && Number($('#checkDate').value.slice(-2)) >= 25;
    $('#settlementBox').style.display = c.kind === '매달' ? 'block' : 'none';
    renderCheckPreview();
  }
  function calculateUsage() {
    const c = customer($('#checkCustomer').value);
    const raw = $('#currentMeter').value;
    if (!c || raw === '') return null;
    const meter = Number(raw);
    if (!Number.isFinite(meter) || meter < 0) return null;
    const reset = $('#meterReset').checked;
    const prev = reset || c.lastMeter === '' || c.lastMeter == null ? null : Number(c.lastMeter);
    const usage = prev == null ? null : Math.round((meter - prev) * 1000) / 1000;
    const factor = factorFor(c);
    const kgUsage = usage == null || !factor ? null : usage / factor;
    return { c, meter, prev, usage, factor, kgUsage, reset };
  }
  function calculateSettlement() {
    const c = customer($('#checkCustomer').value);
    if ($('#meterReset').checked) return { c, error: '계량기 교체·초기화 시에는 이번 달 정산을 계산할 수 없습니다. 새 지침을 기준값으로 저장한 뒤 다음 검침부터 사용량을 계산해 주세요.' };
    const raw = $('#currentMeter').value;
    if (!c || raw === '') return null;
    const meter = Number(raw);
    if (!Number.isFinite(meter)) return null;
    const prev = c.lastReading === '' || c.lastReading == null ? (c.lastMeter === '' || c.lastMeter == null ? null : Number(c.lastMeter)) : Number(c.lastReading);
    if (prev == null) return { c, meter, prev: null, usage: null, amount: null, error: '직전 말일 검침이 없습니다.' };
    const usage = Math.round((meter - prev) * 1000) / 1000;
    if (usage <= 0) return { c, meter, prev, usage, amount: null, error: '현재 지침이 직전 말일 지침보다 커야 합니다.' };
    const factor = factorFor(c);
    if (!factor) return { c, meter, prev, usage, amount: null, error: '거래처 압력 구분이 없습니다. 거래처 정보에서 저압 또는 준저압을 먼저 선택해 주세요.' };
    const kgUsage = usage / factor;
    const price = num(c.unitPrice);
    if (price <= 0) return { c, meter, prev, usage, kgUsage, amount: null, error: '거래처 단가를 먼저 입력해 주세요.' };
    const amount = c.billingUnit === 'kg' ? Math.round(kgUsage * price) : Math.round(usage * price);
    return { c, meter, prev, usage, kgUsage, factor, price, amount, endDate: monthEnd($('#checkDate').value) };
  }
  function renderCheckPreview() {
    const calc = calculateUsage();
    const box = $('#usagePreview');
    if (!calc) {
      box.innerHTML = '<div class="calc-placeholder">거래처와 현재 계량기 숫자를 입력하면 사용량이 자동 계산됩니다.</div>';
      $('#settlementPreview').textContent = '월말 정산을 선택하면 사용량과 예상 금액이 표시됩니다.';
      return;
    }
    if (calc.reset) {
      box.innerHTML = `<div class="calc-placeholder">계량기 새 기준 지침으로 저장합니다. 교체 전 사용량은 이 기록에서 계산하지 않습니다.</div><div class="calc-breakdown"><span class="calc-pill">새 기준 지침 ${fmtDecimal(calc.meter)}</span><span class="calc-pill">사용량 미계산</span></div>`;
    } else if (calc.usage == null) {
      const factorText = calc.factor ? `${calc.c.pressure} 환산 계수 ${calc.factor.toFixed(4)}` : '압력 구분 미설정 · kg 환산 대기';
      box.innerHTML = `<div class="calc-placeholder">직전 계량기 지침이 등록되지 않았습니다. 거래처 정보에서 기준 지침을 입력하면 사용량이 계산됩니다.</div><div class="calc-breakdown"><span class="calc-pill">현재 지침 ${fmtDecimal(calc.meter)}</span><span class="calc-pill">${factorText}</span></div>`;
    } else if (calc.usage < 0) {
      box.innerHTML = `<div class="calc-main"><div><div class="calc-label">계량기 지침 차이</div><div class="calc-number">${fmtDecimal(calc.usage)}<small>m³</small></div></div><span class="badge alert">지침 확인 필요</span></div><div class="calc-breakdown"><span class="calc-pill">직전 ${fmtDecimal(calc.prev)}</span><span class="calc-pill">현재 ${fmtDecimal(calc.meter)}</span></div>`;
    } else {
      const kgPart = calc.kgUsage == null
        ? '<div style="text-align:right"><div class="calc-label">kg 환산</div><div class="calc-number" style="font-size:16px">압력 구분 선택 필요</div></div>'
        : `<div style="text-align:right"><div class="calc-label">kg 환산 사용량</div><div class="calc-number" style="font-size:21px">${fmtDecimal(calc.kgUsage)}<small>kg</small></div></div>`;
      const factorText = calc.factor ? `<span class="calc-pill">${calc.c.pressure} 계수 ${calc.factor.toFixed(4)}</span>` : '<span class="calc-pill">압력 구분 미설정</span>';
      box.innerHTML = `<div class="calc-main"><div><div class="calc-label">이번 검침 사용량</div><div class="calc-number">${fmtDecimal(calc.usage)}<small>m³</small></div></div>${kgPart}</div><div class="calc-breakdown"><span class="calc-pill">직전 ${fmtDecimal(calc.prev)}</span><span class="calc-pill">현재 ${fmtDecimal(calc.meter)}</span>${factorText}</div>`;
    }
    renderSettlementPreview();
  }
  function renderSettlementPreview() {
    const checked = $('#monthlySettlement').checked;
    const c = customer($('#checkCustomer').value);
    if (!checked || !c) { $('#settlementPreview').textContent = '월말 정산을 선택하면 사용량과 예상 금액이 표시됩니다.'; return; }
    const plan = calculateSettlement();
    if (!plan) { $('#settlementPreview').textContent = '현재 계량기 지침을 입력해 주세요.'; return; }
    if (plan.error) { $('#settlementPreview').innerHTML = `<span class="danger-text">${escapeHTML(plan.error)}</span>`; return; }
    const unitLabel = c.billingUnit === 'kg' ? 'kg' : 'm³';
    const unitUsage = c.billingUnit === 'kg' ? plan.kgUsage : plan.usage;
    const duplicate = state.sales.some(s => s.settleKey === `${c.code}|${String($('#checkDate').value).slice(0, 7)}` && !s.legacy);
    $('#settlementPreview').innerHTML = `정산 기준 ${fmtDecimal(plan.prev)} → ${fmtDecimal(plan.meter)} · 사용량 <b>${fmtDecimal(plan.usage)} m³</b> / <b>${fmtDecimal(plan.kgUsage)} kg</b><br>적용 단가 ${fmt(plan.price)}원/${unitLabel} · 예상 매출 <b>${fmt(plan.amount)}원</b> · 매출일 ${dateText(plan.endDate)}${duplicate ? '<br><span class="danger-text">이 달의 정산 기록이 이미 있습니다. 중복 매출을 막기 위해 다시 확인해야 합니다.</span>' : ''}`;
  }
  function resetCheckForm() {
    $('#checkForm').reset();
    $('#meterReset').checked = false;
    setDefaultDates();
    vesselStatus = { left: '사용중', right: '사용중' };
    $$('.segmented').forEach(box => $$('button', box).forEach(btn => btn.classList.toggle('selected', btn.dataset.state === '사용중')));
    $('#settlementBox').style.display = 'block';
    renderCheckPreview();
  }
  async function saveCheck(event) {
    event.preventDefault();
    const code = $('#checkCustomer').value;
    const c = customer(code);
    if (!c) return showToast('거래처를 먼저 선택해 주세요.', 'error');
    const date = $('#checkDate').value || localISO();
    const meterRaw = $('#currentMeter').value;
    const meter = Number(meterRaw);
    if (!meterRaw || !Number.isFinite(meter) || meter < 0) return showToast('현재 계량기 지침을 정확히 입력해 주세요.', 'error');
    const previous = c.lastMeter === '' || c.lastMeter == null ? null : Number(c.lastMeter);
    const resetMeter = $('#meterReset').checked;
    if (previous != null && meter < previous && !resetMeter) return showToast('현재 지침이 직전 지침보다 작습니다. 계량기 교체·초기화 여부를 확인해 주세요.', 'error');
    if (resetMeter && !window.confirm('이번 기록은 새 계량기 기준 지침으로 저장합니다. 사용량은 계산하지 않습니다. 계속할까요?')) return;
    const duplicateCheck = state.checks.some(x => String(x.code) === String(code) && x.date === date && Number(x.meter) === meter);
    if (duplicateCheck && !window.confirm('같은 거래처·날짜·계량기 지침의 기록이 이미 있습니다. 중복으로 저장할까요?')) return;
    const checkedSettle = $('#monthlySettlement').checked && c.kind === '매달';
    if (resetMeter && checkedSettle) return showToast('계량기 교체·초기화 기록에서는 월말 정산을 할 수 없습니다.', 'error');
    let plan = null;
    if (checkedSettle) {
      plan = calculateSettlement();
      if (!plan || plan.error) return showToast(plan ? plan.error : '월말 정산 계산을 확인해 주세요.', 'error');
      const settleKey = `${c.code}|${date.slice(0, 7)}`;
      if (state.sales.some(s => s.settleKey === settleKey && !s.legacy)) return showToast('이 달의 매출 정산 기록이 이미 있습니다. 중복 저장하지 않았습니다.', 'error');
      if (!window.confirm(`${fmt(plan.amount)}원을 ${dateText(plan.endDate)} 매출로 등록할까요?\n사용량 ${fmtDecimal(plan.usage)} m³ · ${fmtDecimal(plan.kgUsage)} kg`)) return;
    }
    const leftCount = Math.max(0, Math.min(20, num($('#leftCount').value)));
    const rightCount = Math.max(0, Math.min(20, num($('#rightCount').value)));
    const vessel = `좌 ${vesselStatus.left} ${leftCount}개 / 우 ${vesselStatus.right} ${rightCount}개 · ${$('#vesselSize').value}kg`;
    const usageM3 = resetMeter || previous == null ? '' : Math.round((meter - previous) * 1000) / 1000;
    const check = {
      id: id(), code: c.code, name: c.name, date, meter,
      previousMeter: resetMeter || previous == null ? '' : previous,
      usageM3, kgUsage: usageM3 === '' || !factorFor(c) ? '' : usageM3 / factorFor(c), meterReset: resetMeter,
      vessel, level: $('#checkLevel').value === '' ? '' : Number($('#checkLevel').value),
      memo: $('#checkMemo').value.trim(), legacy: false, createdAt: new Date().toISOString()
    };
    state.checks.push(check);
    c.lastMeter = meter;
    c.lastCheck = date;
    c.vessel = vessel;
    if (check.level !== '') c.level = check.level;
    if (checkedSettle && plan) {
      state.sales.push({
        id: id(), code: c.code, name: c.name, date: plan.endDate,
        amount: plan.amount, qtyM3: plan.usage, kgUsage: plan.kgUsage,
        unitPrice: plan.price, unit: c.billingUnit, item: c.pressure,
        spec: c.billingUnit, memo: `${fmtDecimal(plan.prev)}~${fmtDecimal(plan.meter)}`,
        settleKey: `${c.code}|${date.slice(0, 7)}`, legacy: false, createdAt: new Date().toISOString()
      });
      c.lastReading = meter;
      c.lastReadingDate = plan.endDate;
    }
    try {
      await persist();
      renderAll();
      resetCheckForm();
      $('#checkCustomer').value = c.code;
      setSelectedCheckCustomer();
      showToast(checkedSettle ? `검침과 ${fmt(plan.amount)}원 월말 매출을 저장했습니다.` : '현장 검침을 저장했습니다.');
    } catch (_) { /* persist already notified */ }
  }

  function renderUnitPriceConversion() {
    const raw = $('#custUnitPrice').value;
    const price = num(raw);
    const factor = $('#custPressure').value === '준저압' ? SEMI_FACTOR : LOW_FACTOR;
    const pressure = $('#custPressure').value;
    const label = $('#unitPriceConversion');
    if (!pressure) { label.textContent = '압력 구분을 선택해야 정확한 kg·m³ 환산 단가를 계산할 수 있습니다.'; return; }
    if (!raw || price <= 0) {
      label.textContent = '단가를 입력하면 반대 단위의 환산 단가를 표시합니다.';
      return;
    }
    if ($('#custBillingUnit').value === 'kg') {
      label.innerHTML = `현재 단가 <b>${fmtDecimal(price, 2)}원/kg</b> · ${pressure} 환산 단가 <b>${fmtDecimal(price / factor, 2)}원/m³</b> (계수 ${factor.toFixed(4)})`;
    } else {
      label.innerHTML = `현재 단가 <b>${fmtDecimal(price, 2)}원/m³</b> · ${pressure} 환산 단가 <b>${fmtDecimal(price * factor, 2)}원/kg</b> (계수 ${factor.toFixed(4)})`;
    }
  }
  function openCustomerDialog(code) {
    editingCode = code || null;
    const c = code ? customer(code) : null;
    $('#customerDialogTitle').textContent = c ? '거래처 정보 수정' : '거래처 추가';
    $('#custCode').value = c ? c.code : '';
    $('#custCode').disabled = !!c;
    $('#custName').value = c ? c.name : '';
    $('#custKind').value = c ? c.kind : '일반';
    $('#custSupplier').value = c ? c.supplier : '';
    $('#custPhone').value = c ? c.phone : '';
    $('#custPressure').value = c ? c.pressure : '';
    $('#custBillingUnit').value = c ? c.billingUnit : 'm³';
    $('#custUnitPrice').value = c ? c.unitPrice : '';
    $('#custAddress').value = c ? c.address : '';
    $('#custLastMeter').value = c && c.lastMeter !== '' ? c.lastMeter : '';
    $('#custLastReading').value = c && c.lastReading !== '' ? c.lastReading : '';
    $('#custOpeningBalance').value = c ? c.openingBalance : 0;
    $('#custLevel').value = c && c.level !== '' && c.level != null ? String(c.level) : '';
    $('#custNote').value = c ? c.note : '';
    $('#unitLabel').textContent = $('#custBillingUnit').value;
    renderUnitPriceConversion();
    $('#customerDialog').showModal();
  }
  async function saveCustomer(event) {
    event.preventDefault();
    const name = $('#custName').value.trim();
    if (!name) return showToast('거래처명을 입력해 주세요.', 'error');
    let code = editingCode || $('#custCode').value.trim();
    if (!code) {
      const numeric = state.customers.map(c => Number(c.code)).filter(n => Number.isFinite(n));
      code = String(Math.max(0, ...numeric) + 1);
      while (customer(code)) code = String(Number(code) + 1);
    }
    if (!editingCode && customer(code)) return showToast('이미 사용 중인 거래처 코드입니다.', 'error');
    const before = customer(code);
    const updated = {
      ...(before || {}), code, name,
      kind: $('#custKind').value,
      supplier: $('#custSupplier').value,
      phone: $('#custPhone').value.trim(),
      pressure: $('#custPressure').value,
      billingUnit: $('#custBillingUnit').value,
      unitPrice: num($('#custUnitPrice').value),
      address: $('#custAddress').value.trim(),
      lastMeter: $('#custLastMeter').value === '' ? '' : num($('#custLastMeter').value),
      lastReading: $('#custLastReading').value === '' ? '' : num($('#custLastReading').value),
      openingBalance: num($('#custOpeningBalance').value),
      level: $('#custLevel').value === '' ? '' : Number($('#custLevel').value),
      note: $('#custNote').value.trim(),
      openingSales: before ? num(before.openingSales) : 0,
      openingCollected: before ? num(before.openingCollected) : 0,
      createdAt: before ? before.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (before) Object.assign(before, updated);
    else state.customers.push(updated);
    try {
      await persist();
      $('#customerDialog').close();
      renderAll();
      showToast(before ? '거래처 정보를 수정했습니다.' : '거래처를 등록했습니다.');
    } catch (_) { /* persist already notified */ }
  }
  function openDetail(code) {
    const c = customer(code);
    if (!c) return;
    selectedCode = c.code;
    const balance = balanceFor(c);
    const checks = state.checks.filter(x => String(x.code) === String(c.code)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
    const collections = state.collections.filter(x => String(x.code) === String(c.code)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8);
    const sales = state.sales.filter(x => String(x.code) === String(c.code)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 6);
    $('#detailName').textContent = c.name;
    $('#detailMeta').textContent = `${c.code} · ${c.phone || '전화번호 미등록'} · ${c.address || '주소 미등록'}`;
    $('#detailContent').innerHTML = `
      <div class="detail-summary"><div class="detail-stat"><small>현재 미수금</small><b class="${balance > 0 ? 'danger-text' : ''}">${fmt(balance)}원</b></div><div class="detail-stat"><small>최근 계량기</small><b>${c.lastMeter === '' ? '—' : fmtDecimal(c.lastMeter)}</b></div><div class="detail-stat"><small>최근 잔량</small><b>${c.level === '' || c.level == null ? '—' : c.level + '%'}</b></div></div>
      <div class="detail-block"><h3>거래처 정보</h3><div class="detail-record"><span>거래 유형</span><b>${escapeHTML(c.kind)} · ${escapeHTML(c.pressure)} · ${escapeHTML(c.billingUnit)}</b></div><div class="detail-record"><span>공급처</span><b>${escapeHTML(c.supplier || '미지정')}</b></div><div class="detail-record"><span>단가</span><b>${c.unitPrice ? fmt(c.unitPrice) + '원/' + escapeHTML(c.billingUnit) : '미등록'}</b></div><div class="detail-record"><span>마지막 현장 체크</span><b>${dateText(c.lastCheck)}</b></div><div class="detail-record"><span>직전 말일 검침</span><b>${c.lastReading === '' ? '—' : fmtDecimal(c.lastReading)} ${c.lastReadingDate ? ' · ' + dateText(c.lastReadingDate) : ''}</b></div><div class="detail-record"><span>메모</span><b>${escapeHTML(c.note || '없음')}</b></div></div>
      <div class="detail-block"><h3>최근 검침 기록</h3>${checks.length ? checks.map(x => `<div class="detail-record"><span>${dateText(x.date)} <small>${escapeHTML(x.memo || '')}</small></span><b>${x.meter === '' ? '—' : fmtDecimal(x.meter)} · ${x.usageM3 === '' ? '—' : fmtDecimal(x.usageM3) + 'm³'}</b></div>`).join('') : '<div class="muted-small">검침 기록이 없습니다.</div>'}</div>
      <div class="detail-block"><h3>최근 월말 매출</h3>${sales.length ? sales.map(x => `<div class="detail-record"><span>${dateText(x.date)} <small>${escapeHTML(x.memo || '')}</small></span><b>${fmt(x.amount)}원</b></div>`).join('') : '<div class="muted-small">월말 정산 매출이 없습니다.</div>'}</div>
      <div class="detail-block"><h3>최근 수금</h3>${collections.length ? collections.map(x => `<div class="detail-record"><span>${dateText(x.date)} <small>${escapeHTML(x.method || '')}</small></span><b class="positive-text">${fmt(x.amount)}원</b></div>`).join('') : '<div class="muted-small">수금 기록이 없습니다.</div>'}</div>`;
    $('#detailDialog').showModal();
  }

  async function saveCollection(event) {
    event.preventDefault();
    const c = customer($('#collectionCustomer').value);
    if (!c) return showToast('거래처를 선택해 주세요.', 'error');
    const amount = num($('#collectionAmount').value);
    if (amount <= 0) return showToast('수금 금액을 1원 이상 입력해 주세요.', 'error');
    const balance = balanceFor(c);
    if (balance <= 0 && !window.confirm('현재 미수 잔액이 없습니다. 선수금 또는 선입금으로 기록할까요?')) return;
    if (balance > 0 && amount > balance && !window.confirm(`입력한 수금액이 현재 미수금보다 ${fmt(amount - balance)}원 많습니다. 초과 수금으로 저장할까요?`)) return;
    state.collections.push({ id: id(), code: c.code, name: c.name, date: $('#collectionDate').value || localISO(), amount, method: $('#collectionMethod').value, memo: $('#collectionMemo').value.trim(), legacy: false, createdAt: new Date().toISOString() });
    try {
      await persist();
      $('#collectionForm').reset();
      $('#collectionDate').value = localISO();
      $('#collectionCustomer').value = c.code;
      $('#collectionBalance').innerHTML = `현재 미수 잔액 <b>${fmt(balanceFor(c))}원</b>`;
      renderAll();
      showToast(`${fmt(amount)}원 수금을 저장했습니다.`);
    } catch (_) { /* persist already notified */ }
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function exportBackup() {
    const payload = { app: '서원가스 현장체크 PRO', version: '2.0.0', exportedAt: new Date().toISOString(), data: state };
    downloadBlob(`서원가스_PRO_전체백업_${localISO()}.json`, new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }));
    state.settings.lastBackupAt = new Date().toISOString();
    persist().catch(() => {});
    showToast('전체 백업 파일을 만들었습니다. 다른 기기에도 복사해 보관하세요.');
  }
  function toCSV(rows, headers) {
    const quote = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    return '\uFEFF' + [headers, ...rows.map(row => headers.map(h => row[h] ?? ''))].map(row => row.map(quote).join(',')).join('\r\n');
  }
  function exportCSV() {
    const headers = [
      '기록유형', '기록ID', '거래처코드', '거래처명', '연락처', '주소', '구분', '공급처',
      '압력구분', '요금단위', '단가', '최근계량기', '직전말일검침', '직전말일검침일',
      '최근검침일', '초기미수금', '최근잔량', '일자', '현재지침', '이전지침',
      '사용량m3', '사용량kg', '계량기초기화', '용기상태', '금액', '수금방법',
      '품목', '규격', '메모', '기록상태', '정산키'
    ];
    const rows = [];
    state.customers.forEach(c => rows.push({
      '기록유형': '거래처', '거래처코드': c.code, '거래처명': c.name, '연락처': c.phone,
      '주소': c.address, '구분': c.kind, '공급처': c.supplier, '압력구분': c.pressure,
      '요금단위': c.billingUnit, '단가': c.unitPrice, '최근계량기': c.lastMeter,
      '직전말일검침': c.lastReading, '직전말일검침일': c.lastReadingDate,
      '최근검침일': c.lastCheck, '초기미수금': c.openingBalance, '최근잔량': c.level,
      '메모': c.note
    }));
    state.checks.forEach(x => rows.push({
      '기록유형': '검침', '기록ID': x.id, '거래처코드': x.code, '거래처명': x.name,
      '압력구분': customer(x.code)?.pressure || '', '일자': x.date, '현재지침': x.meter,
      '이전지침': x.previousMeter, '사용량m3': x.usageM3, '사용량kg': x.kgUsage,
      '계량기초기화': x.meterReset ? 'Y' : 'N', '용기상태': x.vessel,
      '최근잔량': x.level, '메모': x.memo, '기록상태': x.legacy ? '과거' : '신규'
    }));
    state.collections.forEach(x => rows.push({
      '기록유형': '수금', '기록ID': x.id, '거래처코드': x.code, '거래처명': x.name,
      '일자': x.date, '금액': x.amount, '수금방법': x.method, '메모': x.memo,
      '기록상태': x.legacy ? '과거' : '신규'
    }));
    state.sales.forEach(x => rows.push({
      '기록유형': '매출', '기록ID': x.id, '거래처코드': x.code, '거래처명': x.name,
      '압력구분': x.item, '요금단위': x.unit, '단가': x.unitPrice, '일자': x.date,
      '사용량m3': x.qtyM3, '사용량kg': x.kgUsage, '금액': x.amount,
      '품목': x.item, '규격': x.spec, '메모': x.memo,
      '기록상태': x.legacy ? '과거' : '신규', '정산키': x.settleKey
    }));
    const blob = new Blob([toCSV(rows, headers)], { type: 'text/csv;charset=utf-8' });
    downloadBlob(`서원가스_전체자료_${localISO()}.csv`, blob);
    showToast(`거래처 ${state.customers.length}곳 · 검침 ${state.checks.length}건 · 수금 ${state.collections.length}건 · 매출 ${state.sales.length}건을 CSV로 저장합니다.`);
  }
  async function importFile(file) {
    if (!file) return;
    const status = $('#importStatus');
    status.textContent = '파일을 확인하고 있습니다…';
    try {
      const text = await file.text();
      let summary;
      if (file.name.toLowerCase().endsWith('.csv')) {
        summary = importCSVText(text);
      } else {
        let data;
        try { data = JSON.parse(text); } catch (_) { throw new Error('JSON 파일을 읽을 수 없습니다.'); }
        if (data.data && data.app === '서원가스 현장체크 PRO') {
          const restored = data.data;
          const merged = importLegacyObject(restored);
          summary = { type: 'PRO 백업', ...merged };
        } else {
          summary = { type: '기존 현장체크 백업', ...importLegacyObject(data) };
        }
      }
      await persist();
      renderAll();
      const textResult = `${summary.type || '자료'} 가져오기 완료 · 거래처 ${summary.addedCustomers || 0}곳 추가 · 검침 ${summary.addedChecks || 0}건 · 수금 ${summary.addedCollections || 0}건 · 매출 ${summary.addedSales || 0}건`;
      status.textContent = textResult;
      showToast('자료를 합쳤습니다. 기존 자료는 삭제하지 않았습니다.');
      if (state.legacyPendingCount) status.textContent += ` · 기존 앱 미확인 전송 ${state.legacyPendingCount}건은 재전송하지 않고 별도 확인이 필요합니다.`;
    } catch (error) {
      status.textContent = '가져오기 실패: ' + (error.message || '파일 형식을 확인해 주세요.');
      showToast('가져오기에 실패했습니다.', 'error');
    } finally {
      $('#importFile').value = '';
    }
  }
  async function checkStorage() {
    if (!navigator.storage || !navigator.storage.estimate) { $('#storageInfo').textContent = '이 브라우저에서는 저장 공간 정보를 제공하지 않습니다.'; return; }
    try {
      const estimate = await navigator.storage.estimate();
      const used = estimate.usage || 0, quota = estimate.quota || 0;
      const mb = n => (n / 1024 / 1024).toFixed(1);
      $('#storageInfo').textContent = `사용 중 ${mb(used)}MB / 허용량 ${quota ? mb(quota) + 'MB' : '확인 불가'}. 마지막 백업 ${state.settings.lastBackupAt ? dateText(state.settings.lastBackupAt) : '없음'}.`;
    } catch (_) { $('#storageInfo').textContent = '저장 공간 정보를 확인하지 못했습니다.'; }
  }
  function renderAll() {
    renderSelects();
    renderDashboard();
    renderCustomers();
    renderCollections();
    renderReports();
    if ($('#checkCustomer').value) setSelectedCheckCustomer(); else renderCheckPreview();
  }
  function bindEvents() {
    $$('[data-tab]').forEach(btn => btn.addEventListener('click', () => setTab(btn.dataset.tab)));
    $$('[data-go]').forEach(btn => btn.addEventListener('click', () => setTab(btn.dataset.go)));
    document.addEventListener('click', event => {
      const detail = event.target.closest('[data-detail]');
      if (detail) openDetail(detail.dataset.detail);
      const close = event.target.closest('[data-close]');
      if (close) $('#' + close.dataset.close).close();
    });
    $('#addCustomerBtn').addEventListener('click', () => openCustomerDialog(null));
    $('#customerForm').addEventListener('submit', saveCustomer);
    $('#custBillingUnit').addEventListener('change', () => { $('#unitLabel').textContent = $('#custBillingUnit').value; renderUnitPriceConversion(); });
    $('#custUnitPrice').addEventListener('input', renderUnitPriceConversion);
    $('#custPressure').addEventListener('change', renderUnitPriceConversion);
    $('#customerSearch').addEventListener('input', renderCustomers);
    $('#customerFilter').addEventListener('change', renderCustomers);
    $('#supplierFilter').addEventListener('change', renderCustomers);
    $('#checkCustomer').addEventListener('change', () => { $('#meterReset').checked = false; setSelectedCheckCustomer(); });
    $('#checkDate').addEventListener('change', () => { setSelectedCheckCustomer(); renderCheckPreview(); });
    $('#currentMeter').addEventListener('input', renderCheckPreview);
    $('#meterReset').addEventListener('change', renderCheckPreview);
    $('#monthlySettlement').addEventListener('change', renderSettlementPreview);
    $('#checkForm').addEventListener('submit', saveCheck);
    $('#checkForm').addEventListener('reset', () => setTimeout(() => { setDefaultDates(); renderCheckPreview(); }, 0));
    $$('.segmented').forEach(box => box.addEventListener('click', event => {
      const btn = event.target.closest('button[data-state]');
      if (!btn) return;
      $$('button', box).forEach(x => x.classList.toggle('selected', x === btn));
      vesselStatus[box.dataset.vesselSide] = btn.dataset.state;
    }));
    $('#collectionCustomer').addEventListener('change', renderCollections);
    $('#collectionForm').addEventListener('submit', saveCollection);
    $('#collectionForm').addEventListener('reset', () => setTimeout(() => { $('#collectionDate').value = localISO(); renderCollections(); }, 0));
    $$('.amount-chips [data-amount]').forEach(btn => btn.addEventListener('click', () => { $('#collectionAmount').value = btn.dataset.amount; }));
    $('#fillBalance').addEventListener('click', () => { const c = customer($('#collectionCustomer').value); if (c) $('#collectionAmount').value = Math.max(0, Math.round(balanceFor(c))); });
    $('#detailEditBtn').addEventListener('click', () => { const code = selectedCode; $('#detailDialog').close(); openCustomerDialog(code); });
    $('#detailCheckBtn').addEventListener('click', () => { const code = selectedCode; $('#detailDialog').close(); setTab('check'); $('#checkCustomer').value = code; setSelectedCheckCustomer(); });
    $('#detailCollectBtn').addEventListener('click', () => { const code = selectedCode; $('#detailDialog').close(); setTab('collections'); $('#collectionCustomer').value = code; renderCollections(); });
    $('#backupBtn').addEventListener('click', exportBackup);
    $('#csvExportBtn').addEventListener('click', exportCSV);
    $('#reportCsvBtn').addEventListener('click', exportCSV);
    $('#importFile').addEventListener('change', event => importFile(event.target.files && event.target.files[0]));
    $('#storageCheckBtn').addEventListener('click', checkStorage);
  }

  async function boot() {
    bindEvents();
    setDefaultDates();
    try {
      await initializeStorage();
      renderAll();
      await checkStorage();
      $('#saveStatus').textContent = '이 기기에 저장';
    } catch (error) {
      $('#saveStatus').textContent = '저장소 오류';
      showToast(error.message || '저장소를 초기화하지 못했습니다.', 'error');
    }
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* offline cache is optional */ });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
