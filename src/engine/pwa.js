// 注册 Service Worker：浏览器能「添加到桌面」，装完断网也能打开。
//
// 只在生产构建里注册：开发服务器上有热更新，被缓存住会让人以为改了没生效。
// 范围跟站点根一致（BASE_URL），所以官网子路径 /zero/ 和 GitHub Pages 的项目路径各自成一片，互不干扰。
export function registerPWA() {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL || '/';
  const swUrl = new URL('sw.js', new URL(base, location.origin)).href;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(swUrl, { scope: base }).catch((e) => {
      console.warn('[pwa] Service Worker 没注册上', e);
    });
  });
}
