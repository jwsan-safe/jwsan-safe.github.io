/* 주왕산 AI 세이프 브릿지 — 휴대폰 요약 화면 (SPEC v20 · 판은 sw.js 머리에만 적음)
 * 🔴 열쇠 · 배포 주소는 이 파일에 없습니다 — 직원이 붙여 넣은 링크에서 꺼내 그 휴대폰(localStorage)에만 둡니다.
 *    화면 글 · 주소 막대 · 콘솔 · 서비스워커 캐시에 넣지 않습니다. 화면에는 textContent 로만 씁니다.
 * 🔴 모르는 값(null)은 「확인 불가」 — 0 이나 「없음」 으로 바꾸지 않습니다. 1시간이 넘으면 흐리게 + 「오래된 자료」. */
'use strict';
(function () {
  var K_LINK = 'jws_link', K_LAST = 'jws_last';
  var OLD_MIN = 60, WAIT_MS = 30000, AUTO_MS = 10 * 60000, BACK_MS = 5 * 60000;
  var LV = ['정상', '관심', '주의', '경계', '심각'], UNK = '확인 불가';
  var $ = function (id) { return document.getElementById(id); };
  var mem = {}, cur = null, curWhy = '', busy = false, lastTry = 0, wipeT = null, turn = 0;

  /* ── 저장 ── 저장소가 막힌 브라우저(비공개 창)면 열려 있는 동안만 기억 */
  function load(k) { try { var v = localStorage.getItem(k); if (v) return JSON.parse(v); } catch (e) {} return mem[k] || null; }
  function keep(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function drop(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) {} }

  /** 붙여 넣은 글 → { base, k } · 직원용 링크가 아니면 null. …/exec?k= · …/exec/board?k= · /u/1/ 이 낀 꼴도 받음 */
  function parseLink(txt) {
    var m = /https:\/\/script\.google\.com\/\S+/.exec(String(txt || '')), u;
    if (!m) return null;
    try { u = new URL(m[0].replace(/&amp;/g, '&')); } catch (e) { return null; }
    var id = /^\/(?:a\/(?:macros\/)?[^\/]+\/)?macros\/(?:u\/\d+\/)?s\/([A-Za-z0-9_-]{20,})\/exec(?:\/|$)/.exec(u.pathname);
    var k = u.searchParams.get('k') || '';
    if (u.hostname !== 'script.google.com' || !id || !/^[A-Za-z0-9_-]{32,}$/.test(k)) return null;
    return { base: 'https://script.google.com/macros/s/' + id[1] + '/exec', k: k };
  }
  /** 열쇠를 앞에 — & 뒤가 잘려도 열쇠는 남음. /exec/board 꼴은 구글 로그인 화면으로 넘어가 쓰지 않음 */
  function url(L, rest) { return L.base + '?k=' + encodeURIComponent(L.k) + '&' + rest; }

  /** 요약 받기 → { d } 또는 { err: denied · busy · failed · net · new } */
  function ask(L) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, WAIT_MS);
    return fetch(url(L, 'api=summary'), { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: c.signal })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (!d || typeof d !== 'object') return { err: 'failed' };
        if (d.ok !== true && d.error !== 'empty') return { err: /^(denied|busy)$/.test(d.error) ? d.error : 'failed' };
        if (d.v !== 1) return { err: 'new' };
        return { d: d };
      })
      .catch(function () { return { err: 'net' }; })
      .then(function (r) { clearTimeout(t); return r; });
  }

  /* ── 시각 ── */
  function ageMin(iso) { var t = Date.parse(iso || ''); if (isNaN(t)) return null; var a = (Date.now() - t) / 60000; return a < -5 ? null : Math.max(0, a); }
  function agoTxt(a) { a = Math.floor(a); return a < 1 ? '방금' : a < 60 ? a + '분 전' : a < 1440 ? Math.floor(a / 60) + '시간' + (a % 60 ? ' ' + a % 60 + '분' : '') + ' 전' : Math.floor(a / 1440) + '일 전'; }
  function hm(iso) {
    var t = Date.parse(iso || ''); if (isNaN(t)) return UNK;
    var s = new Date(t + 9 * 3600000).toISOString(), n = new Date(Date.now() + 9 * 3600000).toISOString();
    return (s.slice(0, 10) === n.slice(0, 10) ? '' : s.slice(5, 10) + ' ') + s.slice(11, 16);
  }
  /** 오래됨 — 서버가 그렇다고 했거나, 묶음 · 특보 시각을 이 휴대폰이 재어 1시간이 넘었거나 모름 */
  function isOld(d) {
    var g = ageMin(d.updatedAt), w = d.alertsOk ? ageMin((d.sourceTimes || {}).alert) : 0;
    return d.stale === true || g == null || g > OLD_MIN || w == null || w > OLD_MIN;
  }

  /* ── 그리기 ── */
  function el(tag, txt, cls) { var e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; }
  function cells(id, rows) {
    var box = $(id); box.textContent = '';
    rows.forEach(function (r) { var w = el('div'); w.appendChild(el('dt', r[0])); w.appendChild(el('dd', r[1] == null ? UNK : r[1], r[1] == null ? 'no' : '')); box.appendChild(w); });
  }
  var num = function (v) { return typeof v === 'number' && isFinite(v) ? v : null; };
  function draw() {
    var d = cur; if (!d) return;
    var i = LV.indexOf(d.status), old = d.ok === true && isOld(d), a = ageMin(d.updatedAt), st = d.sourceTimes || {};
    $('view').classList.toggle('old', old);
    $('card').setAttribute('data-lv', i < 0 ? 'x' : i);
    $('lv').textContent = i < 0 ? UNK : d.status;
    var o = d.obs || {}, on = num(o.ok), all = num(o.total);
    var miss = d.ok !== true ? '' : (on == null || !all || on === 0) ? '관측 확인 불가' : on < all ? '관측 ' + (all - on) + '곳 결측' : '';
    $('miss').textContent = miss; $('miss').hidden = !miss;
    $('age').textContent = d.ok !== true ? '담긴 자료가 없습니다 — 상세 상황판을 한 번 열면 채워집니다'
      : (old ? '오래된 자료 · ' : '') + '자료 ' + hm(d.updatedAt) + (a == null ? '' : ' · ' + agoTxt(a)) + curWhy;
    $('behind').hidden = d.behind !== true;

    var ul = $('alerts'); ul.textContent = '';
    if (!d.alertsOk || !Array.isArray(d.alerts)) ul.appendChild(el('li', '특보 확인 불가 — 「특보 없음」이 아닙니다'));
    else if (!d.alerts.length) ul.appendChild(el('li', '발효 중인 특보 없음'));
    else d.alerts.forEach(function (x) {
      var li = el('li'), pre = /예비/.test(x.type || '');
      li.appendChild(el('b', (x.area || '') + ' ' + (x.type || UNK)));
      li.appendChild(el('span', pre ? '아직 발효 전' : (x.from ? hm(x.from) + ' 발효' : '발효 시각 확인 불가') + (x.to ? ' · ' + hm(x.to) + ' 해제 예고' : '')));
      ul.appendChild(li);
    });
    var t = d.trails || {};
    cells('trails', [['개방', num(t.open)], ['부분', num(t.partial)], ['통제', num(t.closed)], ['미개방', num(t.unbuilt)]]);
    var w = d.weather, u = function (v, s) { return num(v) == null ? null : v + s; };
    $('wxH').textContent = '기상' + (w && w.site ? ' · ' + w.site : '');
    cells('wx', w ? [['기온', num(w.temp) == null ? null : w.temp.toFixed(1) + '℃'], ['시간 강수', u(w.rain1h, 'mm')], [(w.windType || '순간') + '풍속', u(w.wind, 'm/s')], ['습도', u(w.humidity, '%')]] : [['관측', null]]);
    cells('tm', [['묶음을 만든 때', hm(d.updatedAt)], ['특보 · 탐방로', hm(st.alert)], ['기상 관측', hm(st.weather)]]);
  }
  function blank(txt) {
    cur = null; $('view').classList.remove('old'); $('card').setAttribute('data-lv', 'x'); $('lv').textContent = txt; $('miss').hidden = true; $('behind').hidden = true;
    $('age').textContent = ''; $('alerts').textContent = ''; ['trails', 'wx', 'tm'].forEach(function (x) { $(x).textContent = ''; });
    $('alerts').appendChild(el('li', UNK)); cells('trails', [['개방'], ['부분'], ['통제'], ['미개방']]); cells('wx', [['관측']]);
  }

  var WHY = { busy: '서버가 바빠 새로 받지 못했습니다. 잠시 뒤 다시 누르십시오.', failed: '서버가 요약을 만들지 못했습니다. 상세 상황판을 여십시오.',
              'new': '앱이 옛 판입니다. 앱을 완전히 닫았다가 다시 여십시오.', net: '새 자료를 받지 못했습니다. 통신 상태를 확인하고 다시 누르십시오.' };
  function refresh() {
    var L = load(K_LINK); if (!L || busy) return;
    var me = ++turn;
    busy = true; lastTry = Date.now(); $('reload').disabled = true; $('reload').textContent = '받는 중…';
    ask(L).then(function (r) {
      if (me !== turn) return;                         /* 기다리는 동안 링크를 바꾸거나 지웠으면 버림 */
      idle();
      if (r.err === 'denied') { drop(K_LAST); cur = null; setup('직원용 링크가 바뀌었습니다. 재난안전과에서 받은 새 링크를 넣으십시오.'); return; }
      if (r.d) { cur = r.d; curWhy = ''; $('note').textContent = ''; if (r.d.ok) keep(K_LAST, r.d); draw(); return; }
      var off = r.err === 'net' && navigator.onLine === false;
      $('note').textContent = off ? '오프라인입니다. 통신이 되면 새로고침을 누르십시오.' : WHY[r.err];
      if (!cur) cur = load(K_LAST);
      if (cur) { curWhy = off ? ' · 오프라인' : ' · 새로 받지 못함'; draw(); } else blank(UNK);
    });
  }
  function idle() { busy = false; $('reload').disabled = false; $('reload').textContent = '새로고침'; }

  /* ── 설정 ── */
  function show(setupOn) { $('setup').hidden = !setupOn; $('view').hidden = setupOn; $('set').hidden = setupOn; }
  function say(m) { $('suMsg').textContent = m || ''; $('suMsg').hidden = !m; }
  function setup(m) {
    var has = !!load(K_LINK);
    $('suH').textContent = has ? '직원용 링크 바꾸기 · 지우기' : '직원용 링크를 붙여 넣으십시오';
    show(true); say(m); $('link').value = ''; $('cancel').hidden = !has || !!m; $('wipe').hidden = !has; unarm();
  }
  function unarm() { clearTimeout(wipeT); wipeT = null; $('wipe').textContent = '이 휴대폰에서 링크 지우기'; }
  function start() { show(false); turn++; idle(); blank('불러오는 중'); $('note').textContent = ''; refresh(); }

  $('save').onclick = function () {
    var L = parseLink($('link').value);
    if (!L) { say('직원용 링크가 아닙니다. 「https://script.google.com/」으로 시작하는 링크 전체를 붙여 넣으십시오.'); return; }
    var b = $('save'); b.disabled = true; b.textContent = '확인하는 중…';
    ask(L).then(function (r) {
      b.disabled = false; b.textContent = '저장';
      if (r.err === 'denied') { say('이 링크는 쓸 수 없습니다. 재난안전과에서 새 링크를 받으십시오.'); return; }
      $('link').value = ''; drop(K_LAST);
      var kept = keep(K_LINK, L); start();
      if (!kept) $('note').textContent = '이 브라우저는 링크를 저장하지 못합니다. 닫으면 다시 넣어야 합니다.';
    });
  };
  $('cancel').onclick = function () { $('link').value = ''; show(false); if (cur) draw(); else refresh(); };
  $('wipe').onclick = function () {                  /* 두 번 눌러 지움 */
    if (!wipeT) { $('wipe').textContent = '한 번 더 누르면 지웁니다'; wipeT = setTimeout(unarm, 5000); return; }
    turn++; idle(); drop(K_LINK); drop(K_LAST); cur = null; setup('링크와 마지막 자료를 지웠습니다.');
  };
  $('set').onclick = function () { setup(''); };
  $('reload').onclick = refresh;
  $('open').onclick = function () { var L = load(K_LINK); if (L) window.open(url(L, 'page=board'), '_blank', 'noopener,noreferrer'); };

  /* ── 설치 안내 ── */
  var ask2 = null, alone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  var ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1), droid = /Android/.test(navigator.userAgent);
  $('install').hidden = alone; $('instAnd').hidden = ios; $('instIos').hidden = droid;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); ask2 = e; $('instBtn').hidden = false; });
  $('instBtn').onclick = function () { if (ask2) { ask2.prompt(); ask2 = null; $('instBtn').hidden = true; } };
  window.addEventListener('appinstalled', function () { $('install').hidden = true; });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  fetch('sw.js').then(function (r) { return r.text(); }).then(function (t) { var m = /sw\.js\s+·\s+(v\d+)/.exec(t); if (m) $('ver').textContent = m[1]; }).catch(function () {});

  document.addEventListener('visibilitychange', function () { if (!document.hidden && !$('view').hidden) { draw(); if (Date.now() - lastTry > BACK_MS) refresh(); } });
  window.addEventListener('online', function () { if (!$('view').hidden) refresh(); });
  setInterval(function () { if (document.hidden || $('view').hidden) return; draw(); if (Date.now() - lastTry > AUTO_MS) refresh(); }, 30000);
  if (load(K_LINK)) start(); else setup('');
})();
