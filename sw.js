/* 离线缓存：程序文件第一次联网时存到手机上，以后打开都直接从手机读，不再连网站。
   发布新版本时，把下面的版本号改一下，手机上就会提示“有新版本”。
   注意：「每晚日记」和它在同一个网站下，所以缓存名字一定要以 idea-vault- 开头，只清理自己的旧缓存。 */
const CACHE = 'idea-vault-1.0.0';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './prompts.txt',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('idea-vault-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  // 只管自己网站的文件；发给 DeepSeek 的请求原样放行
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    return fetch(req);
  })());
});
