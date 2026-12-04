// 极简直通 Service Worker：仅用于满足 Android / Chromium 浏览器的 PWA 安装条件，
// 不拦截或缓存任何 HTML/API 请求，确保版本更新永远实时生效。
self.addEventListener("install", () => {
  self.skipWaiting()
})

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener("fetch", () => {
  // 直通网络，不做离线缓存拦截
})
