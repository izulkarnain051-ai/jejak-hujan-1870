const CACHE_NAME = 'jejak-hujan-1870-v8';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/noir-ui.css',
  './js/main.js',
  './js/assets.js',
  './js/engine.js',
  './js/player.js',
  './js/dialogue.js',
  './js/storage.js',
  './data/tiles.json',
  './data/sprites.json',
  './data/props.json',
  './data/case1.json',
  './data/case2.json',
  './data/case3.json',
  './data/case4.json',
  './data/case5.json',
  './data/case6.json',
  './data/case7.json',
  './data/case8.json',
  './data/case9.json',
  './data/case10.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/backgrounds/poster_home.jpg',
  './assets/backgrounds/bg_city_harbour.jpg',
  './assets/backgrounds/bg_hotel_factory.jpg',
  './assets/backgrounds/bg_crypt_sunrise.jpg',
  './assets/backgrounds/bg_station_clocktower.jpg',
  './assets/sprites/armand.png',
  './assets/sprites/companions.png',
  './assets/sprites/npcs.png',
  './assets/sprites/portraits.png',
  './assets/props/tileset.png',
  './assets/props/buildings.png',
  './assets/props/props_sheet.png',
  './assets/props/evidence.png',
  './assets/audio/rain_loop.wav',
  './assets/audio/step_stone.wav',
  './assets/audio/clue_chime.wav',
  './assets/audio/ui_click.wav'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const fresh = CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' }));
      return cache.addAll(fresh);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  const isCodeOrData =
    request.mode === 'navigate' ||
    /\.(html|css|js|json)(\?|$)/i.test(url.pathname);

  if (isCodeOrData) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            if (request.mode === 'navigate') return caches.match('./index.html');
            return new Response('', { status: 503, statusText: 'Offline' });
          })
        )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return res;
        })
        .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
    })
  );
});
