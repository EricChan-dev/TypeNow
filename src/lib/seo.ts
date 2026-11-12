import { SITE_URL } from "@/lib/site"

/**
 * 公开 SEO 页面的公共常量与 JSON-LD 构造器。
 *
 * ── 为什么单独一个模块 ──────────────────────────────────────────────────────
 *
 * 场景页（/scenes/*）、指南页（/guides/*）与首页都要输出结构化数据
 * （BreadcrumbList / FAQPage），URL 拼接与 JSON 结构如果各写一份，
 * 迟早出现「sitemap 里一个拼写、页面里另一个拼写」的漂移。
 * 全站对外的绝对 URL 只从这里出（sitemap.ts 也 import 这里的 SITE_URL）。
 *
 * JSON-LD 的形状按 Google 结构化数据文档写死在构造器里，页面层只传业务
 * 数据（面包屑路径、FAQ 问答），不直接拼 JSON —— 拼错 @type 这类低级
 * 错误在渲染层很难看出来，收在这里可以用单测锁住。
 */

/**
 * 站点对外根 URL（与 robots.ts 的 sitemap 行同源）。
 *
 * 值的唯一来源是 src/lib/site.ts —— 那里读 NEXT_PUBLIC_SITE_URL、兜底旧域名。
 * 这里只做转出，保证「全站对外绝对 URL 只从这里出」这条约束不被破坏。
 */
export { SITE_URL } from "@/lib/site"

/**
 * 由站内路径拼出对外绝对 URL；缺前导斜杠会自动补。
 * 注意根路径要保留结尾斜杠（`https://host/`），这是 canonical 的标准写法。
 */
export function canonicalUrl(path: string): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`
}

/** JSON-LD <script> 里用的 @context 常量（schema.org 官方值，全站一致）。 */
const LD_CONTEXT = "https://schema.org"

export interface BreadcrumbItem {
  /** 展示名（如「日常对话场景英语」）。 */
  name: string
  /** 站内路径（如 /scenes/daily）；省略表示当前页（item 字段不输出）。 */
  path?: string
}

/**
 * BreadcrumbList JSON-LD。最后一项（当前页）按 Google 建议省略 item，
 * 只保留 name —— 有些实现把当前页 URL 也放进去，两种都合法，这里取省略式。
 */
export function breadcrumbJsonLd(trail: BreadcrumbItem[]): Record<string, unknown> {
  return {
    "@context": LD_CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      ...(item.path ? { item: canonicalUrl(item.path) } : {}),
    })),
  }
}

export interface FaqItem {
  q: string
  a: string
}

/** FAQPage JSON-LD。问答内容必须是页面上真实可见的（Google 与 AI 引擎都会核对）。 */
export function faqJsonLd(faqs: FaqItem[]): Record<string, unknown> {
  return {
    "@context": LD_CONTEXT,
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  }
}
