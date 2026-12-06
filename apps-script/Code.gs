/**
 * 서원가스 현장체크 — Google Apps Script 백엔드
 * ------------------------------------------------------------------
 * 설치 방법 (한 번만)
 * 1. 구글 시트 [확장 프로그램] → [Apps Script] 를 엽니다.
 * 2. 기본 코드를 모두 지우고 이 파일 내용을 그대로 붙여넣습니다.
 * 3. [배포] → [새 배포] → 유형 "웹 앱"
 *    - 설명: 서원가스 현장체크
 *    - 다음 사용자로 실행: "나"
 *    - 액세스 권한: "모든 사용자"
 * 4. 배포 후 나오는 웹 앱 URL(.../exec)을 복사해 앱 [설정]에 붙여넣습니다.
 * 5. 코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전 "새 버전"으로 다시 배포합니다.
 *
 * 시트 구조 (탭 이름이 다르면 아래 CONFIG 만 고치면 됩니다)
 *   거래처현황   : 거래처코드, 거래처명, 연락처, 주소, 최근체크일, 최근계량기,
 *                  용기상태, 최근검침일(V020), 최근검침(V020), 누적매출, 누적수금,
 *                  미수금, 비고, 연락처표시, 연락처 원본명, 구분, 최근잔량,
 *                  공급처, 체적단가(원/m³), 단가기준(예 2026-11-30 저압)
 *   방문·체크기록: 일자, 요일, 거래처코드, 거래처명, 계량기, 용기상태,
 *                  원본 메모, 출처, 잔량(%), 사용량
 *   최근거래내역 : 일자, 거래처코드, 거래처명, 구분, 품목, 규격, 수량, 단가, 금액,
 *                  메모(검침 전~후), 비고
 *                  (수금 저장은 구분·품목 = '수금', 금액, 메모에 수금방법을 적는다)
 *   안전점검표    : 점검일시, 거래처코드, 거래처명, 주소, 전화번호, 성명, 점검연월일,
 *                  시설현황JSON, 점검결과JSON, 개선통지사항, 교체권장사항,
 *                  공급자서명유무, 소비자서명유무, 비고,
 *                  공급자서명이미지, 소비자서명이미지 (data:image/... base64)
 *                  (없으면 첫 저장 때 자동으로 만들고 머리글을 넣습니다)
 */

var VERSION = '1.2.3';

var CONFIG = {
  customers: '거래처현황',
  checks: '방문·체크기록',
  transactions: '최근거래내역',
  inspections: '안전점검표',
  bootstrapChecks: 400,   // 앱 첫 화면에 내려줄 최근 체크 건수
  customerChecks: 40,     // 거래처 상세에 내려줄 체크 건수
  customerTx: 60          // 거래처 상세에 내려줄 거래 건수
};

/* ------------------------------------------------------------------ */
/*  라우팅                                                            */
/* ------------------------------------------------------------------ */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = p.action || 'bootstrap';
  var out;
  try {
    if (action === 'ping') {
      out = {
        ok: true,
        version: VERSION,
        sheet: SpreadsheetApp.getActiveSpreadsheet().getName(),
        time: nowIso()
      };
    } else if (action === 'bootstrap') {
      out = bootstrap(p);
    } else if (action === 'customer') {
      out = customerDetail(p.code);
    } else if (action === 'getInspections') {
      out = getInspections(p.limit);
    } else {
      out = { ok: false, error: '알 수 없는 요청: ' + action };
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return output(out, p.callback);
}

function doPost(e) {
  var out;
  var lock = LockService.getScriptLock();
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);
    else if (e && e.parameter && e.parameter.payload) body = JSON.parse(e.parameter.payload);

    var action = body.action || 'createCheck';
    lock.waitLock(20000);
    try {
      if (action === 'createCheck') out = createCheck(body);
      else if (action === 'saveCollection' || action === 'savePayment') out = saveCollection(body);
      else if (action === 'stopCustomer') out = stopCustomer(body);
      else if (action === 'clearUnpaid') out = clearUnpaid(body);
      else if (action === 'saveInspection') out = saveInspection(body);
      else if (action === 'ping') out = { ok: true, version: VERSION, time: nowIso() };
      else out = { ok: false, error: '알 수 없는 요청: ' + action };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return output(out);
}

function output(obj, callback) {
  var json = JSON.stringify(obj);
  if (callback) {
    return ContentService
      .createTextOutput(callback + '(' + json + ');')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(json)
    .setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/*  조회                                                              */
/* ------------------------------------------------------------------ */

function bootstrap(p) {
  var sheet = sh(CONFIG.customers);
  var map = headerMap(sheet);
  var rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues() : [];
  var customers = [];
  for (var i = 0; i < rows.length; i++) {
    var c = customerFromRow(rows[i], map);
    if (c && c.code) customers.push(c);
  }

  var checks = recentChecks(Number(p.limit) || CONFIG.bootstrapChecks);

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    sheet: SpreadsheetApp.getActiveSpreadsheet().getName(),
    counts: { customers: customers.length, checks: checks.length },
    customers: customers,
    checks: checks
  };
}

function customerDetail(code) {
  code = String(code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var sheet = sh(CONFIG.customers);
  var map = headerMap(sheet);
  var rows = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues() : [];
  var customer = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][map['거래처코드']]).trim() === code) { customer = customerFromRow(rows[i], map); break; }
  }
  if (!customer) return { ok: false, error: '거래처를 찾을 수 없습니다: ' + code };

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    customer: customer,
    checks: checksFor(code, CONFIG.customerChecks),
    transactions: transactionsFor(code, CONFIG.customerTx)
  };
}

function recentChecks(limit) {
  var sheet = sh(CONFIG.checks);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var n = Math.min(limit, last - 1);
  var startRow = last - n + 1;
  var map = headerMap(sheet);
  var values = sheet.getRange(startRow, 1, n, sheet.getLastColumn()).getValues();
  var out = [];
  for (var i = values.length - 1; i >= 0; i--) out.push(checkFromRow(values[i], map));
  return out;
}

function checksFor(code, limit) {
  var sheet = sh(CONFIG.checks);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var map = headerMap(sheet);
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var out = [];
  for (var i = values.length - 1; i >= 0 && out.length < limit; i--) {
    if (String(values[i][map['거래처코드']]).trim() === String(code).trim()) out.push(checkFromRow(values[i], map));
  }
  return out;
}

function transactionsFor(code, limit) {
  var sheet = sh(CONFIG.transactions);
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var map = headerMap(sheet);
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][map['거래처코드']]).trim() === String(code).trim()) {
      var r = values[i];
      out.push({
        date: fmtDate(r[map['일자']]),
        type: String(r[map['구분']] || ''),
        item: String(r[map['품목']] || ''),
        spec: String(r[map['규격']] || ''),
        qty: num(r[map['수량']]),
        price: num(r[map['단가']]),
        amount: num(r[map['금액']]),
        memo: String(r[map['메모(검침 전~후)']] || '')
      });
    }
  }
  /* 시트는 12-02에 최신순으로 올린 뒤 새 줄을 아래에 덧붙여 순서가 섞여 있습니다.
     날짜 내림차순으로 정리해 가장 최근 거래부터 돌려줍니다. */
  out.sort(function (a, b) { if (a.date !== b.date) return a.date < b.date ? 1 : -1; return 0; });
  return out.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/*  체크 저장                                                         */
/* ------------------------------------------------------------------ */

function createCheck(body) {
  var code = String(body.code || '').trim();
  var name = String(body.name || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var acct = sh(CONFIG.customers);
  var acctMap = headerMap(acct);
  var last = acct.getLastRow();
  var rows = acct.getRange(2, 1, Math.max(last - 1, 1), acct.getLastColumn()).getValues();
  var rowIndex = -1, customerRow = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][acctMap['거래처코드']]).trim() === code) { rowIndex = i + 2; customerRow = rows[i]; break; }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);
  if (!name) name = String(customerRow[acctMap['거래처명']] || '');

  var date = body.date ? new Date(body.date) : new Date();
  if (isNaN(date.getTime())) date = new Date();
  var dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))
    ? String(body.date)
    : fmtDate(date);
  var weekday = weekdayKo(parseYmd(dateStr));
  var meter = body.meter === '' || body.meter === null || body.meter === undefined ? '' : num(body.meter);
  var vessel = String(body.vessel || '');
  var level = body.level === '' || body.level === null || body.level === undefined ? '' : num(body.level);
  var memo = String(body.memo || '');

  // 직전 계량기 대비 사용량
  var usage = '';
  var prevMeter = num(customerRow[acctMap['최근계량기']]);
  if (meter !== '' && prevMeter !== '' && prevMeter !== null) {
    var diff = Math.round((Number(meter) - Number(prevMeter)) * 1000) / 1000;
    if (!isNaN(diff) && Math.abs(diff) < 100000) usage = diff;
  }

  var check = sh(CONFIG.checks);
  var cmap = headerMap(check);
  var width = check.getLastColumn();
  var record = new Array(width).fill('');
  record[cmap['일자']] = dateStr;
  record[cmap['요일']] = weekday;
  record[cmap['거래처코드']] = code;
  record[cmap['거래처명']] = name;
  record[cmap['계량기']] = meter;
  record[cmap['용기상태(○사용중·●사용전)']] = vessel;
  record[cmap['원본 메모']] = [name, vessel, meter !== '' ? '[' + meter + ']' : '', memo].filter(String).join(' ').trim();
  record[cmap['출처']] = '현장 체크 앱';
  if (cmap['잔량(%)'] !== undefined) record[cmap['잔량(%)']] = level;
  if (cmap['사용량'] !== undefined) record[cmap['사용량']] = usage;
  check.appendRow(record);

  // 거래처현황 갱신
  acct.getRange(rowIndex, acctMap['최근체크일'] + 1).setValue(dateStr);
  if (meter !== '') acct.getRange(rowIndex, acctMap['최근계량기'] + 1).setValue(meter);
  if (vessel) acct.getRange(rowIndex, acctMap['용기상태(○사용중·●사용전)'] + 1).setValue(vessel);
  if (level !== '' && acctMap['최근잔량'] !== undefined) acct.getRange(rowIndex, acctMap['최근잔량'] + 1).setValue(level);

  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], acctMap);

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    record: {
      date: dateStr,
      weekday: weekday,
      code: code,
      name: name,
      meter: meter,
      vessel: vessel,
      level: level,
      usage: usage,
      memo: memo
    },
    customer: updated
  };
}

/* ------------------------------------------------------------------ */
/*  수금·정산 저장                                                    */
/* ------------------------------------------------------------------ */

/**
 * 수금 한 건 저장
 * body = { code, name, date, amount, method, memo }
 * - 거래처현황의 누적수금에 금액을 더한다 (미수금은 =누적매출-누적수금 수식이면 자동 차감)
 * - 최근거래내역에 기존 수금 줄과 같은 모양으로 1행 남긴다
 */
function saveCollection(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');
  var amount = num(body.amount);
  if (amount === '' || !(Number(amount) > 0)) throw new Error('수금액이 없습니다.');
  amount = Number(amount);

  var acct = sh(CONFIG.customers);
  var map = headerMap(acct);
  var last = acct.getLastRow();
  if (last < 2) throw new Error('거래처 장부가 비어 있습니다.');

  var rows = acct.getRange(2, 1, last - 1, acct.getLastColumn()).getValues();
  var rowIndex = -1, row = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][map['거래처코드']]).trim() === code) { rowIndex = i + 2; row = rows[i]; break; }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);
  var name = String(body.name || row[map['거래처명']] || '');
  var dateStr = fmtDate(body.date) || fmtDate(new Date());
  var method = String(body.method || '');
  var memo = String(body.memo || '');

  // 1) 누적수금 더하기
  var sales = num(row[map['누적매출']]);
  var before = num(row[map['누적수금']]);
  var collected = Number(before === '' ? 0 : before) + amount;
  acct.getRange(rowIndex, map['누적수금'] + 1).setValue(collected);

  // 2) 미수금 — 수식이면 그대로 두고(자동 계산), 숫자면 직접 계산
  if (map['미수금'] !== undefined) {
    var unpaidCell = acct.getRange(rowIndex, map['미수금'] + 1);
    if (!unpaidCell.getFormula()) {
      var beforeUnpaid = num(row[map['미수금']]);
      beforeUnpaid = beforeUnpaid === '' ? 0 : Number(beforeUnpaid);
      var unpaid = sales !== '' ? Number(sales) - collected : beforeUnpaid - amount;
      unpaidCell.setValue(unpaid);
    }
  }

  // 3) 최근거래내역에 수금 1행 (기존 수금 줄과 같은 형식: 구분·품목 = '수금')
  var tx = sh(CONFIG.transactions);
  var tmap = headerMap(tx);
  var width = Math.max(tx.getLastColumn(), 1);
  var rec = new Array(width).fill('');
  rec[tmap['일자']] = dateStr;
  rec[tmap['거래처코드']] = code;
  rec[tmap['거래처명']] = name;
  rec[tmap['구분']] = '수금';
  if (tmap['품목'] !== undefined) rec[tmap['품목']] = '수금';
  if (tmap['금액'] !== undefined) rec[tmap['금액']] = amount;
  var memoCell = [method, memo].filter(String).join(' · ');
  if (tmap['메모(검침 전~후)'] !== undefined) rec[tmap['메모(검침 전~후)']] = memoCell;
  else if (tmap['비고'] !== undefined) rec[tmap['비고']] = memoCell;
  tx.appendRow(rec);

  SpreadsheetApp.flush();   // 미수금 수식이 다시 계산된 뒤 값을 읽는다
  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], map);
  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    date: dateStr,
    amount: amount,
    method: method,
    row: rowIndex,
    txRow: tx.getLastRow(),
    customer: updated
  };
}

/* ------------------------------------------------------------------ */
/*  🚫 거래중지                                                        */
/* ------------------------------------------------------------------ */

/**
 * 거래중지 한 건
 * body = { code, name, date }
 * - 거래처현황 비고에 '거래중지'를 앞에 붙인다 (이미 있으면 그대로 둔다)
 * - 남은 미수금이 있으면 누적수금에 더해 0원으로 정리하고
 *   최근거래내역에 수금 1행('거래중지 미수 정리')을 남긴다
 * - 행은 지우지 않는다. 앱은 비고를 보고 목록에서 숨긴다.
 */
function stopCustomer(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var acct = sh(CONFIG.customers);
  var map = headerMap(acct);
  var last = acct.getLastRow();
  if (last < 2) throw new Error('거래처 장부가 비어 있습니다.');

  var rows = acct.getRange(2, 1, last - 1, acct.getLastColumn()).getValues();
  var rowIndex = -1, row = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][map['거래처코드']]).trim() === code) { rowIndex = i + 2; row = rows[i]; break; }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);

  var name = String(body.name || row[map['거래처명']] || '');
  var dateStr = fmtDate(body.date) || fmtDate(new Date());
  var note = String(row[map['비고']] || '').trim();
  var warnings = [];

  // 이미 거래중지된 곳은 두 번 정리하지 않는다 (버튼을 두 번 눌러도 안전)
  if (note.indexOf('거래중지') >= 0) {
    SpreadsheetApp.flush();
    var same = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], map);
    return { ok: true, version: VERSION, time: nowIso(), date: dateStr, cleared: 0,
             already: true, row: rowIndex, customer: same, warnings: ['이미 거래중지된 거래처입니다'] };
  }

  // 1) 비고 — 기존 비고 앞에 붙인다
  acct.getRange(rowIndex, map['비고'] + 1).setValue(note ? '거래중지 · ' + note : '거래중지');

  // 2) 남은 미수금 정리
  var unpaid = num(row[map['미수금']]);
  var cleared = 0;
  if (unpaid !== '' && Number(unpaid) > 0) {
    cleared = Number(unpaid);
    var before = num(row[map['누적수금']]);
    var collected = Number(before === '' ? 0 : before) + cleared;
    acct.getRange(rowIndex, map['누적수금'] + 1).setValue(collected);

    // 미수금은 수식(=누적매출-누적수금)이면 두고, 숫자면 0으로
    var unpaidCell = acct.getRange(rowIndex, map['미수금'] + 1);
    if (!unpaidCell.getFormula()) unpaidCell.setValue(0);

    // 3) 최근거래내역에 수금 1행 (saveCollection 과 같은 모양)
    var tx = sh(CONFIG.transactions);
    var tmap = headerMap(tx);
    var width = Math.max(tx.getLastColumn(), 1);
    var rec = new Array(width).fill('');
    rec[tmap['일자']] = dateStr;
    rec[tmap['거래처코드']] = code;
    rec[tmap['거래처명']] = name;
    rec[tmap['구분']] = '수금';
    if (tmap['품목'] !== undefined) rec[tmap['품목']] = '수금';
    if (tmap['금액'] !== undefined) rec[tmap['금액']] = cleared;
    if (tmap['메모(검침 전~후)'] !== undefined) rec[tmap['메모(검침 전~후)']] = '거래중지 미수 정리';
    else if (tmap['비고'] !== undefined) rec[tmap['비고']] = '거래중지 미수 정리';
    tx.appendRow(rec);
  }

  SpreadsheetApp.flush();   // 미수금 수식이 다시 계산된 뒤 값을 읽는다
  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], map);
  var left = updated ? num(updated.unpaid) : '';
  if (left !== '' && Number(left) !== 0) {
    warnings.push('미수금이 0원이 되지 않았습니다 (남은 금액 ' + left + ')');
  }
  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    date: dateStr,
    cleared: cleared,
    row: rowIndex,
    txRow: cleared ? tx.getLastRow() : null,
    customer: updated,
    warnings: warnings
  };
}

/* ------------------------------------------------------------------ */
/*  🧹 미수금 삭제                                                     */
/* ------------------------------------------------------------------ */

/**
 * 미수금 삭제 한 건
 * body = { code, name, date }
 * - 거래처는 그대로 두고(거래중지 아님) 남은 미수금만 0원으로 맞춘다
 * - 미수금 > 0 : 누적수금에 미수금을 더하고, 미수금은 수식이면 두고 숫자면 0
 *                최근거래내역에 수금 1행('미수금 삭제')을 남긴다
 * - 미수금 < 0 : 누적수금을 누적매출과 맞추고(수식이 아니면 미수금 0),
 *                최근거래내역에 조정 1행을 남긴다
 * - 미수금 = 0 : 아무 것도 바꾸지 않고 alreadyZero: true, cleared: 0
 * - 비고(거래중지)는 건드리지 않는다.
 */
function clearUnpaid(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var acct = sh(CONFIG.customers);
  var map = headerMap(acct);
  var last = acct.getLastRow();
  if (last < 2) throw new Error('거래처 장부가 비어 있습니다.');

  var rows = acct.getRange(2, 1, last - 1, acct.getLastColumn()).getValues();
  var rowIndex = -1, row = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][map['거래처코드']]).trim() === code) { rowIndex = i + 2; row = rows[i]; break; }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);

  var name = String(body.name || row[map['거래처명']] || '');
  var dateStr = fmtDate(body.date) || fmtDate(new Date());
  var warnings = [];

  // 현재 미수금 — 수식이면 누적매출 - 누적수금 으로 계산한다
  var sales = num(row[map['누적매출']]);
  var before = num(row[map['누적수금']]);
  var collected = Number(before === '' ? 0 : before);
  var unpaidCell = acct.getRange(rowIndex, map['미수금'] + 1);
  var isFormula = !!unpaidCell.getFormula();
  var rawUnpaid = num(row[map['미수금']]);
  var unpaid;
  if (isFormula) unpaid = Number(sales === '' ? 0 : sales) - collected;
  else if (rawUnpaid === '') unpaid = Number(sales === '' ? 0 : sales) - collected;
  else unpaid = Number(rawUnpaid);

  if (!(Math.abs(unpaid) > 0)) {
    SpreadsheetApp.flush();
    var same = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], map);
    return { ok: true, version: VERSION, time: nowIso(), date: dateStr, cleared: 0,
             adjusted: 0, alreadyZero: true, row: rowIndex, customer: same,
             warnings: ['미수금이 이미 0원입니다'] };
  }

  var cleared = 0;
  var adjusted = 0;
  var tx = sh(CONFIG.transactions);
  var tmap = headerMap(tx);
  var width = Math.max(tx.getLastColumn(), 1);
  var rec = new Array(width).fill('');
  rec[tmap['일자']] = dateStr;
  rec[tmap['거래처코드']] = code;
  rec[tmap['거래처명']] = name;

  if (unpaid > 0) {
    // 미수금을 수금으로 돌려 0원으로 (거래처는 계속 유지)
    cleared = unpaid;
    acct.getRange(rowIndex, map['누적수금'] + 1).setValue(collected + cleared);
    if (!isFormula) unpaidCell.setValue(0);

    rec[tmap['구분']] = '수금';
    if (tmap['품목'] !== undefined) rec[tmap['품목']] = '수금';
    if (tmap['금액'] !== undefined) rec[tmap['금액']] = cleared;
    if (tmap['메모(검침 전~후)'] !== undefined) rec[tmap['메모(검침 전~후)']] = '미수금 삭제';
    else if (tmap['비고'] !== undefined) rec[tmap['비고']] = '미수금 삭제';
    tx.appendRow(rec);
  } else {
    // 선수금(미수금 음수) — 누적수금을 누적매출과 맞춰 0원으로
    adjusted = -unpaid;
    var target = Number(sales === '' ? collected + unpaid : sales);
    acct.getRange(rowIndex, map['누적수금'] + 1).setValue(target);
    if (!isFormula) unpaidCell.setValue(0);

    rec[tmap['구분']] = '조정';
    if (tmap['품목'] !== undefined) rec[tmap['품목']] = '조정';
    if (tmap['금액'] !== undefined) rec[tmap['금액']] = adjusted;
    if (tmap['메모(검침 전~후)'] !== undefined) rec[tmap['메모(검침 전~후)']] = '미수금 삭제(선수금 정리)';
    else if (tmap['비고'] !== undefined) rec[tmap['비고']] = '미수금 삭제(선수금 정리)';
    tx.appendRow(rec);
  }

  SpreadsheetApp.flush();   // 미수금 수식이 다시 계산된 뒤 값을 읽는다
  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], map);
  var left = updated ? num(updated.unpaid) : '';
  if (left !== '' && Number(left) !== 0) {
    warnings.push('미수금이 0원이 되지 않았습니다 (남은 금액 ' + left + ')');
  }
  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    date: dateStr,
    cleared: cleared,
    adjusted: adjusted,
    row: rowIndex,
    txRow: tx.getLastRow(),
    customer: updated,
    warnings: warnings
  };
}

/* ------------------------------------------------------------------ */
/*  안전점검표 ([별지 3의3] 소비설비 안전점검표)                      */
/* ------------------------------------------------------------------ */

var INSPECTION_HEADERS = [
  '점검일시', '거래처코드', '거래처명', '주소', '전화번호', '성명', '점검연월일',
  '시설현황JSON', '점검결과JSON', '개선통지사항', '교체권장사항',
  '공급자서명유무', '소비자서명유무', '비고',
  '공급자서명이미지', '소비자서명이미지'
];

/** 구글 시트 한 칸에 넣을 수 있는 글자 수(50,000)에서 여유를 둔 서명 이미지 상한 */
var MAX_SIG_CHARS = 45000;

/** 안전점검표 탭을 찾고, 없으면 머리글까지 만들어 둔다.
 *  기존 탭에 서명 이미지 열이 없으면 머리글만 덧붙이고 A~N 데이터는 건드리지 않는다. */
function inspectionsSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.inspections);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.inspections);
    sheet.getRange(1, 1, 1, INSPECTION_HEADERS.length).setValues([INSPECTION_HEADERS]);
    sheet.getRange(1, 1, 1, INSPECTION_HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
    return sheet;
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, INSPECTION_HEADERS.length).setValues([INSPECTION_HEADERS]);
    sheet.getRange(1, 1, 1, INSPECTION_HEADERS.length).setFontWeight('bold');
    return sheet;
  }
  var map = headerMap(sheet);
  var missing = [];
  for (var i = 0; i < INSPECTION_HEADERS.length; i++) {
    if (map[INSPECTION_HEADERS[i]] === undefined) missing.push(INSPECTION_HEADERS[i]);
  }
  if (missing.length) {
    var startCol = sheet.getLastColumn() + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sheet;
}

/** 웹 앱에서 저장한 점검표 목록 (최근 것부터) */
function getInspections(limit) {
  var sheet = inspectionsSheet();
  var last = sheet.getLastRow();
  if (last < 2) return { ok: true, version: VERSION, time: nowIso(), rows: [] };
  var map = headerMap(sheet);
  var n = Math.min(Number(limit) || 30, last - 1);
  var start = last - n + 1;
  var values = sheet.getRange(start, 1, n, sheet.getLastColumn()).getValues();
  var rows = [];
  for (var i = values.length - 1; i >= 0; i--) rows.push(inspectionFromRow(values[i], map));
  return { ok: true, version: VERSION, time: nowIso(), count: rows.length, rows: rows };
}

/** 점검표 한 건 저장 — 같은 날 같은 거래처 점검이 있으면 그 줄을 갱신한다. */
function saveInspection(body) {
  var sheet = inspectionsSheet();
  var map = headerMap(sheet);
  var width = Math.max(sheet.getLastColumn(), INSPECTION_HEADERS.length);

  var dateStr = fmtDate(body.inspectDate) || fmtDate(new Date());
  var code = String(body.code || '').trim();
  var name = String(body.name || '').trim();
  if (!name && !code) throw new Error('거래처명이 없습니다.');

  var stamp = String(body.savedAt || nowIso());
  var facility = body.facility ? (typeof body.facility === 'string' ? body.facility : JSON.stringify(body.facility)) : '';
  var results = body.results ? (typeof body.results === 'string' ? body.results : JSON.stringify(body.results)) : '';

  // 서명 이미지(data URL). 빈 값이면 기존 행의 서명을 보존하고,
  // 앱이 "지우기"를 눌러 supSigClear/cusSigClear 를 보내면 비운다.
  var warnings = [];
  var supSig = sigValue(body.supSig, '공급자', warnings);
  var cusSig = sigValue(body.cusSig, '소비자', warnings);

  var record = new Array(width).fill('');
  record[map['점검일시']] = stamp;
  record[map['거래처코드']] = code;
  record[map['거래처명']] = name;
  record[map['주소']] = String(body.address || '');
  record[map['전화번호']] = String(body.phone || '');
  record[map['성명']] = String(body.person || '');
  record[map['점검연월일']] = dateStr;
  record[map['시설현황JSON']] = facility;
  record[map['점검결과JSON']] = results;
  record[map['개선통지사항']] = String(body.improve || '');
  record[map['교체권장사항']] = String(body.replace || '');
  record[map['공급자서명유무']] = body.supplierSigned || supSig ? 'O' : '';
  record[map['소비자서명유무']] = body.consumerSigned || cusSig ? 'O' : '';
  record[map['비고']] = String(body.memo || '');
  if (map['공급자서명이미지'] !== undefined) record[map['공급자서명이미지']] = supSig;
  if (map['소비자서명이미지'] !== undefined) record[map['소비자서명이미지']] = cusSig;

  var found = -1;
  if (sheet.getLastRow() > 1) {
    var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
    for (var i = rows.length - 1; i >= 0; i--) {
      var r = rows[i];
      var rDate = fmtDate(r[map['점검연월일']]);
      var rCode = String(r[map['거래처코드']] || '').trim();
      var rName = String(r[map['거래처명']] || '').trim();
      var same = rDate === dateStr && ((code && rCode === code) || (!code && rName === name));
      if (same) { found = i + 2; break; }
    }
  }

  if (found > 0) {
    // 빈 서명은 기존 이미지 보존 (명시적으로 지우겠다고 한 경우만 비움)
    var old = sheet.getRange(found, 1, 1, width).getValues()[0];
    if (map['공급자서명이미지'] !== undefined) {
      if (body.supSigClear) record[map['공급자서명이미지']] = '';
      else if (!supSig) record[map['공급자서명이미지']] = old[map['공급자서명이미지']];
    }
    if (map['소비자서명이미지'] !== undefined) {
      if (body.cusSigClear) record[map['소비자서명이미지']] = '';
      else if (!cusSig) record[map['소비자서명이미지']] = old[map['소비자서명이미지']];
    }
    sheet.getRange(found, 1, 1, width).setValues([record]);
  } else {
    sheet.appendRow(record);
  }

  return {
    ok: true, version: VERSION, time: nowIso(),
    row: found > 0 ? found : sheet.getLastRow(),
    updated: found > 0,
    signatures: {
      sup: String(record[map['공급자서명이미지']] || '').length,
      cus: String(record[map['소비자서명이미지']] || '').length
    },
    warnings: warnings,
    inspection: inspectionFromRow(record, map)
  };
}

/** 서명 data URL 검증 — data:image 로 시작하는 값만 받고, 너무 크면 저장하지 않고 알린다. */
function sigValue(v, who, warnings) {
  if (v === null || v === undefined) return '';
  var s = String(v).trim();
  if (!s) return '';
  if (s.indexOf('data:image/') !== 0) {
    warnings.push(who + ' 서명이 이미지 형식이 아니라 저장하지 않았습니다');
    return '';
  }
  if (s.length > MAX_SIG_CHARS) {
    warnings.push(who + ' 서명 이미지가 너무 커서(' + s.length + '자) 저장하지 않았습니다. 앱에서 다시 저장해 주세요');
    return '';
  }
  return s;
}

function inspectionFromRow(r, map) {
  function json(v) {
    if (!v) return {};
    if (typeof v === 'object') return v;
    try { return JSON.parse(String(v)); } catch (e) { return {}; }
  }
  return {
    savedAt: String(r[map['점검일시']] || ''),
    code: String(r[map['거래처코드']] || '').trim(),
    name: String(r[map['거래처명']] || ''),
    address: String(r[map['주소']] || ''),
    phone: String(r[map['전화번호']] || ''),
    person: String(r[map['성명']] || ''),
    inspectDate: fmtDate(r[map['점검연월일']]),
    facility: json(r[map['시설현황JSON']]),
    results: json(r[map['점검결과JSON']]),
    improve: String(r[map['개선통지사항']] || ''),
    replace: String(r[map['교체권장사항']] || ''),
    supplierSigned: String(r[map['공급자서명유무']] || '') !== '',
    consumerSigned: String(r[map['소비자서명유무']] || '') !== '',
    memo: String(r[map['비고']] || ''),
    supSig: map['공급자서명이미지'] !== undefined ? String(r[map['공급자서명이미지']] || '') : '',
    cusSig: map['소비자서명이미지'] !== undefined ? String(r[map['소비자서명이미지']] || '') : ''
  };
}

/* ------------------------------------------------------------------ */
/*  도우미                                                            */
/* ------------------------------------------------------------------ */

function sh(name) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!s) throw new Error('시트를 찾을 수 없습니다: ' + name);
  return s;
}

function headerMap(sheet) {
  var width = Math.max(sheet.getLastColumn(), 1);
  var head = sheet.getRange(1, 1, 1, width).getValues()[0];
  var map = {};
  for (var i = 0; i < head.length; i++) {
    var key = String(head[i] || '').trim();
    if (key) map[key] = i;
  }
  return map;
}

function customerFromRow(r, map) {
  var code = String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim();
  if (!code || code === '합계' || code === '총합계') return null;
  var meter = num(r[map['최근계량기']]);
  var reading = num(r[map['최근검침(V020)']]);
  return {
    code: code,
    name: String(r[map['거래처명']] || ''),
    phone: String(r[map['연락처']] || ''),
    address: String(r[map['주소']] || ''),
    lastCheck: fmtDate(r[map['최근체크일']]),
    lastMeter: meter,
    vessel: String(r[map['용기상태(○사용중·●사용전)']] || ''),
    lastReadingDate: fmtDate(r[map['최근검침일(V020)']]),
    lastReading: reading,
    sales: num(r[map['누적매출']]),
    collected: num(r[map['누적수금']]),
    unpaid: num(r[map['미수금']]),
    note: String(r[map['비고']] || ''),
    contactNote: String(r[map['연락처표시']] || ''),
    rawName: String(r[map['연락처 원본명']] || ''),
    kind: String(r[map['구분']] || ''),
    level: map['최근잔량'] !== undefined ? num(r[map['최근잔량']]) : '',
    unitPrice: map['체적단가'] !== undefined ? num(r[map['체적단가']]) : '',
    priceBasis: map['단가기준'] !== undefined ? String(r[map['단가기준']] || '') : ''
  };
}

function checkFromRow(r, map) {
  return {
    date: fmtDate(r[map['일자']]),
    weekday: String(r[map['요일']] || ''),
    code: String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim(),
    name: String(r[map['거래처명']] || ''),
    meter: num(r[map['계량기']]),
    vessel: String(r[map['용기상태(○사용중·●사용전)']] || ''),
    memo: String(r[map['원본 메모']] || ''),
    source: String(r[map['출처']] || ''),
    level: map['잔량(%)'] !== undefined ? num(r[map['잔량(%)']]) : '',
    usage: map['사용량'] !== undefined ? num(r[map['사용량']]) : ''
  };
}

function num(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v;
  var n = Number(String(v).replace(/,/g, '').replace(/\s/g, ''));
  return isNaN(n) ? '' : n;
}

function fmtDate(v) {
  if (v === null || v === undefined || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    var tz = Session.getScriptTimeZone() || 'Asia/Seoul';
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  var s = String(v).trim();
  var m = s.match(/^(\d{4})[-.\/]\s?(\d{1,2})[-.\/]\s?(\d{1,2})/);
  if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  return s;
}

function pad(n) { n = String(n); return n.length < 2 ? '0' + n : n; }

function parseYmd(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function weekdayKo(d) {
  return ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
}

function nowIso() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss");
}

/** 설치 확인용 — 편집기에서 실행하면 시트 구조를 점검합니다. */
function testSetup() {
  var report = [];
  [CONFIG.customers, CONFIG.checks, CONFIG.transactions, CONFIG.inspections].forEach(function (name) {
    var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    report.push(name + ': ' + (s ? (s.getLastRow() - 1) + '행' : '없음'));
  });
  Logger.log(report.join('\n'));
  return report.join('\n');
}
