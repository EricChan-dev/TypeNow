import Link from "next/link"
import Image from "next/image"
import { ContactLink } from "@/components/auth/ContactLink"
import { BRAND } from "@/lib/brand"
import { CORPORATE_PORTAL_URL, ICP_BEIAN, SITE_HOST } from "@/lib/site"

// 页脚「产品」列指向独立内容页。
//
// 改版注意：原先这里还有 /#testimonials 与 /#faq 两个锚点。新版落地页
// 收缩成了「玩法 / 演示 / 特色」三段，已经**没有**这两个 section —— 留着就是
// 点了没反应的死链。会员方案现指 App 内的 /home/membership（价格页 /pricing
// 已下线，308 重定向到这里），而不是保留两个空锚点。
const productLinks = [
  { href: "/features", label: "功能介绍" },
  { href: "/help", label: "操作手册" },
  { href: "/home/membership", label: "会员方案" },
  { href: "/releases", label: "版本更新" },
]

// 2026-11 按设计稿去掉「学习内容」一列：四个内容页入口不再挂在全站页脚。
// 这批页面之间仍有「其他场景 / 继续阅读」互链，站点地图也照常收录，
// 只是不再从每一页的页脚往下分发 —— 页脚改回「产品 / 公司 / 联系」三块。

const companyLinks = [
  { href: "/terms", label: "用户协议" },
  { href: "/privacy", label: "隐私政策" },
  // 儿童隐私此前只有《隐私政策》第 7 节的一句话，登录页与落地页却都摆着
  // 「《儿童隐私保护政策》」的链接 —— 现在补上了独立页，页脚也一并放出来。
  { href: "/children-privacy", label: "儿童隐私" },
]

// 站内内容页入口。落地页页脚（(landing-v2) 的 .foot）摆的就是这四个，
// 公开页统一到同一份清单，不再各写一套。
const contentLinks = [
  { href: "/guides/translation-practice", label: "中译英怎么练" },
  { href: "/scenes/daily", label: "日常口语句集" },
]

/**
 * 全站页脚 —— 单行简洁款（2026-11 用户决策：两套页脚并存时保留这一套）。
 *
 * 为什么不复用落地页的 `.foot`：那套样式写在 `(landing-v2)/landing-v2.css` 里，
 * 只有落地页路由会加载；公开页（协议/功能介绍/更新日志…）用的是根 layout 的
 * Tailwind 环境，直接套类名会得到一块没有任何样式的裸文字。所以这里用
 * Tailwind 工具类复刻同样的视觉：一行横排、链接小字、hover 加深、窄屏折行。
 *
 * 砍掉了原来的四栏（品牌/产品/公司/联系我们）与右栏并排的两张二维码：
 * 页脚不是导航中枢，四栏在内容页底部会占掉半个屏；二维码改由「联系客服」
 * 弹窗承载（ContactLink → ContactModal），页脚只留一个入口。
 */
export function Footer() {
  return (
    <footer className="border-t border-border bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-8 xl:px-8">
        {/* 第一行：品牌 + 站内链接 + 客服，宽屏一行排开，窄屏依次折行 */}
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <Image src="/brand/icon.png" alt={BRAND.nameZh} width={48} height={32} />
            <span className="font-brand text-[20px] text-foreground">{BRAND.lockup}</span>
            <span className="hidden text-[12px] text-muted-foreground sm:inline">
              {BRAND.tagline}
            </span>
          </Link>

          <nav
            aria-label="站内页面"
            className="flex flex-wrap items-center gap-x-5 gap-y-2"
          >
            {[...productLinks, ...contentLinks].map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <nav aria-label="联系我们" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <a
              href={CORPORATE_PORTAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              企业官网
            </a>
            {companyLinks.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                className="text-[12.5px] text-muted-foreground transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
            <ContactLink className="text-[12.5px] text-muted-foreground transition-colors hover:text-foreground">
              联系客服
            </ContactLink>
          </nav>
        </div>

        {/* 第二行：版权 + 备案 */}
        <div className="flex flex-col gap-1 border-t border-border/60 pt-4 text-[11.5px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>
            &copy; 2026 <span className="font-brand">{BRAND.lockup}</span> &middot;{" "}
            {SITE_HOST}
            {ICP_BEIAN && (
              <>
                &nbsp;&middot;&nbsp;{" "}
                <a
                  href="https://beian.miit.gov.cn/"
                  target="_blank"
                  rel="noreferrer"
                  className="transition-colors hover:text-foreground"
                >
                  {ICP_BEIAN}
                </a>
              </>
            )}
          </span>
          <span>Made with &#10084; for Chinese English learners</span>
        </div>
      </div>
    </footer>
  )
}
