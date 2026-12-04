import type { MetadataRoute } from "next"
import { SCENES } from "@/types"
import { GUIDES } from "@/lib/guide-content"
import { SITE_URL } from "@/lib/site"

/**
 * sitemap.xml（Next App Router 的约定文件，自动挂在 /sitemap.xml）。
 *
 * 此前本站**没有 sitemap**：/sitemap.xml 返回 404，robots.ts 里也刻意没写
 * Sitemap 行。后果是搜索引擎只能靠外链慢慢发现页面 —— 而本站是新站、几乎没有
 * 外链，实测百度与必应的权重、关键词数、收录量全部为 0。
 * sitemap 是最便宜的一步：它把「有哪些页面值得收录」直接告诉爬虫。
 *
 * 收录范围与 robots.ts 的 allow 列表**保持一致**，避免出现
 * 「sitemap 提交了、robots 却禁掉」这种自相矛盾：
 * 登录后才可见的 /home、/practice 等私有页，以及后台 /admin、接口 /api/*
 * 都不在这里 —— 它们未登录访问会 307 到登录页，收录进去只会得到一堆重复的登录页。
 * /ref/[code] 同样排除：那是每个用户各自的推广链接，robots.ts 已 Disallow /ref/。
 */

/**
 * 站点规范域名来自 src/lib/site（NEXT_PUBLIC_SITE_URL，兜底 typenow.cn）。
 *
 * 仍然**不读请求的 Host**：sitemap 必须始终输出生产域名的绝对 URL，否则本地或
 * 预发渲染时会生成指向 localhost 的 <loc>，被爬虫取到就是无效条目。区别只是
 * "生产域名"从写死变成了可配置 —— 换域名时不需要再改代码。
 */

export default function sitemap(): MetadataRoute.Sitemap {
  /**
   * 刻意**不**给 lastModified。
   *
   * 常见写法是 `lastModified: new Date()`，但那等于每次爬虫来都声称「所有页面刚改过」。
   * Google 明确表示只在 lastmod 稳定可信时才采信它，长期不可信的 lastmod 会让这个
   * 字段被整体忽略 —— 比不写更糟。这些页面是静态 TSX，运行时拿不到真实的
   * 文件修改时间（构建产物会被原子替换，见 next.config.ts 的 distDir 说明），
   * 所以宁可不写。将来若这些页改为从数据库或 CMS 取内容，再把内容自身的更新时间填进来。
   */
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    // /pricing 已下线（308 到 /home/membership，而 /home 在 robots 里 Disallow）。
    // 不再列进 sitemap：给爬虫一个重定向 URL 只会白爬一趟，目标页又是登录墙。
    // 功能介绍是转化路径上的关键页（用户在决定要不要付费前会找"到底能做什么"），
    // 更新日志则是新站向爬虫证明"站点还活着"的信号，故都给到中等偏上优先级。
    { url: `${SITE_URL}/features`, changeFrequency: "monthly", priority: 0.7 },
    // ── 线1 SEO：场景句集与学习指南 ─────────────────────────────────────────
    // 给「日常英语口语常用句」「英语翻译怎么练」这类场景词/方法词的公开落地页
    // （/scenes/*、/guides/*），是本站内容页的主体，收录优先级仅次于首页。
    // 内容随 ISR 缓存的课程库快照变化，拿不到可信的内容更新时间，
    // 所以同样不写 lastModified（理由见上方大段注释）。
    ...SCENES.map((s) => ({
      url: `${SITE_URL}/scenes/${s.key}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...GUIDES.map((g) => ({
      url: `${SITE_URL}/guides/${g.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/help`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE_URL}/releases`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    // 儿童隐私保护政策是独立页（2026-10-09 新增，此前只有 /privacy 第 7 节的一句话）。
    // 与 terms/privacy 同级：合规文本，更新频率低。
    { url: `${SITE_URL}/children-privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/partner-agreement`, changeFrequency: "yearly", priority: 0.3 },
  ]
}
