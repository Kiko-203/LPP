const CACHE_NAME = 'soundboard-cache-v1';
const CORE_ASSETS = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './config.js',
    './manifest.json'
];

// Installation : mise en cache de l'application
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
    );
    self.skipWaiting();
});

// Interception des requêtes : sert depuis le cache ou télécharge et sauvegarde
self.addEventListener('fetch', (event) => {
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) {
                return cachedResponse;
            }
            return fetch(event.request).then((networkResponse) => {
                // Sauvegarde automatique des fichiers audio dans le cache
                return caches.open(CACHE_NAME).then((cache) => {
                    cache.put(event.request, networkResponse.clone());
                    return networkResponse;
                });
            });
        })
    );
});