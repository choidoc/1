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
 *                  공급처, 체적단가(원/m³), 단가기준(예 2026-11-30 저압),
 *                  사업자번호, 세금계산서(‘Y’면 전자세금계산서 발행 대상)
 *                  (U·V열은 1.3.5에서 추가 — 없으면 saveCustomerInfo가 머리글을 만듭니다)
 *   방문·체크기록: 일자, 요일, 거래처코드, 거래처명, 계량기, 용기상태,
 *                  원본 메모, 출처, 잔량(%), 사용량
 *   최근거래내역 : 일자, 거래처코드, 거래처명, 구분, 품목, 규격, 수량, 단가, 금액,
 *                  메모(검침 전~후), 비고
 *                  (수금 저장은 구분·품목 = '수금', 금액, 메모에 수금방법을 적는다)
 *                  (월말 정산은 구분='매출', 품목=저압/준저압, 규격='m³', 메모='전월지침~이번지침')
 *   안전점검표    : 점검일시, 거래처코드, 거래처명, 주소, 전화번호, 성명, 점검연월일,
 *                  시설현황JSON, 점검결과JSON, 개선통지사항, 교체권장사항,
 *                  공급자서명유무, 소비자서명유무, 비고,
 *                  공급자서명이미지, 소비자서명이미지 (data:image/... base64)
 *                  (없으면 첫 저장 때 자동으로 만들고 머리글을 넣습니다)
 *   거래처사진    : 사진ID, 등록일시, 거래처코드, 거래처명, 메모, 파일명,
 *                  Drive파일ID, 크기KB, 상태  (1.3.6 — 사진은 드라이브 폴더에,
 *                  목록은 이 탭에. 첫 사진을 올릴 때 탭과 머리글을 만듭니다)
 *   요청로그      : 요청ID, 시각, 액션, 응답JSON  (1.3.7 — 같은 요청ID가 다시 오면
 *                  처음 응답을 그대로 돌려줘 중복 저장을 막습니다. reqStatus 로 확인)
 *   통화기록      : 일시, 구분, 발신번호, 연락처이름, 거래처코드, 거래처명, 비고
 *                  (1.3.8 — MacroDroid 등에서 logCall 로 수신/부재중 자동 기록.
 *                   15xx/16xx/18xx/080 및 농협·고객센터 등은 자동 제외)
 *
 * 1.3.8 변경 — 통화기록 탭·logCall(수신/부재중 자동 기록 + 대표번호·농협 제외 + 거래처 매칭)·calls
 * 1.3.9 변경 — 통화기록 일시를 텍스트('YYYY-MM-DD HH:MM:SS')로 저장하고, callsList 는 시트에
 *              보이는 숫자 그대로 문자열로 내려줍니다(스프레드시트 타임존이 UTC여도 +9시간 밀리지 않게).
 * 1.4.0 변경 — 🔐 비밀 토큰 잠금: API_TOKEN 상수 또는 스크립트 속성 API_TOKEN 이 설정되어 있으면
 *              doGet(e.parameter.token)·doPost(JSON body.token) 이 맞을 때만 응답하고, 다르면
 *              { ok:false, error:'unauthorized', message:'접근 토큰이 맞지 않습니다' } 를 돌려줍니다.
 *              둘 다 비어 있으면 예전처럼 토큰 없이 동작합니다(배포 전·미설정 호환).
 */

var VERSION = '1.4.0';

/* 🔐 비밀 토큰 (v1.4.0)
 * - 공개 저장소에는 실제 토큰 값을 적지 마세요. 여기 API_TOKEN 은 비워 두고,
 *   Apps Script 편집기의 [프로젝트 설정] → [스크립트 속성]에 이름 API_TOKEN,
 *   값 '임의의 긴 문자열' 로 넣는 것을 권합니다(스크립트 속성 값은 저장소에 올라가지 않음).
 * - API_TOKEN 상수나 스크립트 속성 API_TOKEN 중 하나라도 비어 있지 않으면 토큰 검사가 켜지고,
 *   앱에서 보내는 token 파라미터(POST 는 JSON body.token)가 같아야 응답합니다.
 * - 둘 다 비어 있으면 예전처럼 토큰 없이 동작합니다. */
var API_TOKEN = '';

function apiToken_() {
  var hard = String(API_TOKEN || '').trim();
  if (hard) return hard;
  try {
    return String(PropertiesService.getScriptProperties().getProperty('API_TOKEN') || '').trim();
  } catch (err) { return ''; }
}

function tokenOk_(token) {
  var need = apiToken_();
  if (!need) return true;
  return String(token == null ? '' : token).trim() === need;
}

function unauthorizedOut_() {
  return { ok: false, error: 'unauthorized', message: '접근 토큰이 맞지 않습니다' };
}

/* 📷 거래처 사진을 모아 두는 구글 드라이브 폴더 (서원가스_거래처_사진) */
var PHOTO_FOLDER_ID = '1FJw77h4tBVRHIHJeogUx_uXRJTycTunk';

var CONFIG = {
  customers: '거래처현황',
  checks: '방문·체크기록',
  transactions: '최근거래내역',
  inspections: '안전점검표',
  photos: '거래처사진',
  requestLog: '요청로그',
  callLog: '통화기록',
  bootstrapChecks: 400,   // 앱 첫 화면에 내려줄 최근 체크 건수
  customerChecks: 40,     // 거래처 상세에 내려줄 체크 건수
  customerTx: 600          // 거래처 상세에 내려줄 거래 건수 (작년까지 날짜별 내역에 쓰려고 늘림)
};

/* ------------------------------------------------------------------ */
/*  라우팅                                                            */
/* ------------------------------------------------------------------ */

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!tokenOk_(p.token)) return output(unauthorizedOut_(), p.callback);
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
      out = customerDetail(p.code, p.tx);
    } else if (action === 'getInspections') {
      out = getInspections(p.limit);
    } else if (action === 'inspectionSummary') {
      out = inspectionSummary();
    } else if (action === 'visitSuggest') {
      out = visitSuggest();
    } else if (action === 'photos') {
      out = photosList(p.code);
    } else if (action === 'photoImage') {
      out = photoImage(p.fileId);
    } else if (action === 'reqStatus') {
      var hit = p.reqId ? findRequestResult(String(p.reqId)) : null;
      out = hit ? { ok: true, found: true, response: hit } : { ok: true, found: false };
    } else if (action === 'fullBackup') {
      out = fullBackup();
    } else if (action === 'logCall') {
      var lock = LockService.getScriptLock();
      lock.waitLock(15000);
      try {
        out = logCall(p);
      } finally {
        lock.releaseLock();
      }
    } else if (action === 'calls') {
      out = callsList(p.limit);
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

    var tok = body.token != null ? body.token : ((e && e.parameter && e.parameter.token) || '');
    if (!tokenOk_(tok)) {
      var deny = unauthorizedOut_();
      return output(deny);
    }

    var action = body.action || 'createCheck';
    var reqId = String(body.reqId || '').trim();
    lock.waitLock(20000);
    try {
      var saved = reqId ? findRequestResult(reqId) : null;
      if (saved) {
        out = saved;                       // 같은 요청ID가 다시 오면 처음 응답을 그대로 돌려준다
      } else {
        if (action === 'createCheck') out = createCheck(body);
        else if (action === 'updateCheck') out = updateCheck(body);
        else if (action === 'deleteCheck') out = deleteCheck(body);
        else if (action === 'saveCollection' || action === 'savePayment') out = saveCollection(body);
        else if (action === 'updateCollection') out = updateCollection(body);
        else if (action === 'stopCustomer') out = stopCustomer(body);
        else if (action === 'clearUnpaid') out = clearUnpaid(body);
        else if (action === 'saveInspection') out = saveInspection(body);
        else if (action === 'saveCustomerInfo') out = saveCustomerInfo(body);
        else if (action === 'photoUpload') out = photoUpload(body);
        else if (action === 'photoDelete') out = photoDelete(body);
        else if (action === 'logCall') out = logCall(body);
        else if (action === 'ping') out = { ok: true, version: VERSION, time: nowIso() };
        else out = { ok: false, error: '알 수 없는 요청: ' + action };
        if (reqId && out && out.ok) rememberRequest(reqId, action, out);
      }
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
/*  🔁 요청 기록 — 같은 요청ID가 다시 오면 처음 응답을 그대로 돌려준다    */
/*  no-cors 로 보내 응답을 못 읽은 기록을 다시 보낼 때 중복 저장을 막는다 */
/* ------------------------------------------------------------------ */
var REQ_LOG_KEEP = 800;

function requestLogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = ss.getSheetByName(CONFIG.requestLog);
  if (!s) {
    s = ss.insertSheet(CONFIG.requestLog);
    s.getRange(1, 1, 1, 4).setValues([['요청ID', '시각', '액션', '응답JSON']]);
    s.setFrozenRows(1);
  }
  return s;
}

function findRequestResult(reqId) {
  reqId = String(reqId || '').trim();
  if (!reqId) return null;
  var s = requestLogSheet_();
  var last = s.getLastRow();
  if (last < 2) return null;
  var ids = s.getRange(2, 1, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === reqId) {
      var row = s.getRange(i + 2, 1, 1, 4).getValues()[0];
      try { return JSON.parse(String(row[3])); } catch (e) { return { ok: true }; }
    }
  }
  return null;
}

function rememberRequest(reqId, action, out) {
  try {
    var json = JSON.stringify(out);
    if (json.length > 45000) return;   // 셀 글자 수 제한(5만) — 너무 큰 응답은 기록 생략
    var s = requestLogSheet_();
    s.appendRow([reqId, nowIso(), action, json]);
    var last = s.getLastRow();
    if (last > REQ_LOG_KEEP + 1) s.deleteRows(2, last - REQ_LOG_KEEP - 1);
  } catch (e) { /* 기록 실패가 본 요청을 막지 않게 */ }
}

/* 시트 3탭(거래처현황·방문·체크기록·최근거래내역)을 통째로 돌려준다 (v1.3.7) */
function fullBackup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var out = { ok: true, version: VERSION, time: nowIso(), sheet: ss.getName(), tabs: {} };
  var names = [CONFIG.customers, CONFIG.checks, CONFIG.transactions];
  for (var i = 0; i < names.length; i++) {
    var s = ss.getSheetByName(names[i]);
    if (!s) { out.tabs[names[i]] = { headers: [], rows: [] }; continue; }
    var v = s.getDataRange().getValues();
    out.tabs[names[i]] = { headers: v.length ? v[0] : [], rows: v.length > 1 ? v.slice(1) : [] };
  }
  return out;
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

function customerDetail(code, txLimit) {
  code = String(code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');
  txLimit = Math.max(1, Math.min(Number(txLimit) || CONFIG.customerTx, 2000));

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
    transactions: transactionsFor(code, txLimit)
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
  for (var i = values.length - 1; i >= 0; i--) out.push(checkFromRow(values[i], map, startRow + i));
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
    if (String(values[i][map['거래처코드']]).trim() === String(code).trim()) out.push(checkFromRow(values[i], map, i + 2));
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
        row: i + 2,   // 시트 최근거래내역의 실제 행 번호 — 수금 수정 때 그 줄을 정확히 찾는 데 씁니다
        code: String(code),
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
     날짜 내림차순으로 정리해 가장 최근 거래부터 돌려줍니다.
     같은 날짜 안에서는 수금이 위, 매출이 아래이고, 같은 구분이면 시트 행 번호(row)가 큰 줄이 위
     (2026-12-23 v1.4.41 웹앱 정렬과 같은 규칙 — 반영하려면 Apps Script 재배포 필요). */
  out.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    var ca = String(a.type) === '수금' ? 0 : 1, cb = String(b.type) === '수금' ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return b.row - a.row;
  });
  return out.slice(0, limit);
}

/* ------------------------------------------------------------------ */
/*  체크 저장                                                         */
/* ------------------------------------------------------------------ */

/*
 * 체크 한 건 저장
 * body = { code, name, date, meter, vessel, level, memo,
 *          monthlySettlement?, unitPrice?, closeDate? }
 * - monthlySettlement: true 이면 그 달 말일 자 매출을 최근거래내역에 함께 만든다(월말 정산).
 *   수량 = 이번 계량기 - 거래처현황 '최근검침(V020)'(직전 말일 지침), 단가 = 보낸 단가 또는 체적단가.
 *   같은 거래처·같은 말일의 체적 매출이 이미 있으면 중복으로 만들지 않고 알린다.
 * - 정산을 못 해도 체크 기록 자체는 저장하고, 응답의 settlement에 이유를 담아 돌려준다.
 */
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
  var meterReset = isTrue(body.meterReset);

  // 직전 계량기 대비 사용량 (계량기 교체·초기화면 새 기준으로 저장하고 사용량은 계산하지 않는다)
  var usage = '';
  var prevMeter = num(customerRow[acctMap['최근계량기']]);
  if (meterReset) {
    usage = '';
  } else if (meter !== '' && prevMeter !== '' && prevMeter !== null) {
    var diff = Math.round((Number(meter) - Number(prevMeter)) * 1000) / 1000;
    if (!isNaN(diff) && Math.abs(diff) < 100000) usage = diff;
  }

  // 월말 정산은 먼저 검사해 두고(체크 기록은 그대로 저장), 실제 매출은 체크를 저장한 뒤에 만든다
  var plan = null;
  if (isTrue(body.monthlySettlement) && !meterReset) {
    plan = planMonthlySettlement(body, code, name, dateStr, meter, customerRow, acctMap);
    plan.code = code;
    plan.name = name;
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
  if (meterReset && meter !== '') {
    if (acctMap['최근검침일(V020)'] !== undefined) acct.getRange(rowIndex, acctMap['최근검침일(V020)'] + 1).setValue(dateStr);
    if (acctMap['최근검침(V020)'] !== undefined) acct.getRange(rowIndex, acctMap['최근검침(V020)'] + 1).setValue(meter);
  }

  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], acctMap);

  var settlement = null;
  if (plan) {
    if (plan.ok) {
      updated = applyMonthlySettlement(plan, acct, acctMap, rowIndex, customerRow) || updated;
      settlement = plan;
    } else {
      settlement = plan;   // { ok:false, reason:'…' } — 체크만 저장하고 이유를 알린다
    }
  }

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    settlement: settlement,
    record: {
      row: check.getLastRow(),
      date: dateStr,
      weekday: weekday,
      code: code,
      name: name,
      meter: meter,
      vessel: vessel,
      level: level,
      usage: usage,
      memo: memo,
      meterReset: meterReset
    },
    customer: updated
  };
}

/* ------------------------------------------------------------------ */
/*  📅 월말 정산 (25일~말일 체크 → 그 달 말일 매출)                    */
/* ------------------------------------------------------------------ */

function isTrue(v) {
  if (v === true) return true;
  var s = String(v === null || v === undefined ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'y' || s === 'yes' || s === 'on';
}

/** 날짜(YYYY-MM-DD)가 속한 달의 말일을 YYYY-MM-DD로 돌려줍니다. */
function monthEndOf(dateStr) {
  var m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  var y = Number(m[1]), mo = Number(m[2]);
  if (!(mo >= 1 && mo <= 12)) return '';
  var end = new Date(y, mo, 0);   // 다음 달 0일 = 이번 달 말일
  return y + '-' + pad(mo) + '-' + pad(end.getDate());
}

/**
 * 월말 정산 계획을 세우고, 못 하면 이유를 돌려줍니다(체크 기록은 그대로 저장).
 * 수량·금액은 아직 쓰지 않고, 중복·직전 지침·단가를 먼저 확인만 합니다.
 */
function planMonthlySettlement(body, code, name, dateStr, meter, customerRow, acctMap) {
  var closeDate = String(body.closeDate || '').trim();
  var settleDate = /^\d{4}-\d{2}-\d{2}$/.test(closeDate) ? closeDate : monthEndOf(dateStr);
  if (!settleDate) return { ok: false, reason: '체크 날짜를 알 수 없어 말일을 계산하지 못했습니다' };

  if (meter === '' || meter === null || meter === undefined) {
    return { ok: false, date: settleDate, reason: '월말 정산은 계량기 숫자가 있어야 합니다' };
  }
  var prev = num(customerRow[acctMap['최근검침(V020)']]);
  if (prev === '') {
    return { ok: false, date: settleDate, reason: '직전 말일 검침(최근검침)이 없어 사용량을 계산할 수 없습니다' };
  }

  var price = num(body.unitPrice);
  if (price === '' || !(Number(price) > 0)) price = num(customerRow[acctMap['체적단가']]);
  if (price === '' || !(Number(price) > 0)) {
    return { ok: false, date: settleDate, prev: prev, reason: '체적단가가 없습니다 — 단가를 넣어 주세요' };
  }

  var qty = Math.round((Number(meter) - Number(prev)) * 1000) / 1000;
  if (!(qty > 0)) {
    return { ok: false, date: settleDate, prev: prev, price: Number(price),
             reason: '이번 계량기(' + meter + ')가 직전 말일 지침(' + prev + ')보다 작거나 같습니다' };
  }

  // 같은 거래처·같은 말일의 체적 매출이 이미 있으면 중복으로 만들지 않는다
  var tx = sh(CONFIG.transactions);
  var tmap = headerMap(tx);
  var lastTx = tx.getLastRow();
  if (lastTx >= 2) {
    var txRows = tx.getRange(2, 1, lastTx - 1, tx.getLastColumn()).getValues();
    for (var i = 0; i < txRows.length; i++) {
      var r = txRows[i];
      if (String(r[tmap['거래처코드']] === null ? '' : r[tmap['거래처코드']]).trim() !== code) continue;
      if (isoAny(r[tmap['일자']]) !== settleDate) continue;
      if (tmap['규격'] !== undefined && String(r[tmap['규격']] || '').replace(/\s/g, '') !== 'm³') continue;
      return { ok: false, date: settleDate, prev: prev, price: Number(price), qty: qty,
               reason: settleDate + ' 자 체적 매출이 이미 있어 새로 만들지 않았습니다' };
    }
  }

  var basis = String(customerRow[acctMap['단가기준']] || '');
  var item = basis.indexOf('준저압') >= 0 ? '준저압' : '저압';
  var amount = Math.round(qty * Number(price));

  return {
    ok: true,
    date: settleDate,
    prev: Number(prev),
    meter: Number(meter),
    qty: qty,
    price: Number(price),
    amount: amount,
    item: item,
    memo: prev + '~' + meter,
    txRow: 0
  };
}

/** 월말 정산 계획대로 최근거래내역에 매출 1행을 넣고 거래처현황 검침·누적매출·미수금을 맞춥니다. */
function applyMonthlySettlement(plan, acct, amap, rowIndex, customerRow) {
  var tx = sh(CONFIG.transactions);
  var tmap = headerMap(tx);
  var width = Math.max(tx.getLastColumn(), 1);
  var rec = new Array(width).fill('');
  rec[tmap['일자']] = plan.date;
  rec[tmap['거래처코드']] = plan.code;
  rec[tmap['거래처명']] = plan.name;
  rec[tmap['구분']] = '매출';
  if (tmap['품목'] !== undefined) rec[tmap['품목']] = plan.item;
  if (tmap['규격'] !== undefined) rec[tmap['규격']] = 'm³';
  if (tmap['수량'] !== undefined) rec[tmap['수량']] = plan.qty;
  if (tmap['단가'] !== undefined) rec[tmap['단가']] = plan.price;
  if (tmap['금액'] !== undefined) rec[tmap['금액']] = plan.amount;
  if (tmap['메모(검침 전~후)'] !== undefined) rec[tmap['메모(검침 전~후)']] = plan.memo;
  tx.appendRow(rec);
  plan.txRow = tx.getLastRow();

  // 거래처현황 — 최근검침을 이번 말일 지침으로, 누적매출·미수금에 금액을 더한다
  acct.getRange(rowIndex, amap['최근검침일(V020)'] + 1).setValue(plan.date);
  acct.getRange(rowIndex, amap['최근검침(V020)'] + 1).setValue(plan.meter);

  var salesCell = acct.getRange(rowIndex, amap['누적매출'] + 1);
  if (!salesCell.getFormula()) {
    var sales = num(customerRow[amap['누적매출']]);
    salesCell.setValue(Number(sales === '' ? 0 : sales) + plan.amount);
  }
  if (amap['미수금'] !== undefined) {
    var unpaidCell = acct.getRange(rowIndex, amap['미수금'] + 1);
    if (!unpaidCell.getFormula()) {
      var unpaid = num(customerRow[amap['미수금']]);
      unpaidCell.setValue(Number(unpaid === '' ? 0 : unpaid) + plan.amount);
    }
  }

  SpreadsheetApp.flush();   // 미수금 수식이 다시 계산된 뒤 값을 읽는다
  return customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], amap);
}

/* ------------------------------------------------------------------ */
/*  ✏️ 체크 기록 수정·삭제                                            */
/* ------------------------------------------------------------------ */

/**
 * 체크 기록 한 건 수정
 * body = { code, row, date, meter, vessel, level, memo, orig: { date, meter, vessel, memo } }
 * - row(시트 행 번호)와 orig(앱이 보던 원래 값)를 대조해 같은 행일 때만 고칩니다.
 *   행 번호가 어긋났으면 같은 내용의 행을 찾아 하나뿐일 때만 고칩니다.
 * - 원본 메모는 이름·용기상태·계량기를 앞에 붙인 형식이라 바뀐 값으로 다시 만듭니다.
 *   다만 날짜만 바꾼 경우처럼 나머지가 그대로면 원래 메모를 그대로 둡니다.
 * - 사용량은 이 기록 바로 앞 기록의 계량기로 다시 계산합니다.
 * - 거래처현황 요약(최근체크일·최근계량기·용기상태·최근잔량)을 남은 기록 기준으로 다시 계산합니다.
 */
function updateCheck(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var found = findCheckRow(code, body);
  var sheet = found.sheet, map = found.map, row = found.row;
  var old = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];

  var name = String(old[map['거래처명']] || body.name || '').trim();
  var dateStr = body.date ? isoAny(body.date) : isoAny(old[map['일자']]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error('날짜가 올바르지 않습니다: ' + body.date);

  var meter = emptyToBlank(body.meter) === '' ? '' : num(body.meter);
  if (meter !== '' && isNaN(Number(meter))) throw new Error('계량기가 숫자가 아닙니다: ' + body.meter);
  var vessel = body.vessel === undefined || body.vessel === null
    ? String(old[map['용기상태(○사용중·●사용전)']] || '')
    : String(body.vessel).trim();
  var level;
  if (body.level === undefined) level = map['잔량(%)'] !== undefined ? num(old[map['잔량(%)']]) : '';
  else level = emptyToBlank(body.level) === '' ? '' : (num(body.level) === '' ? '' : num(body.level));

  var oldRaw = String(old[map['원본 메모']] || '');
  var oldMeter = num(old[map['계량기']]);
  var oldVessel = String(old[map['용기상태(○사용중·●사용전)']] || '');
  var oldClean = cleanMemoText(oldRaw, name);
  var memo = body.memo === undefined || body.memo === null ? oldClean : String(body.memo).trim();

  var coreSame = sameNum(meter, oldMeter) && normVessel(vessel) === normVessel(oldVessel) && memo === oldClean;
  var rawMemo = coreSame ? oldRaw : [name, vessel, meter !== '' ? '[' + meter + ']' : '', memo].filter(String).join(' ').trim();

  var usage = '';
  if (meter !== '') {
    var prev = prevMeterFor(code, dateStr, row);
    if (prev !== '') {
      var diff = Math.round((Number(meter) - Number(prev)) * 1000) / 1000;
      if (!isNaN(diff) && Math.abs(diff) < 100000) usage = diff;
    }
  }

  sheet.getRange(row, map['일자'] + 1).setValue(dateStr);
  if (map['요일'] !== undefined) sheet.getRange(row, map['요일'] + 1).setValue(weekdayKo(parseYmd(dateStr)));
  sheet.getRange(row, map['거래처명'] + 1).setValue(name);
  sheet.getRange(row, map['계량기'] + 1).setValue(meter);
  sheet.getRange(row, map['용기상태(○사용중·●사용전)'] + 1).setValue(vessel);
  sheet.getRange(row, map['원본 메모'] + 1).setValue(rawMemo);
  if (map['잔량(%)'] !== undefined) sheet.getRange(row, map['잔량(%)'] + 1).setValue(level);
  if (map['사용량'] !== undefined) sheet.getRange(row, map['사용량'] + 1).setValue(usage);

  var updatedCustomer = recalcCustomerChecks(code);
  var record = checkFromRow(sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0], map, row);

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    row: row,
    record: record,
    customer: updatedCustomer
  };
}

/**
 * 체크 기록 한 건 삭제
 * body = { code, row, orig: { date, meter, vessel, memo } }
 * - 수정과 같은 대조를 거쳐 그 행만 지웁니다.
 * - 지운 뒤 거래처현황 요약을 남은 기록 기준으로 다시 계산합니다 (남은 기록이 없으면 비웁니다).
 */
function deleteCheck(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var found = findCheckRow(code, body);
  var sheet = found.sheet, map = found.map, row = found.row;
  var old = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var record = checkFromRow(old, map, row);

  sheet.deleteRow(row);

  var updatedCustomer = recalcCustomerChecks(code);

  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    row: row,
    deleted: record,
    customer: updatedCustomer
  };
}

/** 앱이 보낸 row·orig와 맞는 체크 행을 찾습니다. 못 찾거나 여럿이면 멈춥니다. */
function findCheckRow(code, body) {
  var sheet = sh(CONFIG.checks);
  var map = headerMap(sheet);
  var last = sheet.getLastRow();
  if (last < 2) throw new Error('체크 기록이 없습니다.');
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var orig = body.orig || {};
  var has = function (k) { return Object.prototype.hasOwnProperty.call(orig, k); };

  /* 식별은 거래처코드 + 날짜 + 계량기 + 용기상태로 합니다.
     메모는 앱·시트에서 잘리는 일이 있어 식별에 쓰지 않습니다. */
  function same(r) {
    var rcode = String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim();
    if (rcode !== code) return false;
    if (has('date') && isoAny(r[map['일자']]) !== isoAny(orig.date)) return false;
    if (has('meter') && !sameNum(num(r[map['계량기']]), num(orig.meter))) return false;
    if (has('vessel') && normVessel(String(r[map['용기상태(○사용중·●사용전)']] || '')) !== normVessel(String(orig.vessel || ''))) return false;
    return true;
  }

  var want = Number(body.row);
  if (want >= 2 && want <= last && same(values[want - 2])) {
    return { sheet: sheet, map: map, row: want };
  }

  var hits = [];
  for (var i = 0; i < values.length; i++) if (same(values[i])) hits.push(i + 2);
  if (hits.length === 1) return { sheet: sheet, map: map, row: hits[0] };
  if (!hits.length) throw new Error('해당 체크 기록을 찾지 못했습니다. 앱에서 새로 고침한 뒤 다시 해 주세요.');
  throw new Error('같은 내용의 체크 기록이 ' + hits.length + '건이라 어느 것인지 가릴 수 없습니다. 앱에서 새로 고침한 뒤 다시 해 주세요.');
}

/** 같은 거래처에서 dateStr·row보다 앞선 계량기 기록을 찾습니다. */
function prevMeterFor(code, dateStr, row) {
  var sheet = sh(CONFIG.checks);
  var map = headerMap(sheet);
  var last = sheet.getLastRow();
  if (last < 2) return '';
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var bestDate = '', bestRow = -1, bestMeter = '';
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    if (String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim() !== code) continue;
    if (i + 2 === row) continue;
    var m = num(r[map['계량기']]);
    if (m === '') continue;
    var d = isoAny(r[map['일자']]);
    if (!d) continue;
    if (d > dateStr || (d === dateStr && i + 2 > row)) continue;
    if (!bestDate || d > bestDate || (d === bestDate && i + 2 > bestRow)) {
      bestDate = d; bestRow = i + 2; bestMeter = m;
    }
  }
  return bestMeter;
}

/**
 * 거래처현황 요약을 그 거래처의 남은 체크 기록으로 다시 계산합니다.
 * - 최근체크일: 가장 최근 기록의 날짜
 * - 최근계량기·용기상태·최근잔량: 최근 기록부터 거슬러 올라가 값이 있는 가장 가까운 기록
 * - 기록이 하나도 없으면 모두 빈 값으로
 */
function recalcCustomerChecks(code) {
  var acct = sh(CONFIG.customers);
  var amap = headerMap(acct);
  var lastA = acct.getLastRow();
  if (lastA < 2) return null;
  var arows = acct.getRange(2, 1, lastA - 1, acct.getLastColumn()).getValues();
  var rowIndex = -1;
  for (var i = 0; i < arows.length; i++) {
    if (String(arows[i][amap['거래처코드']] === null ? '' : arows[i][amap['거래처코드']]).trim() === code) { rowIndex = i + 2; break; }
  }
  if (rowIndex < 0) return null;

  var sheet = sh(CONFIG.checks);
  var map = headerMap(sheet);
  var last = sheet.getLastRow();
  var recs = [];
  if (last >= 2) {
    var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
    for (var j = 0; j < values.length; j++) {
      var r = values[j];
      if (String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim() !== code) continue;
      recs.push({
        date: isoAny(r[map['일자']]),
        row: j + 2,
        meter: num(r[map['계량기']]),
        vessel: String(r[map['용기상태(○사용중·●사용전)']] || '').trim(),
        level: map['잔량(%)'] !== undefined ? num(r[map['잔량(%)']]) : ''
      });
    }
  }
  recs.sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b.row - a.row;
  });

  var lastDate = recs.length ? recs[0].date : '';
  var meter = '', vessel = '', level = '';
  for (var k = 0; k < recs.length; k++) {
    if (meter === '' && recs[k].meter !== '') meter = recs[k].meter;
    if (vessel === '' && recs[k].vessel !== '') vessel = recs[k].vessel;
    if (level === '' && recs[k].level !== '') level = recs[k].level;
    if (meter !== '' && vessel !== '' && level !== '') break;
  }

  acct.getRange(rowIndex, amap['최근체크일'] + 1).setValue(lastDate);
  acct.getRange(rowIndex, amap['최근계량기'] + 1).setValue(meter);
  acct.getRange(rowIndex, amap['용기상태(○사용중·●사용전)'] + 1).setValue(vessel);
  if (amap['최근잔량'] !== undefined) acct.getRange(rowIndex, amap['최근잔량'] + 1).setValue(level);

  SpreadsheetApp.flush();
  return customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], amap);
}

/** 원본 메모("이름 ○○|●● [1234] 메모")에서 사람이 쓴 메모만 남깁니다. 앱의 memoText와 같은 규칙입니다. */
function cleanMemoText(raw, name) {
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

function emptyToBlank(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function sameNum(a, b) {
  var ea = (a === '' || a === null || a === undefined);
  var eb = (b === '' || b === null || b === undefined);
  if (ea && eb) return true;
  if (ea || eb) return false;
  return Math.abs(Number(a) - Number(b)) < 0.0005;
}

function normVessel(v) {
  return String(v || '').replace(/\s/g, '').replace(/[·\-]/g, '');
}

/** 날짜 셀이 Date·문자열·엑셀 일련번호 어느 것으로 와도 YYYY-MM-DD로 */
function isoAny(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) {
      var d = new Date(Math.round((v - 25569) * 86400000));
      if (!isNaN(d.getTime())) return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
    }
    return String(v);
  }
  return fmtDate(v);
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
/*  ✏️ 수금 기록 수정                                                  */
/* ------------------------------------------------------------------ */

/**
 * 수금 기록 한 건 수정
 * body = { code, row, date, amount, method, memo, orig: { date, amount, memo } }
 * - 최근거래내역에서 구분이 '수금'인 그 줄을 찾아 일자·금액·메모([수금방법 · 비고])를 고칩니다.
 * - row(시트 행 번호)와 orig(앱이 보던 원래 값)를 대조해 같은 행일 때만 고칩니다.
 *   행 번호가 어긋났으면 같은 내용의 수금 줄을 찾아 하나뿐일 때만 고칩니다.
 * - 금액이 바뀌면 거래처현황 누적수금을 (새 금액 - 원래 금액)만큼 증감하고,
 *   미수금은 수식이면 그대로 두고 숫자면 =누적매출-누적수금 으로 다시 계산합니다.
 */
function updateCollection(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var amount = num(body.amount);
  if (amount === '' || !(Number(amount) > 0)) throw new Error('수금액이 없습니다.');
  amount = Number(amount);

  var found = findCollectionRow(code, body);
  var sheet = found.sheet, map = found.map, row = found.row;
  var old = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var oldDate = isoAny(old[map['일자']]);
  var oldAmountRaw = num(old[map['금액']]);
  var oldAmount = oldAmountRaw === '' ? 0 : Number(oldAmountRaw);
  var oldMemo = memoOfTx(old, map);

  var dateStr = body.date ? isoAny(body.date) : oldDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error('날짜가 올바르지 않습니다: ' + body.date);

  // 메모 칸에는 [수금방법 · 비고] 를 saveCollection 과 같은 모양으로 넣습니다.
  // 둘 다 안 보낸 요청이면 원래 메모를 그대로 둡니다.
  var newMemo = oldMemo;
  if (body.method !== undefined || body.memo !== undefined) {
    newMemo = [emptyToBlank(body.method), emptyToBlank(body.memo)].filter(String).join(' · ');
  }

  sheet.getRange(row, map['일자'] + 1).setValue(dateStr);
  if (map['금액'] !== undefined) sheet.getRange(row, map['금액'] + 1).setValue(amount);
  setTxMemo(sheet, map, row, newMemo);

  // 거래처현황 — 누적수금을 차액만큼 옮기고 미수금을 다시 계산
  var acct = sh(CONFIG.customers);
  var amap = headerMap(acct);
  var lastA = acct.getLastRow();
  if (lastA < 2) throw new Error('거래처 장부가 비어 있습니다.');
  var arows = acct.getRange(2, 1, lastA - 1, acct.getLastColumn()).getValues();
  var rowIndex = -1, crow = null;
  for (var i = 0; i < arows.length; i++) {
    if (String(arows[i][amap['거래처코드']] === null ? '' : arows[i][amap['거래처코드']]).trim() === code) {
      rowIndex = i + 2; crow = arows[i]; break;
    }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);

  var delta = Math.round((amount - oldAmount) * 100) / 100;
  if (delta !== 0) {
    var before = num(crow[amap['누적수금']]);
    var collected = Math.round((Number(before === '' ? 0 : before) + delta) * 100) / 100;
    acct.getRange(rowIndex, amap['누적수금'] + 1).setValue(collected);

    if (amap['미수금'] !== undefined) {
      var unpaidCell = acct.getRange(rowIndex, amap['미수금'] + 1);
      if (!unpaidCell.getFormula()) {
        var sales = num(crow[amap['누적매출']]);
        var beforeUnpaid = num(crow[amap['미수금']]);
        beforeUnpaid = beforeUnpaid === '' ? 0 : Number(beforeUnpaid);
        unpaidCell.setValue(sales !== '' ? Number(sales) - collected : beforeUnpaid - delta);
      }
    }
  }

  SpreadsheetApp.flush();   // 미수금 수식이 다시 계산된 뒤 값을 읽는다
  var updated = customerFromRow(acct.getRange(rowIndex, 1, 1, acct.getLastColumn()).getValues()[0], amap);
  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    row: row,
    delta: delta,
    record: {
      row: row,
      date: dateStr,
      amount: amount,
      memo: newMemo
    },
    customer: updated
  };
}

/** 최근거래내역 한 줄의 메모 — '메모(검침 전~후)' 열이 있으면 그 값, 없으면 '비고' */
function memoOfTx(r, map) {
  var col = map['메모(검침 전~후)'] !== undefined ? map['메모(검침 전~후)'] : map['비고'];
  if (col === undefined) return '';
  var v = r[col];
  return String(v === null || v === undefined ? '' : v);
}

function setTxMemo(sheet, map, row, value) {
  var col = map['메모(검침 전~후)'] !== undefined ? map['메모(검침 전~후)'] : map['비고'];
  if (col === undefined) return;
  sheet.getRange(row, col + 1).setValue(value);
}

/** 앱이 보낸 row·orig와 맞는 수금 줄을 찾습니다. 못 찾거나 여럿이면 멈춥니다. */
function findCollectionRow(code, body) {
  var sheet = sh(CONFIG.transactions);
  var map = headerMap(sheet);
  var last = sheet.getLastRow();
  if (last < 2) throw new Error('거래 내역이 없습니다.');
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var orig = body.orig || {};
  var has = function (k) { return Object.prototype.hasOwnProperty.call(orig, k); };
  var key = function (v) { return String(v === null || v === undefined ? '' : v).replace(/\s/g, ''); };

  /* 식별은 거래처코드 + 구분(수금) + 원래 날짜·금액·메모입니다.
     앱이 보던 그 줄이 맞는지 원래 값과 대조합니다. */
  function same(r) {
    var rcode = String(r[map['거래처코드']] === null ? '' : r[map['거래처코드']]).trim();
    if (rcode !== code) return false;
    var rtype = String(r[map['구분']] === null ? '' : r[map['구분']]).trim();
    if (rtype !== '수금') return false;
    if (map['일자'] !== undefined && has('date') && isoAny(r[map['일자']]) !== isoAny(orig.date)) return false;
    if (has('amount') && !sameNum(num(r[map['금액']]), num(orig.amount))) return false;
    if (has('memo') && key(memoOfTx(r, map)) !== key(orig.memo)) return false;
    return true;
  }

  var want = Number(body.row);
  if (want >= 2 && want <= last && same(values[want - 2])) {
    return { sheet: sheet, map: map, row: want };
  }

  var hits = [];
  for (var i = 0; i < values.length; i++) if (same(values[i])) hits.push(i + 2);
  if (hits.length === 1) return { sheet: sheet, map: map, row: hits[0] };
  if (!hits.length) throw new Error('해당 수금 기록을 찾지 못했습니다. 앱에서 새로 고침한 뒤 다시 해 주세요.');
  throw new Error('같은 내용의 수금 기록이 ' + hits.length + '건이라 어느 것인지 가릴 수 없습니다. 앱에서 새로 고침한 뒤 다시 해 주세요.');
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

/** 안전점검표 요약 — 거래처별 점검 여부만 가볍게(서명 이미지 없이) 돌려준다.
 *  앱 목록·상세의 ‘최근 점검일 / 미점검’ 표시에 씁니다. */
function inspectionSummary() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.inspections);
  if (!sheet || sheet.getLastRow() < 2) {
    return { ok: true, version: VERSION, time: nowIso(), count: 0, rows: [] };
  }
  var map = headerMap(sheet);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var code = String(r[map['거래처코드']] === null || r[map['거래처코드']] === undefined ? '' : r[map['거래처코드']]).trim();
    var name = String(r[map['거래처명']] || '');
    if (!code && !name) continue;
    out.push({
      code: code,
      name: name,
      date: fmtDate(r[map['점검연월일']]),
      savedAt: String(r[map['점검일시']] || ''),
      supplierSigned: map['공급자서명유무'] !== undefined ? String(r[map['공급자서명유무']] || '') !== '' : '',
      consumerSigned: map['소비자서명유무'] !== undefined ? String(r[map['소비자서명유무']] || '') !== '' : ''
    });
  }
  return { ok: true, version: VERSION, time: nowIso(), count: out.length, rows: out };
}

/** 🗓️ 방문 탭 추천 — ① 잔량 25% 이하 ② 작년 이맘때(±7일) 방문·매출이 있던 곳.
 *  작년 이맘때 곳은 21일 안에, 잔량 부족은 7일 안에 다녀왔으면 뺀다. */
function visitSuggest() {
  var LOW = 25, RECENT = 21, LOW_RECENT = 7, CAP = 15;

  var tz = Session.getScriptTimeZone() || 'Asia/Seoul';
  var now = new Date();
  var today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)), dd = Number(today.slice(8, 10));
  var lyDate = new Date(y - 1, m - 1, dd);          // 작년 같은 날
  var from = Utilities.formatDate(new Date(lyDate.getFullYear(), lyDate.getMonth(), lyDate.getDate() - 7), tz, 'yyyy-MM-dd');
  var to = Utilities.formatDate(new Date(lyDate.getFullYear(), lyDate.getMonth(), lyDate.getDate() + 7), tz, 'yyyy-MM-dd');

  var ly = {};
  var checks = sh(CONFIG.checks);
  if (checks.getLastRow() > 1) {
    var cmap = headerMap(checks);
    var cv = checks.getRange(2, 1, checks.getLastRow() - 1, checks.getLastColumn()).getValues();
    for (var i = 0; i < cv.length; i++) {
      var r = cv[i];
      var d = isoAny(r[cmap['일자']]);
      var code = String(r[cmap['거래처코드']] === null ? '' : r[cmap['거래처코드']]).trim();
      if (!code || !d || d < from || d > to) continue;
      if (!ly[code] || d > ly[code]) ly[code] = d;
    }
  }

  var tx = sh(CONFIG.transactions);
  if (tx.getLastRow() > 1) {
    var tmap = headerMap(tx);
    var tv = tx.getRange(2, 1, tx.getLastRow() - 1, tx.getLastColumn()).getValues();
    for (var j = 0; j < tv.length; j++) {
      var r2 = tv[j];
      var d2 = isoAny(r2[tmap['일자']]);
      var code2 = String(r2[tmap['거래처코드']] === null ? '' : r2[tmap['거래처코드']]).trim();
      if (!code2 || !d2 || d2 < from || d2 > to) continue;
      if (!ly[code2] || d2 > ly[code2]) ly[code2] = d2;
    }
  }

  var acct = sh(CONFIG.customers);
  var amap = headerMap(acct);
  var rows = acct.getLastRow() > 1 ? acct.getRange(2, 1, acct.getLastRow() - 1, acct.getLastColumn()).getValues() : [];
  var todayMs = new Date(y, m - 1, dd).getTime();
  var items = [];
  for (var k = 0; k < rows.length; k++) {
    var c = customerFromRow(rows[k], amap);
    if (!c || !c.code) continue;
    if (String(c.note || '').indexOf('거래중지') >= 0) continue;
    var lv = c.level;
    var isLow = lv !== '' && lv !== null && Number(lv) <= LOW;
    var lyDateS = ly[c.code] || '';
    if (!isLow && !lyDateS) continue;

    /* 마지막 방문일 — 실제 체크한 날과 V020 검침일(그 달 말일로 적히는 정산 관례) 중 실제 날짜.
       웹앱·미니앱 lastVisit 과 같은 규칙 (2026-12-27 v1.4.48 — 재배포해야 웹앱 방문 추천에 반영).
       1) 아직 오지 않은 날(예 12-31)이면 검침일을 버린다
       2) 같은 달에 최근체크일 <= 최근검침일이면 검침일은 말일 정산일 → 실제 체크일을 쓴다 */
    var lc = c.lastCheck || '', rd = c.lastReadingDate || '';
    if (lc === today) continue;   /* v1.4.52 — 오늘 이미 체크한 곳은 무조건 제외 */
    if (rd && rd > today) rd = '';
    if (lc && rd && lc <= rd && lc.slice(0, 7) === rd.slice(0, 7)) rd = '';
    var last = (lc && rd) ? (lc >= rd ? lc : rd) : (lc || rd);
    var days = null;
    if (last) {
      var p = last.split('-');
      if (p.length === 3) days = Math.round((todayMs - new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])).getTime()) / 86400000);
    }
    var lim = isLow ? LOW_RECENT : RECENT;
    if (days !== null && days < lim) continue;
    items.push({
      c: c.code, n: c.name, k: c.kind || '',
      lv: isLow ? Number(lv) : '', ly: lyDateS, d: days, lc: last, sp: c.supplier || ''
    });
  }
  items.sort(function (a, b) {
    var la = a.lv !== '' ? 1 : 0, lb = b.lv !== '' ? 1 : 0;
    if (la !== lb) return lb - la;
    if (la && a.lv !== b.lv) return a.lv - b.lv;
    var da = a.d === null ? 100000 : a.d, db = b.d === null ? 100000 : b.d;
    return db - da;
  });

  return {
    ok: true, version: VERSION, time: nowIso(), today: today, window: { from: from, to: to },
    counts: {
      low: items.filter(function (x) { return x.lv !== ''; }).length,
      lastYear: items.filter(function (x) { return x.ly; }).length,
      total: items.length
    },
    items: items.slice(0, CAP)
  };
}

/** 머리글에 없는 열이 있으면 시트 맨 오른쪽에 만들어 넣고, 다시 읽은 머리글 map을 돌려준다. */
function ensureColumns(sheet, names) {
  var map = headerMap(sheet);
  var missing = [];
  for (var i = 0; i < names.length; i++) {
    if (map[names[i]] === undefined) missing.push(names[i]);
  }
  if (missing.length) {
    var startCol = sheet.getLastColumn() + 1;
    sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight('bold');
    map = headerMap(sheet);
  }
  return map;
}

/** 사업자등록번호를 ‘000-00-00000’ 모양으로 (숫자 10자리만 들어오면 다듬는다). */
function bizNoText(v) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return '';
  var d = s.replace(/[^0-9]/g, '');
  if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 5) + '-' + d.slice(5);
  return s.slice(0, 24);
}

/** 세금계산서 발행 대상 표시 — Y·O·대상·true 를 모두 ‘대상’으로 본다. */
function taxFlag(v) {
  var s = String(v === null || v === undefined ? '' : v).trim().toUpperCase();
  return s === 'Y' || s === 'O' || s === 'TRUE' || s === '1' || s === '대상';
}

/** 거래처의 사업자번호·세금계산서 발행 대상 저장 (거래처현황 U·V열). */
function saveCustomerInfo(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');

  var sheet = sh(CONFIG.customers);
  var map = ensureColumns(sheet, ['사업자번호', '세금계산서']);

  var last = sheet.getLastRow();
  if (last < 2) throw new Error('거래처가 없습니다.');
  var rows = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var rowIndex = -1;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i][map['거래처코드']] === null ? '' : rows[i][map['거래처코드']]).trim() === code) {
      rowIndex = i + 2;
      break;
    }
  }
  if (rowIndex < 0) throw new Error('거래처를 찾을 수 없습니다: ' + code);

  var changed = {};
  if (body.bizNo !== undefined && body.bizNo !== null) {
    var biz = bizNoText(body.bizNo);
    sheet.getRange(rowIndex, map['사업자번호'] + 1).setValue(biz);
    changed.bizNo = biz;
  }
  if (body.taxInvoice !== undefined && body.taxInvoice !== null) {
    var tax = taxFlag(body.taxInvoice) ? 'Y' : '';
    sheet.getRange(rowIndex, map['세금계산서'] + 1).setValue(tax);
    changed.taxInvoice = tax;
  }

  var updated = customerFromRow(sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0], map);
  return { ok: true, version: VERSION, time: nowIso(), row: rowIndex, changed: changed, customer: updated };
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
/*  📷 거래처 사진                                                     */
/* ------------------------------------------------------------------ */
/*
 * 사진은 구글 드라이브 폴더(PHOTO_FOLDER_ID)에 두고, 장부 시트의
 * '거래처사진' 탭이 그 목록을 가집니다.
 *   사진ID | 등록일시 | 거래처코드 | 거래처명 | 메모 | 파일명 | Drive파일ID | 크기KB | 상태
 * 지운 사진은 줄을 지우지 않고 상태만 '삭제'로 바꿉니다(되살릴 수 있게).
 */

var PHOTO_HEADERS = ['사진ID', '등록일시', '거래처코드', '거래처명', '메모', '파일명', 'Drive파일ID', '크기KB', '상태'];

/** 거래처사진 탭을 찾고, 없거나 비었으면 머리글까지 만들어 둔다. */
function photosSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.photos);
  if (!sheet) sheet = ss.insertSheet(CONFIG.photos);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, PHOTO_HEADERS.length).setValues([PHOTO_HEADERS]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function photoFromRow(r, map) {
  function g(k) { return map[k] === undefined ? '' : r[map[k]]; }
  var code = String(g('거래처코드') === null ? '' : g('거래처코드')).trim();
  return {
    id: String(g('사진ID') || '').trim(),
    savedAt: String(g('등록일시') || '').trim(),
    code: code,
    name: String(g('거래처명') || ''),
    caption: String(g('메모') || ''),
    fileName: String(g('파일명') || ''),
    fileId: String(g('Drive파일ID') || '').trim(),
    sizeKb: num(g('크기KB')),
    state: String(g('상태') || '활성').trim() || '활성'
  };
}

/** GET ?action=photos[&code=49] — 살아 있는(상태 ≠ 삭제) 사진 목록, 최신 등록 순.
 *  code 가 없으면 전체 거래처의 사진을 돌려줍니다. */
function photosList(code) {
  code = String(code || '').trim();
  var sheet = photosSheet();
  var last = sheet.getLastRow();
  if (last < 2) return { ok: true, version: VERSION, time: nowIso(), count: 0, photos: [] };
  var map = headerMap(sheet);
  var values = sheet.getRange(2, 1, last - 1, sheet.getLastColumn()).getValues();
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var p = photoFromRow(values[i], map);
    if (!p.id && !p.fileId) continue;
    if (p.state === '삭제') continue;
    if (code && p.code !== code) continue;
    out.push(p);
  }
  out.sort(function (a, b) {
    if (a.savedAt !== b.savedAt) return a.savedAt < b.savedAt ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
  return { ok: true, version: VERSION, time: nowIso(), count: out.length, photos: out };
}

/** GET ?action=photoImage&fileId=... — 드라이브 사진 한 장을 data URL 로.
 *  (앱은 이 값을 <img> 에 넣어 썬네일·큰 사진을 그립니다) */
function photoImage(fileId) {
  fileId = String(fileId || '').trim();
  if (!fileId) throw new Error('파일ID가 없습니다.');
  var blob = DriveApp.getFileById(fileId).getBlob();
  var type = blob.getContentType() || 'image/jpeg';
  if (type.indexOf('image/') !== 0) type = 'image/jpeg';
  return {
    ok: true,
    version: VERSION,
    time: nowIso(),
    fileId: fileId,
    mimeType: type,
    dataUrl: 'data:' + type + ';base64,' + Utilities.base64Encode(blob.getBytes())
  };
}

/** 사진 파일명 — 쓸 수 없는 글자를 지우고, 비면 코드_이름_시각.jpg 로 만든다. */
function photoFileName(v, code, name) {
  var s = String(v || '').replace(/[\\\/:*?"<>|\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) {
    var tz = Session.getScriptTimeZone() || 'Asia/Seoul';
    s = pad(code) + '_' + String(name || '사진').replace(/[\\\/:*?"<>|\s]/g, '') + '_' +
      Utilities.formatDate(new Date(), tz, 'yyyyMMdd_HHmmss') + '.jpg';
  }
  if (!/\.(jpe?g|png|webp)$/i.test(s)) s += '.jpg';
  return s.slice(0, 120);
}

/** POST action=photoUpload {code, name, caption, fileName, dataUrl}
 *  → 드라이브에 올리고 거래처사진 탭에 한 줄 추가. */
function photoUpload(body) {
  var code = String(body.code || '').trim();
  if (!code) throw new Error('거래처코드가 없습니다.');
  var name = String(body.name || '').trim();
  var caption = String(body.caption || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  var dataUrl = String(body.dataUrl || '');
  var m = dataUrl.match(/^data:([^;]+);base64,([\s\S]*)$/);
  if (!m) throw new Error('사진 데이터가 아닙니다.');

  var mime = String(m[1] || 'image/jpeg');
  if (mime.indexOf('image/') !== 0) throw new Error('사진 파일만 올릴 수 있습니다.');
  var bytes = Utilities.base64Decode(m[2]);
  if (!bytes || !bytes.length) throw new Error('사진이 비어 있습니다.');
  if (bytes.length > 4 * 1024 * 1024) throw new Error('사진이 너무 큽니다(4MB 이하).');

  var fileName = photoFileName(body.fileName, code, name);
  var blob = Utilities.newBlob(bytes, mime, fileName);
  var folder = DriveApp.getFolderById(PHOTO_FOLDER_ID);
  var file = folder.createFile(blob);

  var tz = Session.getScriptTimeZone() || 'Asia/Seoul';
  var now = new Date();
  var savedAt = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm:ss');
  /* 앱이 미리 정해 둔 사진ID 가 있으면 그대로 씁니다(앱·시트·드라이브가 같은 이름을 갖도록) */
  var id = String(body.id || '').replace(/[^A-Za-z0-9_\-]/g, '').slice(0, 80);
  if (!id) {
    id = 'p_' + code + '_' + Utilities.formatDate(now, tz, 'yyyyMMddHHmmss') +
         '_' + String(Math.floor(Math.random() * 900) + 100);
  }
  var sizeKb = Math.max(1, Math.round(bytes.length / 1024));

  var sheet = photosSheet();
  var map = headerMap(sheet);
  if (map['사진ID'] === undefined) {
    sheet.getRange(1, 1, 1, PHOTO_HEADERS.length).setValues([PHOTO_HEADERS]).setFontWeight('bold');
    map = headerMap(sheet);
  }
  var row = new Array(sheet.getLastColumn() || PHOTO_HEADERS.length);
  for (var i = 0; i < row.length; i++) row[i] = '';
  row[map['사진ID']] = id;
  row[map['등록일시']] = savedAt;
  row[map['거래처코드']] = code;
  row[map['거래처명']] = name;
  if (map['메모'] !== undefined) row[map['메모']] = caption;
  if (map['파일명'] !== undefined) row[map['파일명']] = fileName;
  row[map['Drive파일ID']] = file.getId();
  if (map['크기KB'] !== undefined) row[map['크기KB']] = sizeKb;
  if (map['상태'] !== undefined) row[map['상태']] = '활성';
  sheet.appendRow(row);

  return {
    ok: true, version: VERSION, time: nowIso(),
    photo: {
      id: id, savedAt: savedAt, code: code, name: name, caption: caption,
      fileName: fileName, fileId: file.getId(), sizeKb: sizeKb, state: '활성'
    }
  };
}

/** POST action=photoDelete {id, fileId}
 *  → 거래처사진 탭의 그 줄을 '삭제'로 바꾸고 드라이브 파일은 휴지통으로.
 *    드라이브 쪽이 실패해도 시트 상태는 삭제로 남깁니다(목록에서 빠지게). */
function photoDelete(body) {
  var id = String(body.id || '').trim();
  var fileId = String(body.fileId || '').trim();
  if (!id && !fileId) throw new Error('지울 사진ID가 없습니다.');

  var sheet = photosSheet();
  var last = sheet.getLastRow();
  var map = headerMap(sheet);
  var trashed = false;
  var note = '';

  if (last >= 2 && map['사진ID'] !== undefined) {
    var ids = sheet.getRange(2, map['사진ID'] + 1, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() !== id) continue;
      if (!fileId && map['Drive파일ID'] !== undefined) {
        fileId = String(sheet.getRange(i + 2, map['Drive파일ID'] + 1).getValue() || '').trim();
      }
      if (map['상태'] !== undefined) {
        sheet.getRange(i + 2, map['상태'] + 1).setValue('삭제');
      }
      break;
    }
  }

  if (fileId) {
    try {
      DriveApp.getFileById(fileId).setTrashed(true);
      trashed = true;
    } catch (err) {
      note = String(err && err.message ? err.message : err);
    }
  }
  return { ok: true, version: VERSION, time: nowIso(), id: id, fileId: fileId, trashed: trashed, note: note };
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
    supplier: map['공급처'] !== undefined ? String(r[map['공급처']] || '').trim() : '',
    level: map['최근잔량'] !== undefined ? num(r[map['최근잔량']]) : '',
    unitPrice: map['체적단가'] !== undefined ? num(r[map['체적단가']]) : '',
    priceBasis: map['단가기준'] !== undefined ? String(r[map['단가기준']] || '') : '',
    bizNo: map['사업자번호'] !== undefined ? bizNoText(r[map['사업자번호']]) : '',
    taxInvoice: map['세금계산서'] !== undefined ? taxFlag(r[map['세금계산서']]) : false
  };
}

function checkFromRow(r, map, row) {
  return {
    row: row || 0,
    date: isoAny(r[map['일자']]),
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

function nowDateTimeText() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Seoul', 'yyyy-MM-dd HH:mm:ss');
}

function normalizePhoneDigits(raw) {
  var d = String(raw || '').replace(/[^\d]/g, '');
  if (d.indexOf('82') === 0 && d.length >= 10) d = '0' + d.slice(2);
  return d;
}

function formatKoreanPhone(digits) {
  if (!digits) return '';
  if (digits.length === 11 && digits.indexOf('010') === 0) {
    return digits.slice(0, 3) + '-' + digits.slice(3, 7) + '-' + digits.slice(7);
  }
  if (digits.length === 10 && digits.indexOf('02') === 0) {
    return '02-' + digits.slice(2, 6) + '-' + digits.slice(6);
  }
  if (digits.length === 10) {
    return digits.slice(0, 3) + '-' + digits.slice(3, 6) + '-' + digits.slice(6);
  }
  if (digits.length === 9 && digits.indexOf('02') === 0) {
    return '02-' + digits.slice(2, 5) + '-' + digits.slice(5);
  }
  return digits;
}

function callLogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = ss.getSheetByName(CONFIG.callLog);
  if (!s) {
    s = ss.insertSheet(CONFIG.callLog);
    s.appendRow(['일시', '구분', '발신번호', '연락처이름', '거래처코드', '거래처명', '비고']);
    s.setFrozenRows(1);
  }
  return s;
}

function logCall(p) {
  var type = String((p && p.type) || '수신').trim() || '수신';
  var rawNumber = String((p && p.number) || '').trim();
  var rawName = String((p && p.name) || '').trim();
  if (/^\{.*\}$/.test(rawNumber)) rawNumber = '';
  if (/^\{.*\}$/.test(rawName)) rawName = '';

  var digits = normalizePhoneDigits(rawNumber);
  var lowerName = rawName.toLowerCase();

  // 대표번호(15xx/16xx/18xx), 수신자부담(080), 단축번호 및 농협·고객센터 등 제외
  if (!digits || digits.length < 7) {
    return { ok: true, skipped: true, reason: '발신번호 없음 또는 단축번호' };
  }
  if (/^(15|16|18)\d{6}$/.test(digits) || /^0215\d{4}$/.test(digits) || /^080/.test(digits)) {
    return { ok: true, skipped: true, reason: '대표번호·080 제외 (' + digits + ')' };
  }
  var skipWords = ['농협', 'nh', '은행', '카드', '보험', '고객센터', '택배', '스팸', '광고'];
  for (var i = 0; i < skipWords.length; i++) {
    if (lowerName.indexOf(skipWords[i]) !== -1) {
      return { ok: true, skipped: true, reason: '제외 키워드 (' + skipWords[i] + ')' };
    }
  }

  // 거래처현황 연락처 매칭
  var matchCode = '';
  var matchName = '';
  var noteParts = [];
  try {
    var cs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.customers);
    if (cs && cs.getLastRow() >= 2) {
      var vals = cs.getDataRange().getValues();
      var hdr = vals[0];
      var map = {};
      for (var c = 0; c < hdr.length; c++) map[String(hdr[c] || '').trim()] = c;
      var tail8 = digits.length >= 8 ? digits.slice(-8) : digits;
      for (var r = 1; r < vals.length; r++) {
        var row = vals[r];
        var phoneCell = String(row[map['연락처']] || '');
        if (!phoneCell) continue;
        var parts = phoneCell.split(/[\/,;]+/);
        var hit = false;
        for (var k = 0; k < parts.length; k++) {
          var pd = normalizePhoneDigits(parts[k]);
          if (!pd) continue;
          if (pd === digits || (tail8.length === 8 && pd.slice(-8) === tail8)) {
            hit = true;
            break;
          }
        }
        if (hit) {
          matchCode = String(row[map['거래처코드']] || '').trim();
          matchName = String(row[map['거래처명']] || '').trim();
          var unpaid = num(row[map['미수금']]);
          var lastChk = fmtDate(row[map['최근체크일']]);
          if (unpaid && Number(unpaid) > 0) noteParts.push('미수 ' + Number(unpaid).toLocaleString() + '원');
          if (lastChk) noteParts.push('최근체크 ' + lastChk);
          break;
        }
      }
    }
  } catch (e) {}

  var dt = nowDateTimeText();
  var fmtNum = formatKoreanPhone(digits);
  var s = callLogSheet_();
  /* 앞에 ' 를 붙여 텍스트로 저장 — 시트 타임존(UTC)이 한국시간을 UTC 날짜로 바꿔 읽지 않게 (1.3.9) */
  s.appendRow(["'" + dt, type, fmtNum, rawName, matchCode, matchName, noteParts.join(' · ')]);

  return {
    ok: true,
    skipped: false,
    time: dt,
    type: type,
    number: fmtNum,
    name: rawName,
    code: matchCode,
    customerName: matchName
  };
}

function callsList(limit) {
  var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(CONFIG.callLog);
  if (!s || s.getLastRow() < 2) return { ok: true, calls: [] };
  var vals = s.getDataRange().getValues();
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'UTC';
  var maxN = Math.min(Math.max(Number(limit) || 50, 1), 300);
  var out = [];
  for (var r = vals.length - 1; r >= 1 && out.length < maxN; r--) {
    var row = vals[r];
    /* 이전에 날짜(Date)로 들어간 칸은 시트에 보이는 숫자 그대로 문자열로 바꿔 내려줍니다 (1.3.9) */
    var t0 = row[0];
    if (t0 instanceof Date) t0 = Utilities.formatDate(t0, tz, 'yyyy-MM-dd HH:mm:ss');
    else t0 = String(t0 || '');
    out.push({
      time: t0,
      type: String(row[1] || ''),
      number: String(row[2] || ''),
      name: String(row[3] || ''),
      code: String(row[4] || ''),
      customerName: String(row[5] || ''),
      note: String(row[6] || '')
    });
  }
  return { ok: true, calls: out };
}

/** 설치 확인용 — 편집기에서 실행하면 시트 구조를 점검합니다. */
function testSetup() {
  var report = [];
  [CONFIG.customers, CONFIG.checks, CONFIG.transactions, CONFIG.inspections, CONFIG.photos, CONFIG.callLog].forEach(function (name) {
    var s = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    report.push(name + ': ' + (s ? (s.getLastRow() - 1) + '행' : '없음'));
  });
  Logger.log(report.join('\n'));
  return report.join('\n');
}
