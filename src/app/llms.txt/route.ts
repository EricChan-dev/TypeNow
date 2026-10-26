import { buildLlmsTxt } from "@/lib/llms-txt"

/**
 * `/llms.txt` —— 面向 AI 引擎的站点说明（GEO 基建，B1）。
 *
 * 内容由 lib/llms-txt.ts 构造（品牌/页面清单/产品事实的口径都收在那里）。
 * 纯静态文本：无 DB、无请求依赖，构建期即可确定，所以显式 force-static。
 * 用目录名 `llms.txt`（带点）让 Next 把它挂到站点根路径，与 sitemap 同级。
 */

export const dynamic = "force-static"

export function GET(): Response {
  return new Response(buildLlmsTxt(), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  })
}
