/* =====================================================================
   서원가스 거래명세표 — 표준 양식을 Canvas로 그리고, 미리보기·수정·
   공유·저장까지 맡는 공용 모듈.

   웹앱(seowon-gas-app)과 피클 미니앱(seowon-gas-miniapp)이 같은 파일을 씁니다.
   양식 원본: templates/거래명세표_양식_규격.md + attachments/2026-12-06 사진 2장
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

  /* 입금계좌 문구는 공개 저장소에 두지 않는다 (v1.4.43).
     앱(app.js)이 명세표를 열기 전에 window.SWGAS_SUPPLIER = { account: state.meta.accountText } 로 채워 준다.
     값이 비어 있으면 명세표에 계좌 줄을 그리지 않는다. */
  function accountText() {
    var s = window.SWGAS_SUPPLIER;
    return (s && typeof s.account === 'string') ? s.account.trim() : '';
  }

  /* 용기 규격별 기본 단가 (2026-12 기준) */
  var PRICE = { '20kg': 58000, '10kg': 33000, '50kg': 140000 };

  var FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif';
  var BLUE = '#1417c4';
  var BLUE_SOFT = '#eceeff';
  var INK = '#141414';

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

  function money(n) {
    n = Math.round(num(n));
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + s;
  }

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

  /* 매출 한 줄 → 명세표 품목 */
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

  /* 매달(체적) 거래처 — 장부에 저장된 체적단가를 빈 명세표의 기본 단가로.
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

  /* ── 명세표 모델 만들기 ──────────────────────────────────────────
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

    /* 매출 장부에 아직 안 올라간 용기 교체(체크)에서 만든 명세표는
       이번 금액이 미수금에 들어 있지 않으므로 그대로 더한다. */
    var prev, unpaid;
    if (fromCheck) {
      prev = unpaidNow;
      unpaid = unpaidNow + total - paid;
    } else {
      prev = unpaidNow - total + paid;
      unpaid = unpaidNow;
    }

    return {
      date: date,
      serial: serialFor(date),
      customer: {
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
      unpaid: unpaid     /* 총미수금 */
    };
  }

  function recalc(m) {
    m.total = sumAmount(m.items);
    m.tax = num(m.tax);
    return m;
  }

  function cloneModel(m) {
    return JSON.parse(JSON.stringify(m));
  }

  /* ── 양식 좌표 (A4 반쪽, 1240×가변) ───────────────────────────── */
  var X = {
    x0: 30, x1: 1210,
    lblL: 71, valL: 130, dt: 289,
    n2: 415, n3: 453, f1: 335, f2: 393,
    sup: 619, supSub: 663, supVal: 722,
    n2r: 1006, n3r: 1045, f1r: 925, f2r: 984,
    pg: 1028,
    tNo: 71, tName: 628, tSpec: 906, tQty: 993, tPrice: 1101,
    sL1: 136, sV1: 310, sL2: 419, sV2: 593, sL3: 702, sV3: 875, sPer: 914
  };
  var Y0 = { t: 40, h1: 75, h2: 110, reg: 158, nm: 205, ad: 254, tel: 301, hd: 336 };
  var ROW_H = 32.583;
  var FORM_W = 1240;

  function setFont(g, size, weight) { g.font = (weight || '400') + ' ' + size + 'px ' + FONT; }

  function fitFont(g, text, maxW, size, minSize, weight) {
    var s = size;
    setFont(g, s, weight);
    while (s > minSize && g.measureText(text).width > maxW) {
      s -= 0.5;
      setFont(g, s, weight);
    }
    return s;
  }

  function center(g, text, x1, x2, y, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(text), (x1 + x2) / 2, y);
  }

  function left(g, text, x, y, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || INK;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(String(text), x, y);
  }

  function right(g, text, x, y, size, weight, color) {
    if (text === '' || text == null) return;
    setFont(g, size, weight);
    g.fillStyle = color || INK;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    g.fillText(String(text), x, y);
  }

  /* 글자 사이를 띄워 가운데 (제목 "거 래 명 세 표") */
  function spaced(g, text, cx, cy, size, gap, weight, color) {
    var chars = String(text).split('');
    setFont(g, size, weight);
    var widths = chars.map(function (ch) { return g.measureText(ch).width; });
    var w = widths.reduce(function (a, b) { return a + b; }, 0) + gap * (chars.length - 1);
    var x = cx - w / 2;
    g.fillStyle = color || INK;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    chars.forEach(function (ch, i) {
      g.fillText(ch, x, cy);
      x += widths[i] + gap;
    });
  }

  /* 세로 한 글자씩 (공급받는자 / 공급자 / 인수자) */
  function vertical(g, text, cx, cy, size, step, weight, color) {
    var chars = String(text).split('');
    setFont(g, size, weight);
    g.fillStyle = color || INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    var start = cy - (step * (chars.length - 1)) / 2;
    chars.forEach(function (ch, i) { g.fillText(ch, cx, start + step * i); });
  }

  /* 두 줄 라벨 (등록/번호, 전화/번호 …) */
  function twoLine(g, a, b, cx, cy, size) {
    setFont(g, size, '400');
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(a, cx, cy - 8.5);
    g.fillText(b, cx, cy + 8.5);
  }

  /* ── 양식 그리기 ─────────────────────────────────────────────── */
  function draw(cv, m, opt) {
    opt = opt || {};
    var scale = opt.scale || 2;
    recalc(m);

    var nrow = Math.max(12, m.items.length + 1);
    var s1 = Y0.hd + nrow * ROW_H;
    var s2 = s1 + 35;
    var bot = s2 + 35;
    var H = Math.round(bot + 84);

    cv.width = Math.round(FORM_W * scale);
    cv.height = Math.round(H * scale);
    if (opt.css !== false) {
      cv.style.width = '100%';
      cv.style.height = 'auto';
    }

    var g = cv.getContext('2d');
    g.setTransform(scale, 0, 0, scale, 0, 0);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, FORM_W, H);

    /* ── 연한 남색 칸 (표 머리 · 집계 라벨 · 인수자) ─────────── */
    g.fillStyle = BLUE_SOFT;
    /* v1.4.42 — 표 머리 띠는 왼쪽 공급받는자·가운데 공급자 세로 칸 자리까지 가로 전체로 이어 칠한다
       (세로 라벨 글씨는 그 위 Y0.h2~Y0.tel 안에 있어 띠에 가려지지 않는다) */
    g.fillRect(X.x0, Y0.tel, X.x1 - X.x0, Y0.hd - Y0.tel);
    g.fillRect(X.x0, s1, X.sL1 - X.x0, 35);
    g.fillRect(X.x0, s2, X.sL1 - X.x0, 35);
    g.fillRect(X.sV1, s1, X.sL2 - X.sV1, 35);
    g.fillRect(X.sV1, s2, X.sL2 - X.sV1, 35);
    g.fillRect(X.sV2, s1, X.sL3 - X.sV2, 35);
    g.fillRect(X.sV2, s2, X.sL3 - X.sV2, 35);
    g.fillRect(X.sV3, s1, X.sPer - X.sV3, 70);

    /* ── 줄 ─────────────────────────────────────────────────── */
    g.strokeStyle = BLUE;
    g.lineCap = 'butt';

    function hl(y, x1, x2, w) {
      g.beginPath();
      g.moveTo(x1, y);
      g.lineTo(x2, y);
      g.lineWidth = w || 1.1;
      g.stroke();
    }
    function vl(x, y1, y2, w) {
      g.beginPath();
      g.moveTo(x, y1);
      g.lineTo(x, y2);
      g.lineWidth = w || 1.1;
      g.stroke();
    }

    hl(Y0.t, X.x0, X.x1, 1.8);
    hl(Y0.h1, X.x0, X.dt, 1.1);
    hl(Y0.h2, X.x0, X.x1, 1.8);
    /* v1.4.40 — 세로 병합 칸(공급받는자 x0~lblL · 공급자 sup~supSub) 안에는 가로 구분선을 긋지 않는다 */
    [Y0.reg, Y0.nm, Y0.ad, Y0.tel].forEach(function (y) {
      hl(y, X.lblL, X.sup);
      hl(y, X.supSub, X.x1);
    });
    hl(Y0.hd, X.x0, X.x1);
    for (var i = 1; i < nrow; i++) hl(Y0.hd + i * ROW_H, X.x0, X.x1);
    hl(s1, X.x0, X.x1);
    /* v1.4.40 — 인수자 세로 칸(sV3~sPer)과 오른쪽 서명칸은 가로로 가르지 않고 한 칸으로 둔다 */
    hl(s2, X.x0, X.sV3);
    hl(bot, X.x0, X.x1, 1.8);

    vl(X.x0, Y0.t, bot, 1.8);
    vl(X.x1, Y0.t, bot, 1.8);
    vl(X.dt, Y0.t, Y0.h2);
    vl(X.pg, Y0.t, Y0.h2);

    vl(X.lblL, Y0.h2, Y0.tel);
    vl(X.valL, Y0.h2, Y0.tel);
    vl(X.sup, Y0.h2, Y0.tel);
    vl(X.supSub, Y0.h2, Y0.tel);
    vl(X.supVal, Y0.h2, Y0.tel);
    vl(X.n2, Y0.reg, Y0.nm);
    vl(X.n3, Y0.reg, Y0.nm);
    vl(X.n2r, Y0.reg, Y0.nm);
    vl(X.n3r, Y0.reg, Y0.nm);
    vl(X.f1, Y0.ad, Y0.tel);
    vl(X.f2, Y0.ad, Y0.tel);
    vl(X.f1r, Y0.ad, Y0.tel);
    vl(X.f2r, Y0.ad, Y0.tel);

    vl(X.tNo, Y0.hd, s1);
    vl(X.tName, Y0.hd, s1);
    vl(X.tSpec, Y0.hd, s1);
    vl(X.tQty, Y0.hd, s1);
    vl(X.tPrice, Y0.hd, s1);

    vl(X.sL1, s1, bot);
    vl(X.sV1, s1, bot);
    vl(X.sL2, s1, bot);
    vl(X.sV2, s1, bot);
    vl(X.sL3, s1, bot);
    vl(X.sV3, s1, bot);
    vl(X.sPer, s1, bot);

    /* ── 머리 ───────────────────────────────────────────────── */
    var r1 = (Y0.t + Y0.h1) / 2;
    var r2 = (Y0.h1 + Y0.h2) / 2;
    center(g, '거래일자', X.x0, X.valL, r1, 15);
    center(g, m.date, X.valL, X.dt, r1, 17);
    center(g, '일련번호', X.x0, X.valL, r2, 15);
    center(g, m.serial, X.valL, X.dt, r2, 17);

    spaced(g, '거래명세표', 620, (Y0.t + Y0.h2) / 2, 46, 9, '800', BLUE);
    left(g, '(공급받는자 보관용)', 802, (Y0.t + Y0.h2) / 2 + 2, 15);
    center(g, '페이지 1 / 1', X.pg, X.x1, (Y0.t + Y0.h2) / 2, 17);

    /* ── 공급받는자 ─────────────────────────────────────────── */
    vertical(g, '공급받는자', (X.x0 + X.lblL) / 2, (Y0.h2 + Y0.tel) / 2, 15, 34);
    twoLine(g, '등록', '번호', (X.lblL + X.valL) / 2, (Y0.h2 + Y0.reg) / 2, 12.5);
    center(g, '상호', X.lblL, X.valL, (Y0.reg + Y0.nm) / 2, 13);
    center(g, '주소', X.lblL, X.valL, (Y0.nm + Y0.ad) / 2, 13);
    twoLine(g, '전화', '번호', (X.lblL + X.valL) / 2, (Y0.ad + Y0.tel) / 2, 12.5);
    twoLine(g, '성', '명', (X.n2 + X.n3) / 2, (Y0.reg + Y0.nm) / 2, 12.5);
    twoLine(g, '팩스', '번호', (X.f1 + X.f2) / 2, (Y0.ad + Y0.tel) / 2, 12.5);

    var nmSize = fitFont(g, m.customer.name, X.n2 - X.valL - 22, 17, 11, '700');
    left(g, m.customer.name, X.valL + 12, (Y0.reg + Y0.nm) / 2, nmSize, '700');
    var addrSize = fitFont(g, m.customer.addr, X.sup - X.valL - 20, 15, 9.5);
    left(g, m.customer.addr, X.valL + 10, (Y0.nm + Y0.ad) / 2, addrSize);
    left(g, m.customer.tel, X.valL + 12, (Y0.ad + Y0.tel) / 2, 16);
    left(g, m.customer.fax, X.f2 + 8, (Y0.ad + Y0.tel) / 2, 16);

    /* ── 공급자 ─────────────────────────────────────────────── */
    vertical(g, '공급자', (X.sup + X.supSub) / 2, (Y0.h2 + Y0.tel) / 2, 15, 34);
    twoLine(g, '등록', '번호', (X.supSub + X.supVal) / 2, (Y0.h2 + Y0.reg) / 2, 12.5);
    center(g, '상호', X.supSub, X.supVal, (Y0.reg + Y0.nm) / 2, 13);
    center(g, '주소', X.supSub, X.supVal, (Y0.nm + Y0.ad) / 2, 13);
    twoLine(g, '전화', '번호', (X.supSub + X.supVal) / 2, (Y0.ad + Y0.tel) / 2, 12.5);
    twoLine(g, '성', '명', (X.n2r + X.n3r) / 2, (Y0.reg + Y0.nm) / 2, 12.5);
    twoLine(g, '팩스', '번호', (X.f1r + X.f2r) / 2, (Y0.ad + Y0.tel) / 2, 12.5);

    center(g, SUPPLIER.reg, X.supVal, X.x1, (Y0.h2 + Y0.reg) / 2, 21, '700');
    left(g, SUPPLIER.name, X.supVal + 12, (Y0.reg + Y0.nm) / 2, 17, '700');
    center(g, SUPPLIER.owner, X.n3r, X.x1, (Y0.reg + Y0.nm) / 2, 17);
    var saddr = fitFont(g, SUPPLIER.addr, X.x1 - X.supVal - 20, 15, 11);
    left(g, SUPPLIER.addr, X.supVal + 10, (Y0.nm + Y0.ad) / 2, saddr);
    center(g, SUPPLIER.tel, X.supVal, X.f1r, (Y0.ad + Y0.tel) / 2, 16);
    center(g, SUPPLIER.fax, X.f2r, X.x1, (Y0.ad + Y0.tel) / 2, 16);

    /* ── 표 머리 ────────────────────────────────────────────── */
    var hy = (Y0.tel + Y0.hd) / 2;
    center(g, 'No.', X.x0, X.tNo, hy, 15, '400', BLUE);
    center(g, '품명', X.tNo, X.tName, hy, 15, '400', BLUE);
    center(g, '규격', X.tName, X.tSpec, hy, 15, '400', BLUE);
    center(g, '수량', X.tSpec, X.tQty, hy, 15, '400', BLUE);
    center(g, '단가', X.tQty, X.tPrice, hy, 15, '400', BLUE);
    center(g, '합계', X.tPrice, X.x1, hy, 15, '400', BLUE);

    /* ── 품목 ───────────────────────────────────────────────── */
    for (var k = 0; k < nrow; k++) {
      var cy = Y0.hd + k * ROW_H + ROW_H / 2;
      var it = m.items[k];
      if (it) {
        center(g, String(k + 1), X.x0, X.tNo, cy, 15);
        var nmSize = fitFont(g, it.name, X.tName - X.tNo - 20, 17, 11);
        left(g, it.name, X.tNo + 10, cy, nmSize);
        var spSize = fitFont(g, it.spec, X.tSpec - X.tName - 20, 16, 11);
        left(g, it.spec, X.tName + 10, cy, spSize);
        right(g, it.qty === '' ? '' : money(it.qty), X.tQty - 10, cy, 16);
        right(g, it.price === '' ? '' : money(it.price), X.tPrice - 10, cy, 16);
        right(g, it.amount ? money(it.amount) : '', X.x1 - 10, cy, 16);
      } else if (k === m.items.length) {
        center(g, '== 이하여백 ==', X.tNo, X.tName, cy, 15);
      }
    }

    /* ── 집계 ───────────────────────────────────────────────── */
    var sy1 = (s1 + s2) / 2;
    var sy2 = (s2 + bot) / 2;
    center(g, '공급가액', X.x0, X.sL1, sy1, 15, '400', BLUE);
    center(g, money(m.total), X.sL1, X.sV1, sy1, 17);
    center(g, '세액', X.sV1, X.sL2, sy1, 15, '400', BLUE);
    center(g, money(m.tax), X.sL2, X.sV2, sy1, 17);
    center(g, '합계', X.sV2, X.sL3, sy1, 15, '400', BLUE);
    center(g, money(m.total), X.sL3, X.sV3, sy1, 17);

    center(g, '전미수금', X.x0, X.sL1, sy2, 15, '400', BLUE);
    center(g, money(m.prev), X.sL1, X.sV1, sy2, 17);
    center(g, '결제금액', X.sV1, X.sL2, sy2, 15, '400', BLUE);
    center(g, money(m.paid), X.sL2, X.sV2, sy2, 17);
    center(g, '총미수금', X.sV2, X.sL3, sy2, 15, '400', BLUE);
    center(g, money(m.unpaid), X.sL3, X.sV3, sy2, 17);

    vertical(g, '인수자', (X.sV3 + X.sPer) / 2, (s1 + bot) / 2, 12.5, 26);
    right(g, '(인)', X.x1 - 18, sy2, 15);

    /* ── 계좌 안내 · 절취 점선 ──────────────────────────────── */
    var acct = accountText();
    if (acct) left(g, acct, X.x0 + 2, bot + 29, 19, '700', '#12203a');

    g.save();
    g.strokeStyle = '#5a5a5a';
    g.lineWidth = 1;
    g.setLineDash([6, 5]);
    g.beginPath();
    g.moveTo(X.x0, bot + 70);
    g.lineTo(X.x1, bot + 70);
    g.stroke();
    g.restore();

    return cv;
  }

  /* ── 파일 이름 · 문자 요약 ───────────────────────────────────── */
  function fileName(m) {
    var who = String((m.customer && m.customer.name) || '거래처').replace(/[\\\/:*?"<>|\s]+/g, '');
    return '거래명세표_' + who + '_' + String(m.date || '').replace(/-/g, '') + '.png';
  }

  /* 공유·문자로 보낼 본문 — 거래 내역 요약 대신 고정 안내 4줄 (v1.4.21) */
  function summaryText(m) {
    return '[거래명세서]\n안녕하세요. 고객님.\n요청하신 거래명세서 입니다.\n감사합니다.';
  }

  /* ══════════════════════════════════════════════════════════════
     화면(모달) — 미리보기 + 고치기 + 공유·저장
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
    '.inv-head{display:flex;align-items:flex-start;gap:10px;padding:6px 18px 10px;flex:none;}',
    '.inv-head .t{min-width:0;flex:1;}',
    '.inv-head h2{margin:0;font-size:19px;font-weight:800;letter-spacing:-.03em;}',
    '.inv-head .s{font-size:12.5px;color:#5f6577;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.inv-x{width:34px;height:34px;border:0;border-radius:50%;background:#eef0f6;color:#4b5163;font-size:16px;line-height:1;flex:none;}',
    '.inv-body{flex:1 1 auto;overflow-y:auto;padding:0 16px 14px;-webkit-overflow-scrolling:touch;}',
    '.inv-paper{border:1px solid #d9dce8;border-radius:10px;overflow:hidden;background:#fff;box-shadow:0 2px 10px rgba(20,23,196,.08);}',
    '.inv-paper canvas{display:block;width:100%;height:auto;}',
    '.inv-tip{font-size:12px;color:#6b7280;margin:8px 2px 0;line-height:1.5;}',
    '.inv-edit{margin-top:12px;border:1px solid #e2e5ef;border-radius:12px;background:#fafbff;}',
    '.inv-edit>summary{padding:12px 14px;font-size:14px;font-weight:800;color:#0b57d0;cursor:pointer;list-style:none;}',
    '.inv-edit>summary::-webkit-details-marker{display:none;}',
    '.inv-edit>summary::after{content:"▾";float:right;font-size:12px;color:#8a90a3;}',
    '.inv-edit[open]>summary::after{content:"▴";}',
    '.inv-edit-body{padding:0 12px 12px;}',
    '.inv-f{display:flex;gap:8px;margin-bottom:8px;}',
    '.inv-f label{flex:1;min-width:0;font-size:11.5px;font-weight:700;color:#5f6577;display:block;}',
    '.inv-f input{width:100%;height:42px;margin-top:4px;border:1.5px solid #d9dce8;border-radius:10px;',
    '  padding:0 10px;font-size:14px;font-weight:600;color:#141414;background:#fff;outline:none;box-sizing:border-box;}',
    '.inv-f input:focus{border-color:#0b57d0;}',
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
    '.inv-add{width:100%;height:40px;border:1.5px dashed #b9c2e6;border-radius:10px;background:#fff;color:#0b57d0;font-size:13.5px;font-weight:800;}',
    '.inv-calc{margin:12px 2px 6px;font-size:13px;color:#5f6577;text-align:right;}',
    '.inv-calc b{font-size:15px;color:#141414;}',
    '.inv-reset{width:100%;height:38px;margin-top:4px;border:0;background:transparent;color:#8a90a3;font-size:12.5px;text-decoration:underline;}',
    '.inv-foot{flex:none;display:flex;gap:8px;padding:10px 14px calc(10px + env(safe-area-inset-bottom));',
    '  border-top:1px solid #eceef5;background:#fff;}',
    '.inv-btn{flex:1;height:50px;border:1px solid #dfe3ee;border-radius:13px;background:#f4f6fb;color:#141414;',
    '  font-size:14.5px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;gap:6px;',
    '  text-decoration:none;cursor:pointer;}',
    '.inv-btn.primary{flex:1.7;background:#0b57d0;border-color:#0b57d0;color:#fff;}',
    '.inv-btn:active{transform:scale(.98);}',
    '.inv-btn[disabled]{ opacity:.55; }',
    '@media (prefers-color-scheme: dark){',
    '  .inv-sheet{background:#12161f;color:#eef1f7;}',
    '  .inv-head .s,.inv-tip,.inv-calc,.inv-item .r3{color:#9aa3b8;}',
    '  .inv-paper{background:#fff;}',
    '  .inv-edit{background:#171c28;border-color:#242b3a;}',
    '  .inv-edit-body{}',
    '  .inv-f input,.inv-item .r1 input,.inv-item .r2 input{background:#1b2130;border-color:#2b3346;color:#eef1f7;}',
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
      '    <div class="t"><h2 id="invTitle">거래명세표</h2><div class="s" id="invSub"></div></div>' +
      '    <button class="inv-x" type="button" data-inv-close="1" aria-label="닫기">✕</button>' +
      '  </div>' +
      '  <div class="inv-body" id="invBody">' +
      '    <div class="inv-paper"><canvas id="invCanvas"></canvas></div>' +
      '    <div class="inv-tip">위 모양 그대로 사진이 만들어집니다. 공유를 누르면 문자·카카오톡으로 사진을 첨부해 보낼 수 있습니다.</div>' +
      '    <details class="inv-edit" id="invEdit">' +
      '      <summary>내용 고치기 (날짜 · 품목 · 미수금)</summary>' +
      '      <div class="inv-edit-body">' +
      '        <div class="inv-f">' +
      '          <label>거래일자<input type="date" id="invDate"></label>' +
      '          <label>일련번호<input type="text" id="invSerial" inputmode="text"></label>' +
      '        </div>' +
      '        <div id="invItems"></div>' +
      '        <button type="button" class="inv-add" id="invAdd">+ 품목 줄 추가</button>' +
      '        <div class="inv-f" style="margin-top:10px">' +
      '          <label>전미수금<input type="text" inputmode="numeric" id="invPrev"></label>' +
      '          <label>결제금액<input type="text" inputmode="numeric" id="invPaid"></label>' +
      '        </div>' +
      '        <div class="inv-calc">총미수금 <b id="invUnpaid">0</b> 원</div>' +
      '        <button type="button" class="inv-reset" id="invReset">처음 값으로 되돌리기</button>' +
      '      </div>' +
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

    wrap.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-inv-close')) closePanel();
    });
    wrap.querySelector('#invDate').addEventListener('change', function () {
      var d = cleanDate(this.value) || todayISO();
      ui.model.date = d;
      ui.model.serial = serialFor(d);
      wrap.querySelector('#invSerial').value = ui.model.serial;
      paint();
    });
    wrap.querySelector('#invSerial').addEventListener('input', function () {
      ui.model.serial = this.value.toUpperCase();
      paint();
    });
    wrap.querySelector('#invPrev').addEventListener('input', function () {
      this.value = money(this.value) === '0' && num(this.value) === 0 ? '0' : money(this.value);
      ui.model.prev = num(this.value);
      ui.model.unpaid = ui.model.prev + num(ui.model.total) - num(ui.model.paid);
      wrap.querySelector('#invUnpaid').textContent = money(ui.model.unpaid);
      paint();
    });
    wrap.querySelector('#invPaid').addEventListener('input', function () {
      this.value = money(this.value);
      ui.model.paid = num(this.value);
      ui.model.unpaid = num(ui.model.prev) + num(ui.model.total) - num(ui.model.paid);
      wrap.querySelector('#invUnpaid').textContent = money(ui.model.unpaid);
      paint();
    });
    wrap.querySelector('#invAdd').addEventListener('click', function () {
      ui.model.items.push(blankItem());
      renderItems();
      paint();
    });
    wrap.querySelector('#invReset').addEventListener('click', function () {
      ui.model = cloneModel(ui.base);
      syncForm();
      paint();
      toast('처음 값으로 되돌렸습니다');
    });
    wrap.querySelector('#invSave').addEventListener('click', function () { saveImage(); });
    wrap.querySelector('#invShare').addEventListener('click', function () { shareImage(); });

    wrap.querySelector('#invItems').addEventListener('input', function (ev) {
      var t = ev.target;
      if (!t || !t.getAttribute('data-k')) return;
      var row = t.closest('.inv-item');
      var idx = Number(row.getAttribute('data-i'));
      var key = t.getAttribute('data-k');
      var it = ui.model.items[idx];
      if (!it) return;
      if (key === 'qty' || key === 'price') {
        it[key] = num(t.value);
        it.amount = num(it.qty) * num(it.price);
        row.querySelector('.r3 b').textContent = money(it.amount);
      } else {
        it[key] = t.value;
      }
      paint();
    });
    wrap.querySelector('#invItems').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-del]');
      if (!b) return;
      var row = b.closest('.inv-item');
      var idx = Number(row.getAttribute('data-i'));
      ui.model.items.splice(idx, 1);
      if (!ui.model.items.length) ui.model.items.push(blankItem());
      renderItems();
      paint();
    });
  }

  function renderItems() {
    var box = ui.root.querySelector('#invItems');
    box.innerHTML = ui.model.items.map(function (it, i) {
      return '<div class="inv-item" data-i="' + i + '">' +
        '<div class="r1">' +
        '<input data-k="name" value="' + esc(it.name) + '" placeholder="품명 (예: LPG / 저압 642~648)">' +
        '<button type="button" data-del="1" aria-label="품목 삭제">✕</button>' +
        '</div>' +
        '<div class="r2">' +
        '<label>규격<input data-k="spec" value="' + esc(it.spec) + '" placeholder="20kg / m³"></label>' +
        '<label>수량<input data-k="qty" inputmode="numeric" value="' + (it.qty === '' ? '' : money(it.qty)) + '"></label>' +
        '<label>단가<input data-k="price" inputmode="numeric" value="' + (it.price === '' ? '' : money(it.price)) + '"></label>' +
        '</div>' +
        '<div class="r3">합계 <b>' + money(it.amount) + '</b> 원</div>' +
        '</div>';
    }).join('');
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function syncForm() {
    var w = ui.root;
    w.querySelector('#invDate').value = ui.model.date;
    w.querySelector('#invSerial').value = ui.model.serial;
    w.querySelector('#invPrev').value = money(ui.model.prev);
    w.querySelector('#invPaid').value = money(ui.model.paid);
    w.querySelector('#invUnpaid').textContent = money(ui.model.unpaid);
    renderItems();
  }

  function paint() {
    clearTimeout(ui.timer);
    ui.timer = setTimeout(function () {
      recalc(ui.model);
      ui.model.unpaid = num(ui.model.prev) + num(ui.model.total) - num(ui.model.paid);
      if (ui.root) ui.root.querySelector('#invUnpaid').textContent = money(ui.model.unpaid);
      draw(ui.canvas, ui.model, { scale: 2, css: true });
      refreshDataUrl();
    }, 80);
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

  function sheetSub() {
    return (ui.model.customer.name || '거래처') + ' · ' + ui.model.date +
      ' · 합계 ' + money(ui.model.total) + '원';
  }

  function openPanel(customer, transactions, checks, opt) {
    build();
    ui.opt = opt || {};
    ui.base = buildModel(customer, transactions, checks, ui.opt.today);
    ui.model = cloneModel(ui.base);
    ui.root.querySelector('#invSub').textContent = sheetSub();
    syncForm();
    ui.root.hidden = false;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { ui.root.classList.add('open'); });
    recalc(ui.model);
    draw(ui.canvas, ui.model, { scale: 2, css: true });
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
    draw(ui.canvas, ui.model, { scale: 2, css: true });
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
    var name = fileName(ui.model);
    var bridge = nativeBridge();
    if (bridge && typeof bridge.saveBase64 === 'function') {
      try {
        recalc(ui.model);
        draw(ui.canvas, ui.model, { scale: 2, css: true });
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
    var name = fileName(ui.model);
    var text = summaryText(ui.model);

    /* APK: 명세표 PNG + 거래처 전화번호 + 문자 문구를 안드로이드로 넘긴다.
       전화번호가 있으면 기본 문자 앱에 사진·본문이 채워진 채로 열리고,
       없으면 앱이 공유 시트를 연다. */
    var bridge = nativeBridge();
    if (bridge && typeof bridge.shareReceipt === 'function') {
      try {
        recalc(ui.model);
        draw(ui.canvas, ui.model, { scale: 2, css: true });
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
    PRICE: PRICE,
    buildModel: buildModel,
    recalc: recalc,
    draw: draw,
    money: money,
    num: num,
    cleanDate: cleanDate,
    todayISO: todayISO,
    serialFor: serialFor,
    itemsFromText: itemsFromText,
    fileName: fileName,
    summaryText: summaryText,
    firstTel: firstTel,
    open: openPanel,
    close: closePanel,
    isOpen: isOpen,
    current: function () { return ui.model; }
  };
})(window, document);
