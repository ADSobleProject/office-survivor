const CACHE_NAME = 'office-survivor-v3';
const ASSETS = [
  './',
  './index.html',
  './content.js',
  './game.js',
  './manifest.json',
  './data/stage1.json',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  // API 요청은 캐시하지 않고 항상 네트워크로 전달 (백엔드가 없으면 game.js가 Mock으로 처리)
  if (e.request.method !== 'GET' || e.request.url.includes('/api/')) return;

  // 캐시 우선 + 백그라운드 갱신 → 새 버전 배포 시 다음 로드에서 바로 반영된다
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
