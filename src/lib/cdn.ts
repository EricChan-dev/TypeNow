/**
 * CDN 基址的唯一出处。
 *
 * ── 为什么集中在这里 ────────────────────────────────────────────────────────
 *
 * 素材（词图、句图、音标视频/音频/讲义）都存在 OSS，经 CDN 域名对外。
 * 这套资源原先挂在旧主体账号的 `cdn.typenow.cn` 上，而站点主体是新的 ——
 * 换主体、换域名、临时切回 OSS 默认域名，都只该改一个环境变量，
 * 而不是满仓库搜 `https://cdn.typenow.cn` 字符串再逐个改。
 *
 * `NEXT_PUBLIC_` 前缀是必须的：这些常量会在客户端组件里参与拼 URL，
 * 只有 `NEXT_PUBLIC_*` 会在构建时被内联进浏览器包（普通 env 不会）。
 *
 * 默认值保持旧地址：没配环境变量时行为与改造前完全一致，测试也不受影响。
 */
export const CDN_BASE = (
  process.env.NEXT_PUBLIC_CDN_BASE || "https://cdn.typenow.cn"
).replace(/\/+$/, "")

/** 拼一个 CDN 绝对地址，自动处理两边的斜杠。 */
export function cdnUrl(path: string): string {
  return `${CDN_BASE}/${String(path).replace(/^\/+/, "")}`
}
