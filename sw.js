/*
 * 離線快取模塊
 * 職責：快取頁面所需資源。輸入：同一範圍的請求。輸出：網頁資源。
 * 注意：更新資源時同步提升版本；只清理本專案範圍的舊快取。
 */
importScripts('./version.js');
const CACHE = 'ting-display-' + globalThis.APP_VERSION + '-' + self.registration.scope;
const FILES = ['./', './index.html', './style.css', './version.js', './app.js', './core.js', './conversation.js', './modes.js', './log.js', './display-tools.js', './speech.js', './tinyasr-engine.js', './tinyasr-worker.js', './test-mode.js', './assets/tinyasr/tinyasr.wasm', './assets/tinyasr/TINYASR-LICENSE.txt', './assets/tinyasr/SILERO-VAD-LICENSE.txt', './assets/tinyasr/CC-BY-3.0.html', './ASSET-LICENSES.md',
  './manifest.webmanifest', './install-qr.svg', './icon-192.svg', './icon-512.svg', './icon-maskable-192.svg', './icon-maskable-512.svg'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    FILES.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' }))
  )));
});
self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key =>
    key.startsWith('ting-display-') && key.endsWith(self.registration.scope) && key !== CACHE
  ).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(event.request, { ignoreSearch: true });
    if (cached) return cached;
    if (event.request.mode === 'navigate') return (await cache.match('./index.html')) || fetch(event.request);
    return fetch(event.request);
  }));
});
