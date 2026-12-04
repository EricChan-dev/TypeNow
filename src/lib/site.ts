/**
 * 站点对外域名（全站唯一真源）。
 *
 * 背景：站点从 typenow.cn 迁到 miaoxueshe.cn。域名、备案、主体都会换，但代码
 * 不该跟着逐处改 —— 先把散落的绝对地址收敛到这里，切换时只改一个环境变量。
 *
 * 为什么必须带 `NEXT_PUBLIC_` 前缀：
 * sitemap / robots 在服务端用，但分享海报（SharePosterModal）、页脚这些**客户端
 * 组件**也在拼这个域名，而客户端拿不到非 NEXT_PUBLIC_ 的变量。代价是**构建时内联**，
 * 所以改完必须重新 build，`pm2 restart` 不会生效（见 docs/ops-miaoxueshe.md 10.4）。
 *
 * 为什么兜底旧的 typenow.cn 而不是空值：
 * 本地开发、单测、以及"还没决定切"的部署，行为都应与现状完全一致；空值会让
 * sitemap 输出相对路径、分享海报印出空链接，这类问题只在线上才被发现。
 */

const DEFAULT_SITE_URL = "https://typenow.cn"

/** 形如 `https://miaoxueshe.cn`，结尾不带斜杠。 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(
  /\/+$/,
  ""
)

/** 形如 `miaoxueshe.cn`：页脚展示、cookie 域判断这类"只要主机名"的场景用。 */
export const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "")

/**
 * ICP 备案号（页脚展示用）。以前全站写死旧主体的「晋ICP备2026006473号」——
 * 那个号属于 typenow.cn，不属于 miaoxueshe.cn。新域名备案下来之前留空，
 * 宁可页脚少一项，也不挂别人的备案号。
 *
 * 2026-11-16 备案通过，号是「京ICP备2026079515号」，写死成默认值而不是靠环境变量：
 * 它和域名一样是公开且长期不变的事实，走环境变量反而容易漏配 —— 尤其是
 * `scripts/deploy-artifacts.sh` 在**本机**构建、只上传 `.next`，NEXT_PUBLIC_* 的值
 * 构建时就被内联进产物了，之后在服务器 `.env` 里设它根本不生效。
 *
 * 仍需覆盖时用 `NEXT_PUBLIC_ICP_BEIAN`；显式设为空串即可把页脚这一项压掉
 * （所以用 `??` 而不是 `||`）。
 */
export const ICP_BEIAN = process.env.NEXT_PUBLIC_ICP_BEIAN ?? "京ICP备2026079515号"

/** 企业官方网站外链（北京喵学科技企业门户）。 */
export const CORPORATE_PORTAL_URL = "https://portal.typenow.cn"

/** 拼站内绝对地址（path 带不带前导斜杠都行）。 */
export function siteUrl(path = ""): string {
  const clean = path.replace(/^\/+/, "")
  return clean ? `${SITE_URL}/${clean}` : SITE_URL
}
