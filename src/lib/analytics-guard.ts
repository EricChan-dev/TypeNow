/**
 * 内部流量判定 —— 埋点的第一道闸。
 *
 * 为什么需要它：2026-10-29 复盘当日埋点时发现，一天的 168 条事件里有 **89 条
 * （53%）来自一个 admin 账号**，而且其中一条 `page_view` 的 referrer 是
 * `http://localhost:3000/home` —— 本地开发环境把埋点直接打进了生产库。
 * 结果是任何「今日活跃 / 今日 PV / 今日转化率」都掺着半数是自己人，
 * 报表越看越乐观，却与真实用户毫无关系。
 *
 * 判定的分寸：**宁可漏报，不可误判**。埋点是旁路，把真实用户误当内部流量
 * 静默丢掉，比多几条脏数据严重得多（脏数据看得见，丢数据看不见）。
 * 所以只认三类明确无误的 host：
 *
 *   1. 本机回环 —— localhost / 127.0.0.1 / 0.0.0.0 / [::1]
 *   2. 私有网段与 mDNS —— 192.168.*、10.*、172.16–31.*、*.local
 *   3. 本站的开发子域 —— dev.typenow.cn（nginx 单独一个 conf，见
 *      /etc/nginx/conf.d/dev-typenow.conf）
 *
 * 刻意**不**按 UA、不按「同一个 IP 一分钟内多次」这类启发式过滤：
 * 那些规则会误伤真实用户（尤其是共用出口 IP 的公司/学校网络）。
 * 真正的内部账号在报表侧按 `users.role='admin'` / `signup_channel='dev'`
 * 二次过滤（见 lib/analytics-internal.ts），两条规则职责不同：
 * 这里是「这台机器不该产生数据」，那里是「这个人不该算进业务口径」。
 *
 * 纯模块、无浏览器依赖：客户端 helper 与 API 路由共用同一份判定。
 */

/** 本机回环地址（IPv6 在 URL 里带方括号） */
const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1"])

/** 内网 IPv4 前缀。只列家庭/办公常见段，不做完整的 RFC1918 解析 */
const PRIVATE_PREFIXES = ["192.168.", "10.", "169.254."]

/**
 * 是否属于「内部机器」的 host。
 *
 * 传入 `location.hostname`（不带端口、不带协议）。空串按 false 处理 ——
 * 拿不到 host 时不拦，避免在异常环境下把全站埋点关掉。
 */
export function isInternalHostname(hostname: string): boolean {
  const host = (hostname || "").trim().toLowerCase()
  if (!host) return false
  if (LOOPBACK.has(host)) return true
  if (host.endsWith(".local")) return true
  if (host === "dev.typenow.cn") return true
  if (PRIVATE_PREFIXES.some((p) => host.startsWith(p))) return true
  // 172.16.0.0 – 172.31.255.255
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  return false
}

/**
 * 本地想验证埋点时用的开关（localStorage 键）。
 *
 * 把开关做成「显式打开」而不是「默认允许」：本地调试是少数场景，
 * 而忘记关掉一个默认允许的开关是常态 —— 那样的默认值等于没有闸。
 */
export const DEV_TRACK_FLAG = "typ_track_dev"

/**
 * 这次上报该不该被丢掉。
 *
 * @param hostname  `location.hostname`
 * @param forced    本地是否显式打开了 DEV_TRACK_FLAG
 */
export function shouldSkipTracking(hostname: string, forced: boolean): boolean {
  if (forced) return false
  return isInternalHostname(hostname)
}

/**
 * 从 HTTP 请求的 Host / Origin 头里取出 host（去掉端口），供服务端调用。
 *
 * 只取 host 部分：`https://typenow.cn:443` → `typenow.cn`，
 * `localhost:3000` → `localhost`。解析失败返回空串（调用方按"不拦"处理）。
 */
export function hostnameOf(raw: string | null | undefined): string {
  const value = (raw || "").trim()
  if (!value) return ""
  try {
    // 带协议：交给 URL 解析（IPv6 的方括号也由它处理）
    if (value.includes("://")) return new URL(value).hostname.toLowerCase()
  } catch {
    return ""
  }
  // 不带协议：去掉 userinfo 与端口。IPv6 形如 [::1]:3000
  const noUser = value.includes("@") ? value.slice(value.lastIndexOf("@") + 1) : value
  if (noUser.startsWith("[")) {
    const end = noUser.indexOf("]")
    return end > 0 ? noUser.slice(0, end + 1).toLowerCase() : ""
  }
  const colon = noUser.indexOf(":")
  return (colon >= 0 ? noUser.slice(0, colon) : noUser).toLowerCase()
}
