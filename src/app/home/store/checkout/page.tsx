import { redirect } from "next/navigation"

/**
 * 旧的商城收银台（2026-09 留下的单页）。
 *
 * 它把 `code_url`（微信二维码链接）通过 query 传进来再本地生成二维码 ——
 * 那条路径要求**先**在别处建单，而且订单参数裸露在 URL 里（会被历史记录、
 * 分享、监控日志带走）。现在统一走 `/home/checkout`：进页面自己建单，
 * 二维码只活在内存里。
 *
 * 保留这个路由只为不打断老书签：带 `?plan=` 就翻译过去，否则落到默认档位。
 */
export default async function LegacyStoreCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[] }>
}) {
  const { plan } = await searchParams
  redirect(
    typeof plan === "string" && plan ? `/home/checkout?plan=${plan}` : "/home/checkout",
  )
}
