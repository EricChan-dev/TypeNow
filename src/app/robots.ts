import type { MetadataRoute } from "next"
import { siteUrl } from "@/lib/site"

/**
 * robots.txt（Next App Router 的约定文件，自动挂在 /robots.txt）。
 *
 * 这个站此前**没有 robots.txt**（线上 404），也没有任何 noindex：
 * 爬虫会去抓 /admin 与 /api/*。虽然 proxy.ts 会把未登录的后台请求 307 到登录页、
 * 接口返回 401 而不是内容，但让爬虫反复请求这些路径纯属浪费（而且会把
 * 登录页收进索引）。这里明确 Disallow。
 *
 * 只放行真正想被收录的公开页：落地页、条款、隐私。
 * （定价页 /pricing 已下线，308 进 /home/membership —— /home 是登录后的私有区，Disallow。）
 * 用户私有区域（/home、/practice、/profile 等）与后台、接口一律禁掉。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        // /scenes/*（场景句集）与 /guides/*（学习指南）是公开内容页，
        // 必须可爬 —— 注意 Disallow /practice 是前缀匹配，/scenes 不会被误伤，
        // 但 allow 列表把这点显式写出来，防止将来有人往 disallow 里加 "/s" 之类的前缀。
        allow: [
          "/",
          "/scenes",
          "/guides",
          "/terms",
          "/privacy",
          "/children-privacy",
          "/partner-agreement",
        ],
        disallow: [
          // 后台与接口：没有任何理由被索引
          "/admin",
          "/api/",
          // 需要登录的用户私有区域（未登录访问会 307 到 /login，
          // 收录进去只会得到一堆重复的登录页）
          "/home",
          "/practice",
          "/profile",
          "/strengthen",
          "/share",
          "/ref/",
          // 已废弃的内部面板
          "/admin-app",
          // 旧版落地页：换新版后整体保留在 /classic 供对比/回退，内容与 / 高度重复，
          // 收录进去只会造成重复内容，禁掉（路由本身照常可访问）
          "/classic",
        ],
      },
    ],
    // 此前这一行是刻意留空的：当时没有 sitemap.xml，指一个 404 的地址给爬虫
    // 还不如不指。现在 sitemap 已由 src/app/sitemap.ts 生成，补上它，
    // 爬虫就能直接发现全部公开页，不必靠外链慢慢爬（新站几乎没有外链，这是当前的瓶颈）。
    sitemap: siteUrl("/sitemap.xml"),
  }
}
