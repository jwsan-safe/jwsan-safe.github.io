/* sw.js   ·   v1   ·   2026-12-17
   주왕산 AI 세이프 브릿지 PWA — 이 판이 PWA 전체의 판입니다(파일을 하나라도 고치면 올림)
   🔴 껍데기(아래 목록)만 담습니다. 구글로 가는 요청(열쇠가 든 주소 · 요약 JSON)은 손대지도 담지도 않습니다.
   새 파일 먼저(3초) · 못 받으면 담아 둔 것 — 공개 저장소에 올리면 다음에 열 때 바로 새 판입니다. */
'use strict';
const CACHE = 'jws-shell';
const SHELL = ['./', 'app.css', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
const urlOf = p => new URL(p, self.registration.scope).href;

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(SHELL.map(p => new Request(urlOf(p), { cache: 'reload' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const key = e.request.mode === 'navigate' ? urlOf('./') : u.origin + u.pathname;   /* 주소의 ? 뒤는 버림 */
  if (!SHELL.some(p => urlOf(p) === key)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const net = fetch(key, { cache: 'no-cache' }).then(async r => { if (!r.ok) throw new Error('받지 못함'); await c.put(key, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(ok => setTimeout(ok, 3000));
    try { const r = await Promise.race([net, slow]); if (r) return r; } catch (x) {}
    return (await c.match(key)) || net;
  })());
});
