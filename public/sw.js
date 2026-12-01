// 零号码头的 Service Worker：让官网子路径和 GitHub Pages 上的版本都能「添加到桌面」离线玩。
//
// 缓存策略分两类：
//   页面（HTML）走网络优先，联网时永远拿新的，断网时回落到缓存；
//   模型、贴图这类几十兆的静态资源走缓存优先，第二次进图就不用再下一遍。
// 排行榜接口一律不缓存。
//
// 版本号变了就换缓存名：旧缓存会在 activate 时清掉。
const VERSION = 'dockzero-v1';
const SHELL = `${VERSION}-shell`;
const ASSETS = `${VERSION}-assets`;

// 离线时至少要能打开这两页
const SHELL_URLS = ['./', './fps/'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // 逐个加：一个 404 不该让整次安装失败
    await Promise.all(SHELL_URLS.map((u) => cache.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => !n.startsWith(VERSION)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

const isPage = (req, url) => req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
// 排行榜、同源接口、热更新这些一律不碰缓存
const bypass = (url) => url.pathname.includes('/zero-api/') || url.pathname.includes('/v1/') || url.pathname.includes('/@vite/');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin || bypass(url)) return;

  // 页面：网络优先，断网回落缓存
  if (isPage(req, url)) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL);
        cache.put(req, fresh.clone());
        return fresh;
      } catch {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        const shell = await caches.match('./');
        if (shell) return shell;
        throw new Error('offline');
      }
    })());
    return;
  }

  // 静态资源：缓存优先，拿到就存
  event.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
      const cache = await caches.open(ASSETS);
      cache.put(req, res.clone());
    }
    return res;
  })());
});
