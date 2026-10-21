/**
 * 前端运行时错误上报。
 *
 * 背景：线上有些报错只在真实设备上出现（例如移动端浏览器内核的特性），
 * 开发环境复现不了。这里把 window error / unhandledrejection 以及错误边界
 * 接住的错误 POST 到 /api/client-error，入库 client_error_reports，
 * 供开发侧按 user-agent / stack 定位。
 *
 * 设计约束：
 *   - 上报链路自身绝不能抛错或影响页面（keepalive fetch、全静默）。
 *   - 限流：每个会话最多 10 条、相同 message 最多 3 条，防止错误风暴刷库。
 */

const ENDPOINT = "/api/client-error"
const MAX_TOTAL = 10
const MAX_PER_MESSAGE = 3

let installed = false

/** 不引入依赖的简单字符串散列，用作 sessionStorage 限流键。 */
function countKey(message: string): string {
  let h = 0
  for (let i = 0; i < message.length; i++) h = (h * 31 + message.charCodeAt(i)) | 0
  return `typenow_err_${(h >>> 0).toString(36)}`
}

/** 返回是否还允许上报这条（总条数 + 单条重复数双重限流）。 */
function bumpAndCheck(message: string): boolean {
  try {
    const total = Number(sessionStorage.getItem("typenow_err_total") || 0)
    if (total >= MAX_TOTAL) return false
    const key = countKey(message)
    const per = Number(sessionStorage.getItem(key) || 0)
    if (per >= MAX_PER_MESSAGE) return false
    sessionStorage.setItem("typenow_err_total", String(total + 1))
    sessionStorage.setItem(key, String(per + 1))
    return true
  } catch {
    // 存储不可用（极端隐私模式）就不限流，仍然上报。
    return true
  }
}

/** 上报一个错误。err 可以是 Error、Event 或字符串；静默失败，永不抛出。 */
export function reportClientError(
  err: unknown,
  extra?: { source?: string; digest?: string }
): void {
  try {
    if (typeof window === "undefined" || typeof fetch !== "function") return
    let name = ""
    let message = ""
    let stack = ""
    if (err != null && typeof err === "object") {
      const e = err as { name?: unknown; message?: unknown; stack?: unknown }
      if (typeof e.name === "string") name = e.name
      if (typeof e.message === "string") message = e.message
      if (typeof e.stack === "string") stack = e.stack
    } else if (typeof err === "string") {
      message = err
    }
    if (!name && !message) return
    if (!bumpAndCheck(`${name} ${message}`)) return
    const payload = {
      name: name || undefined,
      message,
      stack: stack || undefined,
      url: window.location.href,
      digest: extra?.digest || undefined,
      source: extra?.source || undefined,
    }
    void fetch(ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {})
  } catch {
    // 上报自身出错时保持静默。
  }
}

/** 全局兜底监听：接住错误边界之外的运行时错误（根布局挂载一次）。 */
export function installGlobalErrorReporting(): void {
  if (installed || typeof window === "undefined") return
  installed = true
  // 捕获阶段监听：script/资源加载失败不冒泡（chunk 404 也在这一路）。
  window.addEventListener(
    "error",
    (event) => {
      reportClientError(event.error ?? event.message, { source: "window.onerror" })
    },
    true
  )
  // 动态 import 失败、Server Action 调用失败都以 rejection 形式出现。
  window.addEventListener("unhandledrejection", (event) => {
    reportClientError(event.reason, { source: "unhandledrejection" })
  })
}
